import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parsePlayersCsv } from './csv.ts';
import { DEFAULT_RULES, auctionOrder, computeResults, nextBidAmount, selectPool, validateBid } from './rules.ts';
import type { Player, Role, Room, Team } from './types.ts';

function player(id: string, role: Role, points: number, overseas = false): Player {
  return { id, name: id, role, overseas, basePrice: 100, points, set: '', status: 'sold', soldTo: null, soldFor: null };
}

function team(id: string, squad: string[], xi: string[] | null, purseLeft = 1000): Team {
  return { id, ownerName: id, franchise: 'CSK', purseLeft, squad, xi, connected: true };
}

/** 1 WK, 4 BAT, 2 AR, 4 BOWL: a valid XI under the default rules. */
const XI_ROLES: Role[] = ['WK', 'BAT', 'BAT', 'BAT', 'BAT', 'AR', 'AR', 'BOWL', 'BOWL', 'BOWL', 'BOWL'];

function room(overrides: Partial<Room> = {}): Room {
  return {
    code: 'ABCDEF',
    hostTeamId: 'a',
    phase: 'auction',
    franchises: [],
    sheet: { kind: 'csv' },
    rules: structuredClone(DEFAULT_RULES),
    teams: [],
    players: [],
    queue: [],
    round: 1,
    current: null,
    history: [],
    lastResult: null,
    results: null,
    ...overrides,
  };
}

describe('nextBidAmount', () => {
  test('first bid is the base price, then increments step up at ₹2 Cr and ₹5 Cr', () => {
    expect(nextBidAmount(null, 150)).toBe(150);
    expect(nextBidAmount(180, 150)).toBe(200);
    expect(nextBidAmount(200, 150)).toBe(225);
    expect(nextBidAmount(475, 150)).toBe(500);
    expect(nextBidAmount(500, 150)).toBe(550);
  });
});

describe('validateBid', () => {
  const lot = { newSet: false, startsAt: 0, playerId: 'p1', bid: 300, leader: 'b', endsAt: Date.now() + 10000, pausedRemainingMs: null, bids: [] };
  const players = [player('p1', 'BAT', 90, true)];

  test('allows a bid exactly equal to the purse left', () => {
    const r = room({ players, current: lot, teams: [team('a', [], null, 325), team('b', [], null)] });
    expect(validateBid(r, 'a')).toEqual({ ok: true, amount: 325 });
  });

  test('blocks a bid above the purse left', () => {
    const r = room({ players, current: lot, teams: [team('a', [], null, 324), team('b', [], null)] });
    expect(validateBid(r, 'a')).toMatchObject({ ok: false, reason: 'Not enough purse left' });
  });

  test('blocks the 16th player but not overseas players (overseas is only judged in the XI)', () => {
    const full = Array.from({ length: 15 }, (_, i) => `x${i}`);
    const r = room({ players, current: lot, teams: [team('a', full, null), team('c', full.slice(1), null), team('b', [], null)] });
    expect(validateBid(r, 'a').ok).toBe(false);
    expect(validateBid(r, 'c').ok).toBe(true);
  });

  test('blocks the current leader and bids while paused', () => {
    const r = room({ players, current: lot, teams: [team('a', [], null), team('b', [], null)] });
    expect(validateBid(r, 'b').ok).toBe(false);
    r.current = { ...lot, endsAt: null, pausedRemainingMs: 5000, bids: [] };
    expect(validateBid(r, 'a')).toMatchObject({ ok: false, reason: 'Auction is paused' });
  });
});

describe('computeResults', () => {
  const players = XI_ROLES.map((role, i) => player(`p${i}`, role, 10 + i));
  const ids = players.map((p) => p.id);
  const bench = player('bench', 'BAT', 99);
  const all = [...players, bench];
  const xiPoints = players.reduce((s, p) => s + p.points, 0);

  test('scores only the XI and ranks by points, then purse left', () => {
    const weaker = [...ids.slice(0, 10), 'bench'];
    const results = computeResults(
      room({
        players: all,
        teams: [
          team('low', [...ids, 'bench'], ids, 500),
          team('tied-richer', [...ids, 'bench'], ids, 900),
          team('bench-heavy', [...ids, 'bench'], weaker, 100),
        ],
      }),
    );
    expect(results.map((r) => r.teamId)).toEqual(['bench-heavy', 'tied-richer', 'low']);
    expect(results[1].points).toBe(xiPoints);
  });

  test('marks invalid XIs with reasons and ranks them below valid ones', () => {
    const os = XI_ROLES.map((role, i) => player(`o${i}`, role, 50, i < 5));
    const noWk = [...players.slice(1), player('extra', 'BAT', 50)];
    const results = computeResults(
      room({
        players: [...all, ...os, ...noWk.slice(-1)],
        teams: [
          team('five-os', os.map((p) => p.id), os.map((p) => p.id)),
          team('no-wk', noWk.map((p) => p.id), noWk.map((p) => p.id)),
          team('ten', ids, ids.slice(0, 10)),
          team('none', ids, null),
          team('ok', ids, ids),
        ],
      }),
    );
    const byId = Object.fromEntries(results.map((r) => [r.teamId, r]));
    expect(results[0].teamId).toBe('ok');
    expect(byId['five-os'].problems).toContain('5 overseas players (max 4)');
    expect(byId['no-wk'].problems).toContain('0 WK (min 1)');
    expect(byId['ten'].problems).toContain('XI has 10 players, needs 11');
    expect(byId['none'].problems).toEqual(['XI not submitted']);
    expect(results.slice(1).every((r) => !r.valid)).toBe(true);
  });
});

describe('selectPool', () => {
  const sheet = parsePlayersCsv(readFileSync(new URL('./fixtures/players.csv', import.meta.url), 'utf8')).players;
  const count = (list: Player[], role: Role) => list.filter((p) => p.role === role).length;

  test('takes 15 per team, keeps the role mix, and takes the top of each role in sheet order', () => {
    const pool = selectPool(sheet, 4, 15);
    expect(pool).toHaveLength(60);
    expect([count(pool, 'WK'), count(pool, 'BAT'), count(pool, 'AR'), count(pool, 'BOWL')]).toEqual([8, 16, 16, 20]);
    const topBowlers = sheet.filter((p) => p.role === 'BOWL').slice(0, 20);
    expect(pool.filter((p) => p.role === 'BOWL')).toEqual(topBowlers);
    expect(pool.map((p) => sheet.indexOf(p))).toEqual([...pool.map((p) => sheet.indexOf(p))].sort((a, b) => a - b));
  });

  test('uses the whole sheet when it is not bigger than the pool, or when the limit is 0', () => {
    expect(selectPool(sheet, 10, 15)).toHaveLength(150);
    expect(selectPool(sheet, 2, 0)).toHaveLength(150);
  });

  test('rounding still gives exactly teams × perTeam players', () => {
    for (const teams of [2, 3, 5, 7, 9]) expect(selectPool(sheet, teams, 13)).toHaveLength(teams * 13);
  });
});

describe('auctionOrder', () => {
  test('runs sets in sheet order and shuffles players inside each set', () => {
    const players = [
      { ...player('m1', 'BAT', 90), set: 'Marquee' },
      { ...player('m2', 'BAT', 90), set: 'Marquee' },
      { ...player('m3', 'BAT', 90), set: 'Marquee' },
      { ...player('b1', 'BOWL', 80), set: 'Bowlers' },
      { ...player('b2', 'BOWL', 80), set: 'Bowlers' },
      { ...player('m4', 'BAT', 90), set: 'Marquee' },
    ];
    const orders = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const order = auctionOrder(players);
      expect(order.slice(0, 4).sort()).toEqual(['m1', 'm2', 'm3', 'm4']);
      expect(order.slice(4).sort()).toEqual(['b1', 'b2']);
      orders.add(order.join());
    }
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe('parsePlayersCsv', () => {
  test('accepts the bundled sample sheet', () => {
    const csv = readFileSync(new URL('./fixtures/players.csv', import.meta.url), 'utf8');
    const { players, errors } = parsePlayersCsv(csv);
    expect(errors).toEqual([]);
    expect(players).toHaveLength(150);
  });

  test('reports bad rows by line number instead of dropping them silently', () => {
    const { errors } = parsePlayersCsv(
      'name,role,overseas,base_price_lakh,points\nA,BAT,no,100,50\nB,KEEPER,no,100,50\nA,BOWL,no,100,40\nC,BAT,maybe,0,',
    );
    expect(errors).toEqual([
      'Row 3: role must be one of WK/BAT/AR/BOWL',
      'Row 4: duplicate name "A"',
      'Row 5: overseas must be yes/no, base_price_lakh must be a whole number above 0, points must be a number',
    ]);
  });
});
