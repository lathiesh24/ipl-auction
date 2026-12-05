import { io } from 'socket.io-client';

export const socket = io({ transports: ['websocket'] });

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
