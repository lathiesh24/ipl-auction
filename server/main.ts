import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Catalogue } from '../shared/catalogue.ts';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { storeFromEnv } from './store.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cataloguePath = path.join(root, 'data', 'catalogue.json');
const catalogue = existsSync(cataloguePath) ? (JSON.parse(readFileSync(cataloguePath, 'utf8')) as Catalogue) : null;
if (!catalogue) console.warn('data/catalogue.json not found: only uploaded sheets are available. Run scripts/build-catalogue.ts.');
const clientOrigins = (process.env.CLIENT_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const app = await createApp({ store: storeFromEnv(), staticDir: path.join(root, 'dist', 'client'), catalogue, clientOrigins });
const port = await app.listen(Number(process.env.PORT) || 3001);
console.log(`IPL Auction server listening on http://localhost:${port}`);
