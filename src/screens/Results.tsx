import { formatCr } from '../../shared/rules.ts';
import type { ClientState } from '../../shared/types.ts';
import { TeamBadge, playerById, teamById, teamColor } from '../ui.tsx';

export function Results({ state, onLeave }: { state: ClientState; clockOffset: number; onLeave: () => void }) {
  const { room } = state;
  const results = room.results ?? [];
  const winner = results[0]?.valid ? teamById(room, results[0].teamId) : undefined;

  return (
    <main className="results" style={{ '--glow': winner ? teamColor(winner) : '#2A3470' } as React.CSSProperties}>
      <header className="results-head">
        {winner ? (
          <>
            <TeamBadge team={winner} size="lg" />
            <h1>{winner.ownerName} wins</h1>
            <p className="lede">{results[0].points} points from their XI</p>
          </>
        ) : (
          <h1>No valid XI this time</h1>
        )}
      </header>

      <ol className="standings">
        {results.map((r, i) => {
          const team = teamById(room, r.teamId)!;
          return (
            <li key={r.teamId} className={r.valid ? '' : 'is-invalid'}>
              <details>
                <summary>
                  <span className="rank">{r.valid ? i + 1 : '–'}</span>
                  <TeamBadge team={team} />
                  <span className="team-owner">{team.ownerName}</span>
                  <span className="pts">{r.valid ? `${r.points} pts` : 'Invalid'}</span>
                  <span className="muted">{formatCr(r.purseLeft)} left</span>
                </summary>
                {!r.valid && (
                  <ul className="problems">
                    {r.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
                <ul className="squad-list">
                  {team.squad.map((id) => {
                    const p = playerById(room, id)!;
                    const inXI = team.xi?.includes(id);
                    return (
                      <li key={id} className={inXI ? '' : 'is-bench'}>
                        <span>
                          {p.name}
                          {p.overseas && <span className="os-mark"> ✈</span>}
                        </span>
                        <span className="muted">{inXI ? p.role : 'Bench'}</span>
                        <span className="num">{p.points}</span>
                        <span className="num muted">{formatCr(p.soldFor!)}</span>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>

      <button className="btn" onClick={onLeave}>
        Back to start
      </button>
    </main>
  );
}
