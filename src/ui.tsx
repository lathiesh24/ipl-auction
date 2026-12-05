import { useEffect, useState } from 'react';
import { franchiseByCode } from '../shared/franchises.ts';
import type { Player, Room, Team } from '../shared/types.ts';

export const ROLE_LABEL: Record<Player['role'], string> = {
  WK: 'Wicketkeeper',
  BAT: 'Batter',
  AR: 'All-rounder',
  BOWL: 'Bowler',
};

export function teamColor(team: Team | undefined): string {
  return franchiseByCode(team?.franchise ?? null)?.color ?? '#5B66A8';
}

export function teamById(room: Room, id: string | null): Team | undefined {
  return room.teams.find((t) => t.id === id);
}

export function playerById(room: Room, id: string | null): Player | undefined {
  return room.players.find((p) => p.id === id);
}

export function TeamBadge({ team, size = 'md' }: { team: Team | undefined; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`badge badge-${size}`} style={{ '--team': teamColor(team) } as React.CSSProperties}>
      {team?.franchise ?? '—'}
    </span>
  );
}

export function PlayerTags({ player }: { player: Player }) {
  return (
    <span className="tags">
      <span className="tag">{ROLE_LABEL[player.role]}</span>
      {player.overseas && <span className="tag tag-os">Overseas</span>}
    </span>
  );
}

/** Re-renders on every animation frame while mounted; used for the countdown. */
export function useNow(offset: number, active: boolean): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      setNow(Date.now() + offset);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [offset, active]);
  return now;
}

export function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
