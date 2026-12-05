import type { Role } from './types.ts';

/** One player's IPL season: matches and fantasy-style points split by discipline. */
export interface SeasonLine {
  m: number;
  bat: number;
  bowl: number;
  field: number;
  runs: number;
  wkts: number;
}

export interface CatalogueEntry {
  id: string;
  name: string;
  role: Role;
  overseas: boolean;
  intlMatches: number;
  seasons: Record<string, SeasonLine>;
}

export interface Catalogue {
  source: string;
  builtAt: string;
  seasons: number[];
  players: CatalogueEntry[];
}
