/** Demo notices: the five starting documents, confirmed by most trainees at enrollment */
import { DEFAULT_POLICY } from '../../config';
import { hasTable } from '../index';
import { insertDefaults } from './index';

export async function seedAcks(db: D1Database): Promise<void> {
  if (!hasTable('ack_docs')) return;
  for (const tenant of [1, 2]) await insertDefaults(db, tenant, DEFAULT_POLICY, '2026-08-20 09:00:00');
  const { results: docs } = await db.prepare('SELECT id, tenant_id, kind, hash, consent FROM ack_docs').all<{ id: number; tenant_id: number; kind: string; hash: string; consent: number }>();
  const { results: trainees } = await db
    .prepare('SELECT t.id, t.tenant_id, t.user_id, t.enrolled_at, c.start_date FROM trainees t JOIN courses c ON c.id = t.course_id')
    .all<{ id: number; tenant_id: number; user_id: number | null; enrolled_at: string | null; start_date: string }>();
  const rows: string[] = [];
  const q = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);
  trainees.forEach((t, i) => {
    const at = `${(t.enrolled_at ?? t.start_date).slice(0, 10)} 10:${String(10 + (i % 40)).padStart(2, '0')}:00`;
    for (const d of docs.filter((x) => x.tenant_id === t.tenant_id)) {
      // The demo trainee accounts still owe the safety notice; a few others have gaps too
      if (t.user_id && d.kind === 'safety') continue;
      if (i % 11 === 4 && (d.kind === 'survey' || d.kind === 'rules')) continue;
      const paper = i % 9 === 2;
      const agreed = d.consent && i % 17 === 5 ? 0 : 1;
      rows.push(`(${[t.tenant_id, d.id, t.id, q(paper ? 'paper' : 'portal'), agreed, q(d.hash), q(paper ? null : '203.0.113.10'), paper ? 3 : 'NULL', q(paper ? '박운영' : null), q(at)].join(',')})`);
    }
  });
  for (let i = 0; i < rows.length; i += 150) {
    await db
      .prepare(`INSERT INTO ack_records (tenant_id, doc_id, trainee_id, method, agreed, hash, ip, recorded_by, recorded_by_name, created_at) VALUES ${rows.slice(i, i + 150).join(',')}`)
      .run();
  }
}
