import type { Player, Room, Rules, Team, TeamResult } from './types.ts';
import { ROLES } from './types.ts';

export const DEFAULT_RULES: Rules = {
  purse: 10000,
  maxSquad: 15,
  xiSize: 11,
  maxOverseasInXI: 4,
  roleMin: { WK: 1, BAT: 3, AR: 1, BOWL: 3 },
  timerSec: 15,
  setBreakSec: 10,
  poolPerTeam: 15,
};

/** Ready-made rule sets the host can start from. */
export const GAME_MODES: { id: string; name: string; blurb: string; rules: Rules }[] = [
  { id: 'standard', name: 'Standard', blurb: 'Full XI, the whole auction', rules: DEFAULT_RULES },
  {
    id: 'rapid7',
    name: '7-a-side',
    blurb: 'Smaller squads, quicker bidding',
    rules: {
      purse: 6000,
      maxSquad: 9,
      xiSize: 7,
      maxOverseasInXI: 3,
      roleMin: { WK: 1, BAT: 2, AR: 1, BOWL: 2 },
      timerSec: 10,
      setBreakSec: 5,
      poolPerTeam: 10,
    },
  },
  {
    id: 'rapid5',
    name: '5-a-side',
    blurb: 'The fastest game',
    rules: {
      purse: 5000,
      maxSquad: 7,
      xiSize: 5,
      maxOverseasInXI: 2,
      roleMin: { WK: 1, BAT: 1, AR: 1, BOWL: 1 },
      timerSec: 8,
      setBreakSec: 5,
      poolPerTeam: 8,
    },
  },
];

/**
 * Picks the auction pool: teams × perTeam players, keeping the sheet's role mix
 * and taking each role's players from the top of the sheet. Sheet order is kept.
 */
export function selectPool(players: Player[], teams: number, perTeam: number): Player[] {
  const target = teams * perTeam;
  if (perTeam <= 0 || players.length <= target) return players;
  const byRole = ROLES.map((role) => players.filter((p) => p.role === role));
  const exact = byRole.map((list) => (target * list.length) / players.length);
  const quota = exact.map(Math.floor);
  let left = target - quota.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    quota[i]++;
    left--;
  }
  const keep = new Set(byRole.flatMap((list, i) => list.slice(0, quota[i]).map((p) => p.id)));
  return players.filter((p) => keep.has(p.id));
}

/**
 * Auction order: sets run in the order they first appear in the sheet;
 * players inside each set are shuffled so nobody knows who comes next.
 */
export function auctionOrder(players: Player[], random: () => number = Math.random): string[] {
  const sets = new Map<string, Player[]>();
  for (const p of players) sets.set(p.set, [...(sets.get(p.set) ?? []), p]);
  return [...sets.values()].flatMap((group) => shuffle(group, random).map((p) => p.id));
}

export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function increment(current: number): number {
  if (current < 200) return 20;
  if (current < 500) return 25;
  return 50;
}

export function nextBidAmount(current: number | null, basePrice: number): number {
  return current === null ? basePrice : current + increment(current);
}

export function formatCr(lakhs: number): string {
  if (lakhs < 100) return `₹${lakhs} L`;
  return `₹${(lakhs / 100).toFixed(2).replace(/\.?0+$/, '')} Cr`;
}

export type BidCheck = { ok: true; amount: number } | { ok: false; reason: string };

/** Only purse, squad cap and leadership are enforced live; everything else is judged at the reveal. */
export function validateBid(room: Room, teamId: string, now: number = Date.now()): BidCheck {
  if (room.phase !== 'auction' || !room.current) return { ok: false, reason: 'No player is up for auction' };
  if (room.current.endsAt === null) return { ok: false, reason: 'Auction is paused' };
  if (now < room.current.startsAt) return { ok: false, reason: 'Bidding has not opened yet' };
  const team = room.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, reason: 'Unknown team' };
  if (room.current.leader === teamId) return { ok: false, reason: 'You are already the highest bidder' };
  if (team.squad.length >= room.rules.maxSquad) return { ok: false, reason: `Squad full (${room.rules.maxSquad})` };
  const player = room.players.find((p) => p.id === room.current!.playerId)!;
  const amount = nextBidAmount(room.current.bid, player.basePrice);
  if (amount > team.purseLeft) return { ok: false, reason: 'Not enough purse left' };
  return { ok: true, amount };
}

export function validateXI(team: Team, players: Player[], rules: Rules): string[] {
  if (!team.xi) return ['XI not submitted'];
  const problems: string[] = [];
  const xi = team.xi;
  if (new Set(xi).size !== xi.length) problems.push('Same player picked twice');
  if (xi.length !== rules.xiSize) problems.push(`XI has ${xi.length} players, needs ${rules.xiSize}`);
  const notOwned = xi.filter((id) => !team.squad.includes(id));
  if (notOwned.length) problems.push('XI contains players not in the squad');
  const chosen = players.filter((p) => xi.includes(p.id));
  const overseas = chosen.filter((p) => p.overseas).length;
  if (overseas > rules.maxOverseasInXI) problems.push(`${overseas} overseas players (max ${rules.maxOverseasInXI})`);
  for (const role of ROLES) {
    const have = chosen.filter((p) => p.role === role).length;
    if (have < rules.roleMin[role]) problems.push(`${have} ${role} (min ${rules.roleMin[role]})`);
  }
  return problems;
}

export function computeResults(room: Room): TeamResult[] {
  const results = room.teams.map((team) => {
    const problems = validateXI(team, room.players, room.rules);
    const points = (team.xi ?? [])
      .filter((id) => team.squad.includes(id))
      .reduce((sum, id) => sum + (room.players.find((p) => p.id === id)?.points ?? 0), 0);
    return { teamId: team.id, points, purseLeft: team.purseLeft, valid: problems.length === 0, problems };
  });
  return results.sort(
    (a, b) => Number(b.valid) - Number(a.valid) || b.points - a.points || b.purseLeft - a.purseLeft,
  );
}

/** Why the host can't start the auction yet, or null when it can. */
export function startProblem(room: Room): string | null {
  if (room.franchises.length < 2) return 'Pick at least 2 teams for this game';
  if (room.teams.length < room.franchises.length) {
    return `Waiting for players: ${room.teams.length} of ${room.franchises.length} teams have joined`;
  }
  if (room.teams.some((t) => !t.franchise)) return 'Every player must pick a franchise';
  if (!room.players.length) return 'Choose a player sheet first';
  return null;
}

/** True when two rule sets are the same, whatever order their fields are in. */
export function sameRules(a: Rules, b: Rules): boolean {
  return (
    a.purse === b.purse &&
    a.maxSquad === b.maxSquad &&
    a.xiSize === b.xiSize &&
    a.maxOverseasInXI === b.maxOverseasInXI &&
    a.timerSec === b.timerSec &&
    a.setBreakSec === b.setBreakSec &&
    a.poolPerTeam === b.poolPerTeam &&
    ROLES.every((role) => a.roleMin[role] === b.roleMin[role])
  );
}

/** The ready-made mode these rules match exactly, if any. */
export function modeOf(rules: Rules): (typeof GAME_MODES)[number] | undefined {
  return GAME_MODES.find((m) => sameRules(m.rules, rules));
}
