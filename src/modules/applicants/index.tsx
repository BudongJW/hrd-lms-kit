/** Recruitment: public course listing, online applications, selection, enrollment */
import { Hono } from 'hono';
import { APPLICANT_STATUS, COUNSEL_KINDS, EMPLOY_KINDS, TRAINEE_STATUS, DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY, ROLE_LABEL } from '../../config';
import { hashPassword, iterations, passwordProblem, clientIp, createSession, destroySession, verifyPassword } from '../../lib/auth';
import { audit, attendanceOf, can, daysFor, getCourse, getTrainee, go, listCourses, mod, need, resolveCourse, scheduleOf, statusMap, terms, tid, today } from '../../lib/ctx';
import { addDays, summarize, unitPeriods, weightedScore } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { dateLabel, findCol, float, isDate, maskBirth, maskPhone, normDate, parseCsv, pct, str, toCsv, todayKST, periodLabel } from '../../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Select, Shell, Stat, Public } from '../../views/ui';
import { DEMO_ACCOUNTS } from '../../db/seed';
import { Landing } from '../../views/landing';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { Turnstile, turnstileOk } from '../../lib/turnstile';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();
const web = new Hono<AppEnv>();

/* =====================================================================
 * Recruitment and selection
 * ===================================================================== */

interface Applicant {
  id: number;
  course_id: number;
  name: string;
  birth: string | null;
  phone: string | null;
  email: string | null;
  motivation: string | null;
  card_checked: number;
  doc_score: number | null;
  interview_score: number | null;
  status: string;
  memo: string | null;
  applied_at: string;
}

admin.get('/applicants', need('applicant.write', 'applicants'), async (c) => {
  const all = await listCourses(c);
  const q = Number(c.req.query('course'));
  const course = all.find((x) => x.id === q) ?? all.find((x) => x.status === '모집') ?? all[0] ?? null;
  if (!course)
    return c.html(
      <Shell c={c} title="모집 및 선발">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const filter = c.req.query('status') ?? '';
  const { results } = await c.env.DB.prepare('SELECT * FROM applicants WHERE course_id = ? AND tenant_id = ? ORDER BY applied_at DESC')
    .bind(course.id, tid(c))
    .all<Applicant>();
  const list = filter ? results.filter((a) => a.status === filter) : results;
  const count = (s: string) => results.filter((a) => a.status === s).length;
  const pii = can(c, 'pii.read');
  return c.html(
    <Shell
      c={c}
      title="모집 및 선발"
      sub={course.recruit_start ? `모집 기간 ${dateLabel(course.recruit_start)} ~ ${dateLabel(course.recruit_end)}` : undefined}
      actions={
        <>
          <a class="btn ghost" href={`/apply/${course.id}`} target="_blank" rel="noopener">
            지원서 화면 보기
          </a>
          {can(c, 'export') ? (
            <a class="btn ghost" href={`/admin/applicants.csv?course=${course.id}`}>
              지원자 내려받기
            </a>
          ) : null}
        </>
      }
    >
      <CourseSelect courses={all} course={course} action="/admin/applicants" />
      <div class="stats">
        <Stat label="전체 지원" value={`${results.length}명`} note={`정원 ${course.capacity}명, 경쟁률 ${(results.length / Math.max(1, course.capacity)).toFixed(1)}:1`} />
        {APPLICANT_STATUS.map((s) => (
          <Stat label={s} value={`${count(s)}명`} href={`/admin/applicants?course=${course.id}&status=${encodeURIComponent(s)}`} />
        ))}
      </div>
      <Card
        title={filter ? `${filter} 명단` : '지원자 명단'}
        right={
          count('최종합격') ? (
            <Confirm action={`/admin/applicants/enroll`} fields={{ course: course.id }} label={`최종합격자 ${count('최종합격')}명 ${terms(c).trainee} 등록`} message="최종합격자를 훈련생 명부에 등록함." tone="primary" />
          ) : null
        }
      >
        {list.length === 0 ? (
          <Empty>지원자 없음</Empty>
        ) : (
          <form method="post" action="/admin/applicants/save">
            <input type="hidden" name="course" value={String(course.id)} />
            <div class="table-wrap">
              <table class="dense">
                <thead>
                  <tr>
                    <th>접수일</th>
                    <th>성명</th>
                    <th>생년월일</th>
                    <th>연락처</th>
                    <th>카드</th>
                    <th>지원 동기</th>
                    <th>서류</th>
                    <th>면접</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((a) => (
                    <tr>
                      <td class="nowrap small">{dateLabel(a.applied_at)}</td>
                      <td class="nowrap">
                        {a.name}
                        <input type="hidden" name="ids" value={String(a.id)} />
                      </td>
                      <td class="nowrap small">{pii ? a.birth : maskBirth(a.birth)}</td>
                      <td class="nowrap small">{pii ? a.phone : maskPhone(a.phone)}</td>
                      <td>{a.card_checked ? <span class="tag g">보유</span> : <span class="tag y">미확인</span>}</td>
                      <td class="small clip" title={a.motivation ?? ''}>
                        {a.motivation ?? ''}
                      </td>
                      <td>
                        <input name={`doc_${a.id}`} type="number" min={0} max={100} step="0.5" value={a.doc_score ?? ''} class="w-xs" />
                      </td>
                      <td>
                        <input name={`int_${a.id}`} type="number" min={0} max={100} step="0.5" value={a.interview_score ?? ''} class="w-xs" />
                      </td>
                      <td>{a.status === '등록' ? <Badge s="등록" /> : <Select name={`st_${a.id}`} options={APPLICANT_STATUS.filter((s) => s !== '등록')} value={a.status} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div class="form-actions">
              <button class="btn">점수 및 상태 저장</button>
            </div>
          </form>
        )}
      </Card>
    </Shell>,
  );
});

admin.post('/applicants/save', need('applicant.write', 'applicants'), async (c) => {
  const f = await c.req.parseBody({ all: true });
  const course = await getCourse(c, String(f.course));
  if (!course) return go(c, '/admin/applicants', 'e:invalid');
  const ids = (Array.isArray(f.ids) ? f.ids : f.ids ? [f.ids] : []).map(Number).filter(Boolean);
  const val = (k: string) => (typeof f[k] === 'string' && f[k] !== '' ? Math.max(0, Math.min(100, float(f[k]))) : null);
  const stmts = ids.map((id) => {
    const st = typeof f[`st_${id}`] === 'string' ? (f[`st_${id}`] as string) : '';
    return c.env.DB.prepare(
      "UPDATE applicants SET doc_score = ?, interview_score = ?, status = CASE WHEN status = '등록' THEN status WHEN ? != '' THEN ? ELSE status END WHERE id = ? AND course_id = ? AND tenant_id = ?",
    ).bind(val(`doc_${id}`), val(`int_${id}`), APPLICANT_STATUS.includes(st) ? st : '', APPLICANT_STATUS.includes(st) ? st : '', id, course.id, tid(c));
  });
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'applicant.update', `${course.name} ${course.cohort}`, `${ids.length}명`);
  return go(c, `/admin/applicants?course=${course.id}`, 'saved');
});

admin.post('/applicants/enroll', need('applicant.write', 'applicants'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, String(f.course));
  if (!course) return go(c, '/admin/applicants', 'e:invalid');
  const { results } = await c.env.DB.prepare("SELECT * FROM applicants WHERE course_id = ? AND tenant_id = ? AND status = '최종합격'").bind(course.id, tid(c)).all<Applicant>();
  const stmts: D1PreparedStatement[] = [];
  for (const a of results) {
    stmts.push(
      c.env.DB.prepare("INSERT INTO trainees (tenant_id, course_id, name, birth, phone, email, enrolled_at, memo) VALUES (?, ?, ?, ?, ?, ?, ?, '선발 등록')").bind(
        tid(c),
        course.id,
        a.name,
        a.birth,
        a.phone,
        a.email,
        course.start_date,
      ),
      c.env.DB.prepare("UPDATE applicants SET status = '등록' WHERE id = ?").bind(a.id),
    );
  }
  if (stmts.length) await c.env.DB.batch(stmts);
  await audit(c, 'applicant.enroll', `${course.name} ${course.cohort}`, `${results.length}명`);
  return go(c, `/admin/trainees?course=${course.id}`, 'applied', { n: results.length });
});

admin.get('/applicants.csv', need('export'), async (c) => {
  const course = await getCourse(c, c.req.query('course'));
  if (!course) return c.notFound();
  const { results } = await c.env.DB.prepare('SELECT * FROM applicants WHERE course_id = ? AND tenant_id = ? ORDER BY applied_at').bind(course.id, tid(c)).all<Applicant>();
  await audit(c, 'export.applicants', `${course.name} ${course.cohort}`, `${results.length}명`);
  return csvResponse(
    c,
    `지원자_${course.name}_${course.cohort}.csv`,
    toCsv(
      ['접수일시', '성명', '생년월일', '연락처', '이메일', '카드 보유', '서류 점수', '면접 점수', '상태', '지원 동기'],
      results.map((a) => [a.applied_at, a.name, a.birth, a.phone, a.email, a.card_checked ? 'Y' : 'N', a.doc_score, a.interview_score, a.status, a.motivation]),
    ),
  );
});

/* ---------- Recruitment and online application ---------- */

async function openCourses(c: Ctx): Promise<Course[]> {
  const { results } = await c.env.DB.prepare("SELECT * FROM courses WHERE tenant_id = ? AND status = '모집' ORDER BY start_date")
    .bind(c.get('tenant').id)
    .all<Course>();
  return results;
}

function recruiting(x: Course, today: string) {
  return (!x.recruit_start || x.recruit_start <= today) && (!x.recruit_end || x.recruit_end >= today);
}

web.get('/apply', async (c) => {
  if (!mod(c, 'applicants')) return c.notFound();
  const list = await openCourses(c);
  const today = todayKST();
  const T = c.get('tenant').brand;
  return c.html(
    <Public c={c} title="모집 과정">
      <h2 class="page-title">모집 중인 {T.termCourse}</h2>
      {list.length === 0 ? <div class="card">현재 모집 중인 과정 없음</div> : null}
      {list.map((x) => (
        <div class="card">
          <div class="card-head">
            <h2>
              {x.name} {x.cohort}
            </h2>
            <span class="tag b">{x.program}</span>
          </div>
          <ul class="dash">
            <li>모집 기간: {x.recruit_start ? periodLabel(x.recruit_start, x.recruit_end ?? x.start_date) : '상시'}</li>
            <li>훈련 기간: {periodLabel(x.start_date, x.end_date)}</li>
            <li>
              훈련 시간: {x.start_time}~{x.end_time} (1일 {x.daily_hours}시간)
            </li>
            <li>모집 정원: {x.capacity}명</li>
            {x.location ? <li>훈련 장소: {x.location}</li> : null}
          </ul>
          {x.description ? <p>{x.description}</p> : null}
          {recruiting(x, today) ? (
            <a class="btn" href={`/apply/${x.id}`}>
              지원서 작성
            </a>
          ) : (
            <span class="muted">접수 기간이 아님</span>
          )}
        </div>
      ))}
    </Public>,
  );
});

web.get('/apply/:id', async (c) => {
  if (!mod(c, 'applicants')) return c.notFound();
  const x = (await openCourses(c)).find((v) => v.id === Number(c.req.param('id')));
  if (!x) return c.notFound();
  if (c.req.query('ok') === 'applied_form')
    return c.html(
      <Public c={c} title="지원 완료">
        <div class="card narrow">
          <h2>지원서 접수 완료</h2>
          <ul class="dash">
            <li>
              지원 과정: {x.name} {x.cohort}
            </li>
            <li>서류 검토 결과는 입력한 연락처로 안내 예정</li>
            <li>국민내일배움카드 미발급자는 개강 전 발급 필요</li>
          </ul>
          <a href="/apply">모집 과정 목록</a>
        </div>
      </Public>,
    );
  return c.html(
    <Public c={c} title="지원서 작성">
      <div class="card narrow">
        <h2>
          {x.name} {x.cohort} 지원서
        </h2>
        <form method="post" action={`/apply/${x.id}`} class="stack">
          <input type="text" name="website" class="hp" tabindex={-1} autocomplete="off" aria-hidden="true" />
          <Field label="성명">
            <input name="name" required maxlength={30} />
          </Field>
          <Field label="생년월일">
            <input name="birth" type="date" required />
          </Field>
          <Field label="연락처">
            <input name="phone" required maxlength={20} placeholder="010-0000-0000" />
          </Field>
          <Field label="이메일">
            <input name="email" type="email" maxlength={80} />
          </Field>
          <Field label="지원 동기" hint="500자 이내">
            <textarea name="motivation" rows={4} maxlength={500}></textarea>
          </Field>
          <label class="check">
            <input type="checkbox" name="card" value="1" /> 국민내일배움카드 발급 완료
          </label>
          <div class="consent">
            <strong>개인정보 수집 및 이용 동의</strong>
            <ul class="dash">
              <li>수집 항목: 성명, 생년월일, 연락처, 이메일, 지원 동기</li>
              <li>이용 목적: 훈련생 선발 및 선발 결과 안내</li>
              <li>보유 기간: 선발 종료 후 1년 (선발 시 훈련 관련 법령에 따른 기간)</li>
              <li>동의를 거부할 수 있으나 거부 시 지원 불가</li>
            </ul>
            <label class="check">
              <input type="checkbox" name="consent" value="1" required /> 위 내용에 동의함
            </label>
          </div>
          <Turnstile c={c} />
          <button class="btn block">제출</button>
        </form>
      </div>
    </Public>,
  );
});

web.post('/apply/:id', async (c) => {
  if (!mod(c, 'applicants')) return c.notFound();
  const x = (await openCourses(c)).find((v) => v.id === Number(c.req.param('id')));
  if (!x) return c.notFound();
  if (!recruiting(x, todayKST())) return go(c, '/apply', 'e:closed');
  const f = await c.req.parseBody();
  const back = `/apply/${x.id}`;
  if (str(f.website)) return go(c, back, 'applied_form'); // honeypot field against bots
  if (!(await turnstileOk(c, f))) return go(c, back, 'e:bot');
  const db = c.env.DB;
  const ip = clientIp(c);
  const recent = await db
    .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'apply' AND ip = ? AND created_at > datetime('now', '-1 hour')")
    .bind(ip)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) return go(c, back, 'e:locked');
  const name = str(f.name, 30);
  const birth = str(f.birth, 10);
  const phone = str(f.phone, 20);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || !/^[0-9\-\s]{9,20}$/.test(phone) || f.consent !== '1') return go(c, back, 'e:invalid');
  await db
    .prepare('INSERT INTO applicants (tenant_id, course_id, name, birth, phone, email, motivation, card_checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(c.get('tenant').id, x.id, name, birth, phone, str(f.email, 80) || null, str(f.motivation, 500) || null, f.card === '1' ? 1 : 0)
    .run();
  await audit(c, 'apply', `${x.name} ${x.cohort}`, name.slice(0, 1) + '**');
  return go(c, back, 'applied_form');
});

export default defineModule({
  key: 'applicants',
  label: '모집 및 선발',
  desc: '모집 공고, 온라인 지원서 접수, 서류 및 면접 점수, 합격자 등록',
  requires: ['trainees'],
  tableNames: ['applicants'],
  tables: [
    `CREATE TABLE IF NOT EXISTS applicants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    birth TEXT,
    phone TEXT,
    email TEXT,
    motivation TEXT,
    card_checked INTEGER NOT NULL DEFAULT 0,
    doc_score REAL,
    interview_score REAL,
    status TEXT NOT NULL DEFAULT '접수',
    memo TEXT,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE INDEX IF NOT EXISTS idx_applicants_course ON applicants (course_id, status)`,
  ],
  menu: [
    { section: '과정 운영', href: '/admin/applicants', label: '모집 및 선발', perm: 'applicant.write', order: 10 },
  ],
  admin,
  web,
});
