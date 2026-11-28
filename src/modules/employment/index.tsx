/** Employment: employers, insurance, regulation-based employment rate */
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
import { hasTable } from '../index';
import { purgeFiles } from '../evidence';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

/* =====================================================================
 * Employment
 * ===================================================================== */

admin.get('/employment', need('employment.write', 'employment'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="취업 관리">
        <Empty>등록된 과정 없음</Empty>
      </Shell>,
    );
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.status, t.outcome_excluded, e.company, e.employed_at, e.kind, e.insured, e.related, e.note
       FROM trainees t LEFT JOIN employment e ON e.trainee_id = t.id
      WHERE t.course_id = ? AND t.tenant_id = ? AND t.status != '중도탈락' ORDER BY t.name`,
  )
    .bind(course.id, tid(c))
    .all<{ id: number; name: string; status: string; outcome_excluded: number; company: string | null; employed_at: string | null; kind: string | null; insured: number | null; related: number | null; note: string | null }>();
  // Employment rate = (B + C) / (C + A - D - E) x 100 (Learning Card Rules Art. 41)
  // A completers, B employed after completion, C early employment, D+E excluded (unavoidable, employed at start)
  const A = results.filter((x) => x.status === '수료');
  const B = A.filter((x) => x.company && !x.outcome_excluded);
  const C = results.filter((x) => x.status === '조기취업');
  const DE = A.filter((x) => x.outcome_excluded && !x.company);
  const denom = C.length + A.length - DE.length;
  const finished = [...A, ...C];
  const employed = [...B, ...C];
  const insured = finished.filter((x) => x.company && x.insured);
  const rate = denom > 0 ? ((B.length + C.length) / denom) * 100 : 0;
  const insuredRate = denom > 0 ? (insured.length / denom) * 100 : 0;
  const due = addDays(course.end_date, 213);
  return c.html(
    <Shell
      c={c}
      title="취업 관리"
      actions={
        can(c, 'export') ? (
          <a class="btn ghost" href={`/admin/employment.csv?course=${course.id}`}>
            취업 현황 내려받기
          </a>
        ) : null
      }
    >
      <CourseSelect courses={courses} course={course} action="/admin/employment" />
      <div class="stats">
        <Stat label="수료인원 (A)" value={`${A.length}명`} note={`산정 제외 ${DE.length}명`} />
        <Stat label="조기취업 (C)" value={`${C.length}명`} />
        <Stat label="수료 후 취업 (B)" value={`${B.length}명`} />
        <Stat label="취업률" value={pct(rate)} note="(B + C) / (C + A - 제외)" />
        <Stat label="고용보험 가입 비율" value={pct(insuredRate)} note={`가입 ${insured.length}명`} />
        <Stat label="취업 입력 기한" value={dateLabel(due)} note="훈련종료일부터 7개월" tone={today() > addDays(course.end_date, 180) && today() <= due ? 'warn' : ''} />
      </div>
      <p class="hint">
        취업 인정: 훈련종료 후 6개월 이내 월 소정근로 60시간 이상, 60시간 미만 피보험자, 월 10일 이상 일용근로, 사업자등록 신규 개시 중 하나. 고용보험 미가입자는 근로계약서, 재직증명서 등 증빙 필요.
      </p>
      <Card title="취업 정보 등록">
        <form method="post" action="/admin/employment" class="form-grid compact">
          <input type="hidden" name="course" value={String(course.id)} />
          <Field label={terms(c).trainee}>
            <Select name="trainee_id" options={results.map((x) => [x.id, `${x.name} (${x.status})`] as [number, string])} required />
          </Field>
          <Field label="취업처">
            <input name="company" required maxlength={60} />
          </Field>
          <Field label="취업일">
            <input name="employed_at" type="date" required />
          </Field>
          <Field label="고용 형태">
            <Select name="kind" options={EMPLOY_KINDS} />
          </Field>
          <label class="check field">
            <input type="checkbox" name="insured" value="1" checked /> 고용보험 가입
          </label>
          <label class="check field">
            <input type="checkbox" name="related" value="1" checked /> 훈련 관련 직종
          </label>
          <Field label="비고" wide>
            <input name="note" maxlength={200} placeholder="증빙(근로계약서, 고용보험 가입 이력 등) 확인 내용" />
          </Field>
          <div class="form-actions wide">
            <button class="btn">저장</button>
          </div>
        </form>
        <p class="hint">같은 {terms(c).trainee}의 정보를 다시 저장하면 기존 내용이 바뀜. 산정 제외 대상은 {terms(c).trainee} 정보 수정 화면에서 지정. AI 캠퍼스 성과평가 취업률은 산식이 다르므로 사업 공고 확인.</p>
      </Card>
      <Card title="취업 현황">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>성명</th>
                <th>상태</th>
                <th>취업처</th>
                <th>취업일</th>
                <th>형태</th>
                <th>고용보험</th>
                <th>관련 직종</th>
                <th>비고</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {results.map((x) => (
                <tr>
                  <td>
                    <a href={`/admin/trainees/${x.id}`}>{x.name}</a>
                  </td>
                  <td>
                    <Badge s={x.status} />
                  </td>
                  <td>{x.company ?? <span class="muted">미취업</span>}</td>
                  <td class="nowrap">{dateLabel(x.employed_at)}</td>
                  <td>{x.kind ?? ''}</td>
                  <td>{x.company ? (x.insured ? '가입' : '미가입') : ''}</td>
                  <td>{x.company ? (x.related ? '해당' : '비해당') : ''}</td>
                  <td class="small">{x.note ?? ''}</td>
                  <td>{x.company ? <Confirm action={`/admin/employment/${x.id}/delete`} label="삭제" message="취업 정보를 삭제함." fields={{ course: course.id }} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Shell>,
  );
});

admin.post('/employment', need('employment.write', 'employment'), async (c) => {
  const f = await c.req.parseBody();
  const back = `/admin/employment?course=${str(f.course, 10)}`;
  const t = await getTrainee(c, str(f.trainee_id, 10));
  const company = str(f.company, 60);
  const date = str(f.employed_at, 10);
  if (!t || !company || !isDate(date)) return go(c, back, 'e:invalid');
  const kind = EMPLOY_KINDS.includes(str(f.kind, 10)) ? str(f.kind, 10) : '기타';
  await c.env.DB.prepare(
    `INSERT INTO employment (tenant_id, trainee_id, company, employed_at, kind, insured, related, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(trainee_id) DO UPDATE SET company = excluded.company, employed_at = excluded.employed_at, kind = excluded.kind,
       insured = excluded.insured, related = excluded.related, note = excluded.note`,
  )
    .bind(tid(c), t.id, company, date, kind, f.insured === '1' ? 1 : 0, f.related === '1' ? 1 : 0, str(f.note, 200) || null)
    .run();
  await audit(c, 'employment.save', t.name, company);
  return go(c, back, 'saved');
});

admin.post('/employment/:tid/delete', need('employment.write', 'employment'), async (c) => {
  const f = await c.req.parseBody();
  const t = await getTrainee(c, c.req.param('tid'));
  if (t) {
    await c.env.DB.prepare('DELETE FROM employment WHERE trainee_id = ? AND tenant_id = ?').bind(t.id, tid(c)).run();
    // The employment record's evidence goes with it
    if (hasTable('evidence_files')) await purgeFiles(c.env, "trainee_id = ? AND tenant_id = ? AND owner_type = 'employment'", [t.id, tid(c)]);
  }
  await audit(c, 'employment.delete', t?.name ?? '');
  return go(c, `/admin/employment?course=${str(f.course, 10)}`, 'deleted');
});

admin.get('/employment.csv', need('export'), async (c) => {
  const course = await getCourse(c, c.req.query('course'));
  if (!course) return c.notFound();
  const { results } = await c.env.DB.prepare(
    `SELECT t.name, t.birth, t.status, e.company, e.employed_at, e.kind, e.insured, e.related, e.note
       FROM trainees t LEFT JOIN employment e ON e.trainee_id = t.id WHERE t.course_id = ? AND t.tenant_id = ? ORDER BY t.name`,
  )
    .bind(course.id, tid(c))
    .all<{ name: string; birth: string; status: string; company: string | null; employed_at: string | null; kind: string | null; insured: number | null; related: number | null; note: string | null }>();
  await audit(c, 'export.employment', `${course.name} ${course.cohort}`);
  return csvResponse(
    c,
    `취업현황_${course.name}_${course.cohort}.csv`,
    toCsv(
      ['성명', '생년월일', '상태', '취업처', '취업일', '고용형태', '고용보험', '관련직종', '비고'],
      results.map((x) => [x.name, x.birth, x.status, x.company, x.employed_at, x.kind, x.company ? (x.insured ? 'Y' : 'N') : '', x.company ? (x.related ? 'Y' : 'N') : '', x.note]),
    ),
  );
});

export default defineModule({
  key: 'employment',
  label: '취업 관리',
  desc: '취업처, 고용보험 가입 여부, 취업률 집계',
  requires: ['trainees'],
  tableNames: ['employment'],
  tables: [
    `CREATE TABLE IF NOT EXISTS employment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL UNIQUE,
    company TEXT NOT NULL,
    employed_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    insured INTEGER NOT NULL DEFAULT 0,
    related INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  ],
  menu: [
    { section: '성과 관리', href: '/admin/employment', label: '취업 관리', perm: 'employment.write', order: 20 },
  ],
  admin,
});
