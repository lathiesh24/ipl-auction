import express from 'express';
import { createServer, type Server as HttpServer } from 'node:http';
import { existsSync } from 'node:fs';
import { Server, type Socket } from 'socket.io';
import type { Catalogue } from '../shared/catalogue.ts';
import type { ClientState, Room, Rules, SheetMode } from '../shared/types.ts';
import { FEEDBACK_MAX_LENGTH } from '../shared/types.ts';
import { GameError, RoomManager, type RoomStore, type StoredRoom } from './rooms.ts';

type Ack = (res: { ok: boolean; error?: string; [key: string]: unknown }) => void;

interface SocketData {
  code?: string;
  teamId?: string;
  feedbackCount?: number;
}

const FEEDBACK_PER_CONNECTION = 5;

export interface AppOptions {
  store: RoomStore;
  staticDir?: string;
  catalogue?: Catalogue | null;
  /** Origins other than the server's own that may open a socket (a client hosted elsewhere). */
  clientOrigins?: string[];
  /** Pause after each sale before the next player opens (default 2.5 s). */
  resultPauseMs?: number;
}

export interface App {
  httpServer: HttpServer;
  manager: RoomManager;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

export async function createApp({ store, staticDir, catalogue = null, clientOrigins = [], resultPauseMs }: AppOptions): Promise<App> {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: clientOrigins.length ? { origin: clientOrigins } : undefined,
    // Browsers do not apply CORS to WebSocket handshakes, so the Origin header is checked here.
    allowRequest: (req, callback) => {
      const { origin, host } = req.headers;
      callback(null, !origin || clientOrigins.includes(origin) || hostOf(origin) === host);
    },
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: staticDir }));
  }

  const broadcast = (room: Room) => {
    const sockets = io.sockets.adapter.rooms.get(room.code);
    if (!sockets) return;
    for (const id of sockets) {
      const socket = io.sockets.sockets.get(id) as Socket | undefined;
      const teamId = (socket?.data as SocketData | undefined)?.teamId;
      if (!socket || !teamId) continue;
      const state: ClientState = {
        room: { ...room, queue: [], players: publicPlayers(room) },
        you: teamId,
        isHost: room.hostTeamId === teamId,
        serverNow: Date.now(),
        queueLeft: room.queue.length,
        seasons: catalogue?.seasons ?? [],
      };
      socket.emit('state', state);
    }
  };

  const manager = new RoomManager((stored: StoredRoom) => {
    broadcast(stored.room);
    store.save(stored).catch((err) => console.error(`Failed to save room ${stored.room.code}:`, err));
  }, catalogue, Date.now, resultPauseMs);
  manager.restore(await store.loadAll());

  const attach = (socket: Socket, code: string, teamId: string) => {
    const data = socket.data as SocketData;
    if (data.code) socket.leave(data.code);
    data.code = code;
    data.teamId = teamId;
    socket.join(code);
    manager.setConnected(code, teamId, true);
    const stored = manager.get(code);
    if (stored) broadcast(stored.room);
  };

  const handle = (fn: (...args: any[]) => Record<string, unknown> | void) => (...args: unknown[]) => {
    const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as Ack) : () => {};
    try {
      ack({ ok: true, ...(fn(...args) ?? {}) });
    } catch (err) {
      if (err instanceof GameError) ack({ ok: false, error: err.message });
      else {
        console.error(err);
        ack({ ok: false, error: 'Something went wrong' });
      }
    }
  };

  io.on('connection', (socket) => {
    const data = socket.data as SocketData;
    const ctx = () => {
      if (!data.code || !data.teamId) throw new GameError('Join a room first');
      return { code: data.code, teamId: data.teamId };
    };

    socket.on('room:create', handle((p: { name: string; rules?: Partial<Rules> }) => {
      const res = manager.create(p?.name, p?.rules);
      attach(socket, res.code, res.teamId);
      return res;
    }));
    socket.on('room:join', handle((p: { code: string; name: string }) => {
      const res = manager.join(p?.code, p?.name);
      attach(socket, res.code, res.teamId);
      return res;
    }));
    socket.on('room:preview', handle((p: { code: string }) => ({ preview: manager.preview(p?.code) })));
    socket.on('feedback', handle((p: { text: string; screen: string }) => {
      const text = String(p?.text ?? '').trim().slice(0, FEEDBACK_MAX_LENGTH);
      if (!text) throw new GameError('Write something first');
      data.feedbackCount = (data.feedbackCount ?? 0) + 1;
      if (data.feedbackCount > FEEDBACK_PER_CONNECTION) throw new GameError('Thanks, that is enough feedback for now');
      const feedback = { at: new Date().toISOString(), text, screen: String(p?.screen ?? '').slice(0, 20) };
      console.log(`Feedback: ${JSON.stringify(feedback)}`);
      store.addFeedback(feedback).catch((err) => console.error('Failed to save feedback:', err));
    }));
    socket.on('room:resume', handle((p: { code: string; token: string }) => {
      const teamId = manager.resume(p?.code, p?.token);
      if (!teamId) throw new GameError('Session expired');
      attach(socket, manager.get(p.code)!.room.code, teamId);
    }));
    socket.on('team:franchise', handle((p: { franchise: string }) => {
      const { code, teamId } = ctx();
      manager.setFranchise(code, teamId, p?.franchise);
    }));
    socket.on('host:franchises', handle((p: { franchises: string[] }) => {
      const { code, teamId } = ctx();
      manager.setFranchises(code, teamId, p?.franchises);
    }));
    socket.on('host:mode', handle((p: { mode: SheetMode }) => {
      const { code, teamId } = ctx();
      manager.setMode(code, teamId, p?.mode);
    }));
    socket.on('host:rules', handle((p) => {
      const { code, teamId } = ctx();
      manager.setRules(code, teamId, p ?? {});
    }));
    socket.on('host:players', handle((p: { csv: string }) => {
      const { code, teamId } = ctx();
      const errors = manager.loadPlayers(code, teamId, p?.csv);
      if (errors.length) return { errors };
    }));
    socket.on('host:start', handle(() => {
      const { code, teamId } = ctx();
      manager.start(code, teamId);
    }));
    socket.on('bid', handle(() => {
      const { code, teamId } = ctx();
      const res = manager.bid(code, teamId);
      if (!res.ok) throw new GameError(res.reason);
      return { amount: res.amount };
    }));
    socket.on('host:pause', handle(() => { const c = ctx(); manager.pause(c.code, c.teamId); }));
    socket.on('host:resume', handle(() => { const c = ctx(); manager.resumeAuction(c.code, c.teamId); }));
    socket.on('host:skip', handle(() => { const c = ctx(); manager.skip(c.code, c.teamId); }));
    socket.on('xi:submit', handle((p: { playerIds: string[] }) => {
      const { code, teamId } = ctx();
      manager.submitXI(code, teamId, p?.playerIds);
    }));
    socket.on('host:reveal', handle(() => { const c = ctx(); manager.reveal(c.code, c.teamId); }));

    socket.on('disconnect', () => {
      const { code, teamId } = data;
      if (!code || !teamId) return;
      const stillHere = [...(io.sockets.adapter.rooms.get(code) ?? [])].some(
        (id) => (io.sockets.sockets.get(id)?.data as SocketData | undefined)?.teamId === teamId,
      );
      if (!stillHere) manager.setConnected(code, teamId, false);
    });
  });

  return {
    httpServer,
    manager,
    listen: (port) =>
      new Promise((resolve) => {
        httpServer.listen(port, () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      }),
    close: async () => {
      manager.shutdown();
      await io.close();
    },
  };
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * What players may see of the pool: everyone with points, sorted by points so the list order says nothing
 * about the auction order, and no set for players still to come up.
 */
function publicPlayers(room: Room): Room['players'] {
  return room.players
    .map((p) => (p.status === 'pending' && p.id !== room.current?.playerId ? { ...p, set: '' } : p))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
