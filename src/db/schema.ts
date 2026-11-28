/**
 * D1 table definitions
 *
 * ensureSchema() creates the tables on the first request (no migration command needed).
 * To add columns, bump SCHEMA_VERSION and add ALTER statements to MIGRATIONS.
 */

export const SCHEMA_VERSION = 1;

export const TABLES: string[] = [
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
  `CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    program TEXT NOT NULL DEFAULT 'KDT',
    name TEXT NOT NULL,
    cohort TEXT NOT NULL DEFAULT '1기',
    hrd_course_id TEXT,
    hrd_round TEXT,
    ncs_code TEXT,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    start_time TEXT NOT NULL DEFAULT '09:00',
    end_time TEXT NOT NULL DEFAULT '18:00',
    daily_hours REAL NOT NULL DEFAULT 8,
    weekdays TEXT NOT NULL DEFAULT '1,2,3,4,5',
    capacity INTEGER NOT NULL DEFAULT 30,
    location TEXT,
    manager_id INTEGER,
    status TEXT NOT NULL DEFAULT '운영',
    recruit_start TEXT,
    recruit_end TEXT,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS course_days (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    is_holiday INTEGER NOT NULL DEFAULT 0,
    subject TEXT,
    instructor TEXT,
    note TEXT,
    UNIQUE (course_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS trainees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    user_id INTEGER,
    name TEXT NOT NULL,
    birth TEXT,
    phone TEXT,
    email TEXT,
    status TEXT NOT NULL DEFAULT '수강중',
    enrolled_at TEXT,
    dropped_at TEXT,
    drop_reason TEXT,
    allowance_excluded INTEGER NOT NULL DEFAULT 0,
    outcome_excluded INTEGER NOT NULL DEFAULT 0,
    cert_competency TEXT,
    cert_project TEXT,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    status TEXT NOT NULL,
    check_in TEXT,
    check_out TEXT,
    note TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    updated_by INTEGER,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (trainee_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT '신청',
    reviewed_by INTEGER,
    reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS counseling (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    action TEXT,
    counselor TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS training_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    instructor TEXT,
    subject TEXT,
    content TEXT NOT NULL,
    issues TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (course_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS employment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL UNIQUE,
    company TEXT NOT NULL,
    employed_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    insured INTEGER NOT NULL DEFAULT 0,
    related INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS assessments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 1,
    max_score REAL NOT NULL DEFAULT 100,
    date TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS scores (
    assessment_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    score REAL,
    PRIMARY KEY (assessment_id, trainee_id)
  )`,
  `CREATE TABLE IF NOT EXISTS applicants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    birth TEXT,
    phone TEXT,
    email TEXT,
    motivation TEXT,
    card_checked INTEGER NOT NULL DEFAULT 0,
    doc_score REAL,
    interview_score REAL,
    status TEXT NOT NULL DEFAULT '접수',
    memo TEXT,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    author TEXT,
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
  'CREATE INDEX IF NOT EXISTS idx_courses_tenant ON courses (tenant_id, status)',
  'CREATE INDEX IF NOT EXISTS idx_trainees_course ON trainees (course_id, status)',
  'CREATE INDEX IF NOT EXISTS idx_trainees_tenant ON trainees (tenant_id)',
  'CREATE INDEX IF NOT EXISTS idx_att_course_date ON attendance (course_id, date)',
  'CREATE INDEX IF NOT EXISTS idx_leaves_tenant ON leave_requests (tenant_id, status)',
  'CREATE INDEX IF NOT EXISTS idx_counsel_trainee ON counseling (trainee_id)',
  'CREATE INDEX IF NOT EXISTS idx_applicants_course ON applicants (course_id, status)',
  'CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs (tenant_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action, target, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)',
];

/** Changes per version (e.g. 2: ['ALTER TABLE trainees ADD COLUMN school TEXT']) */
export const MIGRATIONS: Record<number, string[]> = {};

let ready = false;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready) return;
  let version = 0;
  try {
    const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first<{ value: string }>();
    version = Number(row?.value ?? 0);
  } catch {
    version = 0;
  }
  if (version >= SCHEMA_VERSION) {
    ready = true;
    return;
  }
  if (version < 1) {
    await db.batch(TABLES.map((sql) => db.prepare(sql)));
    version = 1;
  }
  for (let v = version + 1; v <= SCHEMA_VERSION; v++) {
    const stmts = MIGRATIONS[v] ?? [];
    if (stmts.length) await db.batch(stmts.map((sql) => db.prepare(sql)));
  }
  await db
    .prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(String(SCHEMA_VERSION))
    .run();
  ready = true;
}

/** Tables cleared on demo reset */
export const DATA_TABLES = [
  'tenants',
  'users',
  'sessions',
  'courses',
  'course_days',
  'trainees',
  'attendance',
  'leave_requests',
  'counseling',
  'training_logs',
  'employment',
  'assessments',
  'scores',
  'applicants',
  'notices',
  'audit_logs',
];
