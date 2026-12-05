import { useState } from 'react';
import { formatCr } from '../../shared/rules.ts';
import type { GameProps } from '../App.tsx';
import { send } from '../socket.ts';
import { ErrorLine, PlayerTags, TeamBadge, playerById, teamById } from '../ui.tsx';

export function PickXI({ state }: GameProps) {
  const { room, you, isHost } = state;
  const me = teamById(room, you)!;
  const [picked, setPicked] = useState<string[]>(me.xi ?? []);
  const [error, setError] = useState<string | null>(null);
  const submittedCount = room.teams.filter((t) => t.xi).length;

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const act = async (event: string, payload?: unknown) => {
    setError(null);
    const res = await send(event, payload);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
  };

  return (
    <main className="pick">
      <header>
        <h1>Pick your XI</h1>
        <p className="lede">
          Choose {room.rules.xiSize} from your squad. Only these players score. The XI must have at most{' '}
          {room.rules.maxOverseasInXI} overseas players and at least{' '}
          {Object.entries(room.rules.roleMin)
            .map(([r, n]) => `${n} ${r}`)
            .join(', ')}
          . Nothing is checked until the reveal.
        </p>
        <p className="purse-chip">
          <TeamBadge team={me} size="sm" /> {me.squad.length} players bought · {formatCr(me.purseLeft)} left
        </p>
      </header>

      {me.squad.length === 0 ? (
        <p className="muted">You didn't buy any players.</p>
      ) : (
        <ul className="pick-list">
          {me.squad.map((id) => {
            const p = playerById(room, id)!;
            const on = picked.includes(id);
            return (
              <li key={id}>
                <label className={`pick-row ${on ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(id)} />
                  <span className="pick-name">{p.name}</span>
                  <PlayerTags player={p} />
                  <span className="num strong">{p.points}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <footer className="pick-foot">
        <p>
          Selected: <strong>{picked.length}</strong>
          {me.xi && <span className="muted"> · submitted ({me.xi.length}), you can still change it</span>}
        </p>
        <button className="btn btn-primary" onClick={() => act('xi:submit', { playerIds: picked })}>
          {me.xi ? 'Update XI' : 'Submit XI'}
        </button>
        <ErrorLine message={error} />
        {isHost && (
          <div className="host-bar">
            <span className="muted">
              {submittedCount}/{room.teams.length} teams submitted
            </span>
            <button className="btn btn-primary" onClick={() => act('host:reveal')}>
              Reveal results
            </button>
          </div>
        )}
      </footer>
    </main>
  );
}
