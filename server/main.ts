import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { storeFromEnv } from './store.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = await createApp({ store: storeFromEnv(), staticDir: path.join(root, 'dist', 'client') });
const port = await app.listen(Number(process.env.PORT) || 3001);
console.log(`IPL Auction server listening on http://localhost:${port}`);
