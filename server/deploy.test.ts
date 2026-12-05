import { afterEach, describe, expect, test } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { createApp, type App } from './app.ts';
import { MemoryStore } from './store.ts';

let app: App | undefined;
let socket: Socket | undefined;

afterEach(async () => {
  socket?.close();
  await app?.close();
  app = socket = undefined;
});

async function start(clientOrigins?: string[]): Promise<string> {
  app = await createApp({ store: new MemoryStore(), clientOrigins });
  return `http://localhost:${await app.listen(0)}`;
}

/** Resolves true if a websocket connection from the given browser origin is accepted. */
function connects(url: string, origin?: string): Promise<boolean> {
  return new Promise((resolve) => {
    socket?.close();
    socket = connect(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: origin ? { origin } : undefined,
    });
    socket.on('connect', () => resolve(true));
    socket.on('connect_error', () => resolve(false));
  });
}

describe('deployment', () => {
  test('health check answers 200', async () => {
    const url = await start();
    const res = await fetch(`${url}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test('same-origin and origin-less connections are accepted with no allow-list', async () => {
    const url = await start();
    expect(await connects(url, url)).toBe(true);
    expect(await connects(url)).toBe(true);
  });

  test('a cross-origin connection is refused unless its origin is on the allow-list', async () => {
    const url = await start(['https://game.example.com']);
    expect(await connects(url, 'https://evil.example.com')).toBe(false);
    expect(await connects(url, 'https://game.example.com')).toBe(true);
  });

  test('a cross-origin connection is refused when there is no allow-list', async () => {
    const url = await start();
    expect(await connects(url, 'https://game.example.com')).toBe(false);
  });

  test('polling requests carry CORS headers only for allowed origins', async () => {
    const url = await start(['https://game.example.com']);
    const poll = (origin: string) => fetch(`${url}/socket.io/?EIO=4&transport=polling`, { headers: { origin } });
    const allowed = await poll('https://game.example.com');
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://game.example.com');
    const refused = await poll('https://evil.example.com');
    expect(refused.status).toBe(403);
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
  });
});
