/** Training log: daily lesson records and missing-day check */
import { Hono } from 'hono';
import { WEEKDAY_LABEL } from '../../config';
import { audit, getCourse, go, listCourses, need, resolveCourse, scheduleOf, terms, tid, today } from '../../lib/ctx';
import { weekday } from '../../lib/rules';
import { dateLabel, isDate, str } from '../../lib/util';
import type { AppEnv } from '../../types';
import { Card, Confirm, CourseSelect, Empty, Field, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

/* ---------- Training log ---------- */

interface Log {
  id: number;
  date: string;
  instructor: string | null;
  subject: string | null;
  content: string;
  issues: string | null;
}

admin.get('/logs', need('log.write', 'logs'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="훈련일지">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const t0 = today();
  const days = (await scheduleOf(c, course)).filter((d) => d <= t0);
  const [{ results: logs }, { results: plan }] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM training_logs WHERE course_id = ? AND tenant_id = ? ORDER BY date DESC').bind(course.id, tid(c)).all<Log>(),
    c.env.DB.prepare('SELECT date, subject, instructor FROM course_days WHERE course_id = ?').bind(course.id).all<{ date: string; subject: string | null; instructor: string | null }>(),
  ]);
  const byDate = new Map(logs.map((l) => [l.date, l]));
  const planBy = new Map(plan.map((p) => [p.date, p]));
  const missing = days.filter((d) => !byDate.has(d) && d < t0);
  const q = c.req.query('date') ?? '';
  const sel = isDate(q) ? q : days.includes(t0) && !byDate.has(t0) ? t0 : (missing[missing.length - 1] ?? days[days.length - 1] ?? t0);
  const cur = byDate.get(sel);
  const p = planBy.get(sel);
  return c.html(
    <Shell c={c} title="훈련일지" sub={`${course.name} ${course.cohort}`}>
      <CourseSelect courses={courses} course={course} action="/admin/logs" />
      <div class="stats compact">
        <Stat label="경과 훈련일" value={`${days.length}일`} />
        <Stat label="작성" value={`${logs.length}일`} />
        <Stat label="미작성" value={`${missing.length}일`} tone={missing.length ? 'warn' : ''} />
      </div>
      {missing.length ? (
        <Card title="미작성 일자">
          <div class="chips">
            {missing.map((d) => (
              <a class={`chip ${d === sel ? 'on' : ''}`} href={`/admin/logs?course=${course.id}&date=${d}`}>
                {dateLabel(d)} ({WEEKDAY_LABEL[weekday(d)]})
              </a>
            ))}
          </div>
        </Card>
      ) : null}
      <div class="grid2">
        <Card title={`${dateLabel(sel)} 훈련일지 ${cur ? '(작성됨)' : ''}`}>
          <form method="post" action="/admin/logs" class="stack">
            <input type="hidden" name="course" value={String(course.id)} />
            <Field label="훈련일">
              <input type="date" name="date" value={sel} required min={course.start_date} max={t0} />
            </Field>
            <Field label="교과목">
              <input name="subject" maxlength={60} value={cur?.subject ?? p?.subject ?? ''} />
            </Field>
            <Field label={terms(c).instructor}>
              <input name="instructor" maxlength={30} value={cur?.instructor ?? p?.instructor ?? c.get('user')!.name} />
            </Field>
            <Field label="훈련 내용">
              <textarea name="content" rows={5} required maxlength={3000}>
                {cur?.content ?? ''}
              </textarea>
            </Field>
            <Field label="특이사항 (결강, 시설 문제, 훈련생 이슈 등)">
              <textarea name="issues" rows={2} maxlength={1000}>
                {cur?.issues ?? ''}
              </textarea>
            </Field>
            <button class="btn">{cur ? '수정' : '저장'}</button>
          </form>
        </Card>
        <Card title="작성 내역">
          {logs.length === 0 ? (
            <Empty />
          ) : (
            <div class="table-wrap tall">
              <table class="dense">
                <thead>
                  <tr>
                    <th>일자</th>
                    <th>교과목</th>
                    <th>작성</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr class={l.date === sel ? 'sel-row' : ''}>
                      <td class="nowrap">
                        <a href={`/admin/logs?course=${course.id}&date=${l.date}`}>{dateLabel(l.date)}</a>
                      </td>
                      <td>{l.subject ?? ''}</td>
                      <td class="small muted">{l.instructor ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </Shell>,
  );
});

admin.post('/logs', need('log.write', 'logs'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course, 10));
  const date = str(f.date, 10);
  const content = str(f.content, 3000);
  if (!course || !isDate(date) || !content) return go(c, '/admin/logs', 'e:invalid');
  await c.env.DB.prepare(
    `INSERT INTO training_logs (tenant_id, course_id, date, instructor, subject, content, issues, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(course_id, date) DO UPDATE SET instructor = excluded.instructor, subject = excluded.subject, content = excluded.content, issues = excluded.issues`,
  )
    .bind(tid(c), course.id, date, str(f.instructor, 30) || null, str(f.subject, 60) || null, content, str(f.issues, 1000) || null, c.get('user')!.id)
    .run();
  await audit(c, 'log.save', `${course.name} ${course.cohort}`, date);
  return go(c, `/admin/logs?course=${course.id}&date=${date}`, 'saved');
});

export default defineModule({
  key: 'logs',
  label: '훈련일지',
  desc: '일자별 교과 진행 내용 기록 및 미작성 점검',
  requires: ['courses'],
  tableNames: ['training_logs'],
  tables: [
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
  ],
  menu: [
    { section: '기록', href: '/admin/logs', label: '훈련일지', perm: 'log.write', order: 0 },
  ],
  admin,
});
