import { useState } from 'react';
import { FRANCHISES } from '../../shared/franchises.ts';
import type { ClientState, SheetSource } from '../../shared/types.ts';
import { PoolDrawer } from '../pool.tsx';
import { RulesCard } from '../rules-ui.tsx';
import { startProblem } from '../../shared/rules.ts';
import { inviteLink, send } from '../socket.ts';
import { ConfirmButton, CopyButton, Crest, ErrorLine, Logo, ShareButton, colorVars, useFlashError } from '../ui.tsx';

type Run = (event: string, payload?: unknown) => Promise<{ ok: boolean; [k: string]: unknown }>;

export function Lobby({ state, onLeave }: { state: ClientState; clockOffset: number; onLeave: () => void }) {
  const { room, you, isHost } = state;
  const [error, setError] = useFlashError();
  const [starting, setStarting] = useState(false);
  const me = room.teams.find((t) => t.id === you)!;
  const blocker = startProblem(room);

  const run: Run = async (event, payload) => {
    setError(null);
    const res = await send(event, payload);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
    return res;
  };

  const waitingFor = room.franchises.length - room.teams.filter((t) => t.franchise).length;

  return (
    <main className="page stack">
      <header className="topbar" style={{ marginBottom: 0 }}>
        <span className="brand">
          <Logo size={34} />
        </span>
        <ConfirmButton label="Leave room" confirm="Tap again to leave" onConfirm={onLeave} />
      </header>

      <section className="box code-card">
        <div>
          <p>Room code</p>
          <div className="room-code d">{room.code}</div>
        </div>
        <div className="code-actions">
          <ShareButton text={`Join my IPL auction${me.franchise ? `, I'm ${me.franchise}` : ''}. Room ${room.code}:`} url={inviteLink(room.code)} />
          <CopyButton text={inviteLink(room.code)} label="Copy link" />
        </div>
      </section>

      {isHost && (
        <section>
          <h2 className="section-title">Teams in this game</h2>
          <p className="section-note">Pick the franchises playing. One friend joins per franchise.</p>
          <div className="franchise-chips">
            {FRANCHISES.map((f) => {
              const on = room.franchises.includes(f.code);
              return (
                <button
                  key={f.code}
                  className="franchise-chip"
                  style={colorVars(f.color)}
                  aria-pressed={on}
                  title={f.name}
                  onClick={() =>
                    run('host:franchises', {
                      franchises: on ? room.franchises.filter((c) => c !== f.code) : [...room.franchises, f.code],
                    })
                  }
                >
                  {f.code}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2 className="section-title">Pick your franchise</h2>
        {room.franchises.length === 0 ? (
          <p className="section-note">{isHost ? 'Pick the teams above first.' : 'The host is choosing the teams.'}</p>
        ) : (
          <div className="claim-grid">
            {FRANCHISES.filter((f) => room.franchises.includes(f.code)).map((f) => {
              const owner = room.teams.find((t) => t.franchise === f.code);
              const mine = owner?.id === you;
              return (
                <button
                  key={f.code}
                  className={`box claim ${mine ? 'is-mine' : ''} ${owner ? '' : 'is-free'}`}
                  style={colorVars(f.color)}
                  disabled={!!owner && !mine}
                  onClick={() => run('team:franchise', { franchise: f.code })}
                >
                  <Crest code={f.code} />
                  <span>
                    <strong>{f.name}</strong>
                    <small>{mine ? 'You' : owner ? owner.ownerName : 'Free, tap to pick'}</small>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="section-title">In the room</h2>
        <ul className="people">
          {room.teams.map((t) => (
            <li key={t.id}>
              <span className={`dot ${t.connected ? 'on' : ''}`} aria-label={t.connected ? 'online' : 'offline'} />
              {t.franchise && <Crest code={t.franchise} size="sm" />}
              {t.ownerName}
              {t.id === room.hostTeamId && <span className="host-tag">Host</span>}
            </li>
          ))}
        </ul>
      </section>

      <SheetSection state={state} run={run} />

      <RulesCard rules={room.rules} />

      <footer className="lobby-foot">
        <ErrorLine message={error} />
        {isHost ? (
          <>
            <p className="muted">
              {blocker
                ? waitingFor > 0 && room.franchises.length >= 2
                  ? `Waiting for ${waitingFor} more ${waitingFor === 1 ? 'friend' : 'friends'} to pick a franchise.`
                  : blocker
                : `Everyone is in. ${room.players.length} players ready.`}
            </p>
            <button
              className="btn btn-dark btn-big"
              disabled={Boolean(blocker) || starting}
              onClick={async () => {
                setStarting(true);
                await run('host:start');
                setStarting(false);
              }}
            >
              {starting ? 'Starting…' : 'Start auction'}
            </button>
          </>
        ) : (
          <p>{me.franchise ? `You are ${me.franchise}. Waiting for the host to start.` : 'Pick a franchise while you wait.'}</p>
        )}
      </footer>

      {room.players.length > 0 && <PoolDrawer room={room} />}
    </main>
  );
}

function sheetLabel(sheet: SheetSource): string {
  if (sheet.kind === 'csv') return "The host's own sheet";
  return sheet.mode.kind === 'season' ? `Players from the IPL ${sheet.mode.season} season` : 'Current IPL players';
}

function SheetSection({ state, run }: { state: ClientState; run: Run }) {
  const { room, seasons, isHost } = state;
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const value = room.sheet.kind === 'csv' ? 'csv' : room.sheet.mode.kind === 'season' ? String(room.sheet.mode.season) : 'current';
  const latest = seasons.at(-1);
  const pick = (v: string) => {
    if (v !== 'csv') run('host:mode', { mode: v === 'current' ? { kind: 'current' } : { kind: 'season', season: Number(v) } });
  };
  const upload = async (csv: string) => {
    const res = await run('host:players', { csv });
    setCsvErrors(res.ok ? ((res.errors as string[] | undefined) ?? []) : []);
  };
  const drawn = room.players.length > 0;

  return (
    <section>
      <h2 className="section-title">Players</h2>
      <div className="box sheet-card">
        {isHost && seasons.length > 0 ? (
          <div className="sheet-row">
            <label className="field">
              <span>Players from</span>
              <select value={value} onChange={(e) => pick(e.target.value)}>
                <option value="current">
                  Current IPL ({latest! - 1}–{latest})
                </option>
                {[...seasons].reverse().map((s) => (
                  <option key={s} value={s}>
                    IPL {s} season
                  </option>
                ))}
                {room.sheet.kind === 'csv' && <option value="csv">My own sheet (uploaded)</option>}
              </select>
            </label>
            {room.sheet.kind === 'mode' && drawn && (
              <button className="btn" onClick={() => pick(value)}>
                Draw new players
              </button>
            )}
          </div>
        ) : (
          <p className="pool-note">{sheetLabel(room.sheet)}</p>
        )}

        <p className="pool-note">
          {drawn
            ? `${room.players.length} players are in the pool. Tap Player pool to see everyone's points.`
            : room.sheet.kind === 'mode'
              ? 'The players are drawn once at least 2 teams are picked.'
              : 'Waiting for the host to upload a sheet.'}
        </p>
        {room.sheet.kind === 'mode' && drawn && (
          <p className="muted" style={{ margin: 0 }}>
            Points include this game's form, so they change every game.
          </p>
        )}

        {isHost && (
          <details className="own-sheet">
            <summary>Use my own sheet instead</summary>
            <p>
              A CSV with the columns <code>name, role, overseas, base_price_lakh, points, set</code>. Role is WK, BAT, AR or BOWL.
              Sets run in sheet order; players inside a set come up in a random order.
            </p>
            <label className="btn">
              Upload CSV
              <input
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) await upload(await file.text());
                  e.target.value = '';
                }}
              />
            </label>
            {csvErrors.length > 0 && (
              <ul className="error-list" role="alert">
                {csvErrors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </details>
        )}
      </div>
    </section>
  );
}
