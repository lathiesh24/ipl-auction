export type Role = 'WK' | 'BAT' | 'AR' | 'BOWL';
export const ROLES: Role[] = ['WK', 'BAT', 'AR', 'BOWL'];

export type Phase = 'lobby' | 'auction' | 'xi' | 'results';

/** Built-in sheets: recent seasons, or one specific IPL season. */
export type SheetMode = { kind: 'current' } | { kind: 'season'; season: number };
export type SheetSource = { kind: 'mode'; mode: SheetMode } | { kind: 'csv' };

/** All money values are integer lakhs (₹1 Cr = 100). */
export interface Rules {
  purse: number;
  maxSquad: number;
  xiSize: number;
  maxOverseasInXI: number;
  roleMin: Record<Role, number>;
  timerSec: number;
  /** Pause before each new set (and before the unsold round) opens, in seconds. */
  setBreakSec: number;
  /** Players in the auction per team; 0 uses the whole sheet. */
  poolPerTeam: number;
}

export interface Player {
  id: string;
  name: string;
  role: Role;
  overseas: boolean;
  basePrice: number;
  points: number;
  /** Auction set from the sheet, e.g. "Marquee"; empty when the sheet has no sets. */
  set: string;
  /** One line of cricket context for the player card, e.g. "IPL 2025: 14 matches, 559 runs". */
  note?: string;
  status: 'pending' | 'sold' | 'unsold';
  soldTo: string | null;
  soldFor: number | null;
}

export interface Team {
  id: string;
  ownerName: string;
  franchise: string | null;
  purseLeft: number;
  squad: string[];
  xi: string[] | null;
  connected: boolean;
}

export interface Lot {
  playerId: string;
  /** This player opens a new set (or the unsold round), so a set break comes before bidding. */
  newSet: boolean;
  /** Bidding opens at this time; before it, everyone sees the previous player's result. */
  startsAt: number;
  bid: number | null;
  leader: string | null;
  endsAt: number | null;
  pausedRemainingMs: number | null;
  /** Bids on this player so far, newest first (at most BID_FEED_SIZE). */
  bids: { teamId: string; amount: number }[];
}

export const BID_FEED_SIZE = 5;

/** How long the SOLD / UNSOLD result shows before the next player opens. */
export const RESULT_PAUSE_MS = 2500;

export interface Sale {
  playerId: string;
  teamId: string;
  price: number;
}

export interface LastResult {
  playerId: string;
  teamId: string | null;
  price: number | null;
}

export interface TeamResult {
  teamId: string;
  points: number;
  purseLeft: number;
  valid: boolean;
  problems: string[];
}

export interface Room {
  code: string;
  hostTeamId: string;
  phase: Phase;
  /** Franchise codes the host picked for this game; one team per franchise. */
  franchises: string[];
  sheet: SheetSource;
  rules: Rules;
  teams: Team[];
  players: Player[];
  /** Upcoming player ids. Server-only: clients receive an empty list and ClientState.queueLeft. */
  queue: string[];
  round: 1 | 2;
  current: Lot | null;
  history: Sale[];
  lastResult: LastResult | null;
  results: TeamResult[] | null;
}

export interface ClientState {
  room: Room;
  you: string;
  isHost: boolean;
  serverNow: number;
  queueLeft: number;
  /** IPL seasons available for built-in sheets; empty when the server has no catalogue. */
  seasons: number[];
}

/** What someone holding an invite link may know about a room before joining. */
export interface RoomPreview {
  hostName: string;
  /** Name of the ready-made mode the rules match, or "Custom rules". */
  mode: string;
  seats: number;
  taken: number;
  phase: Room['phase'];
}

export const FEEDBACK_MAX_LENGTH = 1000;
