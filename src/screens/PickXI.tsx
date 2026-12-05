import { useState } from 'react';
import { formatCr } from '../../shared/rules.ts';
import { ROLES } from '../../shared/types.ts';
import type { GameProps } from '../App.tsx';
import { PoolDrawer } from '../pool.tsx';
import { RulesButton, XiPlaces } from '../rules-ui.tsx';
import { send } from '../socket.ts';
import { ErrorLine, RoleTag, TeamCrest, playerById, teamById, useFlashError } from '../ui.tsx';

export function PickXI({ state }: GameProps) {
  const { room, you, isHost } = state;
  const me = teamById(room, you)!;
  const [picked, setPicked] = useState<string[]>(me.xi ?? []);
  const [error, setError] = useFlashError();
  const [sending, setSending] = useState(false);
  const submitted = room.teams.filter((t) => t.xi).length;
  const squad = me.squad.map((id) => playerById(room, id)!).sort((a, b) => b.points - a.points);
  const chosen = squad.filter((p) => picked.includes(p.id));
  const total = chosen.reduce((n, p) => n + p.points, 0);
  const changed = !me.xi || [...picked].sort().join() !== [...me.xi].sort().join();

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const act = async (event: string, payload?: unknown) => {
    setError(null);
    const res = await send(event, payload);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
  };

  return (
    <main className="page stack">
      <header className="topbar" style={{ marginBottom: 0 }}>
        <span className="brand d">Pick your XI</span>
        <span className="purse-chip">
          <TeamCrest team={me} size="sm" /> {squad.length} players bought, {formatCr(me.purseLeft)} left
        </span>
        <RulesButton rules={room.rules} />
      </header>

      <section>
        <p className="section-note" style={{ marginTop: 0 }}>
          Tap {room.rules.xiSize} players. Only they score. Your XI needs at least these, and at most {room.rules.maxOverseasInXI}{' '}
          overseas (✈). Nothing is checked until the reveal.
        </p>
        <XiPlaces rules={room.rules} />
      </section>

      {squad.length === 0 ? (
        <p className="section-note">You didn't buy any players.</p>
      ) : (
        <div className="pick-cards">
          {squad.map((p) => {
            const on = picked.includes(p.id);
            return (
              <button key={p.id} className="box pick-card" aria-pressed={on} onClick={() => toggle(p.id)}>
                {on && <span className="sticker in">In XI</span>}
                <b>{p.name}</b>
                <span className="pts">{p.points}</span>
                <small>
                  <RoleTag role={p.role} />
                  {p.overseas && '✈ overseas'}
                </small>
              </button>
            );
          })}
        </div>
      )}

      {isHost && (
        <div className="host-bar">
          <span>Host</span>
          <p style={{ margin: 0, fontWeight: 600 }}>
            {submitted} of {room.teams.length} teams have sent their XI.
          </p>
          <button className="btn btn-dark" onClick={() => act('host:reveal')}>
            Reveal results
          </button>
        </div>
      )}

      <footer className="pick-bar">
        <span className="pick-count">
          {picked.length} of {room.rules.xiSize}, {total} pts
        </span>
        <div className="counts" aria-label="Picked by role">
          {ROLES.map((r) => (
            <div className="count" key={r}>
              <b>{chosen.filter((p) => p.role === r).length}</b>
              <span>{r}</span>
            </div>
          ))}
          <div className="count">
            <b>{chosen.filter((p) => p.overseas).length}</b>
            <span>✈</span>
          </div>
        </div>
        <ErrorLine message={error} />
        <button
          className="btn btn-dark btn-big"
          disabled={sending || (Boolean(me.xi) && !changed)}
          onClick={async () => {
            setSending(true);
            await act('xi:submit', { playerIds: picked });
            setSending(false);
          }}
        >
          {sending ? 'Sending…' : me.xi ? (changed ? 'Send changes' : 'XI sent ✓') : 'Send XI'}
        </button>
        {me.xi && (
          <span className="muted">
            {changed ? 'You have changes that are not sent yet.' : 'You can still change it until the host reveals the results.'}
          </span>
        )}
      </footer>

      <PoolDrawer room={room} />
    </main>
  );
}
