/**
 * D1 schema
 *
 * Platform tables live here. Feature tables are declared by each module (src/modules/*)
 * and collected through the registry. ensureSchema() runs every CREATE ... IF NOT EXISTS
 * statement once whenever that set of statements changes, so adding a module creates its
 * tables on the next request. To change an existing table, bump SCHEMA_VERSION and add
 * ALTER statements to MIGRATIONS.
 */
import { moduleTables } from '../modules';
import { columnQuery, missingColumnStatements, parseCreate, type TableDef } from './columns';

// 2: columns missing from older databases are added automatically (src/db/columns.ts)
export const SCHEMA_VERSION = 2;

export const CORE_TABLES: string[] = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS tenants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    domains TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '{}',
    policy TEXT NOT NULL DEFAULT '{}',
    modules TEXT NOT NULL DEFAULT '{}',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    login_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    tenant_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    user_id INTEGER,
    user_name TEXT,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    ip TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs (tenant_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action, target, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_audit_ip ON audit_logs (action, ip, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)',
];

/** Changes per version (e.g. 2: ['ALTER TABLE trainees ADD COLUMN school TEXT']) */
export const MIGRATIONS: Record<number, string[]> = {};

let ready = false;

function signature(stmts: string[]): string {
  let h = 5381;
  const text = stmts.join(';');
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `${SCHEMA_VERSION}:${stmts.length}:${h.toString(36)}`;
}

export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready) return;
  const stmts = [...CORE_TABLES, ...moduleTables()];
  const sig = signature(stmts);
  let current = '';
  let version = 0;
  try {
    const rows = await db.prepare("SELECT key, value FROM meta WHERE key IN ('schema_sig', 'schema_version')").all<{ key: string; value: string }>();
    for (const r of rows.results) {
      if (r.key === 'schema_sig') current = r.value;
      if (r.key === 'schema_version') version = Number(r.value);
    }
  } catch {
    // meta does not exist yet (first request)
  }
  if (current === sig) {
    ready = true;
    return;
  }
  await db.batch(stmts.map((sql) => db.prepare(sql)));
  // Existing tables do not get columns added to their CREATE statement later; add them now.
  // One statement per table in a single batch (one D1 call). A failure is logged and never blocks requests;
  // the signature is then left unsaved so the next start tries again.
  let synced = true;
  try {
    const defs = stmts.map(parseCreate).filter((d): d is TableDef => !!d);
    const res = await db.batch(defs.map((d) => db.prepare(columnQuery(d.table))));
    const cols = res.flatMap((r) => (r.results ?? []) as { tbl: string; col: string }[]);
    const added = missingColumnStatements(defs, cols);
    if (added.length) {
      await db.batch(added.map((sql) => db.prepare(sql)));
      console.log(`schema: added ${added.length} column(s): ${added.join('; ')}`);
    }
  } catch (e) {
    synced = false;
    console.error('schema: column sync failed', e);
  }
  for (let v = Math.max(version, 1) + 1; v <= SCHEMA_VERSION; v++) {
    const alter = MIGRATIONS[v] ?? [];
    if (alter.length) await db.batch(alter.map((sql) => db.prepare(sql)));
  }
  if (synced)
    await db.batch([
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(SCHEMA_VERSION)),
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_sig', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(sig),
    ]);
  ready = true;
}
