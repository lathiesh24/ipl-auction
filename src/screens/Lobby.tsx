import { useState } from 'react';
import { FRANCHISES } from '../../shared/franchises.ts';
import type { ClientState, Role, Rules, SheetSource } from '../../shared/types.ts';
import { ROLES } from '../../shared/types.ts';
import { send } from '../socket.ts';
import { ErrorLine, ROLE_LABEL } from '../ui.tsx';
import { PointsSheet } from './PointsSheet.tsx';

export function Lobby({ state, onLeave }: { state: ClientState; clockOffset: number; onLeave: () => void }) {
  const { room, you, isHost } = state;
  const [error, setError] = useState<string | null>(null);
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const me = room.teams.find((t) => t.id === you)!;

  const run = async (event: string, payload?: unknown) => {
    setError(null);
    const res = await send(event, payload);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
    return res;
  };

  const uploadCsv = async (csv: string) => {
    const res = await run('host:players', { csv });
    setCsvErrors(res.ok ? ((res.errors as string[] | undefined) ?? []) : []);
  };

  return (
    <main className="lobby">
      <header className="lobby-head">
        <div>
          <p className="muted">Share this code with your friends</p>
          <p className="room-code">{room.code}</p>
        </div>
        <button className="btn btn-quiet" onClick={onLeave}>
          Leave
        </button>
      </header>

      {isHost && (
        <section>
          <h2>Teams in this game</h2>
          <p className="muted">
            Choose the franchises playing. One friend joins per franchise
            {room.franchises.length > 0 && ` (${room.franchises.length} selected)`}.
          </p>
          <div className="chip-row">
            {FRANCHISES.map((f) => {
              const on = room.franchises.includes(f.code);
              return (
                <button
                  key={f.code}
                  className={`chip ${on ? 'is-on' : ''}`}
                  style={{ '--team': f.color } as React.CSSProperties}
                  aria-pressed={on}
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
        <h2>Pick your franchise</h2>
        {room.franchises.length === 0 && <p className="muted">The host hasn't chosen the teams yet.</p>}
        <div className="franchise-grid">
          {FRANCHISES.filter((f) => room.franchises.includes(f.code)).map((f) => {
            const owner = room.teams.find((t) => t.franchise === f.code);
            const mine = owner?.id === you;
            return (
              <button
                key={f.code}
                className={`franchise ${mine ? 'is-mine' : ''}`}
                style={{ '--team': f.color } as React.CSSProperties}
                disabled={!!owner && !mine}
                onClick={() => run('team:franchise', { franchise: f.code })}
              >
                <strong>{f.code}</strong>
                <span>{owner ? owner.ownerName : f.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h2>
          In the room ({room.teams.length}
          {room.franchises.length > 0 && ` of ${room.franchises.length}`})
        </h2>
        <ul className="people">
          {room.teams.map((t) => (
            <li key={t.id}>
              <span className={`dot ${t.connected ? 'on' : ''}`} />
              {t.ownerName}
              {t.id === room.hostTeamId && <em> host</em>}
              <span className="muted">{t.franchise ?? 'no franchise yet'}</span>
            </li>
          ))}
        </ul>
      </section>

      {isHost ? (
        <>
          <RulesForm rules={room.rules} onSave={(r) => run('host:rules', r)} />
          <SheetPicker state={state} run={run} csvErrors={csvErrors} uploadCsv={uploadCsv} />
        </>
      ) : (
        <RulesSummary rules={room.rules} sheet={sheetLabel(room.sheet)} />
      )}

      {room.players.length > 0 && (
        <p className="pool-note">
          {room.sheet.kind === 'mode'
            ? `${room.players.length} players drawn for ${room.franchises.length} teams. Points include this game's form, so they change every game.`
            : poolNote(room.players.length, room.franchises.length, room.rules.poolPerTeam)}
        </p>
      )}
      {room.players.length > 0 && <PointsSheet room={room} />}

      <footer className="lobby-foot">
        <ErrorLine message={error} />
        {isHost ? (
          <button className="btn btn-primary btn-big" onClick={() => run('host:start')}>
            Start auction
          </button>
        ) : (
          <p className="muted">
            {me.franchise ? `You are ${me.franchise}. Waiting for the host to start.` : 'Pick a franchise while you wait.'}
          </p>
        )}
      </footer>
    </main>
  );
}

function poolNote(sheet: number, teams: number, perTeam: number): string {
  if (!teams) return `The sheet has ${sheet} players. Pick the teams to see how many go to auction.`;
  const used = perTeam > 0 ? Math.min(sheet, teams * perTeam) : sheet;
  if (used === sheet) return `All ${sheet} players from the sheet go to auction with ${teams} teams.`;
  return `With ${teams} teams, ${used} of the sheet's ${sheet} players go to auction (${perTeam} per team, the top players of each role).`;
}

function sheetLabel(sheet: SheetSource): string {
  if (sheet.kind === 'csv') return "Host's own sheet";
  return sheet.mode.kind === 'season' ? `IPL ${sheet.mode.season} players` : 'Current IPL players';
}

function SheetPicker({
  state,
  run,
  csvErrors,
  uploadCsv,
}: {
  state: ClientState;
  run: (event: string, payload?: unknown) => Promise<unknown>;
  csvErrors: string[];
  uploadCsv: (csv: string) => Promise<void>;
}) {
  const { room, seasons } = state;
  const value = room.sheet.kind === 'csv' ? 'csv' : room.sheet.mode.kind === 'season' ? String(room.sheet.mode.season) : 'current';
  const latest = seasons.at(-1);
  const pick = (v: string) => {
    if (v === 'csv') return;
    run('host:mode', { mode: v === 'current' ? { kind: 'current' } : { kind: 'season', season: Number(v) } });
  };

  return (
    <section>
      <h2>Player sheet</h2>
      {seasons.length > 0 && (
        <div className="row sheet-row">
          <label className="field">
            <span>Players from</span>
            <select value={value} onChange={(e) => pick(e.target.value)}>
              <option value="current">Current IPL ({latest! - 1}–{latest})</option>
              {[...seasons].reverse().map((s) => (
                <option key={s} value={s}>
                  IPL {s} season
                </option>
              ))}
              {room.sheet.kind === 'csv' && <option value="csv">My own sheet (uploaded)</option>}
            </select>
          </label>
          {room.sheet.kind === 'mode' && room.franchises.length >= 2 && (
            <button className="btn btn-quiet" onClick={() => pick(value)}>
              Draw a new sheet
            </button>
          )}
        </div>
      )}
      {room.sheet.kind === 'mode' && room.franchises.length < 2 && (
        <p className="muted">Pick at least 2 teams above and the sheet is drawn automatically.</p>
      )}
      <details className="own-sheet">
        <summary>Use my own sheet instead</summary>
        <p className="muted">
          CSV with columns <code>name, role, overseas, base_price_lakh, points, set</code>. Role is WK, BAT, AR or BOWL. Sets run in
          sheet order; players inside a set come up in random order.
        </p>
        <label className="btn">
          Upload CSV
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) await uploadCsv(await file.text());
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
    </section>
  );
}

function RulesSummary({ rules, sheet }: { rules: Rules; sheet: string }) {
  return (
    <section>
      <h2>Rules</h2>
      <ul className="rules-list">
        <li>{sheet}</li>
        <li>Purse ₹{rules.purse / 100} Cr, squad up to {rules.maxSquad}</li>
        <li>
          Your best {rules.xiSize} count, max {rules.maxOverseasInXI} overseas in the XI
        </li>
        <li>XI needs at least {ROLES.map((r) => `${rules.roleMin[r]} ${r}`).join(', ')}</li>
        <li>{rules.timerSec}s on the clock, reset on every bid</li>
        <li>{rules.poolPerTeam > 0 ? `${rules.poolPerTeam} players per team go to auction` : 'The whole sheet goes to auction'}</li>
      </ul>
    </section>
  );
}

function RulesForm({ rules, onSave }: { rules: Rules; onSave: (r: Partial<Rules>) => void }) {
  const [draft, setDraft] = useState({
    purseCr: String(rules.purse / 100),
    maxSquad: String(rules.maxSquad),
    xiSize: String(rules.xiSize),
    maxOverseasInXI: String(rules.maxOverseasInXI),
    timerSec: String(rules.timerSec),
    poolPerTeam: String(rules.poolPerTeam),
    roleMin: Object.fromEntries(ROLES.map((r) => [r, String(rules.roleMin[r])])) as Record<Role, string>,
  });
  const num = (key: keyof typeof draft, label: string) => (
    <label className="field field-sm">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={draft[key] as string}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <section>
      <h2>Rules</h2>
      <div className="rules-grid">
        {num('purseCr', 'Purse (₹ Cr)')}
        {num('maxSquad', 'Max squad')}
        {num('xiSize', 'XI size')}
        {num('maxOverseasInXI', 'Max overseas in XI')}
        {num('timerSec', 'Timer (seconds)')}
        {num('poolPerTeam', 'Auction players per team (0 = all)')}
        {ROLES.map((r) => (
          <label key={r} className="field field-sm">
            <span>Min {ROLE_LABEL[r].toLowerCase()}s</span>
            <input
              inputMode="numeric"
              value={draft.roleMin[r]}
              onChange={(e) => setDraft({ ...draft, roleMin: { ...draft.roleMin, [r]: e.target.value } })}
            />
          </label>
        ))}
      </div>
      <button
        className="btn"
        onClick={() =>
          onSave({
            purse: Math.round(Number(draft.purseCr) * 100),
            maxSquad: Number(draft.maxSquad),
            xiSize: Number(draft.xiSize),
            maxOverseasInXI: Number(draft.maxOverseasInXI),
            timerSec: Number(draft.timerSec),
            poolPerTeam: Number(draft.poolPerTeam),
            roleMin: Object.fromEntries(ROLES.map((r) => [r, Number(draft.roleMin[r])])) as Record<Role, number>,
          })
        }
      >
        Save rules
      </button>
    </section>
  );
}
