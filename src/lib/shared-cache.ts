import { neon } from '@neondatabase/serverless';
import { connectionString } from './cloud-store.ts';

// Public Open Library and Google Books responses, shared by every server instance through the
// Neon database the site already uses. Vercel starts and stops instances often, so in-memory
// caches alone mostly miss. The cache is best effort: when the database is not configured,
// slow or failing, reads miss and writes are dropped, and requests go to the source as before.
// Only public catalog data is stored here, never anything from a reader's library or session.

export interface SharedCacheStore {
  getMany(keys: string[]): Promise<Map<string, unknown>>;
  setMany(entries: Array<{ key: string; value: unknown; ttlMs: number }>): Promise<void>;
}

const QUERY_TIMEOUT_MS = 1500;
// Large values (such as 1,000-row language scans) cost more to move than to refetch.
const MAX_VALUE_BYTES = 256 * 1024;
const MAX_KEY_LENGTH = 2000;

let schemaReady: Promise<void> | undefined;

function neonStore(): SharedCacheStore | null {
  const url = connectionString();
  if (!url) return null;
  // A fresh client per query, so each query gets its own timeout.
  const db = () => neon(url, { fetchOptions: { signal: AbortSignal.timeout(QUERY_TIMEOUT_MS) } });
  const ensureSchema = () => {
    schemaReady ||= db()`CREATE TABLE IF NOT EXISTS catalog_cache (
        key text PRIMARY KEY, value jsonb NOT NULL, expires_at timestamptz NOT NULL
      )`.then(() => {}).catch((error) => {
        schemaReady = undefined;
        throw error;
      });
    return schemaReady;
  };
  return {
    async getMany(keys) {
      await ensureSchema();
      const rows = await db()`SELECT key, value FROM catalog_cache
        WHERE key = ANY(${keys}) AND expires_at > now()`;
      return new Map(rows.map((row: any) => [row.key, row.value]));
    },
    async setMany(entries) {
      await ensureSchema();
      const payload = JSON.stringify(entries.map(({ key, value, ttlMs }) => ({
        key, value, expires_at: new Date(Date.now() + ttlMs).toISOString(),
      })));
      await db()`INSERT INTO catalog_cache (key, value, expires_at)
        SELECT entry->>'key', entry->'value', (entry->>'expires_at')::timestamptz
        FROM jsonb_array_elements(${payload}::jsonb) AS entry
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`;
      // Keep the table small without a scheduled job.
      if (Math.random() < 0.02) await db()`DELETE FROM catalog_cache WHERE expires_at <= now()`;
    },
  };
}

let store: SharedCacheStore | null | undefined;
const activeStore = () => (store === undefined ? (store = neonStore()) : store);

/** Replaces the backing store; pass undefined to go back to Neon. For tests. */
export function setSharedCacheStore(next: SharedCacheStore | null | undefined) {
  store = next;
}

export async function sharedCacheGetMany<T>(keys: string[]): Promise<Map<string, T>> {
  const backend = activeStore();
  const valid = keys.filter((key) => key.length <= MAX_KEY_LENGTH);
  if (!backend || valid.length === 0) return new Map();
  try {
    return await backend.getMany(valid) as Map<string, T>;
  } catch (error) {
    console.warn('Shared catalog cache read failed:', error);
    return new Map();
  }
}

export async function sharedCacheGet<T>(key: string): Promise<T | undefined> {
  return (await sharedCacheGetMany<T>([key])).get(key);
}

export async function sharedCacheSetMany(entries: Array<{ key: string; value: unknown; ttlMs: number }>) {
  const backend = activeStore();
  if (!backend) return;
  const storable = entries.filter(({ key, value }) =>
    key.length <= MAX_KEY_LENGTH && JSON.stringify(value ?? null).length <= MAX_VALUE_BYTES);
  if (storable.length === 0) return;
  try {
    await backend.setMany(storable);
  } catch (error) {
    console.warn('Shared catalog cache write failed:', error);
  }
}

export function sharedCacheSet(key: string, value: unknown, ttlMs: number) {
  return sharedCacheSetMany([{ key, value, ttlMs }]);
}
