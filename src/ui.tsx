import { useEffect, useState } from 'react';
import { franchiseByCode } from '../shared/franchises.ts';
import type { Player, Role, Room, Team } from '../shared/types.ts';

export const ROLE_LABEL: Record<Role, string> = {
  WK: 'Keeper',
  BAT: 'Batter',
  AR: 'All-rounder',
  BOWL: 'Bowler',
};

const NEUTRAL = '#8a8170';

export function franchiseColor(code: string | null | undefined): string {
  return franchiseByCode(code ?? null)?.color ?? NEUTRAL;
}

export function teamColor(team: Team | undefined): string {
  return franchiseColor(team?.franchise);
}

/** Black or white, whichever reads better on the given colour. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? '#16130e' : '#ffffff';
}

/** CSS variables for a team colour: --c (fill) and --fc (text on it). */
export function colorVars(hex: string): React.CSSProperties {
  return { '--c': hex, '--fc': textOn(hex) } as React.CSSProperties;
}

export function teamById(room: Room, id: string | null): Team | undefined {
  return room.teams.find((t) => t.id === id);
}

export function playerById(room: Room, id: string | null): Player | undefined {
  return room.players.find((p) => p.id === id);
}

export function Crest({ code, size }: { code: string | null | undefined; size?: 'sm' | 'lg' }) {
  return (
    <span className={`crest ${size ? `crest-${size}` : ''}`} style={colorVars(franchiseColor(code))}>
      {code ?? '?'}
    </span>
  );
}

export function TeamCrest({ team, size }: { team: Team | undefined; size?: 'sm' | 'lg' }) {
  return <Crest code={team?.franchise} size={size} />;
}

export function RoleTag({ role }: { role: Role }) {
  return <span className={`role-tag role-${role}`}>{role}</span>;
}

/** Re-renders on every animation frame while active; used for the countdown. */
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

/** Runs the handler on a key press, unless the user is typing in a field. */
export function useKey(key: string, handler: (e: KeyboardEvent) => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return;
      if (e.key === key || e.code === key) handler(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, handler, enabled]);
}

/** The paddle-and-ball mark with the wordmark beside it. */
export function Logo({ size = 40, word = true }: { size?: number; word?: boolean }) {
  return (
    <span className="logo">
      <img src="/logo.png" alt="" width={size} height={size} />
      {word && <span className="logo-word d">IPL Auction</span>}
    </span>
  );
}

/** A button that copies text and says "Copied" for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      className="btn"
      onClick={async () => {
        await navigator.clipboard?.writeText(text);
        setCopied(true);
      }}
    >
      {copied ? 'Copied ✓' : label}
    </button>
  );
}

/** A button that needs a second tap within a few seconds; for actions that are hard to undo. */
export function ConfirmButton({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`btn ${armed ? 'btn-danger' : ''}`} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  );
}

/** An error message state that clears itself after a few seconds. */
export function useFlashError(ms = 4000): [string | null, (m: string | null) => void] {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), ms);
    return () => clearTimeout(t);
  }, [error, ms]);
  return [error, setError];
}

export function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
