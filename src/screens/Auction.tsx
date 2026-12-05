import { useState } from 'react';
import { formatCr, nextBidAmount, validateBid } from '../../shared/rules.ts';
import type { GameProps } from '../App.tsx';
import { send } from '../socket.ts';
import { ErrorLine, PlayerTags, TeamBadge, playerById, teamById, teamColor, useNow } from '../ui.tsx';
import { PointsSheet } from './PointsSheet.tsx';

export function Auction({ state, clockOffset }: GameProps) {
  const { room, you, isHost } = state;
  const lot = room.current!;
  const player = playerById(room, lot.playerId)!;
  const leader = teamById(room, lot.leader);
  const me = teamById(room, you)!;
  const paused = lot.endsAt === null;
  const now = useNow(clockOffset, !paused);
  const totalMs = room.rules.timerSec * 1000;
  const remainingMs = paused ? (lot.pausedRemainingMs ?? totalMs) : Math.max(0, lot.endsAt! - now);
  const [error, setError] = useState<string | null>(null);

  const check = validateBid(room, you);
  const nextAmount = nextBidAmount(lot.bid, player.basePrice);
  const last = room.lastResult;
  const lastPlayer = playerById(room, last?.playerId ?? null);

  const act = async (event: string) => {
    setError(null);
    const res = await send(event);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
  };

  return (
    <main className="auction" style={{ '--glow': leader ? teamColor(leader) : '#2A3470' } as React.CSSProperties}>
      <div className="timer-track" aria-hidden>
        <div
          className={`timer-fill ${remainingMs < 5000 ? 'is-low' : ''}`}
          style={{ transform: `scaleX(${remainingMs / totalMs})` }}
        />
      </div>

      <header className="auction-head">
        <span className="room-chip">{room.code}</span>
        <span className="muted">
          {room.round === 2 ? 'Unsold round' : player.set || 'Main round'}, {state.queueLeft} to go
        </span>
        <span className="purse-chip">
          <TeamBadge team={me} size="sm" /> {formatCr(me.purseLeft)} · {me.squad.length}/{room.rules.maxSquad}
        </span>
      </header>

      {last && lastPlayer && (
        <div key={`${last.playerId}-${room.history.length}`} className={`last-result ${last.teamId ? 'sold' : 'unsold'}`}>
          {last.teamId ? (
            <>
              <span className="stamp">Sold</span> {lastPlayer.name} to <TeamBadge team={teamById(room, last.teamId)} size="sm" />{' '}
              for {formatCr(last.price!)}
            </>
          ) : (
            <>
              <span className="stamp">Unsold</span> {lastPlayer.name}
            </>
          )}
        </div>
      )}

      <section className="lot">
        <div className="lot-card">
          {player.set && room.round === 1 && <p className="set-name">{player.set}</p>}
          <PlayerTags player={player} />
          <h1 className="lot-name">{player.name}</h1>
          <dl className="lot-stats">
            <div>
              <dt>Points</dt>
              <dd>{player.points}</dd>
            </div>
            <div>
              <dt>Base price</dt>
              <dd>{formatCr(player.basePrice)}</dd>
            </div>
          </dl>
        </div>

        <div className="bid-panel" aria-live="polite">
          <p className="bid-label">{lot.bid === null ? 'No bids yet' : 'Current bid'}</p>
          <p className="bid-amount">{lot.bid === null ? formatCr(player.basePrice) : formatCr(lot.bid)}</p>
          <p className="bid-leader">
            {leader ? (
              <>
                <TeamBadge team={leader} size="lg" /> {leader.ownerName}
              </>
            ) : (
              'Opening bid'
            )}
          </p>
          <p className={`clock ${remainingMs < 5000 ? 'is-low' : ''}`}>
            {paused ? 'Paused' : `${Math.ceil(remainingMs / 1000)}s`}
          </p>
        </div>

        <button className="paddle" disabled={!check.ok} onClick={() => act('bid')}>
          {check.ok ? (
            <>
              Bid <strong>{formatCr(nextAmount)}</strong>
            </>
          ) : (
            check.reason
          )}
        </button>
        <ErrorLine message={error} />

        {isHost && (
          <div className="host-bar">
            <button className="btn btn-quiet" onClick={() => act(paused ? 'host:resume' : 'host:pause')}>
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button className="btn btn-quiet" onClick={() => act('host:skip')}>
              Skip player
            </button>
            <button className="btn btn-quiet" disabled={!room.history.length} onClick={() => act('host:undo')}>
              Undo last sale
            </button>
          </div>
        )}
      </section>

      <section className="teams">
        <h2>Teams</h2>
        <ul>
          {room.teams.map((t) => (
            <li key={t.id} className={t.id === lot.leader ? 'is-leading' : ''}>
              <TeamBadge team={t} />
              <span className="team-owner">
                {t.ownerName}
                {!t.connected && <span className="muted"> (offline)</span>}
              </span>
              <span className="team-purse">{formatCr(t.purseLeft)}</span>
              <span className="muted">
                {t.squad.length}/{room.rules.maxSquad}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="my-squad">
        <h2>Your squad</h2>
        {me.squad.length === 0 ? (
          <p className="muted">No players yet.</p>
        ) : (
          <ul className="squad-list">
            {me.squad.map((id) => {
              const p = playerById(room, id)!;
              return (
                <li key={id}>
                  <span>
                    {p.name}
                    {p.overseas && <span className="os-mark"> ✈</span>}
                  </span>
                  <span className="muted">{p.role}</span>
                  <span className="num">{p.points}</span>
                  <span className="num muted">{formatCr(p.soldFor!)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PointsSheet room={room} collapsible />
    </main>
  );
}
