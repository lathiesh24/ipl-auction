import { useEffect, useState } from 'react';
import type { ClientState } from '../shared/types.ts';
import { send, session, socket } from './socket.ts';
import { Home } from './screens/Home.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Auction } from './screens/Auction.tsx';
import { PickXI } from './screens/PickXI.tsx';
import { Results } from './screens/Results.tsx';
import { FeedbackButton } from './ui.tsx';

export interface GameProps {
  state: ClientState;
  clockOffset: number;
}

export function App() {
  const [state, setState] = useState<ClientState | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [connected, setConnected] = useState(socket.connected);
  const [resuming, setResuming] = useState(() => session.get() !== null);

  useEffect(() => {
    const onState = (s: ClientState) => {
      setClockOffset(s.serverNow - Date.now());
      setState(s);
    };
    const onConnect = async () => {
      setConnected(true);
      const saved = session.get();
      if (!saved) return;
      const res = await send('room:resume', saved);
      if (!res.ok) {
        session.clear();
        setState(null);
      }
      setResuming(false);
    };
    const onDisconnect = () => setConnected(false);
    socket.on('state', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('state', onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  // Brief drops reconnect on their own; only say so when it lasts.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (connected) return setOffline(false);
    const t = setTimeout(() => setOffline(true), 2000);
    return () => clearTimeout(t);
  }, [connected]);

  const phase = state?.room.phase;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [phase]);

  const leave = () => {
    session.clear();
    setState(null);
    socket.disconnect().connect();
  };

  let screen;
  if (!state) screen = resuming ? <p className="center-note">Reconnecting to your room…</p> : <Home />;
  else if (state.room.phase === 'lobby') screen = <Lobby state={state} clockOffset={clockOffset} onLeave={leave} />;
  else if (state.room.phase === 'auction') screen = <Auction state={state} clockOffset={clockOffset} />;
  else if (state.room.phase === 'xi') screen = <PickXI state={state} clockOffset={clockOffset} />;
  else screen = <Results state={state} clockOffset={clockOffset} onLeave={leave} />;

  return (
    <>
      {offline && <div className="offline">Connection lost. Reconnecting…</div>}
      {screen}
      <footer className="credit">
        Player data from <a href="https://cricsheet.org" target="_blank" rel="noreferrer">Cricsheet</a> (Open Data Commons
        Attribution License). Points are calculated by this app.{' '}
        <FeedbackButton screen={phase ?? 'home'} send={(text) => send('feedback', { text, screen: phase ?? 'home' })} />
      </footer>
    </>
  );
}
