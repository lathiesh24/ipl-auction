import { Redis } from '@upstash/redis';
import type { RoomStore, StoredRoom } from './rooms.ts';

const TTL_SECONDS = 24 * 60 * 60;
const PREFIX = 'room:';

export class MemoryStore implements RoomStore {
  private data = new Map<string, string>();

  async save(stored: StoredRoom): Promise<void> {
    this.data.set(stored.room.code, JSON.stringify(stored));
  }

  async loadAll(): Promise<StoredRoom[]> {
    return [...this.data.values()].map((s) => JSON.parse(s) as StoredRoom);
  }
}

export class UpstashStore implements RoomStore {
  constructor(private redis: Redis) {}

  async save(stored: StoredRoom): Promise<void> {
    await this.redis.set(PREFIX + stored.room.code, stored, { ex: TTL_SECONDS });
  }

  async loadAll(): Promise<StoredRoom[]> {
    const keys: string[] = [];
    let cursor: string | number = 0;
    do {
      const [next, batch]: [string | number, string[]] = await this.redis.scan(cursor, { match: `${PREFIX}*`, count: 100 });
      keys.push(...batch);
      cursor = next;
    } while (String(cursor) !== '0');
    if (!keys.length) return [];
    const rooms = await this.redis.mget<StoredRoom[]>(...keys);
    return rooms.filter((r): r is StoredRoom => r !== null);
  }
}

export function storeFromEnv(): RoomStore {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return new UpstashStore(Redis.fromEnv());
  }
  console.warn('UPSTASH_REDIS_REST_URL/TOKEN not set: rooms are kept in memory and lost on restart.');
  return new MemoryStore();
}
