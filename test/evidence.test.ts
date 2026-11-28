import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TABLES, cleanName, getBytes, purgeFiles, readFile, saveFile, sniff } from '../src/modules/evidence/store.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const fileOf = (bytes: Uint8Array, name: string) => new File([bytes], name);

/** Minimal D1 stand-in on node:sqlite (the app's own shim uses syntax the test runner cannot strip) */
function env() {
  const db = new DatabaseSync(':memory:');
  for (const t of TABLES) db.exec(t);
  const conv = (v: unknown) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v === undefined ? null : v);
  const stmt = (sql: string, params: unknown[] = []) => ({
    bind: (...v: unknown[]) => stmt(sql, v.map(conv)),
    first: async <T,>() => ((db.prepare(sql).get(...(params as never[])) as T) ?? null),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(params as never[])) as T[] }),
    run: async () => db.prepare(sql).run(...(params as never[])),
  });
  const DB = { prepare: (sql: string) => stmt(sql), batch: async (list: { run: () => Promise<unknown> }[]) => { for (const s of list) await s.run(); } };
  return { DB: DB as unknown as D1Database };
}

const base = {
  tenantId: 1, traineeId: 7, courseId: 2, ownerType: 'leave' as const, ownerId: 11, title: '진단서', relatedDate: '2026-11-20',
  health: true, consentAt: '2026-11-28T00:00:00Z', uploadedBy: 5, byTrainee: true, status: '제출' as const,
};

test('file type comes from the content, not the name', () => {
  assert.equal(sniff(new TextEncoder().encode('%PDF-1.7\n'))?.mime, 'application/pdf');
  assert.equal(sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))?.mime, 'image/jpeg');
  assert.equal(sniff(PNG)?.mime, 'image/png');
  const heic = new Uint8Array(16);
  heic.set(new TextEncoder().encode('ftypheic'), 4);
  assert.equal(sniff(heic)?.mime, 'image/heic');
  assert.equal(sniff(heic)?.inline, false);
  assert.equal(sniff(new TextEncoder().encode('<html><script>alert(1)</script>')), null);
  assert.equal(sniff(new TextEncoder().encode('MZ\x90\x00')), null); // Windows executable
});

test('uploads are checked for size, emptiness and disguised types', async () => {
  assert.deepEqual(await readFile(undefined), { error: 'nofile' });
  assert.deepEqual(await readFile(fileOf(new Uint8Array(), 'a.pdf')), { error: 'nofile' });
  assert.deepEqual(await readFile(fileOf(new TextEncoder().encode('<svg onload=alert(1)>'), 'scan.png')), { error: 'filetype' });
  const big = new Uint8Array(3 * 1024 * 1024 + 1);
  big.set(PNG);
  assert.deepEqual(await readFile(fileOf(big, 'big.png')), { error: 'filesize' });
  const ok = await readFile(fileOf(PNG, '../../etc/진단서 사본.PNG'));
  assert.ok(!('error' in ok));
  if (!('error' in ok)) {
    assert.equal(ok.name, '.._.._etc_진단서 사본.png');
    assert.equal(ok.hash.length, 64);
  }
  assert.equal(cleanName('a:b*c?.exe', 'pdf'), 'a_b_c_.pdf');
  assert.equal(cleanName('', 'jpg'), '증빙.jpg');
});

test('a 3 MB file is stored in chunks, read back intact and purged', async () => {
  const e = env();
  const bytes = new Uint8Array(3 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
  bytes.set(PNG);
  const v = await readFile(fileOf(bytes, 'scan.png'));
  assert.ok(!('error' in v));
  if ('error' in v) return;
  const id = await saveFile(e as never, v, base);
  const row = await e.DB.prepare('SELECT * FROM evidence_files WHERE id = ?').bind(id).first<{ storage: string; storage_key: string; size: number; purge_after: string; health: number }>();
  assert.equal(row!.storage, 'db');
  assert.equal(row!.size, bytes.length);
  assert.equal(row!.health, 1);
  assert.match(row!.purge_after, /^\d{4}-\d{2}-\d{2}$/);
  const chunks = await e.DB.prepare('SELECT COUNT(*) AS n FROM evidence_chunks WHERE file_id = ?').bind(id).first<{ n: number }>();
  assert.equal(chunks!.n, 6);
  const back = await getBytes(e as never, { id, storage: row!.storage, storage_key: row!.storage_key });
  assert.ok(back);
  assert.equal(back!.length, bytes.length);
  assert.ok(back!.every((b, i) => b === bytes[i]));

  assert.equal(await purgeFiles(e as never, 'trainee_id = ?', [7]), 1);
  const left = await e.DB.prepare('SELECT (SELECT COUNT(*) FROM evidence_files) + (SELECT COUNT(*) FROM evidence_chunks) AS n').first<{ n: number }>();
  assert.equal(left!.n, 0);
});

test('a resubmission replaces the earlier version', async () => {
  const e = env();
  const v = await readFile(fileOf(PNG, 'a.png'));
  if ('error' in v) throw new Error(v.error);
  const first = await saveFile(e as never, v, base);
  await e.DB.prepare("UPDATE evidence_files SET status = '보완요청' WHERE id = ?").bind(first).run();
  const second = await saveFile(e as never, v, { ...base, replaces: first });
  const rows = await e.DB.prepare('SELECT id, status, replaces FROM evidence_files ORDER BY id').all<{ id: number; status: string; replaces: number | null }>();
  assert.deepEqual(rows.results.map((r) => ({ ...r })), [
    { id: first, status: '대체', replaces: null },
    { id: second, status: '제출', replaces: first },
  ]);
});
