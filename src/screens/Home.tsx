import { useEffect, useRef, useState } from 'react';
import { FRANCHISES } from '../../shared/franchises.ts';
import { DEFAULT_RULES, GAME_MODES, sameRules } from '../../shared/rules.ts';
import type { RoomPreview, Rules } from '../../shared/types.ts';
import { RulesButton, RulesEditor, rulesProblem, rulesSummary } from '../rules-ui.tsx';
import { clearInvite, inviteCode, savedName, send, session } from '../socket.ts';
import { Crest, ErrorLine, Logo, colorVars, franchiseColor } from '../ui.tsx';

type Step = 'landing' | 'create' | 'join';

export function Home() {
  const [name, setName] = useState(savedName.get);
  const [invite, setInvite] = useState(inviteCode);
  const [step, setStep] = useState<Step>(() => (inviteCode() ? 'join' : 'landing'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (next: Step) => {
    setError(null);
    if (next !== 'join') {
      clearInvite();
      setInvite('');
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

  const shared = { name, setName, busy, error, setError };

  if (step === 'create') return <CreateRoom {...shared} onBack={() => go('landing')} onCreate={(rules) => enter('room:create', { rules })} />;
  if (step === 'join') {
    return invite ? (
      <Invited {...shared} code={invite} onBack={() => go('landing')} onCreate={() => go('create')} onJoin={() => enter('room:join', { code: invite })} />
    ) : (
      <JoinRoom {...shared} onBack={() => go('landing')} onJoin={(code) => enter('room:join', { code })} />
    );
  }

  return (
    <div className="home">
      <nav className="home-nav">
        <Logo size={36} word={false} />
        <RulesButton
          rules={DEFAULT_RULES}
          label="How it works"
          finish={(close) => (
            <button
              className="btn btn-dark"
              onClick={() => {
                close();
                go('create');
              }}
            >
              Create a room
            </button>
          )}
        />
      </nav>

      <header className="hero">
        <div className="hero-copy">
          <h1 className="wordmark">
            IPL <br />
            Auction
          </h1>
          <p className="lede">Bid live against your friends for real IPL players.</p>
        </div>

        <div className="choices">
          <button className="box choice choice-create" onClick={() => go('create')}>
            <span className="choice-title d">Create a room</span>
            <span className="choice-text">Host a game and invite friends.</span>
            <span className="choice-go" aria-hidden>
              ▸
            </span>
          </button>
          <button className="box choice" onClick={() => go('join')}>
            <span className="choice-title d">Join a room</span>
            <span className="choice-text">Got a code from a friend?</span>
            <span className="choice-go" aria-hidden>
              ▸
            </span>
          </button>
          <div className="crest-strip" aria-hidden>
            {FRANCHISES.map((f) => (
              <Crest key={f.code} code={f.code} size="sm" />
            ))}
          </div>
        </div>
      </header>

      <section className="showcase" aria-label="What the auction looks like">
        <SampleLot />
        <div className="showcase-copy">
          <h2>Every bid, live</h2>
          <p>One player at a time. The clock starts over on every bid. When it hits zero, the player is yours.</p>
        </div>
      </section>
    </div>
  );
}

interface Shared {
  name: string;
  setName: (n: string) => void;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
}

/** The name input; `inputRef` lets a screen focus it when the player tries to go on without a name. */
function NameField({ name, setName, inputRef }: Pick<Shared, 'name' | 'setName'> & { inputRef?: React.Ref<HTMLInputElement> }) {
  return (
    <label className="field">
      <span>Your name</span>
      <input
        ref={inputRef}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={24}
        autoComplete="nickname"
        enterKeyHint="go"
        autoFocus={!name}
      />
    </label>
  );
}

/** Runs `action` if there is a name; otherwise points the player at the name field. */
function useNeedsName(name: string, setError: (e: string | null) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const guard = (action: () => void) => {
    if (name.trim()) return action();
    setError('Enter your name first');
    ref.current?.focus();
  };
  return { ref, guard };
}

function TopBar({ onBack }: { onBack: () => void }) {
  return (
    <nav className="home-nav">
      <Logo size={36} />
      <button className="btn" onClick={onBack}>
        Back
      </button>
    </nav>
  );
}

function JoinRoom({ name, setName, busy, error, setError, onBack, onJoin }: Shared & { onBack: () => void; onJoin: (code: string) => void }) {
  const [code, setCode] = useState('');
  const { ref, guard } = useNeedsName(name, setError);
  return (
    <div className="home">
      <TopBar onBack={onBack} />
      <form
        className="box home-card join-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) guard(() => (code.length === 6 ? onJoin(code) : setError('Enter the 6-character room code')));
        }}
      >
        <h1>Join a room</h1>
        <NameField name={name} setName={setName} inputRef={ref} />
        <label className="field">
          <span>Room code</span>
          <input
            className="code-input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            maxLength={6}
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            autoFocus={Boolean(name)}
          />
        </label>
        <ErrorLine message={error} />
        <button type="submit" className="btn btn-dark btn-big btn-wide" disabled={busy}>
          {busy ? 'Joining…' : 'Join room'}
        </button>
      </form>
    </div>
  );
}

/** Where an invite link lands: who invited you and to what, then one button. */
function Invited({
  name,
  setName,
  busy,
  error,
  setError,
  code,
  onBack,
  onCreate,
  onJoin,
}: Shared & { code: string; onBack: () => void; onCreate: () => void; onJoin: () => void }) {
  const [room, setRoom] = useState<RoomPreview | 'missing' | null>(null);
  const { ref, guard } = useNeedsName(name, setError);

  useEffect(() => {
    let current = true;
    send('room:preview', { code }).then((res) => {
      if (current) setRoom(res.ok ? (res.preview as RoomPreview) : 'missing');
    });
    return () => {
      current = false;
    };
  }, [code]);

  let body;
  if (room === null) {
    body = <p className="muted">Finding the room…</p>;
  } else if (room === 'missing' || room.phase !== 'lobby') {
    body = (
      <>
        <h1>{room === 'missing' ? "This room isn't open" : 'This auction has already started'}</h1>
        <p style={{ margin: 0 }}>
          {room === 'missing'
            ? 'The game has ended or the link is wrong. Ask your friend for a new link.'
            : `Ask ${room.hostName} to invite you to the next game.`}
        </p>
        <button type="button" className="btn btn-dark btn-big btn-wide" onClick={onCreate}>
          Create your own room
        </button>
      </>
    );
  } else {
    body = (
      <>
        <h1>{room.hostName} invited you</h1>
        <p style={{ margin: 0 }}>
          An IPL auction with friends: bid live for real players, then pick your best XI.
          <br />
          <strong>
            {room.mode}
            {room.seats > 0 && `, ${room.taken} of ${room.seats} seats taken`}
          </strong>
          <span className="muted"> · room {code}</span>
        </p>
        <NameField name={name} setName={setName} inputRef={ref} />
        <ErrorLine message={error} />
        <button type="submit" className="btn btn-dark btn-big btn-wide" disabled={busy}>
          {busy ? 'Joining…' : 'Take my seat'}
        </button>
      </>
    );
  }

  return (
    <div className="home">
      <TopBar onBack={onBack} />
      <form
        className="box home-card join-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) guard(onJoin);
        }}
      >
        {body}
      </form>
    </div>
  );
}

function CreateRoom({ name, setName, busy, error, setError, onBack, onCreate }: Shared & { onBack: () => void; onCreate: (rules: Rules) => void }) {
  const [mode, setMode] = useState(GAME_MODES[0]);
  const [rules, setRules] = useState<Rules>(() => structuredClone(GAME_MODES[0].rules));
  const [customising, setCustomising] = useState(false);
  const { ref, guard } = useNeedsName(name, setError);
  const problem = rulesProblem(rules);
  const custom = !sameRules(rules, mode.rules);

  return (
    <main className="page create-page">
      <TopBar onBack={onBack} />
      <h1 className="create-title">Create a room</h1>

      <form
        className="create-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !problem) guard(() => onCreate(rules));
        }}
      >
        <NameField name={name} setName={setName} inputRef={ref} />

        <div className="field">
          <span id="mode-label">Game</span>
          <div className="modes" role="radiogroup" aria-labelledby="mode-label">
            {GAME_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode.id === m.id}
                className="mode"
                onClick={() => {
                  setMode(m);
                  setRules(structuredClone(m.rules));
                }}
              >
                <b>{m.name}</b>
                <small>{m.blurb}</small>
              </button>
            ))}
          </div>
        </div>

        <details className="mode-details">
          <summary>{custom ? 'Your rules' : `What's in ${mode.name}?`}</summary>
          <p>{rulesSummary(rules)}</p>
        </details>

        {customising ? (
          <section className="box create-step">
            <div className="create-step-head">
              <h2>Rules</h2>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setRules(structuredClone(mode.rules));
                  setCustomising(false);
                }}
              >
                Reset to {mode.name}
              </button>
            </div>
            <RulesEditor rules={rules} base={mode.rules} onChange={setRules} />
          </section>
        ) : (
          <button type="button" className="link-btn" onClick={() => setCustomising(true)}>
            Customise the rules
          </button>
        )}

        <div className="create-foot">
          {problem && <p className="error">{problem}</p>}
          <ErrorLine message={error} />
          <button type="submit" className="btn btn-dark btn-big btn-wide" disabled={busy || Boolean(problem)}>
            {busy ? 'Creating…' : 'Create room'}
          </button>
          <small className="muted">Rules can't be changed after the room is created.</small>
        </div>
      </form>
    </main>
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
        <div className="lot-name d">Jasprit Bumrah</div>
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
