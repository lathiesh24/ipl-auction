import { formatCr } from '../../shared/rules.ts';
import type { ClientState } from '../../shared/types.ts';
import { PoolDrawer, PoolRow } from '../pool.tsx';
import { TeamCrest, colorVars, playerById, teamById, teamColor } from '../ui.tsx';

export function Results({ state, onLeave }: { state: ClientState; clockOffset: number; onLeave: () => void }) {
  const { room } = state;
  const results = room.results ?? [];
  const winner = results[0]?.valid ? teamById(room, results[0].teamId) : undefined;

  return (
    <main className="page stack">
      <header className="topbar" style={{ marginBottom: 0 }}>
        <span className="brand d">Results</span>
        <button className="btn" onClick={onLeave}>
          Back to start
        </button>
      </header>

      {winner ? (
        <section className="box winner" style={colorVars(teamColor(winner))}>
          <TeamCrest team={winner} size="lg" />
          <div>
            <h1>{winner.ownerName} wins!</h1>
            <p>
              {results[0].points} points from their XI, {formatCr(results[0].purseLeft)} left
            </p>
          </div>
        </section>
      ) : (
        <section className="box winner">
          <h1>No valid XI this time</h1>
        </section>
      )}

      <ol className="standings">
        {results.map((r, i) => {
          const team = teamById(room, r.teamId)!;
          return (
            <li key={r.teamId} className={`box standing ${r.valid ? '' : 'invalid'}`} style={colorVars(teamColor(team))}>
              <details open={i === 0}>
                <summary>
                  <span className="rank">{r.valid ? i + 1 : '–'}</span>
                  <TeamCrest team={team} />
                  <span className="who">
                    {team.ownerName}
                    <small>{formatCr(r.purseLeft)} left</small>
                  </span>
                  <span className="score">{r.valid ? `${r.points} pts` : 'Invalid XI'}</span>
                </summary>
                <div className="standing-body">
                  {!r.valid && (
                    <ul className="problems">
                      {r.problems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                  <div className="squad-rows">
                    {[...team.squad]
                      .sort((a, b) => Number(team.xi?.includes(b)) - Number(team.xi?.includes(a)))
                      .map((id) => (
                        <PoolRow key={id} room={room} player={playerById(room, id)!} bench={!team.xi?.includes(id)} />
                      ))}
                  </div>
                  <p className="muted" style={{ margin: 0 }}>
                    Faded players were on the bench.
                  </p>
                </div>
              </details>
            </li>
          );
        })}
      </ol>

      <PoolDrawer room={room} />
    </main>
  );
}
