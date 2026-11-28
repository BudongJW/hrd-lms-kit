/**
 * Evidence file storage
 *
 * Files go to an R2 bucket when the FILES binding exists, otherwise into the database in chunks
 * (D1 on Cloudflare, the SQLite file in the data folder on self-hosted servers). Nothing is ever
 * served from a public path: every read goes through an authorized route that writes the audit log.
 */
import type { Env } from '../../types';

/** Largest accepted file. The whole request is capped at 4 MB (src/index.tsx) */
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
const CHUNK = 512 * 1024;

/** What the evidence belongs to */
export const OWNER_TYPES = {
  leave: '공가 증빙',
  attendance: '출결 정정 증빙',
  employment: '취업 증빙',
  case: '중도탈락 및 제적',
  schedule: '일정 변경 증빙',
  ack: '고지 문서 서명본',
  other: '기타',
} as const;
export type OwnerType = keyof typeof OWNER_TYPES;
export const isOwnerType = (v: string): v is OwnerType => v in OWNER_TYPES;

export const EVIDENCE_STATUS = ['제출', '보완요청', '승인', '반려', '대체'] as const;

/** Allowed formats, identified by their first bytes (the browser's MIME type and extension are not trusted) */
type Kind = { mime: string; ext: string; inline: boolean };
export function sniff(b: Uint8Array): Kind | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (at(0, '%PDF-')) return { mime: 'application/pdf', ext: 'pdf', inline: true };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg', inline: true };
  if (b[0] === 0x89 && at(1, 'PNG\r\n\x1a\n')) return { mime: 'image/png', ext: 'png', inline: true };
  // HEIC/HEIF (iPhone photos): ISO BMFF "ftyp" box with a HEIF brand. Browsers cannot show it, so it downloads
  if (at(4, 'ftyp') && ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((br) => at(8, br)))
    return { mime: 'image/heic', ext: 'heic', inline: false };
  return null;
}

/** Keeps the original name readable but safe for headers and file systems */
export function cleanName(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]*$/, '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || '증빙'}.${ext}`;
}

async function sha256(b: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', b);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const toBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** D1 returns BLOB columns as number arrays, the Node shim as Uint8Array */
function fromBlob(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (Array.isArray(v)) return Uint8Array.from(v as number[]);
  return new Uint8Array();
}

export type Validated = { bytes: Uint8Array; kind: Kind; name: string; hash: string };

/** Reads and checks an uploaded File. Returns an error code for the flash message on failure */
export async function readFile(file: unknown): Promise<Validated | { error: string }> {
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) return { error: 'nofile' };
  const f = file as File;
  if (f.size === 0) return { error: 'nofile' };
  if (f.size > MAX_FILE_BYTES) return { error: 'filesize' };
  const bytes = new Uint8Array(await f.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return { error: 'filetype' };
  return { bytes, kind, name: cleanName(f.name || '', kind.ext), hash: await sha256(bytes) };
}

/** Writes the file content and returns where it went */
export async function putBytes(env: Env, key: string, fileId: number, bytes: Uint8Array): Promise<'r2' | 'db'> {
  if (env.FILES) {
    await env.FILES.put(key, bytes);
    return 'r2';
  }
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0, seq = 0; i < bytes.length; i += CHUNK, seq++) {
    stmts.push(env.DB.prepare('INSERT INTO evidence_chunks (file_id, seq, data) VALUES (?, ?, ?)').bind(fileId, seq, toBuffer(bytes.subarray(i, i + CHUNK))));
  }
  // One statement per call keeps each request well under D1 size limits
  for (const s of stmts) await s.run();
  return 'db';
}

export async function getBytes(env: Env, f: { id: number; storage: string; storage_key: string }): Promise<Uint8Array | null> {
  if (f.storage === 'r2') {
    if (!env.FILES) return null;
    const o = await env.FILES.get(f.storage_key);
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  }
  const { results } = await env.DB.prepare('SELECT data FROM evidence_chunks WHERE file_id = ? ORDER BY seq').bind(f.id).all<{ data: unknown }>();
  if (!results.length) return null;
  const parts = results.map((r) => fromBlob(r.data));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

type FileRow = { id: number; storage: string; storage_key: string };

/** Deletes files and their content. Use for any record that is deleted or purged */
export async function purgeFiles(env: Env, where: string, args: (string | number)[]): Promise<number> {
  const { results } = await env.DB.prepare(`SELECT id, storage, storage_key FROM evidence_files WHERE ${where}`).bind(...args).all<FileRow>();
  if (!results.length) return 0;
  const r2 = results.filter((f) => f.storage === 'r2').map((f) => f.storage_key);
  // R2 deletes up to 1,000 keys per call
  if (env.FILES) for (let i = 0; i < r2.length; i += 500) await env.FILES.delete(r2.slice(i, i + 500));
  const ids = results.map((f) => f.id);
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const q = part.map(() => '?').join(',');
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM evidence_chunks WHERE file_id IN (${q})`).bind(...part),
      env.DB.prepare(`DELETE FROM evidence_files WHERE id IN (${q})`).bind(...part),
    ]);
  }
  return ids.length;
}

export interface SaveInput {
  tenantId: number;
  traineeId: number;
  courseId: number;
  ownerType: OwnerType;
  ownerId: number | null;
  title: string;
  relatedDate: string | null;
  health: boolean;
  consentAt: string | null;
  uploadedBy: number;
  byTrainee: boolean;
  /** Staff uploads are accepted at once; trainee uploads wait for review */
  status: '제출' | '승인';
  replaces?: number | null;
}

/** Stores a validated file and its record. Returns the new id */
export async function saveFile(env: Env, v: Validated, s: SaveInput): Promise<number> {
  const key = `t${s.tenantId}/${crypto.randomUUID()}.${v.kind.ext}`;
  // Record first (so chunks have a parent), content second, then mark it stored
  const row = await env.DB.prepare(
    `INSERT INTO evidence_files (tenant_id, trainee_id, course_id, owner_type, owner_id, title, related_date, filename, mime, size, sha256,
       storage, storage_key, status, health, consent_at, uploaded_by, by_trainee, reviewed_by, reviewed_at, replaces, purge_after)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now', '+5 years')) RETURNING id`,
  )
    .bind(
      s.tenantId, s.traineeId, s.courseId, s.ownerType, s.ownerId, s.title, s.relatedDate, v.name, v.kind.mime, v.bytes.length, v.hash,
      key, s.status, s.health ? 1 : 0, s.consentAt, s.uploadedBy, s.byTrainee ? 1 : 0,
      s.status === '승인' ? s.uploadedBy : null, s.status === '승인' ? new Date().toISOString() : null, s.replaces ?? null,
    )
    .first<{ id: number }>();
  const id = row!.id;
  try {
    const where = await putBytes(env, key, id, v.bytes);
    await env.DB.prepare('UPDATE evidence_files SET storage = ? WHERE id = ?').bind(where, id).run();
  } catch (e) {
    await purgeFiles(env, 'id = ?', [id]).catch(() => 0);
    throw e;
  }
  if (s.replaces) await env.DB.prepare("UPDATE evidence_files SET status = '대체' WHERE id = ? AND tenant_id = ?").bind(s.replaces, s.tenantId).run();
  return id;
}

export const TABLES = [
  `CREATE TABLE IF NOT EXISTS evidence_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    owner_type TEXT NOT NULL,
    owner_id INTEGER,
    title TEXT NOT NULL,
    related_date TEXT,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    storage TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '제출',
    review_note TEXT,
    health INTEGER NOT NULL DEFAULT 0,
    consent_at TEXT,
    uploaded_by INTEGER,
    by_trainee INTEGER NOT NULL DEFAULT 0,
    reviewed_by INTEGER,
    reviewed_at TEXT,
    replaces INTEGER,
    purge_after TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_evidence_tenant ON evidence_files (tenant_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_evidence_owner ON evidence_files (owner_type, owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_evidence_trainee ON evidence_files (trainee_id)`,
  `CREATE TABLE IF NOT EXISTS evidence_chunks (
    file_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (file_id, seq)
  )`,
];
