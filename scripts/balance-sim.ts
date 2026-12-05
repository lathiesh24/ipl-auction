/**
 * Tunes the points settings by playing many in-memory auctions between strategy bots.
 *
 *   npx tsx scripts/balance-sim.ts [gamesPerConfig]
 *
 * For each settings combination it reports how often each strategy wins, how close games are,
 * how much of the winner's XI came from the second half of the auction, and how many teams end invalid.
 * Bots value a player by how much he would improve their best XI. Results are only as realistic as the bots.
 */
import { readFileSync } from 'node:fs';
import type { Catalogue } from '../shared/catalogue.ts';
import { DEFAULT_RULES, auctionOrder, increment, shuffle, validateXI } from '../shared/rules.ts';
import { buildGameSheet, type PointsOptions } from '../shared/valuation.ts';
import type { Player, Team } from '../shared/types.ts';
import { ROLES } from '../shared/types.ts';

const catalogue = JSON.parse(readFileSync('data/catalogue.json', 'utf8')) as Catalogue;
const rules = DEFAULT_RULES;
const GAMES = Number(process.argv[2] ?? 300);
const TEAMS = 4;
const STRATEGIES = ['stars', 'balanced', 'value', 'needs'] as const;
type Strategy = (typeof STRATEGIES)[number];

interface Bot {
  strategy: Strategy;
  purse: number;
  squad: Player[];
  boughtAt: Map<string, number>;
  stars: number;
}

/** Greedy best XI: role minimums first with the best players, then best of the rest, max overseas respected. */
function bestXI(squad: Player[]): Player[] {
  const sorted = [...squad].sort((a, b) => b.points - a.points);
  const xi: Player[] = [];
  const os = () => xi.filter((p) => p.overseas).length;
  const ok = (p: Player) => !xi.includes(p) && (!p.overseas || os() < rules.maxOverseasInXI);
  for (const role of ROLES) {
    for (const p of sorted.filter((x) => x.role === role)) {
      if (xi.filter((x) => x.role === role).length >= rules.roleMin[role]) break;
      if (ok(p)) xi.push(p);
    }
  }
  for (const p of sorted) if (xi.length < rules.xiSize && ok(p)) xi.push(p);
  return xi;
}

const xiPoints = (squad: Player[]) => bestXI(squad).reduce((s, p) => s + p.points, 0);

/** How many XI requirements (size, role minimums) the squad still can't meet. */
function missing(squad: Player[]): number {
  const xi = bestXI(squad);
  return (
    Math.max(0, rules.xiSize - xi.length) +
    ROLES.reduce((n, role) => n + Math.max(0, rules.roleMin[role] - xi.filter((p) => p.role === role).length), 0)
  );
}

function maxBid(bot: Bot, p: Player, pool: Player[], lot: number, lots: number, rnd: () => number): number {
  if (bot.squad.length >= rules.maxSquad) return 0;
  const gain = xiPoints([...bot.squad, p]) - xiPoints(bot.squad);
  const fillsGap = missing([...bot.squad, p]) < missing(bot.squad);
  if (gain <= 0 && !fillsGap) return 0;
  const sortedPts = pool.map((x) => x.points).sort((a, b) => b - a);
  const avgTop = sortedPts.slice(0, TEAMS * rules.xiSize).reduce((a, b) => a + b, 0) / (TEAMS * rules.xiSize);
  const starLine = sortedPts[Math.floor(sortedPts.length * 0.1)];
  const need = Math.max(0, rules.xiSize - bot.squad.length);
  // Keep money back for the roles still missing; a gap filler may use part of that reserve.
  const gaps = missing(bot.squad);
  const reserve = Math.max(0, need - 1) * 50 + Math.max(0, gaps - (fillsGap ? 1 : 0)) * 100;
  const spendable = bot.purse - reserve;
  if (spendable < p.basePrice) return 0;
  const fair = spendable / Math.max(1, need);
  const r = Math.min(1.5, Math.max(gain, fillsGap ? p.points * 0.6 : 0) / avgTop) * (fillsGap ? 1.2 : 1);
  const noise = 0.9 + rnd() * 0.2;
  let max: number;
  switch (bot.strategy) {
    case 'balanced':
      max = fair * r ** 3;
      break;
    case 'stars':
      max = p.points >= starLine && bot.stars < 3 ? Math.min(2000, spendable * 0.2 * r) : fair * 0.6 * r ** 2;
      break;
    case 'value':
      max = fair * r ** 2 * (lot < lots / 2 ? 0.8 : 1.3);
      break;
    case 'needs': {
      const have = bot.squad.filter((x) => x.role === p.role).length;
      const osHave = bot.squad.filter((x) => x.overseas).length;
      const short = have < rules.roleMin[p.role] || (p.overseas && osHave < rules.maxOverseasInXI);
      max = fair * r ** 3 * (short ? 1.6 : 0.75);
      break;
    }
  }
  return Math.min(spendable, Math.round(max * noise));
}

function runLot(bots: Bot[], p: Player, pool: Player[], lot: number, lots: number, rnd: () => number): boolean {
  const offers = bots
    .map((b) => ({ b, max: maxBid(b, p, pool, lot, lots, rnd) }))
    .filter((o) => o.max >= p.basePrice)
    .sort((a, b) => b.max - a.max || rnd() - 0.5);
  if (!offers.length) return false;
  const [top, second] = offers;
  const price = second ? Math.min(top.max, second.max + increment(second.max)) : p.basePrice;
  top.b.purse -= price;
  top.b.squad.push(p);
  top.b.boughtAt.set(p.id, lot);
  if (p.set === 'Marquee') top.b.stars++;
  return true;
}

/** The game's own order (mixed sets), or ORDER=random for one fully shuffled list. */
function orderFor(pool: Player[], rnd: () => number): Player[] {
  if (process.env.ORDER === 'random') return shuffle(pool, rnd);
  return auctionOrder(pool, rnd).map((id) => pool.find((p) => p.id === id)!);
}

function playGame(options: PointsOptions, seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const pool = buildGameSheet(catalogue, { kind: 'current' }, TEAMS, 15, rules.roleMin, options, rnd);
  const order = orderFor(pool, rnd);
  const seats = [...STRATEGIES].sort(() => rnd() - 0.5);
  const bots: Bot[] = seats.map((strategy) => ({ strategy, purse: rules.purse, squad: [], boughtAt: new Map(), stars: 0 }));

  const lots = order.length;
  const unsold: Player[] = [];
  order.forEach((p, i) => runLot(bots, p, pool, i, lots, rnd) || unsold.push(p));
  unsold.forEach((p, i) => runLot(bots, p, pool, lots + i, lots, rnd));

  const results = bots.map((b) => {
    const xi = bestXI(b.squad);
    const team: Team = { id: b.strategy, ownerName: b.strategy, franchise: null, purseLeft: b.purse, squad: b.squad.map((p) => p.id), xi: xi.map((p) => p.id), connected: true };
    const valid = validateXI(team, pool, rules).length === 0;
    const pts = xi.reduce((sum, p) => sum + p.points, 0);
    const late = xi.filter((p) => (b.boughtAt.get(p.id) ?? 0) >= lots / 2).reduce((sum, p) => sum + p.points, 0);
    const problems = validateXI(team, pool, rules);
    return { strategy: b.strategy, valid, pts, purse: b.purse, lateShare: pts ? late / pts : 0, squad: b.squad.length, problems };
  });
  results.sort((a, b) => Number(b.valid) - Number(a.valid) || b.pts - a.pts || b.purse - a.purse);
  return results;
}

function evaluate(options: PointsOptions) {
  const wins: Record<Strategy, number> = { stars: 0, balanced: 0, value: 0, needs: 0 };
  const margins: number[] = [];
  let late = 0;
  let invalid = 0;
  for (let g = 0; g < GAMES; g++) {
    const r = playGame(options, 1000 + g * 7919);
    wins[r[0].strategy]++;
    if (r[0].valid && r[1].valid) margins.push((r[0].pts - r[1].pts) / r[0].pts);
    late += r[0].lateShare;
    invalid += r.filter((x) => !x.valid).length;
  }
  margins.sort((a, b) => a - b);
  const rates = STRATEGIES.map((s) => wins[s] / GAMES);
  return {
    rates,
    imbalance: Math.max(...rates.map((x) => Math.abs(x - 1 / STRATEGIES.length))),
    medianMargin: margins[Math.floor(margins.length / 2)] ?? 1,
    lateShare: late / GAMES,
    invalidRate: invalid / (GAMES * TEAMS),
  };
}

if (!process.env.DEBUG_GAME) runGrid();

function runGrid() {
const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(4);
console.log(`${GAMES} games per setting, ${TEAMS} bots (${STRATEGIES.join(' / ')})\n`);
console.log(' floor swing brk | win: stars balnc value needs | worst gap | 1st-2nd | late pts | invalid');
const rows: { o: PointsOptions; e: ReturnType<typeof evaluate> }[] = [];
for (const floor of [40]) {
  for (const formSwing of [0.2]) {
    for (const breakouts of [0, 3]) {
      const o: PointsOptions = { spread: 1, floor, formSwing, breakouts, breakoutBoost: [1.25, 1.4] };
      const e = evaluate(o);
      rows.push({ o, e });
      console.log(
        `${String(floor).padStart(6)} ${String(formSwing).padStart(5)} ${String(breakouts).padStart(3)} |      ${e.rates.map(pct).join('  ')} |    ${pct(e.imbalance)}   |  ${pct(e.medianMargin)}   |   ${pct(e.lateShare)}   |  ${pct(e.invalidRate)}`,
      );
    }
  }
}
const best = [...rows].sort((a, b) => a.e.imbalance + a.e.medianMargin - (b.e.imbalance + b.e.medianMargin))[0];
console.log('\nMost balanced and closest:', JSON.stringify(best.o), best.e);
}

if (process.env.DEBUG_GAME) {
  const r = playGame({ spread: 1, floor: 40, formSwing: 0.2, breakouts: 0, breakoutBoost: [1.25, 1.4] }, 42);
  console.log(JSON.stringify(r));
}
