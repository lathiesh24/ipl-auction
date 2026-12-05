import type { Catalogue, CatalogueEntry, SeasonLine } from './catalogue.ts';
import { shuffle } from './rules.ts';
import type { Player, Role, SheetMode } from './types.ts';
import { ROLES } from './types.ts';

export type { SheetMode };

export const BASE_MIN = 40;
export const BASE_MAX = 82;
export const POINTS_CAP = 99;
const PLAYING_BONUS = 4;

const ROLE_SET_NAME: Record<Role, string> = { WK: 'Wicketkeepers', BAT: 'Batters', AR: 'All-rounders', BOWL: 'Bowlers' };
const SET_ROLE_ORDER: Role[] = ['BAT', 'WK', 'AR', 'BOWL'];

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

/** This game's form: cold (−20%..−8%), normal (±8%) or hot (+8%..+20%). */
function formMultiplier(random: () => number): number {
  const r = random();
  const band = r < 0.25 ? [0.8, 0.92] : r < 0.75 ? [0.92, 1.08] : [1.08, 1.2];
  return band[0] + random() * (band[1] - band[0]);
}

function basePriceFor(rank: number, size: number): number {
  const q = rank / Math.max(1, size);
  return q < 0.1 ? 200 : q < 0.3 ? 150 : q < 0.55 ? 100 : q < 0.8 ? 75 : 50;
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
  // Guarantee 1.5× what the XIs need of each role, so one unsold keeper can't decide the game.
  ROLES.forEach((role, i) => {
    const inMarquee = marquee.filter((v) => v.entry.role === role).length;
    const need = Math.min(byRole[i].length, Math.ceil(1.5 * teams * roleMin[role]) - inMarquee);
    while (quota[i] < need) {
      const donor = quota.indexOf(Math.max(...quota.filter((_, j) => j !== i)));
      if (donor === i || quota[donor] <= 0) break;
      quota[donor]--;
      quota[i]++;
    }
  });
  byRole.forEach((list, i) => picked.push(...weightedSample(list, quota[i], random)));

  const rolled = picked.map((v) => ({
    v,
    points: Math.min(POINTS_CAP, Math.round(v.base * formMultiplier(random))),
    marquee: marquee.includes(v),
  }));
  const ranked = [...rolled].sort((a, b) => b.points - a.points);

  const tierOf = new Map<Valued, number>();
  for (const role of ROLES) {
    const list = ranked.filter((r) => !r.marquee && r.v.entry.role === role);
    list.forEach((r, i) => tierOf.set(r.v, 1 + Math.floor((3 * i) / Math.max(1, list.length))));
  }
  const setName = (r: (typeof rolled)[number]) =>
    r.marquee ? 'Marquee' : `${ROLE_SET_NAME[r.v.entry.role]} ${tierOf.get(r.v)}`;
  const setOrder = (r: (typeof rolled)[number]) =>
    r.marquee ? 0 : tierOf.get(r.v)! * 10 + SET_ROLE_ORDER.indexOf(r.v.entry.role);

  return [...rolled]
    .sort((a, b) => setOrder(a) - setOrder(b) || b.points - a.points)
    .map((r, i) => ({
      id: `p${i + 1}`,
      name: r.v.entry.name,
      role: r.v.entry.role,
      overseas: r.v.entry.overseas,
      basePrice: basePriceFor(ranked.indexOf(r), ranked.length),
      points: r.points,
      set: setName(r),
      status: 'pending' as const,
      soldTo: null,
      soldFor: null,
    }));
}
