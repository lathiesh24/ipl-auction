import { afterEach, describe, expect, test } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientState } from '../shared/types.ts';
import { createApp, type App } from './app.ts';
import { MemoryStore } from './store.ts';

// One player per set so the auction order is fixed for these tests.
const CSV = `name,role,overseas,base_price_lakh,points,set
Alpha,BAT,no,100,80,Set 1
Bravo,BOWL,yes,50,70,Set 2
Charlie,AR,no,50,60,Set 3`;

const TIMER_SEC = 0.4;

interface Client {
  socket: Socket;
  latest: () => ClientState;
  emit: (event: string, payload?: unknown) => Promise<any>;
  waitFor: (pred: (s: ClientState) => boolean) => Promise<ClientState>;
}

let app: App | undefined;
let clients: Client[] = [];

afterEach(async () => {
  clients.forEach((c) => c.socket.disconnect());
  clients = [];
  await app?.close();
});

async function client(port: number): Promise<Client> {
  const socket = connect(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true });
  let state: ClientState | null = null;
  const waiters: Array<() => void> = [];
  socket.on('state', (s: ClientState) => {
    state = s;
    waiters.forEach((w) => w());
  });
  await new Promise<void>((r) => socket.on('connect', () => r()));
  const c: Client = {
    socket,
    latest: () => state!,
    emit: (event, payload) => socket.timeout(3000).emitWithAck(event, payload ?? {}),
    waitFor: (pred) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for state')), 5000);
        const check = () => {
          if (state && pred(state)) {
            clearTimeout(timer);
            resolve(state);
          }
        };
        waiters.push(check);
        check();
      }),
  };
  clients.push(c);
  return c;
}

async function setupRoom(store = new MemoryStore(), resultPauseMs = 0, setBreakSec = 0) {
  app = await createApp({ store, resultPauseMs });
  const port = await app.listen(0);
  const host = await client(port);
  const guest = await client(port);
  const created = await host.emit('room:create', { name: 'Host' });
  expect((await guest.emit('room:join', { code: created.code, name: 'Early' })).error).toMatch(/still choosing/);
  await host.emit('host:franchises', { franchises: ['CSK', 'MI'] });
  const joined = await guest.emit('room:join', { code: created.code, name: 'Guest' });
  expect(joined.ok).toBe(true);
  await host.emit('team:franchise', { franchise: 'CSK' });
  expect((await guest.emit('team:franchise', { franchise: 'CSK' })).error).toBe('CSK is already taken');
  expect((await guest.emit('team:franchise', { franchise: 'RCB' })).error).toBe('That franchise is not in this game');
  const third = await client(port);
  expect((await third.emit('room:join', { code: created.code, name: 'Third' })).error).toBe('Room is full (2 teams)');
  expect((await host.emit('host:franchises', { franchises: ['MI'] })).error).toBe('CSK is already claimed by Host');
  await guest.emit('team:franchise', { franchise: 'MI' });
  await host.emit('host:rules', { timerSec: TIMER_SEC, setBreakSec });
  expect(await host.emit('host:players', { csv: CSV })).toMatchObject({ ok: true });
  return { host, guest, port, code: created.code as string, hostToken: created.token as string, store };
}

describe('live auction over sockets', () => {
  test('full game: bidding, outbid, unsold round, XI pick and results', async () => {
    const { host, guest } = await setupRoom();
    expect((await guest.emit('host:start')).error).toBe('Only the host can do that');
    await host.emit('host:start');
    const started = await guest.waitFor((s) => s.room.phase === 'auction');
    expect(started.room.queue).toEqual([]);
    expect(started.queueLeft).toBe(2);

    // Lot 1 (Alpha): host opens at base, guest outbids, timer expires -> guest buys at 1.2 Cr.
    expect(await host.emit('bid')).toMatchObject({ ok: true, amount: 100 });
    expect((await host.emit('bid')).error).toBe('You are already the highest bidder');
    expect(await guest.emit('bid')).toMatchObject({ ok: true, amount: 120 });
    const fed = await host.waitFor((s) => s.room.current?.bids.length === 2);
    expect(fed.room.current!.bids).toEqual([
      { teamId: guest.latest().you, amount: 120 },
      { teamId: host.latest().you, amount: 100 },
    ]);
    const afterAlpha = await host.waitFor((s) => s.room.lastResult?.playerId === 'p1');
    expect(afterAlpha.room.lastResult).toEqual({ playerId: 'p1', teamId: guest.latest().you, price: 120 });
    expect(afterAlpha.room.teams.find((t) => t.id === guest.latest().you)!.purseLeft).toBe(10000 - 120);

    // Lot 2 (Bravo): nobody bids -> unsold. Lot 3 (Charlie): host buys.
    await host.waitFor((s) => s.room.current?.playerId === 'p3');
    expect(host.latest().room.players.find((p) => p.id === 'p2')!.status).toBe('unsold');
    await host.emit('bid');

    // Unsold round brings Bravo back; guest buys it.
    await guest.waitFor((s) => s.room.round === 2 && s.room.current?.playerId === 'p2');
    await guest.emit('bid');
    const xi = await host.waitFor((s) => s.room.phase === 'xi');
    expect(xi.room.teams.find((t) => t.id === host.latest().you)!.squad).toEqual(['p3']);

    await guest.emit('xi:submit', { playerIds: ['p1', 'p2'] });
    expect((await guest.emit('host:reveal')).error).toBe('Only the host can do that');
    await host.emit('host:reveal');
    const done = await guest.waitFor((s) => s.room.phase === 'results');
    const results = done.room.results!;
    expect(results.every((r) => !r.valid)).toBe(true);
    const hostResult = results.find((r) => r.teamId === host.latest().you)!;
    expect(hostResult.problems).toEqual(['XI not submitted']);
    const guestResult = results.find((r) => r.teamId === guest.latest().you)!;
    expect(guestResult.points).toBe(150);
    expect(guestResult.problems).toContain('XI has 2 players, needs 11');
  });

  test('after a sale, everyone sees the result before the next player opens for bids', async () => {
    const { host, guest } = await setupRoom(new MemoryStore(), 400);
    await host.emit('host:start');
    await guest.waitFor((s) => s.room.phase === 'auction');
    await host.emit('bid');
    const next = await guest.waitFor((s) => s.room.current?.playerId === 'p2');
    expect(next.room.lastResult).toMatchObject({ playerId: 'p1', teamId: host.latest().you });
    expect((await guest.emit('bid')).error).toBe('Bidding has not opened yet');
    const lot = next.room.current!;
    expect(lot.endsAt! - lot.startsAt).toBe(TIMER_SEC * 1000);
    await new Promise((r) => setTimeout(r, Math.max(0, lot.startsAt - Date.now()) + 50));
    expect(await guest.emit('bid')).toMatchObject({ ok: true });
  });

  test('a new set waits for the set break before bidding opens', async () => {
    const { host, guest } = await setupRoom(new MemoryStore(), 0, 1);
    await host.emit('host:start');
    const first = await guest.waitFor((s) => s.room.phase === 'auction');
    expect(first.room.current!.newSet).toBe(false);

    // Nobody bids on Alpha (Set 1); Bravo opens Set 2 after the 1 s break.
    const second = await guest.waitFor((s) => s.room.current?.playerId !== first.room.current!.playerId);
    const lot = second.room.current!;
    expect(lot.newSet).toBe(true);
    expect(lot.startsAt - second.serverNow).toBeGreaterThan(800);
    expect((await guest.emit('bid')).error).toBe('Bidding has not opened yet');
    await new Promise((r) => setTimeout(r, Math.max(0, lot.startsAt - Date.now()) + 50));
    expect(await guest.emit('bid')).toMatchObject({ ok: true });
  });

  test('feedback is saved, and empty feedback is refused', async () => {
    const store = new MemoryStore();
    app = await createApp({ store });
    const port = await app.listen(0);
    const player = await client(port);
    expect((await player.emit('feedback', { text: '   ', screen: 'home' })).error).toBe('Write something first');
    expect(await player.emit('feedback', { text: ' Great game ', screen: 'auction' })).toMatchObject({ ok: true });
    expect(store.feedback).toMatchObject([{ text: 'Great game', screen: 'auction' }]);
  });

  test('the host sets the rules when creating the room', async () => {
    app = await createApp({ store: new MemoryStore() });
    const port = await app.listen(0);
    const host = await client(port);
    const bad = await host.emit('room:create', { name: 'Host', rules: { xiSize: 11, roleMin: { WK: 3, BAT: 4, AR: 2, BOWL: 4 } } });
    expect(bad.error).toBe('Role minimums add up to 13, more than the 11 in the XI');
    const small = await host.emit('room:create', { name: 'Host', rules: { xiSize: 8, maxSquad: 8, poolPerTeam: 8, roleMin: { WK: 1, BAT: 2, AR: 1, BOWL: 2 } } });
    expect(small.ok).toBe(true);
    const peek = await host.emit('room:preview', { code: small.code });
    expect(peek.preview).toEqual({ hostName: 'Host', mode: 'Custom rules', seats: 0, taken: 1, phase: 'lobby' });
    expect((await host.emit('room:preview', { code: 'NOPE00' })).error).toBe('Room not found');
    const thin = await host.emit('room:create', { name: 'Host', rules: { maxSquad: 15, poolPerTeam: 9 } });
    expect(thin.error).toBe('The auction has 9 players per team, fewer than the XI (11)');
    const ok = await host.emit('room:create', { name: 'Host', rules: { purse: 12000, timerSec: 10 } });
    expect(ok.ok).toBe(true);
    const state = await host.waitFor((s) => s.room.code === ok.code);
    expect(state.room.rules).toMatchObject({ purse: 12000, timerSec: 10, xiSize: 11 });
    expect(state.room.teams[0].purseLeft).toBe(12000);
  });

  test('rules that cannot fit are rejected whole, leaving the old rules', async () => {
    const { host } = await setupRoom();
    const before = host.latest().room.rules;
    const res = await host.emit('host:rules', { purse: 5000, roleMin: { WK: 2, BAT: 4, AR: 2, BOWL: 4 } });
    expect(res.error).toBe('Role minimums add up to 12, more than the 11 in the XI');
    expect((await host.emit('host:rules', { xiSize: 11, maxSquad: 10 })).error).toBe('The XI (11) is bigger than the squad limit (10)');
    expect((await host.emit('host:rules', { purse: 5000 })).ok).toBe(true);
    const after = await host.waitFor((s) => s.room.rules.purse === 5000);
    expect(after.room.rules.roleMin).toEqual(before.roleMin);
  });

  test('simultaneous bids are serialized: never two accepted at the same price', async () => {
    const { host, guest } = await setupRoom();
    await host.emit('host:start');
    await guest.waitFor((s) => s.room.phase === 'auction');
    const [a, b] = await Promise.all([host.emit('bid'), guest.emit('bid')]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(2);
    expect([a.amount, b.amount].sort()).toEqual([100, 120]);
  });

  test('host pause stops the clock and the player sells after resume', async () => {
    const { host, guest } = await setupRoom();
    await host.emit('host:start');
    await guest.waitFor((s) => s.room.phase === 'auction');
    await guest.emit('bid');
    await host.emit('host:pause');
    await new Promise((r) => setTimeout(r, TIMER_SEC * 1000 + 200));
    expect(host.latest().room.current!.playerId).toBe('p1');
    expect((await guest.emit('bid')).error).toBe('Auction is paused');

    await host.emit('host:resume');
    const sold = await host.waitFor((s) => s.room.history.length === 1);
    expect(sold.room.teams.find((t) => t.id === guest.latest().you)!.purseLeft).toBe(9900);
  });

  test('server restart: room is restored from the store and the player rejoins with their token', async () => {
    const { host, code, hostToken, store } = await setupRoom();
    await host.emit('host:start');
    await host.waitFor((s) => s.room.phase === 'auction');
    await new Promise((r) => setTimeout(r, 50));
    await app!.close();
    clients.forEach((c) => c.socket.disconnect());
    clients = [];

    app = await createApp({ store });
    const port = await app.listen(0);
    const back = await client(port);
    expect(await back.emit('room:resume', { code, token: hostToken })).toMatchObject({ ok: true });
    const s = await back.waitFor((st) => st.room.code === code);
    expect(s.isHost).toBe(true);
    expect(s.room.phase).toBe('auction');
    expect(s.room.current).not.toBeNull();
    expect((await back.emit('room:resume', { code, token: 'wrong' })).error).toBe('Session expired');
  });
});
