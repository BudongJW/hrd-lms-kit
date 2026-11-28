/**
 * D1-compatible database on a local SQLite file (node:sqlite, no native modules)
 *
 * Implements the part of the D1 API the app uses: prepare().bind().first/all/run, batch, exec.
 * D1 itself is SQLite, so the SQL runs unchanged. Used only by the self-hosted Node server.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';

type Value = string | number | bigint | null | Uint8Array;

function toSql(v: unknown): Value {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint') return v;
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (v instanceof Date) return v.toISOString();
  return JSON.stringify(v);
}

/** Rows come back with a null prototype; give them a normal one so spreading and JSON behave as on D1 */
const plain = <T,>(row: unknown): T => (row ? ({ ...(row as object) } as T) : (null as T));

export class LocalD1 {
  readonly db: DatabaseSync;
  private cache = new Map<string, StatementSync>();

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
  }

  statement(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      if (this.cache.size > 500) this.cache.clear();
      this.cache.set(sql, s);
    }
    return s;
  }

  prepare(sql: string) {
    return new LocalStatement(this, sql, []);
  }

  async batch(statements: LocalStatement[]) {
    this.db.exec('BEGIN');
    try {
      const out = statements.map((s) => s.runSync());
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  async exec(sql: string) {
    this.db.exec(sql);
    return { count: 0, duration: 0 };
  }

  /** Consistent copy of the live database (used for backups) */
  backupTo(file: string) {
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }

  close() {
    this.db.close();
  }
}

export class LocalStatement {
  constructor(
    private owner: LocalD1,
    private sql: string,
    private params: Value[],
  ) {}

  bind(...values: unknown[]) {
    return new LocalStatement(this.owner, this.sql, values.map(toSql));
  }

  private s() {
    return this.owner.statement(this.sql);
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.s().get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    return column ? ((row[column] ?? null) as T) : plain<T>(row);
  }

  async all<T = Record<string, unknown>>() {
    const rows = this.s().all(...this.params);
    return { results: rows.map((r) => plain<T>(r)), success: true, meta: { changes: 0, last_row_id: 0, duration: 0 } };
  }

  async raw<T = unknown[]>() {
    const s = this.s();
    s.setReturnArrays?.(true);
    try {
      return s.all(...this.params) as unknown as T[];
    } finally {
      s.setReturnArrays?.(false);
    }
  }

  runSync() {
    const s = this.s();
    // Statements with RETURNING, and plain SELECTs run through batch(), produce rows; keep them like D1 does
    if (/\breturning\b/i.test(this.sql) || /^\s*(SELECT|WITH|PRAGMA)\b/i.test(this.sql)) {
      const rows = s.all(...this.params).map((r) => plain<Record<string, unknown>>(r));
      return { results: rows, success: true, meta: { changes: rows.length, last_row_id: 0, duration: 0 } };
    }
    const r = s.run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid), duration: 0 } };
  }

  async run() {
    return this.runSync();
  }
}
