import { useState } from 'react';
import { send, session } from '../socket.ts';
import { ErrorLine } from '../ui.tsx';

export function Home() {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = async (event: 'room:create' | 'room:join') => {
    setBusy(true);
    setError(null);
    const res = await send(event, { name, code });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Could not enter the room');
    session.set({ code: String(res.code), token: String(res.token) });
  };

  return (
    <main className="home">
      <header className="home-head">
        <h1 className="wordmark">
          <span>IPL</span>
          <span>Auction</span>
        </h1>
        <p className="lede">Bid for players with your friends. Pick your best XI. Most points wins.</p>
      </header>

      <form className="home-form" onSubmit={(e) => e.preventDefault()}>
        <label className="field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" />
        </label>

        <button type="button" className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => go('room:create')}>
          Create room
        </button>

        <div className="or">or join a friend's room</div>

        <div className="join-row">
          <label className="field">
            <span>Room code</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={6}
              className="code-input"
              autoCapitalize="characters"
            />
          </label>
          <button
            type="submit"
            className="btn"
            disabled={busy || !name.trim() || code.trim().length !== 6}
            onClick={() => go('room:join')}
          >
            Join room
          </button>
        </div>
        <ErrorLine message={error} />
      </form>
    </main>
  );
}
