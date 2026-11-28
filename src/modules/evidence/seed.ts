/** Demo evidence: the synthetic sample image attached to pending leave requests and one employment record */
import { hasTable } from '../index';
import { SAMPLE_PNG_B64 } from './sample';

export async function seedEvidence(db: D1Database): Promise<void> {
  if (!hasTable('evidence_files')) return;
  const bytes = Uint8Array.from(atob(SAMPLE_PNG_B64), (ch) => ch.charCodeAt(0));
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');

  type Item = { tenant: number; trainee: number; course: number; owner: string; ownerId: number | null; title: string; date: string | null; status: string; note: string | null; health: number; byTrainee: number };
  const items: Item[] = [];

  const { results: leaves } = await db
    .prepare("SELECT id, tenant_id, course_id, trainee_id, date, kind FROM leave_requests WHERE tenant_id = 1 ORDER BY CASE status WHEN '신청' THEN 0 ELSE 1 END, date DESC LIMIT 6")
    .all<{ id: number; tenant_id: number; course_id: number; trainee_id: number; date: string; kind: string }>();
  const TITLE: Record<string, string> = { '취업 면접': '면접 확인서', 예비군: '예비군 소집 통지서', 병가: '진단서', 경조사: '가족관계증명서', '공적 업무': '공무 수행 확인서' };
  leaves.forEach((l, i) =>
    items.push({
      tenant: 1, trainee: l.trainee_id, course: l.course_id, owner: 'leave', ownerId: l.id, title: TITLE[l.kind] ?? `${l.kind} 증빙`, date: l.date,
      status: i < 3 ? '제출' : '승인', note: null, health: l.kind === '병가' ? 1 : 0, byTrainee: 1,
    }),
  );

  // The demo trainee account gets one request for more, so the portal shows the resubmission flow
  const me = await db.prepare('SELECT id, course_id FROM trainees WHERE user_id = 5').first<{ id: number; course_id: number }>();
  if (me)
    items.push({
      tenant: 1, trainee: me.id, course: me.course_id, owner: 'attendance', ownerId: null, title: '병원 진료 확인서', date: null,
      status: '보완요청', note: '발급일과 직인이 보이도록 서류 전체를 다시 촬영하여 제출 바람', health: 0, byTrainee: 1,
    });

  const { results: emp } = await db
    .prepare('SELECT e.trainee_id, t.course_id, e.employed_at FROM employment e JOIN trainees t ON t.id = e.trainee_id WHERE e.tenant_id = 1 ORDER BY e.employed_at DESC LIMIT 2')
    .all<{ trainee_id: number; course_id: number; employed_at: string }>();
  emp.forEach((e, i) =>
    items.push({
      tenant: 1, trainee: e.trainee_id, course: e.course_id, owner: 'employment', ownerId: null, title: i ? '근로계약서' : '재직증명서', date: e.employed_at,
      status: i ? '승인' : '제출', note: null, health: 0, byTrainee: i ? 0 : 1,
    }),
  );

  // One batch with explicit ids (the tables were just emptied): keeps the reseed within D1's per-request query budget
  const stmts = items.flatMap((it, i) => [
    db
      .prepare(
        `INSERT INTO evidence_files (id, tenant_id, trainee_id, course_id, owner_type, owner_id, title, related_date, filename, mime, size, sha256, storage, storage_key,
           status, review_note, health, consent_at, by_trainee, purge_after, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'image/png', ?, ?, 'db', '', ?, ?, ?, ?, ?, date('now', '+5 years'), datetime('now', ?))`,
      )
      .bind(
        i + 1, it.tenant, it.trainee, it.course, it.owner, it.ownerId, it.title, it.date, `${it.title}.png`, bytes.length, hash,
        it.status, it.note, it.health, it.health ? new Date().toISOString() : null, it.byTrainee, `-${i * 7} hours`,
      ),
    db.prepare('INSERT INTO evidence_chunks (file_id, seq, data) VALUES (?, 0, ?)').bind(i + 1, buf),
  ]);
  if (stmts.length) await db.batch(stmts);
}
