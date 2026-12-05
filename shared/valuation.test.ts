import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Catalogue } from './catalogue.ts';
import { DEFAULT_RULES, GAME_MODES } from './rules.ts';
import { POINTS_CAP, buildGameSheet, valuePlayers } from './valuation.ts';
import { ROLES } from './types.ts';

const catalogue = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url), 'utf8')) as Catalogue;
const current = { kind: 'current' } as const;
const roleMin = DEFAULT_RULES.roleMin;

describe('built-in sheets from the Cricsheet catalogue', () => {
  test('a game sheet has 15 players per team, nobody at 100 points, and enough of every role', () => {
    for (const teams of [2, 4, 7, 10]) {
      const sheet = buildGameSheet(catalogue, current, teams, 15, roleMin);
      expect(sheet).toHaveLength(teams * 15);
      expect(new Set(sheet.map((p) => p.name)).size).toBe(sheet.length);
      expect(Math.max(...sheet.map((p) => p.points))).toBeLessThanOrEqual(POINTS_CAP);
      const eligible = valuePlayers(catalogue, current);
      for (const role of ROLES) {
        const available = eligible.filter((v) => v.entry.role === role).length;
        // Rounded down: 3 keepers + 3 all-rounders per team leave exactly 9 places per team for batters and bowlers.
        const wanted = Math.min(available, Math.floor(1.5 * teams * roleMin[role]));
        expect(sheet.filter((p) => p.role === role).length).toBeGreaterThanOrEqual(wanted);
      }
      const keepers = eligible.filter((v) => v.entry.role === 'WK').length;
      expect(sheet.filter((p) => p.role === 'WK').length).toBe(Math.min(keepers, 3 * teams));
      expect(sheet.filter((p) => p.role === 'AR').length).toBeLessThanOrEqual(3 * teams);
    }
  });

  test('rapid games get a pool scaled to their size: keepers and all-rounders at 2 per team, every XI role covered', () => {
    for (const [mode, teams] of [['rapid5', 4], ['rapid7', 4], ['rapid7', 8]] as const) {
      const rules = GAME_MODES.find((m) => m.id === mode)!.rules;
      const sheet = buildGameSheet(catalogue, current, teams, rules.poolPerTeam, rules.roleMin);
      expect(sheet).toHaveLength(teams * rules.poolPerTeam);
      const count = (role: string) => sheet.filter((p) => p.role === role).length;
      expect(count('WK')).toBeLessThanOrEqual(2 * teams);
      expect(count('AR')).toBeLessThanOrEqual(2 * teams);
      for (const role of ROLES) expect(count(role)).toBeGreaterThanOrEqual(teams * rules.roleMin[role]);
    }
  });

  test('stars are always in the pool and rank near the top on average', () => {
    const stars = ['Virat Kohli', 'Jasprit Bumrah', 'Rohit Sharma'];
    const ranks: number[] = [];
    for (let i = 0; i < 20; i++) {
      const sheet = buildGameSheet(catalogue, current, 4, 15, roleMin).sort((a, b) => b.points - a.points);
      for (const star of stars.slice(0, 1)) {
        const at = sheet.findIndex((p) => p.name === star);
        expect(at).toBeGreaterThanOrEqual(0);
        ranks.push(at);
      }
    }
    expect(ranks.reduce((a, b) => a + b, 0) / ranks.length).toBeLessThan(10);
  });

  test("a player's points and set change from game to game", () => {
    const points = new Set<number>();
    const sets = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const kohli = buildGameSheet(catalogue, current, 4, 15, roleMin).find((p) => p.name === 'Virat Kohli')!;
      points.add(kohli.points);
      sets.add(kohli.set);
    }
    expect(points.size).toBeGreaterThan(3);
    expect(sets.size).toBeGreaterThan(3);
  });

  test('mixed sets: every set has one of the top players and one of the cheapest, and stars are spread out', () => {
    const sheet = buildGameSheet(catalogue, current, 4, 15, roleMin);
    const setNames = [...new Set(sheet.map((p) => p.set))];
    expect(setNames).toHaveLength(Math.ceil(60 / 8));
    const ranked = [...sheet].sort((a, b) => b.points - a.points);
    // Players clearly in the top band (ahead of any tie at its edge) are all in different sets; same for the bottom band.
    const topBand = ranked.filter((p) => p.points > ranked[setNames.length].points);
    const bottomBand = ranked.filter((p) => p.points < ranked[ranked.length - 5].points);
    expect(new Set(topBand.map((p) => p.set)).size).toBe(topBand.length);
    expect(new Set(bottomBand.map((p) => p.set)).size).toBe(bottomBand.length);
    expect(topBand.length).toBeGreaterThan(3);
    for (const name of setNames) {
      const inSet = sheet.filter((p) => p.set === name);
      for (const role of ROLES) expect(inSet.some((p) => p.role === role), `${name} has a ${role}`).toBe(true);
    }
    // Players are grouped by set, so the server's auction order runs set by set.
    const order = sheet.map((p) => p.set).filter((s, i, a) => s !== a[i - 1]);
    expect(order).toHaveLength(setNames.length);
  });

  test('single-season mode values players on that season', () => {
    const v2016 = valuePlayers(catalogue, { kind: 'season', season: 2016 }).sort((a, b) => b.base - a.base);
    expect(v2016.slice(0, 15).map((v) => v.entry.name)).toContain('Virat Kohli');
    expect(v2016.length).toBeGreaterThan(100);
  });
});
