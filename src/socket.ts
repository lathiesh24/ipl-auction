import { io } from 'socket.io-client';

/** Set at build time when the client is hosted apart from the server; otherwise the page's own origin is used. */
const serverUrl: string | undefined = import.meta.env.VITE_SERVER_URL;
const options = { transports: ['websocket'] };

export const socket = serverUrl ? io(serverUrl, options) : io(options);

export interface AckResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

export function send(event: string, payload?: unknown): Promise<AckResponse> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload ?? {}, (err: Error | null, res: AckResponse) => {
      resolve(err ? { ok: false, error: 'No response from server. Check your connection.' } : res);
    });
  });
}

const KEY = 'ipl-auction-session';

export interface Session {
  code: string;
  token: string;
}

export const session = {
  get(): Session | null {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  },
  set(s: Session) {
    localStorage.setItem(KEY, JSON.stringify(s));
  },
  clear() {
    localStorage.removeItem(KEY);
  },
};

const NAME_KEY = 'ipl-auction-name';

export const savedName = {
  get: (): string => localStorage.getItem(NAME_KEY) ?? '',
  set: (name: string) => localStorage.setItem(NAME_KEY, name.trim()),
};

/** The room code from an invite link (?join=CODE), if the page was opened from one. */
export function inviteCode(): string {
  return (new URLSearchParams(location.search).get('join') ?? '').toUpperCase().slice(0, 6);
}

export function inviteLink(code: string): string {
  return `${location.origin}/?join=${code}`;
}

export function clearInvite(): void {
  if (location.search) history.replaceState(null, '', location.pathname);
}
