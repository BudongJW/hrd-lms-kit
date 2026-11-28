/** Demo privacy data: officer, one legal hold, an open access request and a finished correction */
import { addDays } from '../../lib/rules';
import { todayKST } from '../../lib/util';
import { hasTable } from '../index';
import { DEFAULT_RETENTION, requestDue } from './rules';

export async function seedPrivacy(db: D1Database): Promise<void> {
  if (!hasTable('privacy_requests')) return;
  const today = todayKST();
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT INTO privacy_settings (tenant_id, retention, officer) VALUES (1, ?, ?)').bind(JSON.stringify(DEFAULT_RETENTION), '김행정 교육운영팀장'),
  ];
  const ended = await db.prepare("SELECT id FROM courses WHERE tenant_id = 1 AND status = '종료' ORDER BY end_date LIMIT 1").first<{ id: number }>();
  if (ended)
    stmts.push(
      db
        .prepare("INSERT INTO legal_holds (tenant_id, scope, target_id, reason, created_by_name, created_at) VALUES (1, 'course', ?, '훈련비 정산 점검 진행 중 (관할 고용센터)', '김행정', ?)")
        .bind(ended.id, `${addDays(today, -20)} 14:00:00`),
    );
  const me = await db.prepare('SELECT id, name FROM trainees WHERE user_id = 5').first<{ id: number; name: string }>();
  const other = await db.prepare("SELECT id, name FROM trainees WHERE tenant_id = 1 AND user_id IS NULL AND status = '수강중' ORDER BY id LIMIT 1 OFFSET 3").first<{ id: number; name: string }>();
  const rows: [number | null, string, string, string, string, string, string | null, string | null, string | null, string][] = [];
  if (other) {
    const r1 = addDays(today, -7);
    rows.push([other.id, other.name, '열람', '본인 출결 기록과 상담 기록 전체 열람 요청', r1, '처리중', null, '박운영', null, 'portal']);
  }
  if (me) {
    const r2 = addDays(today, -25);
    rows.push([me.id, me.name, '정정', '휴대전화 번호 변경 반영 요청', r2, '완료', '연락처 정정 완료, 문자로 결과 안내', '박운영', `${addDays(r2, 2)} 11:00:00`, 'portal']);
  }
  for (const r of rows)
    stmts.push(
      db
        .prepare('INSERT INTO privacy_requests (tenant_id, trainee_id, requester, kind, detail, received_at, due_at, status, result, handled_by_name, handled_at, via) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(r[0], r[1], r[2], r[3], r[4], requestDue(r[4]), r[5], r[6], r[7], r[8], r[9]),
    );
  await db.batch(stmts);
}
