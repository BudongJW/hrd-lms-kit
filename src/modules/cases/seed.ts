/** Demo cases: one discretionary dismissal waiting for the improvement decision, one finished voluntary dropout */
import { addDays } from '../../lib/rules';
import { todayKST } from '../../lib/util';
import { hasTable } from '../index';
import { rosterDue } from '../deadlines/rules';
import { leaveType } from './rules';

export async function seedCases(db: D1Database): Promise<void> {
  if (!hasTable('cases')) return;
  const today = todayKST();
  const step = (caseId: number, s: string, date: string, note: string | null, due: string | null = null, user = '박운영') =>
    db.prepare('INSERT INTO case_steps (case_id, step, date, due, note, user_id, user_name) VALUES (?, ?, ?, ?, ?, 3, ?)').bind(caseId, s, date, due, note, user);

  // Running course with less than 75% of its calendar elapsed, so discretionary dismissal is still possible
  const { results: courses } = await db
    .prepare("SELECT id, start_date, end_date FROM courses WHERE tenant_id = 1 AND status = '운영' ORDER BY id")
    .all<{ id: number; start_date: string; end_date: string }>();
  const frac = (x: { start_date: string; end_date: string }) => (Date.parse(today) - Date.parse(x.start_date)) / Math.max(1, Date.parse(x.end_date) - Date.parse(x.start_date));
  const course = courses.find((x) => frac(x) < 0.75) ?? courses[0];
  if (course) {
    const t = await db
      .prepare("SELECT id FROM trainees WHERE course_id = ? AND status = '수강중' AND user_id IS NULL ORDER BY id LIMIT 1 OFFSET 6")
      .bind(course.id)
      .first<{ id: number }>();
    if (t) {
      const text = `${addDays(today, -12).slice(5).replace('-', '. ')}., ${addDays(today, -10).slice(5).replace('-', '. ')}. 훈련 시간 중 무단 이석 및 팀 프로젝트 회의 불참. 강사 지도 후에도 반복됨`;
      const k = await db
        .prepare("INSERT INTO cases (tenant_id, course_id, trainee_id, kind, ground, ground_text, cause_date, state, opened_by, created_at) VALUES (1, ?, ?, 'discretionary', 'attitude', ?, ?, '진행', 3, ?) RETURNING id")
        .bind(course.id, t.id, text, addDays(today, -9), `${addDays(today, -9)} 10:20:00`)
        .first<{ id: number }>();
      if (k) {
        await db.batch([
          step(k.id, 'record', addDays(today, -9), text),
          step(k.id, 'warning', addDays(today, -6), '서면 경고서 교부, 수령 서명 받음', addDays(today, 4)),
        ]);
      }
    }
  }

  // A trainee who already left: closed voluntary dropout with every step recorded
  const gone = await db
    .prepare("SELECT t.id, t.course_id, t.dropped_at, t.drop_reason, c.start_date, c.end_date FROM trainees t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = 1 AND t.status = '중도탈락' ORDER BY t.id LIMIT 1")
    .first<{ id: number; course_id: number; dropped_at: string; drop_reason: string | null; start_date: string; end_date: string }>();
  if (gone?.dropped_at) {
    const confirm = addDays(gone.dropped_at, 1);
    const lt = leaveType(confirm, rosterDue(gone.start_date, gone.end_date).due);
    const reason = `${gone.drop_reason ?? '개인 사정'}. 전화 상담으로 수강 지속 의사 없음 확인`;
    const k = await db
      .prepare(
        "INSERT INTO cases (tenant_id, course_id, trainee_id, kind, ground, ground_text, cause_date, state, outcome, prev_status, opened_by, created_at, closed_at) VALUES (1, ?, ?, 'withdrawal', 'voluntary', ?, ?, '종결', ?, '수강중', 3, ?, ?) RETURNING id",
      )
      .bind(gone.course_id, gone.id, reason, confirm, lt, `${confirm} 11:00:00`, `${addDays(confirm, 2)} 15:00:00`)
      .first<{ id: number }>();
    if (k) {
      await db.batch([
        step(k.id, 'confirm', confirm, reason),
        step(k.id, 'status', gone.dropped_at, null),
        step(k.id, 'hrd', addDays(confirm, 2), `HRD-Net ${lt === '수강철회' ? '수강철회' : '미수료(중도포기)'} 사유 입력 완료`),
      ]);
    }
  }
}
