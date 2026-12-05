import { useCallback, useEffect, useRef, useState } from 'react';
import { formatCr, nextBidAmount, validateBid } from '../../shared/rules.ts';
import type { Lot, Player, Room, Team } from '../../shared/types.ts';
import { RESULT_PAUSE_MS, ROLES } from '../../shared/types.ts';
import type { GameProps } from '../App.tsx';
import { PoolDrawer } from '../pool.tsx';
import { RulesButton } from '../rules-ui.tsx';
import { send } from '../socket.ts';
import { ErrorLine, Logo, ROLE_LABEL, RoleTag, useFlashError, TeamCrest, colorVars, playerById, teamById, teamColor, useKey, useNow } from '../ui.tsx';

export function Auction({ state, clockOffset }: GameProps) {
  const { room, you, isHost } = state;
  const lot = room.current!;
  const player = playerById(room, lot.playerId)!;
  const leader = teamById(room, lot.leader);
  const me = teamById(room, you)!;
  const paused = lot.endsAt === null;
  const now = useNow(clockOffset, true);
  const [error, setError] = useFlashError();
  const [placing, setPlacing] = useState(false);

  const check = validateBid(room, you, now);
  const act = useCallback(
    async (event: string) => {
      setError(null);
      const res = await send(event);
      if (!res.ok) setError(res.error ?? 'Something went wrong');
    },
    [setError],
  );
  const bid = useCallback(async () => {
    setPlacing(true);
    await act('bid');
    setPlacing(false);
  }, [act]);

  const onSpace = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault();
      if (check.ok && !placing) bid();
    },
    [check.ok, placing, bid],
  );
  useKey('Space', onSpace);

  const outbidBy = useOutbid(lot, you, room);
  const leadColor = leader ? teamColor(leader) : '#16130e';

  return (
    <main className="page stack" style={{ '--lead': leadColor } as React.CSSProperties}>
      <header className="topbar" style={{ marginBottom: 0 }}>
        <span className="brand">
          <Logo size={34} />
        </span>
        <SetProgress room={room} player={player} queueLeft={state.queueLeft} />
        <span className="purse-chip">
          <TeamCrest team={me} size="sm" /> {formatCr(me.purseLeft)} left
        </span>
        <RulesButton rules={room.rules} />
      </header>

      <article className="box lot" aria-label="Player on the block">
        <div className="lot-tags">
          <span className="sticker">{ROLE_LABEL[player.role]}</span>
          {player.overseas && <span className="sticker sticker-soft">✈ Overseas</span>}
        </div>
        <h1 className="lot-name">{player.name}</h1>
        <div className="pts-badge">
          <b>{player.points}</b>
          <span>points</span>
        </div>
        <span className="lot-meta">
          Base price {formatCr(player.basePrice)}
          {player.note && <span className="lot-note">{player.note}</span>}
        </span>
      </article>

      <div className="box bidding">
        <div className="now-bid" aria-live="polite">
          <span className="label">{lot.bid === null ? 'Opening bid' : 'Current bid'}</span>
          <div className="price d">{formatCr(lot.bid ?? player.basePrice)}</div>
          <div className="leader">
            {leader ? (
              <>
                <TeamCrest team={leader} /> {leader.id === you ? 'You are leading' : `${leader.ownerName} is leading`}
              </>
            ) : (
              <span className="muted">No bids yet</span>
            )}
          </div>
          <Clock lot={lot} now={now} totalMs={room.rules.timerSec * 1000} breakMs={room.rules.setBreakSec * 1000} player={player} round={room.round} paused={paused} />
        </div>
        <BidFeed room={room} lot={lot} you={you} />
      </div>

      <div className="bid-wrap">
        {outbidBy && (
          <span className="outbid-tag" role="status">
            <TeamCrest team={outbidBy} size="sm" /> Outbid by {outbidBy.ownerName}!
          </span>
        )}
        <BidButton room={room} lot={lot} me={me} player={player} check={check} outbid={Boolean(outbidBy)} placing={placing} onBid={bid} />
        <ErrorLine message={error} />
      </div>

      {isHost && (
        <div className="host-bar">
          <span>Host</span>
          <button className="btn" onClick={() => act(paused ? 'host:resume' : 'host:pause')}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button className="btn" onClick={() => act('host:skip')}>
            Skip player
          </button>
        </div>
      )}

      <div className="lower">
        <MySquad room={room} me={me} />
        <Leaderboard room={room} you={you} leaderId={lot.leader} />
      </div>

      <SoldBurst room={room} lot={lot} now={now} />
      <PoolDrawer room={room} />
    </main>
  );
}

function SetProgress({ room, player, queueLeft }: { room: Room; player: Player; queueLeft: number }) {
  if (room.round === 2) return <span className="sets">Accelerated round, {queueLeft} to go</span>;
  const m = /^Set (\d+) of (\d+)$/.exec(player.set);
  if (!m) return <span className="sets">{player.set || 'Auction'}, {queueLeft} to go</span>;
  const [at, of] = [Number(m[1]), Number(m[2])];
  return (
    <span className="sets" aria-label={`Set ${at} of ${of}`}>
      Set {at} of {of}
      <ol aria-hidden>
        {Array.from({ length: of }, (_, i) => (
          <li key={i} className={i + 1 < at ? 'done' : i + 1 === at ? 'now' : ''} />
        ))}
      </ol>
    </span>
  );
}

/** Draining bar with the auctioneer's calls: "Going once" at 5 s, "Going twice" at 3 s. */
function Clock({
  lot,
  now,
  totalMs,
  breakMs,
  player,
  round,
  paused,
}: {
  lot: Lot;
  now: number;
  totalMs: number;
  breakMs: number;
  player: Player;
  round: number;
  paused: boolean;
}) {
  const preOpen = now < lot.startsAt;
  if (preOpen && lot.newSet && !paused && breakMs > 0) {
    const left = lot.startsAt - now;
    const what = round === 2 ? 'Accelerated round' : player.set;
    return (
      <div className="clock" role="timer">
        <div className="clock-top">
          <span className="call">{what} starts in</span>
          <span className="clock-secs">{Math.ceil(left / 1000)}s</span>
        </div>
        <div className="bar" aria-hidden>
          <i style={{ transform: `scaleX(${Math.min(1, left / breakMs)})` }} />
        </div>
      </div>
    );
  }
  const remaining = paused ? (lot.pausedRemainingMs ?? totalMs) : Math.min(totalMs, Math.max(0, lot.endsAt! - now));
  let stage = '';
  let call: string;
  if (paused) call = 'Paused by host';
  else if (preOpen) call = 'Up next';
  else if (remaining <= 3000) [stage, call] = ['twice', lot.bid === null ? 'Last call…' : 'Going twice…'];
  else if (remaining <= 5000) [stage, call] = ['once', lot.bid === null ? 'Any bids?' : 'Going once…'];
  else call = 'Bidding open';
  return (
    <div className={`clock ${stage}`} role="timer">
      <div className="clock-top">
        <span key={call} className="call pop">
          {call}
        </span>
        <span className="clock-secs">{Math.ceil(remaining / 1000)}s</span>
      </div>
      <div className="bar" aria-hidden>
        <i style={{ transform: `scaleX(${remaining / totalMs})` }} />
      </div>
    </div>
  );
}

function BidFeed({ room, lot, you }: { room: Room; lot: Lot; you: string }) {
  return (
    <div className="feed">
      <h2>Bids</h2>
      {lot.bids.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Nobody has bid on this player yet.
        </p>
      ) : (
        <ol>
          {lot.bids.map((b, i) => {
            const t = teamById(room, b.teamId);
            return (
              <li key={`${b.amount}-${i}`}>
                <TeamCrest team={t} size="sm" />
                <span>{b.teamId === you ? 'You' : t?.ownerName}</span>
                <span>{formatCr(b.amount)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function BidButton({
  room,
  lot,
  me,
  player,
  check,
  outbid,
  placing,
  onBid,
}: {
  room: Room;
  lot: Lot;
  me: Team;
  player: Player;
  check: ReturnType<typeof validateBid>;
  outbid: boolean;
  placing: boolean;
  onBid: () => void;
}) {
  const next = nextBidAmount(lot.bid, player.basePrice);
  if (check.ok && placing) {
    return (
      <button className="bid blocked" disabled aria-busy="true">
        <span>
          <span className="amt">Placing bid…</span>
          <small>{formatCr(next)}</small>
        </span>
      </button>
    );
  }
  if (check.ok) {
    return (
      <button className={`bid ${outbid ? 'outbid' : ''}`} onClick={onBid}>
        <span>
          <span className="amt">Bid {formatCr(next)}</span>
          <small>{formatCr(me.purseLeft - next)} left if you win</small>
        </span>
        <kbd>Space</kbd>
      </button>
    );
  }
  let cls = 'blocked';
  let title = check.reason;
  let sub = '';
  if (lot.leader === me.id) [cls, title, sub] = ['leading', "You're leading", `at ${formatCr(lot.bid!)}, hold tight`];
  else if (me.squad.length >= room.rules.maxSquad) [title, sub] = ['Squad full', `You have ${me.squad.length} of ${room.rules.maxSquad} players`];
  else if (next > me.purseLeft) [title, sub] = ["Can't afford", `Next bid ${formatCr(next)}, you have ${formatCr(me.purseLeft)}`];
  else if (lot.endsAt === null) [title, sub] = ['Paused', 'The host paused the auction'];
  else if (check.reason === 'Bidding has not opened yet')
    [title, sub] = ['Get ready', lot.newSet ? 'Break between sets: check your squad and plan' : 'Bidding opens in a moment'];
  return (
    <button className={`bid ${cls}`} disabled>
      <span>
        <span className="amt">{title}</span>
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}

/** Every team ranked by the points of the players bought so far, with squad space, overseas count and purse. */
function Leaderboard({ room, you, leaderId }: { room: Room; you: string; leaderId: string | null }) {
  const rows = room.teams
    .map((t) => {
      const squad = t.squad.map((id) => playerById(room, id)!);
      return { t, points: squad.reduce((n, p) => n + p.points, 0), overseas: squad.filter((p) => p.overseas).length };
    })
    .sort((a, b) => b.points - a.points || b.t.purseLeft - a.t.purseLeft);
  return (
    <section className="team-list" aria-label="Leaderboard">
      <h2 className="board-title">Leaderboard</h2>
      {rows.map(({ t, points, overseas }, i) => (
        <div
          key={t.id}
          className={`box team-row ${t.id === leaderId ? 'leading' : ''} ${t.id === you ? 'is-you' : ''}`}
          style={colorVars(teamColor(t))}
        >
          <span className="board-rank d">{i + 1}</span>
          <TeamCrest team={t} />
          <div className="board-who">
            <strong>
              {t.id === you ? 'You' : t.ownerName}
              {!t.connected && <span className="muted"> (offline)</span>}
            </strong>
            <small>
              {t.squad.length}/{room.rules.maxSquad} players, ✈ {overseas}, {formatCr(t.purseLeft)} left
            </small>
          </div>
          <div className="money">
            {points}
            <small>pts</small>
          </div>
        </div>
      ))}
      <p className="muted board-note">Points of all players bought. Only your XI scores at the end.</p>
    </section>
  );
}

function MySquad({ room, me }: { room: Room; me: Team }) {
  const squad = me.squad.map((id) => playerById(room, id)!);
  return (
    <section className="box mine" aria-label="Your squad">
      <div className="mine-head">
        <TeamCrest team={me} />
        <div>
          <strong>Your squad</strong>
          <small>
            {squad.length} of {room.rules.maxSquad} players, {squad.reduce((n, p) => n + p.points, 0)} pts in total
          </small>
        </div>
        <div className="money">
          {formatCr(me.purseLeft)}
          <small>left</small>
        </div>
      </div>
      <div className="counts">
        {ROLES.map((r) => (
          <div className="count" key={r}>
            <b>{squad.filter((p) => p.role === r).length}</b>
            <span>{r}</span>
          </div>
        ))}
        <div className="count">
          <b>{squad.filter((p) => p.overseas).length}</b>
          <span>✈</span>
        </div>
      </div>
      {squad.length === 0 ? (
        <p className="muted my-empty">Players you buy show up here.</p>
      ) : (
        <ol className="my-list" aria-label="Players you bought, newest first">
          {[...squad].reverse().map((p) => (
            <li key={p.id} className="row">
              <b>{p.name}</b>
              <span className="pts">{p.points}</span>
              <small>
                <RoleTag role={p.role} />
                {p.overseas && '✈'} {formatCr(p.soldFor!)}
              </small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Shows "Outbid by …" for a moment when you lose the lead on the current player. */
function useOutbid(lot: Lot, you: string, room: Room): Team | undefined {
  const prev = useRef({ playerId: lot.playerId, leader: lot.leader });
  const [by, setBy] = useState<{ teamId: string; at: number } | null>(null);
  useEffect(() => {
    const p = prev.current;
    if (p.playerId === lot.playerId && p.leader === you && lot.leader && lot.leader !== you) {
      setBy({ teamId: lot.leader, at: Date.now() });
    }
    if (p.playerId !== lot.playerId || lot.leader === you) setBy(null);
    prev.current = { playerId: lot.playerId, leader: lot.leader };
  }, [lot.playerId, lot.leader, you]);
  useEffect(() => {
    if (!by) return;
    const t = setTimeout(() => setBy(null), 2500);
    return () => clearTimeout(t);
  }, [by]);
  return by ? teamById(room, by.teamId) : undefined;
}

/** The comic "SOLD!" slam, shown while the next player is waiting to open. Clicks pass through it. */
function SoldBurst({ room, lot, now }: { room: Room; lot: Lot; now: number }) {
  const result = room.lastResult;
  // The result shows for the result pause; a longer set break continues without it.
  const shownUntil = Math.min(lot.startsAt, lot.startsAt - room.rules.setBreakSec * 1000 * Number(lot.newSet) + RESULT_PAUSE_MS);
  if (!result || now >= shownUntil) return null;
  const p = playerById(room, result.playerId);
  const buyer = teamById(room, result.teamId);
  if (!p) return null;
  return (
    <div className="burst-layer" role="status" aria-live="assertive">
      <div className={`burst ${buyer ? '' : 'unsold'}`} key={`${result.playerId}-${room.history.length}`} style={buyer ? colorVars(teamColor(buyer)) : undefined}>
        <div className="burst-inner">
          <div className="burst-text">
            <span className="burst-word">{buyer ? 'Sold!' : 'Unsold'}</span>
            <span className="burst-line">
              {buyer ? (
                <>
                  <TeamCrest team={buyer} size="sm" /> {p.name} to {buyer.ownerName} for {formatCr(result.price!)}
                </>
              ) : (
                room.round === 1 ? `${p.name} comes back in the accelerated round` : `Nobody bought ${p.name}`
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
