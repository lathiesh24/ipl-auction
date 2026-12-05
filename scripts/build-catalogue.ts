/**
 * Builds data/catalogue.json from Cricsheet data (https://cricsheet.org, Open Data Commons Attribution License).
 *
 * Expects, under .cache/cricsheet/: ipl_male_json/, t20s_male_json/, odis_male_json/ (unzipped downloads)
 * and the register files people.csv, names.csv.
 *
 *   npx tsx scripts/build-catalogue.ts
 *
 * Re-run after each IPL season to add it.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import type { Catalogue, CatalogueEntry, SeasonLine } from '../shared/catalogue.ts';
import type { Role } from '../shared/types.ts';

const SRC = path.resolve('.cache/cricsheet');
const NON_BOWLER_DISMISSALS = new Set(['run out', 'retired hurt', 'retired out', 'obstructing the field', 'retired not out']);

interface Delivery {
  batter: string;
  bowler: string;
  runs: { batter: number; extras: number; total: number };
  extras?: { wides?: number; noballs?: number; byes?: number; legbyes?: number; penalty?: number };
  wickets?: { kind: string; player_out: string; fielders?: { name: string; substitute?: boolean }[] }[];
}

interface Match {
  info: {
    dates: string[];
    teams: string[];
    players: Record<string, string[]>;
    registry: { people: Record<string, string> };
  };
  innings: { team: string; overs: { over: number; deliveries: Delivery[] }[]; super_over?: boolean }[];
}

function readMatches(dir: string): Match[] {
  const full = path.join(SRC, dir);
  if (!existsSync(full)) throw new Error(`Missing ${full}. Download and unzip it from https://cricsheet.org/downloads/`);
  return readdirSync(full)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(path.join(full, f), 'utf8')) as Match);
}

/** Fantasy-style points for every player in one match, split into batting, bowling and fielding. */
function scoreMatch(m: Match) {
  const id = (name: string) => m.info.registry.people[name];
  const bat = new Map<string, { runs: number; balls: number; fours: number; sixes: number; out: boolean }>();
  const bowl = new Map<string, { balls: number; conceded: number; wkts: number; bonusWkts: number; maidens: number }>();
  const field = new Map<string, { catches: number; stumpings: number; runOuts: number }>();
  const getBat = (n: string) => bat.get(n) ?? (bat.set(n, { runs: 0, balls: 0, fours: 0, sixes: 0, out: false }), bat.get(n)!);
  const getBowl = (n: string) => bowl.get(n) ?? (bowl.set(n, { balls: 0, conceded: 0, wkts: 0, bonusWkts: 0, maidens: 0 }), bowl.get(n)!);
  const getField = (n: string) => field.get(n) ?? (field.set(n, { catches: 0, stumpings: 0, runOuts: 0 }), field.get(n)!);

  for (const inn of m.innings) {
    if (inn.super_over) continue;
    for (const over of inn.overs) {
      let overConceded = 0;
      let legal = 0;
      const bowlers = new Set<string>();
      for (const d of over.deliveries) {
        const ex = d.extras ?? {};
        const b = getBat(d.batter);
        if (!ex.wides) b.balls++;
        b.runs += d.runs.batter;
        if (d.runs.batter === 4) b.fours++;
        if (d.runs.batter === 6) b.sixes++;

        const bw = getBowl(d.bowler);
        bowlers.add(d.bowler);
        const conceded = d.runs.total - (ex.byes ?? 0) - (ex.legbyes ?? 0) - (ex.penalty ?? 0);
        bw.conceded += conceded;
        overConceded += conceded;
        if (!ex.wides && !ex.noballs) {
          bw.balls++;
          legal++;
        }
        for (const w of d.wickets ?? []) {
          getBat(w.player_out).out = true;
          if (!NON_BOWLER_DISMISSALS.has(w.kind)) {
            bw.wkts++;
            if (w.kind === 'bowled' || w.kind === 'lbw') bw.bonusWkts++;
          }
          const fielders = (w.fielders ?? []).filter((f) => !f.substitute && f.name);
          if (w.kind === 'caught' && fielders[0]) getField(fielders[0].name).catches++;
          if (w.kind === 'caught and bowled') getField(d.bowler).catches++;
          if (w.kind === 'stumped' && fielders[0]) getField(fielders[0].name).stumpings++;
          if (w.kind === 'run out') for (const f of fielders) getField(f.name).runOuts += fielders.length === 1 ? 2 : 1;
        }
      }
      if (legal >= 6 && overConceded === 0 && bowlers.size === 1) getBowl([...bowlers][0]).maidens++;
    }
  }

  const out = new Map<string, { bat: number; bowl: number; field: number; stumpings: number; runs: number; wkts: number }>();
  const entry = (name: string) =>
    out.get(name) ?? (out.set(name, { bat: 0, bowl: 0, field: 0, stumpings: 0, runs: 0, wkts: 0 }), out.get(name)!);

  for (const [name, b] of bat) {
    let p = b.runs + b.fours + b.sixes * 2;
    if (b.runs >= 100) p += 16;
    else if (b.runs >= 50) p += 8;
    else if (b.runs >= 30) p += 4;
    if (b.balls >= 10) {
      const sr = (b.runs / b.balls) * 100;
      p += sr > 170 ? 6 : sr > 150 ? 4 : sr >= 130 ? 2 : sr < 50 ? -6 : sr < 60 ? -4 : sr <= 70 ? -2 : 0;
    }
    const e = entry(name);
    e.bat += p;
    e.runs += b.runs;
  }
  for (const [name, b] of bowl) {
    let p = b.wkts * 25 + b.bonusWkts * 8 + b.maidens * 12;
    if (b.wkts >= 5) p += 16;
    else if (b.wkts >= 4) p += 8;
    else if (b.wkts >= 3) p += 4;
    if (b.balls >= 12) {
      const econ = (b.conceded / b.balls) * 6;
      p += econ < 5 ? 6 : econ < 6 ? 4 : econ <= 7 ? 2 : econ > 12 ? -6 : econ > 11 ? -4 : econ >= 10 ? -2 : 0;
    }
    const e = entry(name);
    e.bowl += p;
    e.wkts += b.wkts;
  }
  for (const [name, f] of field) {
    const e = entry(name);
    e.field += f.catches * 8 + (f.catches >= 3 ? 4 : 0) + f.stumpings * 12 + f.runOuts * 6;
    e.stumpings += f.stumpings;
  }

  const result = new Map<string, ReturnType<typeof entry>>();
  for (const team of Object.values(m.info.players)) {
    for (const name of team) {
      const pid = id(name);
      if (pid) result.set(pid, out.get(name) ?? { bat: 0, bowl: 0, field: 0, stumpings: 0, runs: 0, wkts: 0 });
    }
  }
  return result;
}

function seasonOf(m: Match): number {
  return Number(m.info.dates[0].slice(0, 4));
}

/** Prefers a full-name variant like "Virat Kohli" over the scorecard form "V Kohli". */
function fullNames(): Map<string, string> {
  const people = Papa.parse<{ identifier: string; name: string }>(readFileSync(path.join(SRC, 'people.csv'), 'utf8'), { header: true }).data;
  const variants = Papa.parse<{ identifier: string; name: string }>(readFileSync(path.join(SRC, 'names.csv'), 'utf8'), { header: true }).data;
  const best = new Map<string, string>();
  for (const p of people) if (p.identifier) best.set(p.identifier, p.name);
  const looksFull = (n: string) => {
    const first = n.split(' ')[0] ?? '';
    return n.includes(' ') && first.length > 2 && /[a-z]/.test(first) && !n.includes("'");
  };
  const words = (n: string) => n.split(' ').length;
  const scorecard = new Map(people.map((p) => [p.identifier, p.name]));
  // The full name must agree with the scorecard name's first initial and surname ("PJ Cummins" -> "Pat Cummins").
  const consistent = (id: string, full: string) => {
    const short = scorecard.get(id);
    if (!short) return false;
    const s = short.split(' ');
    const f = full.split(' ');
    return f[0][0]?.toUpperCase() === s[0][0]?.toUpperCase() && f.at(-1)!.toLowerCase() === s.at(-1)!.toLowerCase();
  };
  for (const v of variants) {
    if (!v.identifier || !looksFull(v.name) || !consistent(v.identifier, v.name)) continue;
    const current = best.get(v.identifier);
    const better =
      !current || !looksFull(current) || words(v.name) < words(current) || (words(v.name) === words(current) && v.name.length > current.length);
    if (better) best.set(v.identifier, v.name);
  }
  const overrides = JSON.parse(readFileSync('data/name-overrides.json', 'utf8')) as Record<string, string>;
  for (const [id, name] of best) best.set(id, overrides[name] ?? shorten(name));
  return best;
}

/** "Kuldeep Singh Yadav" -> "Kuldeep Yadav"; keeps particles such as "Quinton de Kock" and "Faf du Plessis". */
function shorten(name: string): string {
  const parts = name.split(' ');
  if (parts.length < 3) return name;
  const particle = parts.at(-2)!;
  if (/^[a-z]/.test(particle)) return [parts[0], particle, parts.at(-1)].join(' ');
  return [parts[0], parts.at(-1)].join(' ');
}

function main() {
  const names = fullNames();
  const ipl = readMatches('ipl_male_json');
  console.log(`IPL matches: ${ipl.length}`);

  const players = new Map<string, { name: string; seasons: Map<number, SeasonLine>; stumpings: number }>();
  for (const m of ipl) {
    const season = seasonOf(m);
    for (const [pid, s] of scoreMatch(m)) {
      const p = players.get(pid) ?? { name: names.get(pid) ?? pid, seasons: new Map(), stumpings: 0 };
      players.set(pid, p);
      const line = p.seasons.get(season) ?? { m: 0, bat: 0, bowl: 0, field: 0, runs: 0, wkts: 0 };
      line.m++;
      line.bat += s.bat;
      line.bowl += s.bowl;
      line.field += s.field;
      line.runs += s.runs;
      line.wkts += s.wkts;
      p.seasons.set(season, line);
      p.stumpings += s.stumpings;
    }
  }

  // Composite sides (Asia XI, World XI) don't decide nationality: anyone who has played for India is Indian.
  const intl = new Map<string, { matches: number; india: boolean; other: boolean; stumpings: number }>();
  for (const dir of ['t20s_male_json', 'odis_male_json']) {
    const matches = readMatches(dir);
    console.log(`${dir}: ${matches.length}`);
    for (const m of matches) {
      for (const [team, list] of Object.entries(m.info.players)) {
        for (const name of list) {
          const pid = m.info.registry.people[name];
          if (!pid || !players.has(pid)) continue;
          const e = intl.get(pid) ?? { matches: 0, india: false, other: false, stumpings: 0 };
          e.matches++;
          if (team === 'India') e.india = true;
          else e.other = true;
          intl.set(pid, e);
        }
      }
      for (const inn of m.innings) {
        for (const over of inn.overs) {
          for (const d of over.deliveries) {
            for (const w of d.wickets ?? []) {
              const keeper = w.kind === 'stumped' ? w.fielders?.[0]?.name : undefined;
              const pid = keeper ? m.info.registry.people[keeper] : undefined;
              if (pid && intl.has(pid)) intl.get(pid)!.stumpings++;
            }
          }
        }
      }
    }
  }

  const entries: CatalogueEntry[] = [];
  for (const [id, p] of players) {
    const lines = [...p.seasons.values()];
    const bat = lines.reduce((s, l) => s + l.bat, 0);
    const bowl = lines.reduce((s, l) => s + l.bowl, 0);
    const matches = lines.reduce((s, l) => s + l.m, 0);
    let role: Role;
    const allStumpings = p.stumpings + (intl.get(id)?.stumpings ?? 0);
    if (allStumpings >= 2 || (allStumpings >= 1 && matches < 30)) role = 'WK';
    else {
      const bowlShare = bowl / Math.max(1, bat + bowl);
      role = bowlShare > 0.75 ? 'BOWL' : bowlShare < 0.12 ? 'BAT' : 'AR';
    }
    entries.push({
      id,
      name: p.name,
      role,
      overseas: Boolean(intl.get(id)?.other && !intl.get(id)?.india),
      intlMatches: intl.get(id)?.matches ?? 0,
      seasons: Object.fromEntries([...p.seasons].sort((a, b) => a[0] - b[0])),
    });
  }
  const fixes = JSON.parse(readFileSync('data/player-overrides.json', 'utf8')) as Record<string, Partial<CatalogueEntry>>;
  for (const e of entries) {
    const fix = fixes[e.name];
    if (fix) Object.assign(e, { overseas: fix.overseas ?? e.overseas, intlMatches: fix.intlMatches ?? e.intlMatches, role: fix.role ?? e.role });
  }
  const unused = Object.keys(fixes).filter((n) => !n.startsWith('_') && !entries.some((e) => e.name === n));
  if (unused.length) console.warn('player-overrides.json names not found:', unused.join(', '));
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const seasons = [...new Set(ipl.map(seasonOf))].sort();
  const catalogue: Catalogue = {
    source: 'Cricsheet (cricsheet.org), Open Data Commons Attribution License',
    builtAt: new Date().toISOString().slice(0, 10),
    seasons,
    players: entries,
  };
  mkdirSync('data', { recursive: true });
  writeFileSync('data/catalogue.json', JSON.stringify(catalogue));
  const roles = entries.reduce<Record<string, number>>((acc, e) => ((acc[e.role] = (acc[e.role] ?? 0) + 1), acc), {});
  console.log(`Wrote ${entries.length} players, seasons ${seasons[0]}-${seasons.at(-1)}`, roles);
}

main();
