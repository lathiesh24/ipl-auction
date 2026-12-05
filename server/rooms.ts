import { randomBytes, randomUUID } from 'node:crypto';
import { parsePlayersCsv } from '../shared/csv.ts';
import { FRANCHISES, franchiseByCode } from '../shared/franchises.ts';
import { DEFAULT_RULES, auctionOrder, computeResults, modeOf, selectPool, shuffle, startProblem, validateBid, type BidCheck } from '../shared/rules.ts';
import type { Catalogue } from '../shared/catalogue.ts';
import { buildGameSheet } from '../shared/valuation.ts';
import type { Room, RoomPreview, Rules, SheetMode, Team } from '../shared/types.ts';
import { BID_FEED_SIZE, RESULT_PAUSE_MS, ROLES } from '../shared/types.ts';

/** Server-side room: the public room plus the secret player tokens (token -> teamId). */
export interface StoredRoom {
  room: Room;
  tokens: Record<string, string>;
}

export interface Feedback {
  at: string;
  text: string;
  /** Screen the player was on, e.g. "auction". */
  screen: string;
}

export interface RoomStore {
  save(stored: StoredRoom): Promise<void>;
  loadAll(): Promise<StoredRoom[]>;
  addFeedback(feedback: Feedback): Promise<void>;
}

export class GameError extends Error {}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

function newTeam(ownerName: string, purse: number): Team {
  return { id: randomUUID(), ownerName, franchise: null, purseLeft: purse, squad: [], xi: null, connected: false };
}

function cleanName(name: unknown): string {
  const n = String(name ?? '').trim().slice(0, 24);
  if (!n) throw new GameError('Enter your name');
  return n;
}

/** Fills in and clamps a rules update; throws when the rules cannot work together. */
export function checkedRules(input: Partial<Rules> | undefined, base: Rules): Rules {
  const whole = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const r = base;
  const i = input ?? {};
  const next: Rules = {
    purse: whole(i.purse ?? r.purse, 100, 1000000, r.purse),
    maxSquad: whole(i.maxSquad ?? r.maxSquad, 1, 50, r.maxSquad),
    xiSize: whole(i.xiSize ?? r.xiSize, 1, 50, r.xiSize),
    maxOverseasInXI: whole(i.maxOverseasInXI ?? r.maxOverseasInXI, 0, 50, r.maxOverseasInXI),
    poolPerTeam: whole(i.poolPerTeam ?? r.poolPerTeam, 0, 100, r.poolPerTeam),
    timerSec: Math.min(120, Math.max(0.2, Number(i.timerSec ?? r.timerSec) || r.timerSec)),
    setBreakSec: whole(i.setBreakSec ?? r.setBreakSec, 0, 300, r.setBreakSec),
    roleMin: Object.fromEntries(
      ROLES.map((role) => [role, whole(i.roleMin?.[role] ?? r.roleMin[role], 0, 50, r.roleMin[role])]),
    ) as Rules['roleMin'],
  };
  const roleSum = ROLES.reduce((n, role) => n + next.roleMin[role], 0);
  if (roleSum > next.xiSize) throw new GameError(`Role minimums add up to ${roleSum}, more than the ${next.xiSize} in the XI`);
  if (next.xiSize > next.maxSquad) throw new GameError(`The XI (${next.xiSize}) is bigger than the squad limit (${next.maxSquad})`);
  if (next.poolPerTeam > 0 && next.poolPerTeam < next.xiSize) {
    throw new GameError(`The auction has ${next.poolPerTeam} players per team, fewer than the XI (${next.xiSize})`);
  }
  return next;
}

export class RoomManager {
  private rooms = new Map<string, StoredRoom>();
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private onChange: (stored: StoredRoom) => void,
    private catalogue: Catalogue | null = null,
    private now: () => number = Date.now,
    /** Pause after each sale so everyone sees the result before the next player opens. */
    private resultPauseMs = RESULT_PAUSE_MS,
  ) {}

  /** Load rooms after a restart. A running lot restarts with a fresh timer. */
  restore(stored: StoredRoom[]): void {
    for (const s of stored) {
      this.rooms.set(s.room.code, s);
      for (const t of s.room.teams) t.connected = false;
      const lot = s.room.current;
      if (s.room.phase === 'auction' && lot && lot.endsAt !== null) {
        lot.startsAt = this.now();
        lot.endsAt = this.now() + s.room.rules.timerSec * 1000;
        this.schedule(s.room);
      }
    }
  }

  get(code: string): StoredRoom | undefined {
    return this.rooms.get(String(code ?? '').trim().toUpperCase());
  }

  create(name: unknown, rules?: Partial<Rules>): { code: string; token: string; teamId: string } {
    const roomRules = checkedRules(rules, structuredClone(DEFAULT_RULES));
    let code = makeCode();
    while (this.rooms.has(code)) code = makeCode();
    const host = newTeam(cleanName(name), roomRules.purse);
    const token = randomUUID();
    const room: Room = {
      code,
      hostTeamId: host.id,
      phase: 'lobby',
      franchises: [],
      sheet: this.catalogue ? { kind: 'mode', mode: { kind: 'current' } } : { kind: 'csv' },
      rules: roomRules,
      teams: [host],
      players: [],
      queue: [],
      round: 1,
      current: null,
      history: [],
      lastResult: null,
      results: null,
    };
    const stored = { room, tokens: { [token]: host.id } };
    this.rooms.set(code, stored);
    this.onChange(stored);
    return { code, token, teamId: host.id };
  }

  /** What an invite link shows before joining. */
  preview(code: unknown): RoomPreview {
    const stored = this.get(String(code));
    if (!stored) throw new GameError('Room not found');
    const { room } = stored;
    return {
      hostName: room.teams.find((t) => t.id === room.hostTeamId)?.ownerName ?? 'A friend',
      mode: modeOf(room.rules)?.name ?? 'Custom rules',
      seats: room.franchises.length,
      taken: room.teams.length,
      phase: room.phase,
    };
  }

  join(code: unknown, name: unknown): { code: string; token: string; teamId: string } {
    const stored = this.get(String(code));
    if (!stored) throw new GameError('Room not found');
    const { room } = stored;
    if (room.phase !== 'lobby') throw new GameError('Auction has already started');
    if (!room.franchises.length) throw new GameError('The host is still choosing the teams. Try again in a moment.');
    if (room.teams.length >= room.franchises.length) throw new GameError(`Room is full (${room.franchises.length} teams)`);
    const ownerName = cleanName(name);
    if (room.teams.some((t) => t.ownerName.toLowerCase() === ownerName.toLowerCase())) {
      throw new GameError('That name is taken in this room');
    }
    const team = newTeam(ownerName, room.rules.purse);
    const token = randomUUID();
    room.teams.push(team);
    stored.tokens[token] = team.id;
    this.onChange(stored);
    return { code: room.code, token, teamId: team.id };
  }

  resume(code: unknown, token: unknown): string | null {
    return this.get(String(code))?.tokens[String(token)] ?? null;
  }

  setConnected(code: string, teamId: string, connected: boolean): void {
    const stored = this.get(code);
    const team = stored?.room.teams.find((t) => t.id === teamId);
    if (!stored || !team || team.connected === connected) return;
    team.connected = connected;
    this.onChange(stored);
  }

  setFranchise(code: string, teamId: string, franchise: unknown): void {
    const { stored, room } = this.lobby(code);
    const fr = franchiseByCode(String(franchise));
    if (!fr || !room.franchises.includes(fr.code)) throw new GameError('That franchise is not in this game');
    if (room.teams.some((t) => t.franchise === fr.code && t.id !== teamId)) {
      throw new GameError(`${fr.code} is already taken`);
    }
    this.team(room, teamId).franchise = fr.code;
    this.onChange(stored);
  }

  /** Host chooses which franchises play; this also sets how many teams can join. */
  setFranchises(code: string, teamId: string, codes: unknown): void {
    const { stored, room } = this.lobby(code);
    this.requireHost(room, teamId);
    const wanted = new Set(Array.isArray(codes) ? codes.map(String) : []);
    const list = FRANCHISES.map((f) => f.code).filter((c) => wanted.has(c));
    for (const t of room.teams) {
      if (t.franchise && !list.includes(t.franchise)) {
        throw new GameError(`${t.franchise} is already claimed by ${t.ownerName}`);
      }
    }
    if (list.length && list.length < room.teams.length) {
      throw new GameError(`${room.teams.length} people are already in the room. Pick at least ${room.teams.length} teams.`);
    }
    room.franchises = list;
    this.regenerateSheet(room);
    this.onChange(stored);
  }

  /** Host picks a built-in sheet; a fresh random pool with new form is drawn each time. */
  setMode(code: string, teamId: string, mode: SheetMode): void {
    const { stored, room } = this.lobby(code);
    this.requireHost(room, teamId);
    if (!this.catalogue) throw new GameError('Built-in sheets are not available on this server');
    if (mode?.kind === 'season') {
      if (!this.catalogue.seasons.includes(Number(mode.season))) throw new GameError('No data for that season');
      room.sheet = { kind: 'mode', mode: { kind: 'season', season: Number(mode.season) } };
    } else {
      room.sheet = { kind: 'mode', mode: { kind: 'current' } };
    }
    this.regenerateSheet(room);
    this.onChange(stored);
  }

  private regenerateSheet(room: Room): void {
    if (room.sheet.kind !== 'mode' || !this.catalogue) return;
    room.players =
      room.franchises.length >= 2
        ? buildGameSheet(this.catalogue, room.sheet.mode, room.franchises.length, room.rules.poolPerTeam, room.rules.roleMin)
        : [];
  }

  setRules(code: string, teamId: string, input: Partial<Rules>): void {
    const { stored, room } = this.lobby(code);
    this.requireHost(room, teamId);
    const next = checkedRules(input, room.rules);
    room.rules = next;
    for (const t of room.teams) t.purseLeft = next.purse;
    this.regenerateSheet(room);
    this.onChange(stored);
  }

  loadPlayers(code: string, teamId: string, csv: unknown): string[] {
    const { stored, room } = this.lobby(code);
    this.requireHost(room, teamId);
    const { players, errors } = parsePlayersCsv(String(csv ?? ''));
    if (errors.length) return errors;
    room.players = players;
    room.sheet = { kind: 'csv' };
    this.onChange(stored);
    return [];
  }

  start(code: string, teamId: string): void {
    const { stored, room } = this.lobby(code);
    this.requireHost(room, teamId);
    const problem = startProblem(room);
    if (problem) throw new GameError(problem);
    for (const t of room.teams) t.purseLeft = room.rules.purse;
    room.players = selectPool(room.players, room.teams.length, room.rules.poolPerTeam);
    room.queue = auctionOrder(room.players);
    room.phase = 'auction';
    this.nextLot(room);
    this.onChange(stored);
  }

  bid(code: string, teamId: string): BidCheck {
    const stored = this.mustGet(code);
    const { room } = stored;
    const check = validateBid(room, teamId, this.now());
    if (!check.ok) return check;
    const lot = room.current!;
    lot.bid = check.amount;
    lot.leader = teamId;
    lot.bids = [{ teamId, amount: check.amount }, ...(lot.bids ?? [])].slice(0, BID_FEED_SIZE);
    lot.endsAt = this.now() + room.rules.timerSec * 1000;
    this.schedule(room);
    this.onChange(stored);
    return check;
  }

  pause(code: string, teamId: string): void {
    const { stored, room, lot } = this.running(code, teamId);
    if (lot.endsAt === null) return;
    lot.pausedRemainingMs = Math.max(0, lot.endsAt - this.now());
    lot.endsAt = null;
    this.clearTimer(room.code);
    this.onChange(stored);
  }

  resumeAuction(code: string, teamId: string): void {
    const { stored, room, lot } = this.running(code, teamId);
    if (lot.endsAt !== null) return;
    lot.endsAt = this.now() + (lot.pausedRemainingMs ?? room.rules.timerSec * 1000);
    lot.pausedRemainingMs = null;
    this.schedule(room);
    this.onChange(stored);
  }

  skip(code: string, teamId: string): void {
    const { stored, room, lot } = this.running(code, teamId);
    this.markUnsold(room, lot.playerId);
    this.nextLot(room, this.resultPauseMs);
    this.onChange(stored);
  }

  submitXI(code: string, teamId: string, ids: unknown): void {
    const stored = this.mustGet(code);
    const { room } = stored;
    if (room.phase !== 'xi') throw new GameError('XI selection is not open');
    if (!Array.isArray(ids)) throw new GameError('Invalid XI');
    this.team(room, teamId).xi = ids.map(String);
    this.onChange(stored);
  }

  reveal(code: string, teamId: string): void {
    const stored = this.mustGet(code);
    const { room } = stored;
    this.requireHost(room, teamId);
    if (room.phase !== 'xi') throw new GameError('XI selection is not open');
    room.results = computeResults(room);
    room.phase = 'results';
    this.onChange(stored);
  }

  /** Settles the current lot when its timer runs out. */
  expire(code: string): void {
    const stored = this.get(code);
    if (!stored) return;
    const { room } = stored;
    const lot = room.current;
    if (room.phase !== 'auction' || !lot || lot.endsAt === null) return;
    if (lot.leader && lot.bid !== null) {
      const team = this.team(room, lot.leader);
      const player = room.players.find((p) => p.id === lot.playerId)!;
      team.purseLeft -= lot.bid;
      team.squad.push(player.id);
      player.status = 'sold';
      player.soldTo = team.id;
      player.soldFor = lot.bid;
      room.history.push({ playerId: player.id, teamId: team.id, price: lot.bid });
      room.lastResult = { playerId: player.id, teamId: team.id, price: lot.bid };
    } else {
      this.markUnsold(room, lot.playerId);
    }
    this.nextLot(room, this.resultPauseMs);
    this.onChange(stored);
  }

  shutdown(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  private markUnsold(room: Room, playerId: string): void {
    const player = room.players.find((p) => p.id === playerId)!;
    player.status = 'unsold';
    room.lastResult = { playerId, teamId: null, price: null };
  }

  private nextLot(room: Room, pauseMs = 0): void {
    this.clearTimer(room.code);
    const previous = room.current ? room.players.find((p) => p.id === room.current!.playerId) : undefined;
    const previousRound = room.round;
    room.current = null;
    const everyoneFull = room.teams.every((t) => t.squad.length >= room.rules.maxSquad);
    if (!everyoneFull && !room.queue.length && room.round === 1) {
      const unsold = room.players.filter((p) => p.status === 'unsold');
      if (unsold.length) {
        room.round = 2;
        for (const p of unsold) p.status = 'pending';
        room.queue = shuffle(unsold).map((p) => p.id);
      }
    }
    const playerId = room.queue.shift();
    if (everyoneFull || !playerId) {
      room.queue = [];
      room.phase = 'xi';
      return;
    }
    const next = room.players.find((p) => p.id === playerId)!;
    const newSet = Boolean(previous) && (room.round !== previousRound || (room.round === 1 && next.set !== previous!.set));
    const startsAt = this.now() + Math.max(pauseMs, newSet ? room.rules.setBreakSec * 1000 : 0);
    room.current = {
      playerId,
      newSet,
      startsAt,
      bid: null,
      leader: null,
      endsAt: startsAt + room.rules.timerSec * 1000,
      pausedRemainingMs: null,
      bids: [],
    };
    this.schedule(room);
  }

  private schedule(room: Room): void {
    this.clearTimer(room.code);
    const endsAt = room.current?.endsAt;
    if (endsAt == null) return;
    const code = room.code;
    this.timers.set(code, setTimeout(() => this.expire(code), Math.max(0, endsAt - this.now())));
  }

  private clearTimer(code: string): void {
    const t = this.timers.get(code);
    if (t) clearTimeout(t);
    this.timers.delete(code);
  }

  private mustGet(code: string): StoredRoom {
    const stored = this.get(code);
    if (!stored) throw new GameError('Room not found');
    return stored;
  }

  private lobby(code: string) {
    const stored = this.mustGet(code);
    if (stored.room.phase !== 'lobby') throw new GameError('Only possible in the lobby');
    return { stored, room: stored.room };
  }

  private running(code: string, teamId: string) {
    const stored = this.mustGet(code);
    const { room } = stored;
    this.requireHost(room, teamId);
    if (room.phase !== 'auction' || !room.current) throw new GameError('Auction is not running');
    return { stored, room, lot: room.current };
  }

  private requireHost(room: Room, teamId: string): void {
    if (room.hostTeamId !== teamId) throw new GameError('Only the host can do that');
  }

  private team(room: Room, teamId: string): Team {
    const team = room.teams.find((t) => t.id === teamId);
    if (!team) throw new GameError('Unknown team');
    return team;
  }
}
