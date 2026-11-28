/** Assessments, completion, certificates */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import { audit, getCourse, getTrainee, go, need, resolveCourse, terms, tid, today, traineesOf } from '../lib/ctx';
import { addDays, judgeCompletion, weightedScore } from '../lib/rules';
import { courseStats } from '../lib/stats';
import { dateLabel, float, isDate, pct, str } from '../lib/util';
import type { AppEnv, Course, Ctx } from '../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Shell, Stat, Logo } from '../views/ui';

const r = new Hono<AppEnv>();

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

r.get('/assessments', need('assessment.write', 'assessments'), async (c) => {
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

r.post('/assessments', need('assessment.write', 'assessments'), async (c) => {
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

r.post('/assessments/:id/scores', need('assessment.write', 'assessments'), async (c) => {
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

r.post('/assessments/:id/delete', need('assessment.write', 'assessments'), async (c) => {
  const a = await c.env.DB.prepare('SELECT * FROM assessments WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).first<Assessment>();
  if (!a) return go(c, '/admin/assessments', 'e:notfound');
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM scores WHERE assessment_id = ?').bind(a.id), c.env.DB.prepare('DELETE FROM assessments WHERE id = ?').bind(a.id)]);
  await audit(c, 'assessment.delete', a.name);
  return go(c, `/admin/assessments?course=${a.course_id}`, 'deleted');
});

/* ---------- Completion ---------- */

async function completionRows(c: Ctx, course: Course) {
  const policy = c.get('tenant').policy;
  const s = await courseStats(c, course, course.end_date < today() ? course.end_date : today());
  const { list, scores } = await assessmentsOf(c, course.id);
  return s.stats.map((v) => {
    const score = scoreOf(list, scores, v.t.id);
    const j = judgeCompletion(v.sum.rate, score, policy);
    return { ...v, score, judge: j };
  });
}

r.get('/completion', need('completion.write', 'completion'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="수료 판정">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const policy = c.get('tenant').policy;
  const rows = await completionRows(c, course);
  const targets = rows.filter((x) => x.t.status === '수강중' || x.t.status === '수료' || x.t.status === '미수료');
  const pass = targets.filter((x) => x.judge.pass);
  const ended = course.end_date < today();
  return c.html(
    <Shell c={c} title="수료 판정" sub={`${course.name} ${course.cohort} | 훈련종료일 ${dateLabel(course.end_date)}`}>
      <CourseSelect courses={courses} course={course} action="/admin/completion" />
      {!ended ? <div class="flash warn">훈련 진행 중인 과정임. 현재까지 기록 기준 예상 판정 결과임.</div> : null}
      <div class="stats">
        <Stat label="판정 대상" value={`${targets.length}명`} note="수강중, 수료, 미수료" />
        <Stat label="수료 기준 충족" value={`${pass.length}명`} />
        <Stat label="미충족" value={`${targets.length - pass.length}명`} tone={targets.length - pass.length ? 'warn' : ''} />
        <Stat label="예상 수료율" value={pct(targets.length ? (pass.length / targets.length) * 100 : 0)} />
        <Stat
          label="판정 기준"
          value={`출석률 ${policy.completionRate}%`}
          note={policy.completionScore > 0 ? `평가 ${policy.completionScore}점 이상` : '평가 기준 미적용'}
        />
        <Stat label="수료 보고 기한" value={dateLabel(addDays(course.end_date, 10))} note="훈련종료일부터 10일 이내" tone={ended && today() <= addDays(course.end_date, 10) ? 'warn' : ''} />
      </div>
      <Card
        title="판정 결과"
        right={
          ended ? (
            <Confirm
              action="/admin/completion/apply"
              fields={{ course: course.id }}
              label="판정 결과를 학적에 반영"
              message="수강중인 인원의 상태를 수료 또는 미수료로 변경함."
              tone="primary"
            />
          ) : null
        }
      >
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>성명</th>
                <th>현재 상태</th>
                <th>출석률</th>
                <th class="r">평가</th>
                <th>판정</th>
                <th>사유</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => {
                const target = x.t.status === '수강중' || x.t.status === '수료' || x.t.status === '미수료';
                return (
                  <tr class={target ? '' : 'muted-row'}>
                    <td>
                      <a href={`/admin/trainees/${x.t.id}`}>{x.t.name}</a>
                    </td>
                    <td>
                      <Badge s={x.t.status} />
                    </td>
                    <td>
                      <Meter value={x.sum.rate} warn={policy.completionRate} />
                    </td>
                    <td class="r">{x.score === null ? '-' : x.score}</td>
                    <td>{target ? x.judge.pass ? <span class="tag g">수료</span> : <span class="tag r">미수료</span> : <span class="muted small">대상 아님</span>}</td>
                    <td class="small">{target ? x.judge.reasons.join(', ') : ''}</td>
                    <td>
                      {x.t.status === '수료' ? (
                        <a class="btn ghost sm" href={`/admin/certificate/${x.t.id}`} target="_blank" rel="noopener">
                          수료증
                        </a>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul class="dash hint">
          <li>HRD-Net(고용24) 수료 보고(수료, 미수료, 조기취업, 수강철회)는 훈련종료일부터 10일 이내 별도 입력 필요. 미수료와 수강철회는 사유 기록</li>
          <li>KDT 수료증에는 핵심 직무역량과 수행 프로젝트(프로젝트명, 주요 역할, 사용 기술) 기재. 훈련생 정보 수정 화면에서 입력</li>
          <li>수료율 = 수료인원 / (실시인원 - 조기취업 - 계속 참여 불가자)</li>
        </ul>
      </Card>
    </Shell>,
  );
});

r.post('/completion/apply', need('completion.write', 'completion'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course, 10));
  if (!course || course.end_date >= today()) return go(c, '/admin/completion', 'e:invalid');
  const rows = await completionRows(c, course);
  const stmts = rows
    .filter((x) => x.t.status === '수강중' || x.t.status === '수료' || x.t.status === '미수료')
    .map((x) => c.env.DB.prepare('UPDATE trainees SET status = ? WHERE id = ? AND tenant_id = ?').bind(x.judge.pass ? '수료' : '미수료', x.t.id, tid(c)));
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'completion.apply', `${course.name} ${course.cohort}`, `${stmts.length}명`);
  return go(c, `/admin/completion?course=${course.id}`, 'applied', { n: stmts.length });
});

/* ---------- Certificate ---------- */

r.get('/certificate/:id', need('completion.write', 'completion'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t || t.status !== '수료') return go(c, '/admin/completion', 'e:notfound');
  const course = (await getCourse(c, t.course_id))!;
  const b = c.get('tenant').brand;
  const T = terms(c);
  const year = course.end_date.slice(0, 4);
  const no = `${year}-${String(course.id).padStart(3, '0')}-${String(t.id).padStart(4, '0')}`;
  await audit(c, 'certificate.print', t.name, no);
  return c.html(
    <>
      {raw('<!doctype html>')}
      <html lang="ko">
        <head>
          <meta charset="utf-8" />
          <title>{`수료증 ${t.name}`}</title>
          <link rel="stylesheet" href="/assets/app.css?v=1" />
          <style dangerouslySetInnerHTML={{ __html: `:root{--brand:${/^#[0-9a-fA-F]{6}$/.test(b.primary) ? b.primary : '#1f4fbf'}}` }} />
          <script src="/assets/app.js?v=1" defer></script>
        </head>
        <body class="cert-body">
          <div class="no-print cert-tools">
            <button type="button" class="btn" data-print>
              인쇄
            </button>
          </div>
          <div class="cert">
            <div class="cert-no">제 {no} 호</div>
            <h1>수 료 증</h1>
            <dl>
              <dt>성명</dt>
              <dd>{t.name}</dd>
              <dt>생년월일</dt>
              <dd>{dateLabel(t.birth)}</dd>
              <dt>{T.course}명</dt>
              <dd>
                {course.name} {course.cohort}
              </dd>
              <dt>훈련기간</dt>
              <dd>
                {dateLabel(course.start_date)} ~ {dateLabel(course.end_date)}
              </dd>
              {t.cert_competency ? (
                <>
                  <dt>핵심 직무역량</dt>
                  <dd>{t.cert_competency}</dd>
                </>
              ) : null}
              {t.cert_project ? (
                <>
                  <dt>수행 프로젝트</dt>
                  <dd class="pre">{t.cert_project}</dd>
                </>
              ) : null}
            </dl>
            <p class="cert-text">
              위 사람은 본 기관에서 실시한 {T.course}을(를) 성실히 이수하였으므로 이 증서를 수여함.
            </p>
            <p class="cert-date">{dateLabel(today())}</p>
            <div class="cert-sign">
              <Logo c={c} />
              <strong>{b.certIssuer || `${b.orgName}장`}</strong>
              <span class="seal">직인</span>
            </div>
          </div>
        </body>
      </html>
    </>,
  );
});

export default r;
