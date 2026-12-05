import Papa from 'papaparse';
import type { Player, Role } from './types.ts';
import { ROLES } from './types.ts';

export interface CsvResult {
  players: Player[];
  errors: string[];
}

const TRUE = ['yes', 'y', 'true', '1'];
const FALSE = ['no', 'n', 'false', '0', ''];

/** Columns: name, role, overseas, base_price_lakh, points, and optionally set */
export function parsePlayersCsv(text: string): CsvResult {
  const parsed = Papa.parse<Record<string, string>>(text.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const errors: string[] = parsed.errors.map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`);
  const players: Player[] = [];
  const seen = new Set<string>();

  parsed.data.forEach((row, i) => {
    const line = i + 2;
    const name = (row.name ?? '').trim();
    const role = (row.role ?? '').trim().toUpperCase() as Role;
    const overseasRaw = (row.overseas ?? '').trim().toLowerCase();
    const basePrice = Number(row.base_price_lakh);
    const points = Number(row.points);
    const rowErrors: string[] = [];

    if (!name) rowErrors.push('missing name');
    else if (seen.has(name.toLowerCase())) rowErrors.push(`duplicate name "${name}"`);
    if (!ROLES.includes(role)) rowErrors.push(`role must be one of ${ROLES.join('/')}`);
    if (!TRUE.includes(overseasRaw) && !FALSE.includes(overseasRaw)) rowErrors.push('overseas must be yes/no');
    if (!Number.isInteger(basePrice) || basePrice <= 0) rowErrors.push('base_price_lakh must be a whole number above 0');
    if (row.points === undefined || row.points.trim() === '' || !Number.isFinite(points)) rowErrors.push('points must be a number');

    if (rowErrors.length) {
      errors.push(`Row ${line}: ${rowErrors.join(', ')}`);
      return;
    }
    seen.add(name.toLowerCase());
    players.push({
      id: `p${players.length + 1}`,
      name,
      role,
      overseas: TRUE.includes(overseasRaw),
      basePrice,
      points,
      set: (row.set ?? '').trim(),
      status: 'pending',
      soldTo: null,
      soldFor: null,
    });
  });

  if (!players.length && !errors.length) errors.push('The sheet has no players');
  return { players, errors };
}
