import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { addableDef, columnsQuery, missingColumnStatements, parseCreate } from '../src/db/columns.ts';

const NEW = `CREATE TABLE IF NOT EXISTS lecture_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lecture_id INTEGER NOT NULL,
    note TEXT,
    ip TEXT,
    ua TEXT,
    weight REAL NOT NULL DEFAULT 1,
    flagged INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    code TEXT UNIQUE,
    UNIQUE (lecture_id, ip)
  )`;

test('CREATE statements are parsed into columns, skipping table constraints', () => {
  const d = parseCreate(NEW)!;
  assert.equal(d.table, 'lecture_logs');
  assert.deepEqual(d.columns.map((c) => c.name), ['id', 'lecture_id', 'note', 'ip', 'ua', 'weight', 'flagged', 'created_at', 'code']);
  assert.equal(d.columns.find((c) => c.name === 'created_at')?.def, "TEXT NOT NULL DEFAULT (datetime('now'))");
  assert.equal(parseCreate('CREATE INDEX IF NOT EXISTS x ON y (z)'), null);
});

test('definitions are reduced to what ADD COLUMN accepts', () => {
  assert.equal(addableDef('TEXT'), 'TEXT');
  assert.equal(addableDef('REAL NOT NULL DEFAULT 1'), 'REAL NOT NULL DEFAULT 1');
  assert.equal(addableDef('INTEGER NOT NULL'), 'INTEGER');
  assert.equal(addableDef("TEXT NOT NULL DEFAULT (datetime('now'))"), 'TEXT');
  assert.equal(addableDef('TEXT UNIQUE'), null);
  assert.equal(addableDef('INTEGER PRIMARY KEY AUTOINCREMENT'), null);
});

test('an old table gets the columns a later version added, and keeps its rows', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE lecture_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, lecture_id INTEGER NOT NULL, note TEXT, ip TEXT)');
  db.exec("INSERT INTO lecture_logs (lecture_id, note, ip) VALUES (1, 'start', '10.0.0.1')");
  const def = parseCreate(NEW)!;
  const existing = db.prepare(columnsQuery(['lecture_logs', 'not_created_yet'])).all() as { tbl: string; col: string }[];
  const alters = missingColumnStatements([def], existing);
  assert.deepEqual(alters, [
    'ALTER TABLE lecture_logs ADD COLUMN ua TEXT',
    'ALTER TABLE lecture_logs ADD COLUMN weight REAL NOT NULL DEFAULT 1',
    'ALTER TABLE lecture_logs ADD COLUMN flagged INTEGER',
    'ALTER TABLE lecture_logs ADD COLUMN created_at TEXT',
  ]);
  for (const a of alters) db.exec(a);
  db.exec("INSERT INTO lecture_logs (lecture_id, note, ip, ua) VALUES (2, 'start', '10.0.0.2', 'Mozilla')");
  const rows = db.prepare('SELECT lecture_id, ua, weight FROM lecture_logs ORDER BY id').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { lecture_id: 1, ua: null, weight: 1 },
    { lecture_id: 2, ua: 'Mozilla', weight: 1 },
  ]);
  // Running again finds nothing left to add
  const after = db.prepare(columnsQuery(['lecture_logs'])).all() as { tbl: string; col: string }[];
  assert.deepEqual(missingColumnStatements([def], after), []);
});
