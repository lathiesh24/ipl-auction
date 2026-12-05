import { useCallback, useState } from 'react';
import { formatCr } from '../shared/rules.ts';
import type { Player, Role, Room } from '../shared/types.ts';
import { ROLES } from '../shared/types.ts';
import { Crest, RoleTag, colorVars, teamById, teamColor, useKey } from './ui.tsx';

type Filter = 'all' | 'open' | Role;

/**
 * The whole player pool with points, in a drawer from the right. A tab on the right edge opens it;
 * ✕, Esc or a click outside closes it; P toggles it. The player on the block is pinned to the top.
 */
export function PoolDrawer({ room }: { room: Room }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  useKey('p', toggle);
  useKey('P', toggle);
  useKey('Escape', close, open);

  const liveId = room.current?.playerId ?? null;
  const q = query.trim().toLowerCase();
  const list = room.players
    .filter((p) => (filter === 'all' ? true : filter === 'open' ? p.status !== 'sold' : p.role === filter))
    .filter((p) => p.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.id === liveId) - Number(a.id === liveId));

  return (
    <>
      <button className="pool-tab" onClick={toggle} aria-expanded={open} aria-controls="pool-drawer">
        Player pool <span aria-hidden>◂</span>
      </button>
      {open && (
        <>
          <div className="scrim" onClick={close} />
          <aside className="drawer" id="pool-drawer" aria-label="Player pool">
            <div className="drawer-head">
              <h2>Player pool</h2>
              <span>{room.players.length} players</span>
              <button className="icon-btn" onClick={close} aria-label="Close player pool">
                ✕
              </button>
            </div>
            <input
              className="search"
              placeholder="Search players"
              aria-label="Search players"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="chips" role="group" aria-label="Filter players">
              {(['all', ...ROLES, 'open'] as Filter[]).map((f) => (
                <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'All' : f === 'open' ? 'Not sold' : f}
                </button>
              ))}
            </div>
            <div className="rows">
              {list.length ? list.map((p) => <PoolRow key={p.id} room={room} player={p} live={p.id === liveId} />) : <p className="empty">No players match.</p>}
            </div>
          </aside>
        </>
      )}
    </>
  );
}

export function PoolRow({ room, player: p, live, bench }: { room: Room; player: Player; live?: boolean; bench?: boolean }) {
  const buyer = p.status === 'sold' ? teamById(room, p.soldTo) : undefined;
  return (
    <div
      className={`row ${live ? 'live' : buyer ? 'sold' : ''} ${bench ? 'bench' : ''}`}
      style={buyer ? colorVars(teamColor(buyer)) : undefined}
    >
      <b>{p.name}</b>
      <span className="pts">{p.points}</span>
      <small>
        {live ? (
          'On the block now'
        ) : buyer ? (
          <>
            <Crest code={buyer.franchise} size="sm" /> {formatCr(p.soldFor!)}
          </>
        ) : (
          <>
            <RoleTag role={p.role} />
            {p.overseas && '✈ overseas'}
            {p.status === 'unsold' && 'Unsold'}
          </>
        )}
      </small>
    </div>
  );
}
