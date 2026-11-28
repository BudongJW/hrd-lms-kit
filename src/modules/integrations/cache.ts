/**
 * Response cache for public APIs (D1 table api_cache)
 * Keeps us inside daily call limits and makes screens fast. Entries expire by TTL.
 */

export const CACHE_TABLE = `CREATE TABLE IF NOT EXISTS api_cache (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  )`;

export async function cached<T>(db: D1Database, key: string, ttlSeconds: number, load: () => Promise<T>): Promise<{ data: T; cached: boolean }> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare('SELECT value, fetched_at FROM api_cache WHERE key = ?').bind(key).first<{ value: string; fetched_at: number }>();
  if (row && now - row.fetched_at < ttlSeconds) {
    try {
      return { data: JSON.parse(row.value) as T, cached: true };
    } catch {
      // fall through and reload
    }
  }
  const data = await load();
  await db
    .prepare('INSERT INTO api_cache (key, value, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at')
    .bind(key, JSON.stringify(data), now)
    .run();
  return { data, cached: false };
}
