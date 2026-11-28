/** Assessments: items, weights, score entry */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import { audit, getCourse, getTrainee, go, need, resolveCourse, terms, tid, today, traineesOf } from '../../lib/ctx';
import { addDays, judgeCompletion, weightedScore } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { dateLabel, float, isDate, pct, str } from '../../lib/util';
import type { AppEnv, Course, Ctx } from '../../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Shell, Stat, Logo } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

interface Assessment {
  id: number;
  course_id: number;
  name: string;
  weight: number;
  max_score: number;
  date: string | null;
}

async function assessmentsOf(c: Ctx, courseId: number) {
  const [a, s] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM assessments WHERE course_id = ? AND tenant_id = ? ORDER BY date, id').bind(courseId, tid(c)).all<Assessment>(),
    c.env.DB.prepare('SELECT s.* FROM scores s JOIN assessments a ON a.id = s.assessment_id WHERE a.course_id = ?')
      .bind(courseId)
      .all<{ assessment_id: number; trainee_id: number; score: number | null }>(),
  ]);
  const scores = new Map<string, number | null>();
  for (const x of s.results) scores.set(`${x.assessment_id}:${x.trainee_id}`, x.score);
  return { list: a.results, scores };
}

function scoreOf(list: Assessment[], scores: Map<string, number | null>, traineeId: number) {
  return weightedScore(list.map((a) => ({ weight: a.weight, max: a.max_score, score: scores.get(`${a.id}:${traineeId}`) ?? null })));
}

/* ---------- Assessments ---------- */

admin.get('/assessments', need('assessment.write', 'assessments'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="평가">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const { list, scores } = await assessmentsOf(c, course.id);
  const trainees = (await traineesOf(c, course.id)).filter((t) => t.status !== '중도탈락');
  const sel = list.find((a) => a.id === Number(c.req.query('a'))) ?? list[0];
  const weightSum = list.reduce((a, x) => a + x.weight, 0);
  return c.html(
    <Shell c={c} title="평가" sub={`${course.name} ${course.cohort}`}>
      <CourseSelect courses={courses} course={course} action="/admin/assessments" />
      <div class="grid2">
        <Card title="평가 항목" right={<span class="muted small">가중치 합계 {weightSum}</span>}>
          {list.length === 0 ? (
            <Empty>평가 항목 없음</Empty>
          ) : (
            <table class="dense">
              <thead>
                <tr>
                  <th>평가명</th>
                  <th>일자</th>
                  <th class="r">가중치</th>
                  <th class="r">만점</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr class={a.id === sel?.id ? 'sel-row' : ''}>
                    <td>
                      <a href={`/admin/assessments?course=${course.id}&a=${a.id}`}>{a.name}</a>
                    </td>
                    <td class="nowrap">{dateLabel(a.date)}</td>
                    <td class="r">{a.weight}</td>
                    <td class="r">{a.max_score}</td>
                    <td>
                      <Confirm action={`/admin/assessments/${a.id}/delete`} label="삭제" message="평가 항목과 점수를 삭제함." />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <form method="post" action="/admin/assessments" class="inline-form">
            <input type="hidden" name="course" value={String(course.id)} />
            <input name="name" placeholder="평가명" required maxlength={40} />
            <input name="date" type="date" />
            <input name="weight" type="number" step="0.5" min={0} placeholder="가중치" class="w-xs" required />
            <input name="max_score" type="number" min={1} value="100" class="w-xs" />
            <button class="btn sm">추가</button>
          </form>
          <p class="hint">가중 평균 = 각 평가 (점수/만점 x 100) x 가중치의 합 / 응시 평가 가중치 합</p>
        </Card>
        <Card title={sel ? `${sel.name} 점수 입력` : '점수 입력'}>
          {!sel ? (
            <Empty>평가 항목을 먼저 등록 바람</Empty>
          ) : (
            <form method="post" action={`/admin/assessments/${sel.id}/scores`}>
              <div class="table-wrap short">
                <table class="dense">
                  <thead>
                    <tr>
                      <th>성명</th>
                      <th>점수 (만점 {sel.max_score})</th>
                      <th class="r">가중 평균</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trainees.map((t) => {
                      const v = scores.get(`${sel.id}:${t.id}`);
                      const avg = scoreOf(list, scores, t.id);
                      return (
                        <tr>
                          <td>
                            {t.name}
                            <input type="hidden" name="ids" value={String(t.id)} />
                          </td>
                          <td>
                            <input name={`s_${t.id}`} type="number" step="0.5" min={0} max={sel.max_score} value={v ?? ''} class="w-s" />
                          </td>
                          <td class="r">{avg === null ? '-' : avg}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div class="form-actions">
                <button class="btn">점수 저장</button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </Shell>,
  );
});

admin.post('/assessments', need('assessment.write', 'assessments'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course, 10));
  const name = str(f.name, 40);
  if (!course || !name) return go(c, '/admin/assessments', 'e:invalid');
  const date = str(f.date, 10);
  await c.env.DB.prepare('INSERT INTO assessments (tenant_id, course_id, name, weight, max_score, date) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(tid(c), course.id, name, Math.max(0, float(f.weight, 1)), Math.max(1, float(f.max_score, 100)), isDate(date) ? date : null)
    .run();
  await audit(c, 'assessment.create', `${course.name} ${course.cohort}`, name);
  return go(c, `/admin/assessments?course=${course.id}`, 'created');
});

admin.post('/assessments/:id/scores', need('assessment.write', 'assessments'), async (c) => {
  const a = await c.env.DB.prepare('SELECT * FROM assessments WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).first<Assessment>();
  if (!a) return go(c, '/admin/assessments', 'e:notfound');
  const f = await c.req.parseBody({ all: true });
  const ids = (Array.isArray(f.ids) ? f.ids : f.ids ? [f.ids] : []).map(Number).filter(Boolean);
  const valid = new Set((await traineesOf(c, a.course_id)).map((t) => t.id));
  const stmts = ids
    .filter((id) => valid.has(id))
    .map((id) => {
      const v = f[`s_${id}`];
      const score = typeof v === 'string' && v !== '' ? Math.max(0, Math.min(a.max_score, float(v))) : null;
      return c.env.DB.prepare(
        'INSERT INTO scores (assessment_id, trainee_id, score) VALUES (?, ?, ?) ON CONFLICT(assessment_id, trainee_id) DO UPDATE SET score = excluded.score',
      ).bind(a.id, id, score);
    });
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'assessment.scores', a.name, `${stmts.length}명`);
  return go(c, `/admin/assessments?course=${a.course_id}&a=${a.id}`, 'saved');
});

admin.post('/assessments/:id/delete', need('assessment.write', 'assessments'), async (c) => {
  const a = await c.env.DB.prepare('SELECT * FROM assessments WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).first<Assessment>();
  if (!a) return go(c, '/admin/assessments', 'e:notfound');
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM scores WHERE assessment_id = ?').bind(a.id), c.env.DB.prepare('DELETE FROM assessments WHERE id = ?').bind(a.id)]);
  await audit(c, 'assessment.delete', a.name);
  return go(c, `/admin/assessments?course=${a.course_id}`, 'deleted');
});

export default defineModule({
  key: 'assessments',
  label: '평가',
  desc: '평가 항목 및 가중치 설정, 점수 입력',
  requires: ['trainees'],
  tableNames: ['assessments','scores'],
  tables: [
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
  ],
  menu: [
    { section: '성과 관리', href: '/admin/assessments', label: '평가', perm: 'assessment.write', order: 0 },
  ],
  admin,
});
