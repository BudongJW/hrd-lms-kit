/** Counseling log */
import { Hono } from 'hono';
import { APPLICANT_STATUS, COUNSEL_KINDS, EMPLOY_KINDS, TRAINEE_STATUS } from '../../config';
import { hashPassword, iterations, passwordProblem } from '../../lib/auth';
import { audit, attendanceOf, can, daysFor, getCourse, getTrainee, go, listCourses, mod, need, resolveCourse, scheduleOf, statusMap, terms, tid, today } from '../../lib/ctx';
import { addDays, summarize, unitPeriods, weightedScore } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { dateLabel, findCol, float, isDate, maskBirth, maskPhone, normDate, parseCsv, pct, str, toCsv, todayKST } from '../../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

/* =====================================================================
 * Counseling log
 * ===================================================================== */

admin.get('/counseling', need('counsel.write', 'counseling'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="상담일지">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const [{ results }, trainees] = await Promise.all([
    c.env.DB.prepare('SELECT x.*, t.name FROM counseling x JOIN trainees t ON t.id = x.trainee_id WHERE x.course_id = ? AND x.tenant_id = ? ORDER BY x.date DESC, x.id DESC LIMIT 300')
      .bind(course.id, tid(c))
      .all<{ id: number; trainee_id: number; name: string; date: string; kind: string; content: string; action: string | null; counselor: string | null }>(),
    c.env.DB.prepare("SELECT id, name FROM trainees WHERE course_id = ? AND tenant_id = ? ORDER BY name").bind(course.id, tid(c)).all<{ id: number; name: string }>(),
  ]);
  const counseled = new Set(results.map((x) => x.trainee_id));
  return c.html(
    <Shell c={c} title="상담일지" sub={`상담 ${results.length}건, 미상담 ${trainees.results.filter((t) => !counseled.has(t.id)).length}명`}>
      <CourseSelect courses={courses} course={course} action="/admin/counseling" />
      <Card title="상담 기록 추가">
        <form method="post" action="/admin/counseling" class="form-grid compact">
          <input type="hidden" name="back" value={`/admin/counseling?course=${course.id}`} />
          <Field label={terms(c).trainee}>
            <Select name="trainee_id" options={trainees.results.map((t) => [t.id, t.name] as [number, string])} required />
          </Field>
          <Field label="일자">
            <input type="date" name="date" value={todayKST()} required />
          </Field>
          <Field label="구분">
            <Select name="kind" options={COUNSEL_KINDS} />
          </Field>
          <Field label="상담 내용" wide>
            <textarea name="content" rows={3} required maxlength={2000}></textarea>
          </Field>
          <Field label="조치 사항" wide>
            <input name="action" maxlength={300} />
          </Field>
          <div class="form-actions wide">
            <button class="btn">추가</button>
          </div>
        </form>
      </Card>
      <Card title="상담 기록">
        {results.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>일자</th>
                  <th>성명</th>
                  <th>구분</th>
                  <th>내용</th>
                  <th>조치</th>
                  <th>상담자</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {results.map((x) => (
                  <tr>
                    <td class="nowrap">{dateLabel(x.date)}</td>
                    <td class="nowrap">
                      <a href={`/admin/trainees/${x.trainee_id}`}>{x.name}</a>
                    </td>
                    <td class="nowrap">{x.kind}</td>
                    <td class="pre small">{x.content}</td>
                    <td class="small">{x.action ?? ''}</td>
                    <td class="nowrap small">{x.counselor ?? ''}</td>
                    <td>
                      <Confirm action={`/admin/counseling/${x.id}/delete`} label="삭제" message="상담 기록을 삭제함." fields={{ back: `/admin/counseling?course=${course.id}` }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Shell>,
  );
});



admin.post('/counseling', need('counsel.write', 'counseling'), async (c) => {
  const f = await c.req.parseBody();
  const back = safeBack(f.back, '/admin/counseling');
  const t = await getTrainee(c, str(f.trainee_id, 10));
  const date = str(f.date, 10);
  const content = str(f.content, 2000);
  if (!t || !isDate(date) || !content) return go(c, back, 'e:invalid');
  const kind = COUNSEL_KINDS.includes(str(f.kind, 20)) ? str(f.kind, 20) : '기타';
  await c.env.DB.prepare('INSERT INTO counseling (tenant_id, course_id, trainee_id, date, kind, content, action, counselor, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(tid(c), t.course_id, t.id, date, kind, content, str(f.action, 300) || null, c.get('user')!.name, c.get('user')!.id)
    .run();
  await audit(c, 'counsel.create', t.name, kind);
  return go(c, back, 'created');
});

admin.post('/counseling/:id/delete', need('counsel.write', 'counseling'), async (c) => {
  const f = await c.req.parseBody();
  await c.env.DB.prepare('DELETE FROM counseling WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).run();
  await audit(c, 'counsel.delete', `id:${c.req.param('id')}`);
  return go(c, safeBack(f.back, '/admin/counseling'), 'deleted');
});

export default defineModule({
  key: 'counseling',
  label: '상담일지',
  desc: '훈련생 상담 및 중도탈락 예방 기록',
  requires: ['trainees'],
  tableNames: ['counseling'],
  tables: [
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
    `CREATE INDEX IF NOT EXISTS idx_counsel_trainee ON counseling (trainee_id)`,
  ],
  menu: [
    { section: '과정 운영', href: '/admin/counseling', label: '상담일지', perm: 'counsel.write', order: 30 },
  ],
  admin,
});
