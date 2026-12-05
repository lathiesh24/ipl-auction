import { useCallback, useEffect, useState } from 'react';
import { franchiseByCode } from '../shared/franchises.ts';
import type { Player, Role, Room, Team } from '../shared/types.ts';
import { FEEDBACK_MAX_LENGTH } from '../shared/types.ts';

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

const INK = '#16130e';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Ink or white, whichever has the higher contrast on the given colour. */
export function textOn(hex: string): string {
  const l = luminance(hex);
  const onWhite = 1.05 / (l + 0.05);
  const onInk = (l + 0.05) / (luminance(INK) + 0.05);
  return onInk >= onWhite ? INK : '#ffffff';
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

/** Invite friends through the phone's share sheet (WhatsApp and the rest); falls back to a WhatsApp link. */
export function ShareButton({ text, url }: { text: string; url: string }) {
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ text, url });
      } catch {
        // The player closed the share sheet.
      }
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
    }
  };
  return (
    <button className="btn btn-dark" onClick={share}>
      Share invite
    </button>
  );
}

/** A link that opens a short feedback form and sends it to the server. */
export function FeedbackButton({ screen, send }: { screen: string; send: (text: string) => Promise<{ ok: boolean; error?: string }> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => {
    setOpen(false);
    setState('idle');
    setError(null);
  }, []);
  useKey('Escape', close, open);

  const submit = async () => {
    setState('sending');
    setError(null);
    const res = await send(text);
    if (!res.ok) {
      setState('idle');
      return setError(res.error ?? 'Could not send. Try again.');
    }
    setText('');
    setState('sent');
  };

  return (
    <>
      <button className="link-btn" onClick={() => setOpen(true)}>
        Send feedback
      </button>
      {open && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Send feedback" onClick={(e) => e.target === e.currentTarget && close()}>
          <form
            className="box feedback"
            data-screen={screen}
            onSubmit={(e) => {
              e.preventDefault();
              if (state === 'idle') submit();
            }}
          >
            <div className="how-head">
              <h2>{state === 'sent' ? 'Thanks!' : 'Send feedback'}</h2>
              <button type="button" className="icon-btn" onClick={close} aria-label="Close feedback">
                ✕
              </button>
            </div>
            {state === 'sent' ? (
              <>
                <p style={{ margin: 0 }}>Your feedback was sent.</p>
                <button type="button" className="btn btn-dark" onClick={close}>
                  Done
                </button>
              </>
            ) : (
              <>
                <label className="field">
                  <span>What should be better, or what broke?</span>
                  <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={FEEDBACK_MAX_LENGTH} rows={5} autoFocus />
                </label>
                <ErrorLine message={error} />
                <button type="submit" className="btn btn-dark" disabled={state === 'sending' || !text.trim()}>
                  {state === 'sending' ? 'Sending…' : 'Send'}
                </button>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}

export function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
