/** Completion: judgement by attendance and score, bulk update, certificates */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import { audit, getCourse, getTrainee, go, need, resolveCourse, terms, tid, today, traineesOf } from '../../lib/ctx';
import { addDays, judgeCompletion, weightedScore } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { dateLabel, float, isDate, pct, str } from '../../lib/util';
import type { AppEnv, Course, Ctx } from '../../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Shell, Stat, Logo } from '../../views/ui';
import { defineModule } from '../types';
import { hasTable } from '../index';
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
  // Works without the assessments module: no scores, attendance only
  if (!hasTable('assessments')) return { list: [] as Assessment[], scores: new Map<string, number | null>() };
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

admin.get('/completion', need('completion.write', 'completion'), async (c) => {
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

admin.post('/completion/apply', need('completion.write', 'completion'), async (c) => {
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

admin.get('/certificate/:id', need('completion.write', 'completion'), async (c) => {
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
          <link rel="stylesheet" href="/assets/app.css?v=7" />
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

export default defineModule({
  key: 'completion',
  label: '수료 판정',
  desc: '출석률 및 평가 기준 수료 판정, 수료증 출력',
  requires: ['attendance'],
  menu: [
    { section: '성과 관리', href: '/admin/completion', label: '수료 판정', perm: 'completion.write', order: 10 },
  ],
  admin,
});
