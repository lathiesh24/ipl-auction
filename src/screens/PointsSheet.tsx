import { useState } from 'react';
import { formatCr } from '../../shared/rules.ts';
import type { Room } from '../../shared/types.ts';
import { TeamBadge, teamById } from '../ui.tsx';

export function PointsSheet({ room, collapsible = false }: { room: Room; collapsible?: boolean }) {
  const [open, setOpen] = useState(!collapsible);
  const hasSets = room.players.some((p) => p.set);
  return (
    <section className="sheet">
      <div className="sheet-head">
        <h2>Points sheet ({room.players.length} players)</h2>
        {collapsible && (
          <button className="btn btn-quiet" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {open && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Player</th>
                {hasSets && <th>Set</th>}
                <th>Role</th>
                <th className="num">Base</th>
                <th className="num">Points</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {room.players.map((p) => (
                <tr key={p.id} className={p.id === room.current?.playerId ? 'is-live' : ''}>
                  <td>
                    {p.name}
                    {p.overseas && <span className="os-mark" title="Overseas"> ✈</span>}
                  </td>
                  {hasSets && <td className="muted">{p.set}</td>}
                  <td>{p.role}</td>
                  <td className="num">{formatCr(p.basePrice)}</td>
                  <td className="num strong">{p.points}</td>
                  <td>
                    {p.status === 'sold' ? (
                      <span className="sold-cell">
                        <TeamBadge team={teamById(room, p.soldTo)} size="sm" /> {formatCr(p.soldFor!)}
                      </span>
                    ) : p.id === room.current?.playerId ? (
                      'On the block'
                    ) : p.status === 'unsold' ? (
                      'Unsold'
                    ) : (
                      ''
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
