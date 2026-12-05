import { useState } from 'react';
import { FRANCHISES } from '../../shared/franchises.ts';
import { DEFAULT_RULES, GAME_MODES } from '../../shared/rules.ts';
import type { Rules } from '../../shared/types.ts';
import { RulesButton, RulesEditor, rulesProblem, rulesSummary } from '../rules-ui.tsx';
import { clearInvite, inviteCode, savedName, send, session } from '../socket.ts';
import { Crest, ErrorLine, Logo, colorVars, franchiseColor } from '../ui.tsx';

type Step = 'landing' | 'create' | 'join';

export function Home() {
  const [name, setName] = useState(savedName.get);
  const [code, setCode] = useState(inviteCode);
  const [step, setStep] = useState<Step>(() => (inviteCode() ? 'join' : 'landing'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (next: Step) => {
    setError(null);
    if (next === 'landing') {
      clearInvite();
      setCode('');
    }
    setStep(next);
  };

  const enter = async (event: 'room:create' | 'room:join', extra: object) => {
    setBusy(true);
    setError(null);
    const res = await send(event, { name, ...extra });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Could not enter the room');
    savedName.set(name);
    clearInvite();
    session.set({ code: String(res.code), token: String(res.token) });
  };

  const nameField = (
    <label className="field">
      <span>Your name</span>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" autoFocus={!name} />
    </label>
  );

  if (step === 'create') {
    return (
      <CreateRoom
        nameField={nameField}
        named={name.trim().length > 0}
        busy={busy}
        error={error}
        onBack={() => go('landing')}
        onCreate={(rules) => enter('room:create', { rules })}
      />
    );
  }

  if (step === 'join') {
    const ready = name.trim().length > 0 && code.length === 6;
    return (
      <div className="home">
        <nav className="home-nav">
          <Logo size={36} />
          <button className="btn" onClick={() => go('landing')}>
            Back
          </button>
        </nav>
        <form
          className="box home-card join-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) enter('room:join', { code });
          }}
        >
          <h1>Join a room</h1>
          <p className="muted" style={{ margin: 0 }}>
            {inviteCode() ? 'A friend invited you. Enter your name to take a seat.' : 'Ask the host for the six-letter room code.'}
          </p>
          {nameField}
          <label className="field">
            <span>Room code</span>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              maxLength={6}
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus={Boolean(name) && !code}
            />
          </label>
          <button type="submit" className="btn btn-dark btn-big" disabled={busy || !ready}>
            {busy ? 'Joining…' : 'Join room'}
          </button>
          <ErrorLine message={error} />
        </form>
      </div>
    );
  }

  return (
    <div className="home">
      <nav className="home-nav">
        <Logo size={36} />
        <RulesButton rules={DEFAULT_RULES} label="How it works" />
      </nav>

      <header className="hero">
        <div className="hero-copy">
          <h1 className="wordmark">
            IPL
            <br />
            Auction
          </h1>
          <p className="lede">
            Run the auction with your friends. Every friend owns a franchise, bids live for real IPL players, then picks an XI.
            Most points wins.
          </p>
          <div className="crest-strip" aria-label="Franchises">
            {FRANCHISES.map((f) => (
              <Crest key={f.code} code={f.code} />
            ))}
          </div>
        </div>

        <div className="choices">
          <button className="box choice choice-create" onClick={() => go('create')}>
            <span className="choice-title d">Create a room</span>
            <span className="choice-text">You're the host. Set the rules, pick the teams, and send friends an invite link.</span>
            <span className="choice-go" aria-hidden>
              ▸
            </span>
          </button>
          <button className="box choice" onClick={() => go('join')}>
            <span className="choice-title d">Join a room</span>
            <span className="choice-text">Got a code or a link from a friend? Take your seat at the table.</span>
            <span className="choice-go" aria-hidden>
              ▸
            </span>
          </button>
        </div>
      </header>

      <section className="showcase" aria-label="What the auction looks like">
        <SampleLot />
        <div className="showcase-copy">
          <h2>Every bid, live</h2>
          <p>
            One player at a time. Tap Bid, beat your friends, and watch the clock: it starts over on every bid. When it hits zero,
            the player is yours.
          </p>
          <p>Nobody knows who comes up next, so save some money for the stars.</p>
        </div>
      </section>
    </div>
  );
}

/** A still of a lot in progress, to show what the game looks like. */
function SampleLot() {
  const mi = franchiseColor('MI');
  return (
    <div className="sample" aria-hidden style={{ '--lead': mi } as React.CSSProperties}>
      <div className="box lot">
        <div className="lot-tags">
          <span className="sticker">Bowler</span>
        </div>
        <div className="lot-name">Jasprit Bumrah</div>
        <div className="pts-badge">
          <b>91</b>
          <span>points</span>
        </div>
        <span className="lot-meta">Base price ₹2 Cr</span>
      </div>
      <div className="box sample-bid">
        <div className="leader" style={colorVars(mi)}>
          <Crest code="MI" /> ₹14.5 Cr, Rohan is leading
        </div>
        <div className="clock once">
          <div className="clock-top">
            <span className="call">Going once…</span>
            <span className="clock-secs">4s</span>
          </div>
          <div className="bar">
            <i style={{ transform: 'scaleX(0.3)' }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function CreateRoom({
  nameField,
  named,
  busy,
  error,
  onBack,
  onCreate,
}: {
  nameField: React.ReactNode;
  named: boolean;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onCreate: (rules: Rules) => void;
}) {
  const [rules, setRules] = useState<Rules>(() => structuredClone(DEFAULT_RULES));
  const [customising, setCustomising] = useState(false);
  const problem = rulesProblem(rules);
  const mode = GAME_MODES.find((m) => JSON.stringify(m.rules) === JSON.stringify(rules));
  return (
    <main className="page create-page">
      <nav className="home-nav">
        <Logo size={36} />
        <button className="btn" onClick={onBack}>
          Back
        </button>
      </nav>
      <h1 className="create-title">Create a room</h1>

      <form
        className="create-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (named && !problem && !busy) onCreate(rules);
        }}
      >
        <section className="box create-step">
          <h2>1. Your name</h2>
          {nameField}
        </section>

        <section className="box create-step">
          <div className="create-step-head">
            <h2>2. Rules</h2>
            {customising ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRules(structuredClone(DEFAULT_RULES));
                  setCustomising(false);
                }}
              >
                Use standard rules
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => setCustomising(true)}>
                Customise
              </button>
            )}
          </div>
          <div className="modes" role="radiogroup" aria-label="Game mode">
            {GAME_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode?.id === m.id}
                className="mode"
                onClick={() => setRules(structuredClone(m.rules))}
              >
                <b>{m.name}</b>
                <small>{m.blurb}</small>
              </button>
            ))}
          </div>
          {customising ? (
            <RulesEditor rules={rules} onChange={setRules} />
          ) : (
            <p className="rules-summary">
              <strong>{mode ? `${mode.name}: ` : 'Your rules: '}</strong>
              {rulesSummary(rules)}
            </p>
          )}
          <p className="muted create-note">Everyone sees the rules before the auction. They can't be changed once the room exists.</p>
        </section>

        <div className="create-foot">
          {problem && <p className="error">{problem}</p>}
          {!problem && !named && <p className="muted">Enter your name to continue.</p>}
          <ErrorLine message={error} />
          <button type="submit" className="btn btn-dark btn-big" disabled={busy || !named || Boolean(problem)}>
            {busy ? 'Creating…' : 'Create room'}
          </button>
        </div>
      </form>
    </main>
  );
}
