import type { Catalogue, CatalogueEntry, SeasonLine } from './catalogue.ts';
import { shuffle } from './rules.ts';
import type { Player, Role, SheetMode } from './types.ts';
import { ROLES } from './types.ts';

export type { SheetMode };

export const BASE_MIN = 40;
export const BASE_MAX = 82;
export const POINTS_CAP = 99;
const PLAYING_BONUS = 4;

const SET_SIZE = 8;
/** Keepers (floor) and keepers/all-rounders (cap) per team in a standard pool of 15 per team; smaller pools scale down. */
const KEEPERS_PER_TEAM = 3;
const CAP_PER_TEAM = 3;
const STANDARD_PER_TEAM = 15;
const CAPPED_ROLES: Role[] = ['WK', 'AR'];

export function modeLabel(mode: SheetMode, catalogue: Pick<Catalogue, 'seasons'>): string {
  if (mode.kind === 'season') return `IPL ${mode.season}`;
  const last = catalogue.seasons.at(-1)!;
  return `Current (IPL ${last - 1}–${last})`;
}

interface Valued {
  entry: CatalogueEntry;
  base: number;
}

const total = (l: SeasonLine) => l.bat + l.bowl + l.field + PLAYING_BONUS * l.m;

/** Percentile rank in [0, 1] within each group; ties share the lower rank. */
function percentiles(values: number[], groups: string[]): number[] {
  return values.map((v, i) => {
    const peers = values.filter((_, j) => groups[j] === groups[i]);
    const below = peers.filter((x) => x < v).length;
    return below / Math.max(1, peers.length - 1);
  });
}

/**
 * Each player's base value (BASE_MIN..BASE_MAX) for a mode:
 * 40% recent form, 35% IPL career up to that point, 25% international matches.
 */
export function valuePlayers(catalogue: Catalogue, mode: SheetMode): Valued[] {
  const last = mode.kind === 'season' ? mode.season : catalogue.seasons.at(-1)!;
  const weights: [number, number][] = mode.kind === 'season' ? [[last, 1]] : [[last, 0.6], [last - 1, 0.4]];
  const minMatches = mode.kind === 'season' ? 4 : 5;

  const eligible: { entry: CatalogueEntry; form: number; career: number }[] = [];
  for (const entry of catalogue.players) {
    let played = 0;
    let weighted = 0;
    let weightSum = 0;
    for (const [season, w] of weights) {
      const line = entry.seasons[season];
      if (!line?.m) continue;
      played += line.m;
      weighted += w * (total(line) / line.m);
      weightSum += w;
    }
    if (played < minMatches) continue;
    const career = Object.entries(entry.seasons)
      .filter(([s]) => Number(s) <= last)
      .reduce((sum, [, l]) => sum + total(l), 0);
    eligible.push({ entry, form: weighted / weightSum, career });
  }

  // Form and career are ranked within each role: batters naturally score more fantasy points than bowlers.
  const roles = eligible.map((e) => e.entry.role as string);
  const everyone = eligible.map(() => 'all');
  const form = percentiles(eligible.map((e) => e.form), roles);
  const career = percentiles(eligible.map((e) => e.career), roles);
  const intl = percentiles(eligible.map((e) => e.entry.intlMatches), everyone);
  return eligible.map((e, i) => {
    const score = 0.4 * form[i] + 0.35 * career[i] + 0.25 * intl[i];
    return { entry: e.entry, base: BASE_MIN + score * (BASE_MAX - BASE_MIN) };
  });
}

/** Weighted sample without replacement (Efraimidis–Spirakis), favouring higher-valued players. */
function weightedSample(items: Valued[], count: number, random: () => number): Valued[] {
  return items
    .map((v) => ({ v, key: Math.pow(random(), 1 / Math.pow(v.base, 2)) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, count)
    .map((x) => x.v);
}

/** Knobs that shape how a game's points are spread; tuned with scripts/balance-sim.ts. */
export interface PointsOptions {
  /** >1 makes stars stand further above the rest; <1 flattens the top. */
  spread: number;
  /** Points of the weakest eligible player before form; the best stays at the top of the range. */
  floor: number;
  /** Largest form swing, e.g. 0.2 = cold −20% .. hot +20%. */
  formSwing: number;
  /** Cheap players (below-median value) who get a big boost this game. */
  breakouts: number;
  breakoutBoost: [number, number];
}

export const DEFAULT_POINTS: PointsOptions = { spread: 1, floor: BASE_MIN, formSwing: 0.2, breakouts: 0, breakoutBoost: [1.25, 1.4] };

/** This game's form: a quarter of players cold, half normal, a quarter hot. */
function formMultiplier(random: () => number, swing: number): number {
  const r = random();
  const mid = 0.4 * swing;
  const band = r < 0.25 ? [1 - swing, 1 - mid] : r < 0.75 ? [1 - mid, 1 + mid] : [1 + mid, 1 + swing];
  return band[0] + random() * (band[1] - band[0]);
}

/**
 * Mixed sets: players are dealt from points bands so every set holds one player per band (a star, a good one,
 * ... a cheap one). Then players of the same band are swapped between sets until every set has each role,
 * where the pool has enough of that role. Which set comes first, and the order inside a set, are random.
 */
export function mixedSets<T>(ranked: T[], setCount: number, roleOf: (t: T) => Role, random: () => number): T[][] {
  const sets: T[][] = Array.from({ length: setCount }, () => []);
  const band = new Map<T, number>();
  for (let b = 0; b * setCount < ranked.length; b++) {
    shuffle(ranked.slice(b * setCount, (b + 1) * setCount), random).forEach((t, i) => {
      sets[i].push(t);
      band.set(t, b);
    });
  }
  const count = (set: T[], role: Role) => set.filter((t) => roleOf(t) === role).length;
  for (const role of ROLES) {
    for (const needy of sets) {
      if (count(needy, role) > 0) continue;
      swap: for (const donor of sets) {
        if (count(donor, role) < 2) continue;
        for (const y of donor.filter((t) => roleOf(t) === role)) {
          // Give away only a player whose role the needy set has twice, so it stays covered there.
          const x = needy.find((t) => band.get(t) === band.get(y) && count(needy, roleOf(t)) > 1);
          if (!x) continue;
          needy[needy.indexOf(x)] = y;
          donor[donor.indexOf(y)] = x;
          break swap;
        }
      }
    }
  }
  return sets;
}

function basePriceFor(rank: number, size: number): number {
  const q = rank / Math.max(1, size);
  return q < 0.1 ? 200 : q < 0.3 ? 150 : q < 0.55 ? 100 : q < 0.8 ? 75 : 50;
}

/** The player's most recent IPL season in the sheet's window, plus "Uncapped" for players with no internationals. */
function playerNote(entry: CatalogueEntry, mode: SheetMode): string {
  const seasons = Object.keys(entry.seasons)
    .map(Number)
    .filter((y) => mode.kind !== 'season' || y === mode.season)
    .sort((a, b) => b - a);
  const year = seasons[0];
  const parts: string[] = [];
  if (year !== undefined) {
    const line = entry.seasons[String(year)];
    const stats = [`${line.m} ${line.m === 1 ? 'match' : 'matches'}`];
    if (entry.role !== 'BOWL' || line.runs >= 100) stats.push(`${line.runs} runs`);
    if (entry.role === 'BOWL' || entry.role === 'AR' || line.wkts >= 5) stats.push(`${line.wkts} ${line.wkts === 1 ? 'wicket' : 'wickets'}`);
    parts.push(`IPL ${year}: ${stats.join(', ')}`);
  }
  if (entry.intlMatches === 0) parts.push('Uncapped');
  return parts.join(' · ');
}

/**
 * Builds one game's sheet: teams × perTeam players (marquee stars always in, the rest drawn at random
 * keeping the role mix), points rolled with this game's form and capped below 100, grouped into sets.
 */
export function buildGameSheet(
  catalogue: Catalogue,
  mode: SheetMode,
  teams: number,
  perTeam: number,
  roleMin: Record<Role, number>,
  options: PointsOptions = DEFAULT_POINTS,
  random: () => number = Math.random,
): Player[] {
  const valued = valuePlayers(catalogue, mode).sort((a, b) => b.base - a.base);
  const target = perTeam > 0 ? Math.min(valued.length, teams * perTeam) : valued.length;
  const marqueeCount = Math.max(1, Math.round(target * 0.12));
  const marquee = valued.slice(0, marqueeCount);
  const rest = valued.slice(marqueeCount);

  const picked: Valued[] = [...marquee];
  const remaining = target - marquee.length;
  const byRole = ROLES.map((role) => rest.filter((v) => v.entry.role === role));
  const quota = byRole.map((list) => Math.floor((remaining * list.length) / Math.max(1, rest.length)));
  let left = remaining - quota.reduce((a, b) => a + b, 0);
  for (const i of shuffle([0, 1, 2, 3], random)) {
    if (left <= 0) break;
    if (quota[i] < byRole[i].length) {
      quota[i]++;
      left--;
    }
  }
  // Guarantee 1.5× what the XIs need of each role and 3 keepers per team (fewer for smaller pools), so one
  // unsold keeper can't decide the game, and at least one of each role for every set. Capped by how many the
  // data has. Keepers and all-rounders are also capped at 3 per team (scaled the same way); batters and
  // bowlers take the rest.
  const setCount = Math.max(1, Math.ceil(target / SET_SIZE));
  const scale = perTeam > 0 ? Math.min(1, perTeam / STANDARD_PER_TEAM) : 1;
  const keepersPerTeam = Math.max(1, Math.round(KEEPERS_PER_TEAM * scale));
  const capPerTeam = Math.max(1, Math.round(CAP_PER_TEAM * scale));
  ROLES.forEach((role, i) => {
    const inMarquee = marquee.filter((v) => v.entry.role === role).length;
    const wanted = Math.max(Math.ceil(1.5 * teams * roleMin[role]), setCount, role === 'WK' ? keepersPerTeam * teams : 0);
    const need = Math.min(byRole[i].length, wanted - inMarquee);
    while (quota[i] < need) {
      const donor = quota.indexOf(Math.max(...quota.filter((_, j) => j !== i)));
      if (donor === i || quota[donor] <= 0) break;
      quota[donor]--;
      quota[i]++;
    }
  });
  for (const role of CAPPED_ROLES) {
    const i = ROLES.indexOf(role);
    const max = capPerTeam * teams - marquee.filter((v) => v.entry.role === role).length;
    while (quota[i] > Math.max(0, max)) {
      const takers = ROLES.map((_, j) => j).filter((j) => !CAPPED_ROLES.includes(ROLES[j]) && quota[j] < byRole[j].length);
      if (!takers.length) break;
      const j = takers.reduce((a, b) => (quota[a] <= quota[b] ? a : b));
      quota[i]--;
      quota[j]++;
    }
  }
  byRole.forEach((list, i) => picked.push(...weightedSample(list, quota[i], random)));

  const spreadBase = (base: number) =>
    options.floor + (BASE_MAX - options.floor) * Math.pow((base - BASE_MIN) / (BASE_MAX - BASE_MIN), options.spread);
  const medianBase = [...picked].sort((a, b) => a.base - b.base)[Math.floor(picked.length / 2)]?.base ?? 0;
  const breakoutPool = shuffle(picked.filter((v) => !marquee.includes(v) && v.base < medianBase), random);
  const breakouts = new Set(breakoutPool.slice(0, options.breakouts));
  const [lo, hi] = options.breakoutBoost;

  const rolled = picked.map((v) => {
    let mult = formMultiplier(random, options.formSwing);
    if (breakouts.has(v)) mult = lo + random() * (hi - lo);
    return { v, points: Math.min(POINTS_CAP, Math.round(spreadBase(v.base) * mult)) };
  });
  const ranked = [...rolled].sort((a, b) => b.points - a.points);

  const sets = mixedSets(ranked, Math.max(1, Math.ceil(ranked.length / SET_SIZE)), (r) => r.v.entry.role, random);
  // Ids are shuffled too, so they reveal nothing about the order.
  const ids = shuffle(ranked.map((_, i) => `p${i + 1}`), random);

  return sets.flatMap((members, s) =>
    members.map((r) => ({
      id: ids.pop()!,
      name: r.v.entry.name,
      role: r.v.entry.role,
      overseas: r.v.entry.overseas,
      basePrice: basePriceFor(ranked.indexOf(r), ranked.length),
      points: r.points,
      set: `Set ${s + 1} of ${setCount}`,
      note: playerNote(r.v.entry, mode),
      status: 'pending' as const,
      soldTo: null,
      soldFor: null,
    })),
  );
}
