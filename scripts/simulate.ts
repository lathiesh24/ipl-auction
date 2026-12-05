/**
 * Bot players for trying the game without a full group of friends.
 *
 *   Join a room you created in the browser (bots claim the free franchises):
 *     npm run simulate -- --code ABC123
 *
 *   Fully automatic game, only bots, with the result printed:
 *     npm run simulate -- --auto --teams 4
 *
 * Options: --url (default http://localhost:3001), --bots N (default: fill every free franchise),
 *          --timer seconds for --auto (default 3).
 */
import { io, type Socket } from 'socket.io-client';
import { FRANCHISES } from '../shared/franchises.ts';
import { formatCr, nextBidAmount, validateBid } from '../shared/rules.ts';
import type { ClientState, Player, Room, Team } from '../shared/types.ts';
import { ROLES } from '../shared/types.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const URL = opt('url') ?? 'http://localhost:3001';
const AUTO = args.includes('--auto');
const BOT_NAMES = ['Bot Dhoni', 'Bot Rohit', 'Bot Gambhir', 'Bot Warne', 'Bot Ganguly', 'Bot Kumble', 'Bot Sehwag', 'Bot Yuvi', 'Bot Zaheer', 'Bot Dravid'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  socket: Socket;
  state: ClientState | null = null;
  /** Highest price this bot will pay for each player, decided once per player. */
  private limits = new Map<string, number>();
  private pending = false;
  private submitted = false;

  constructor(public name: string, private log: (msg: string) => void) {
    this.socket = io(URL, { transports: ['websocket'], forceNew: true });
    this.socket.on('state', (s: ClientState) => {
      this.state = s;
      this.react();
    });
  }

  emit(event: string, payload?: unknown): Promise<any> {
    return this.socket.timeout(5000).emitWithAck(event, payload ?? {});
  }

  connected() {
    return new Promise<void>((r) => (this.socket.connected ? r() : this.socket.once('connect', () => r())));
  }

  private me(room: Room): Team {
    return room.teams.find((t) => t.id === this.state!.you)!;
  }

  private limitFor(room: Room, player: Player): number {
    let limit = this.limits.get(player.id);
    if (limit === undefined) {
      const me = this.me(room);
      const slotsLeft = Math.max(1, 13 - me.squad.length);
      const quality = (player.points - 55) / 40;
      const appetite = 0.6 + Math.random() * 0.9;
      const fairShare = me.purseLeft / slotsLeft;
      limit = Math.round(player.basePrice + fairShare * quality * appetite * 1.6);
      if (Math.random() < 0.15) limit = player.basePrice;
      this.limits.set(player.id, limit);
    }
    return limit;
  }

  private async react() {
    const s = this.state!;
    const room = s.room;
    if (room.phase === 'auction' && room.current && !this.pending) {
      const check = validateBid(room, s.you);
      if (!check.ok) {
        // No state arrives when bidding opens, so look again then.
        const wait = room.current.startsAt - Date.now();
        if (wait > 0) setTimeout(() => this.react(), wait + 20);
        return;
      }
      const player = room.players.find((p) => p.id === room.current!.playerId)!;
      if (nextBidAmount(room.current.bid, player.basePrice) > this.limitFor(room, player)) return;
      this.pending = true;
      await sleep(400 + Math.random() * 1600);
      this.pending = false;
      const now = this.state!.room;
      if (now.current?.playerId !== player.id || now.current.leader === s.you) return;
      const res = await this.emit('bid');
      if (res.ok && AUTO) this.log(`  ${this.name} bids ${formatCr(res.amount)} for ${player.name}`);
    }
    if (room.phase === 'xi' && !this.submitted) {
      this.submitted = true;
      await sleep(500 + Math.random() * 1500);
      const xi = bestXI(this.me(room), room);
      await this.emit('xi:submit', { playerIds: xi });
      this.log(`${this.name} submitted an XI of ${xi.length}`);
    }
  }
}

/** Greedy XI: fill role minimums with the best players, then the best of the rest, respecting the overseas cap. */
function bestXI(team: Team, room: Room): string[] {
  const squad = team.squad.map((id) => room.players.find((p) => p.id === id)!).sort((a, b) => b.points - a.points);
  const xi: Player[] = [];
  const overseas = () => xi.filter((p) => p.overseas).length;
  const canAdd = (p: Player) => !xi.includes(p) && (!p.overseas || overseas() < room.rules.maxOverseasInXI);
  for (const role of ROLES) {
    for (const p of squad.filter((x) => x.role === role)) {
      if (xi.filter((x) => x.role === role).length >= room.rules.roleMin[role]) break;
      if (canAdd(p)) xi.push(p);
    }
  }
  for (const p of squad) if (xi.length < room.rules.xiSize && canAdd(p)) xi.push(p);
  return xi.map((p) => p.id);
}

async function joinBots(code: string, max: number) {
  const log = (m: string) => console.log(m);
  const probe = new Bot('probe', log);
  await probe.connected();
  const bots: Bot[] = [];
  for (let i = 0; i < max; i++) {
    const bot = new Bot(BOT_NAMES[i % BOT_NAMES.length], log);
    await bot.connected();
    const res = await bot.emit('room:join', { code, name: bot.name });
    if (!res.ok) {
      bot.socket.disconnect();
      if (!bots.length) throw new Error(res.error);
      break;
    }
    await sleep(150);
    const room = bot.state!.room;
    const free = room.franchises.find((f) => !room.teams.some((t) => t.franchise === f));
    await bot.emit('team:franchise', { franchise: free });
    log(`${bot.name} joined as ${free}`);
    bots.push(bot);
  }
  probe.socket.disconnect();
  return bots;
}

async function main() {
  if (AUTO) {
    const teams = Number(opt('teams') ?? 4);
    const log = (m: string) => console.log(m);
    const host = new Bot('Bot Host', log);
    await host.connected();
    const { code } = await host.emit('room:create', { name: host.name });
    await host.emit('host:franchises', { franchises: FRANCHISES.slice(0, teams).map((f) => f.code) });
    await host.emit('team:franchise', { franchise: FRANCHISES[0].code });
    await host.emit('host:rules', { timerSec: Number(opt('timer') ?? 3) });
    const bots = [host, ...(await joinBots(code, teams - 1))];
    console.log(`Room ${code}: ${teams} bot teams, starting.`);
    const start = await host.emit('host:start');
    if (!start.ok) throw new Error(start.error);

    let lastSale = '';
    while (host.state!.room.phase === 'auction') {
      const r = host.state!.room.lastResult;
      const key = r ? `${r.playerId}-${host.state!.room.history.length}` : '';
      if (r && key !== lastSale) {
        lastSale = key;
        const p = host.state!.room.players.find((x) => x.id === r.playerId)!;
        const t = host.state!.room.teams.find((x) => x.id === r.teamId);
        console.log(t ? `SOLD ${p.name} to ${t.franchise} for ${formatCr(r.price!)}` : `UNSOLD ${p.name}`);
      }
      await sleep(100);
    }
    while (host.state!.room.teams.some((t) => !t.xi)) await sleep(200);
    await host.emit('host:reveal');
    await sleep(300);
    const room = host.state!.room;
    console.log('\nResults');
    room.results!.forEach((res, i) => {
      const t = room.teams.find((x) => x.id === res.teamId)!;
      const line = res.valid ? `${i + 1}. ${t.franchise} ${res.points} pts` : `-  ${t.franchise} invalid: ${res.problems.join('; ')}`;
      console.log(`${line}  (squad ${t.squad.length}, ${formatCr(res.purseLeft)} left)`);
    });
    bots.forEach((b) => b.socket.disconnect());
    return;
  }

  const code = opt('code');
  if (!code) {
    console.error('Pass --code <ROOM CODE> to join your room, or --auto for a bots-only game.');
    process.exit(1);
  }
  const bots = await joinBots(code.toUpperCase(), Number(opt('bots') ?? 9));
  console.log(`${bots.length} bots are in room ${code.toUpperCase()}. Start the auction from your browser. Ctrl+C to stop.`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
