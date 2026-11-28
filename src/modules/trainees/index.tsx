/** Trainee roster: records, CSV import, status changes, portal accounts */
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
import { TraineeEvidence, purgeFiles } from '../evidence';
import { TraineeCases } from '../cases';
import { TraineeAcks } from '../acks';
import { discordStatusChanged } from '../discord';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

/* =====================================================================
 * Trainee roster
 * ===================================================================== */

admin.get('/trainees', need('trainee.read'), async (c) => {
  const T = terms(c);
  const courses = await listCourses(c);
  const courseId = Number(c.req.query('course') || 0);
  const status = c.req.query('status') ?? '';
  const q = str(c.req.query('q') ?? '', 30);
  let sql = 'SELECT t.*, c.name AS course_name, c.cohort FROM trainees t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ?';
  const args: (string | number)[] = [tid(c)];
  if (courseId) {
    sql += ' AND t.course_id = ?';
    args.push(courseId);
  }
  if (status) {
    sql += ' AND t.status = ?';
    args.push(status);
  }
  if (q) {
    sql += ' AND t.name LIKE ?';
    args.push(`%${q}%`);
  }
  sql += ' ORDER BY c.start_date DESC, t.name LIMIT 500';
  const { results } = await c.env.DB.prepare(sql)
    .bind(...args)
    .all<Trainee & { course_name: string; cohort: string }>();

  // Show attendance rates when a course is selected
  let rates = new Map<number, number>();
  const sel = courses.find((x) => x.id === courseId);
  if (sel) {
    const s = await courseStats(c, sel);
    rates = new Map(s.stats.map((v) => [v.t.id, v.sum.rate]));
  }
  const exportQs = new URLSearchParams({ course: String(courseId || ''), status, q }).toString();
  return c.html(
    <Shell
      c={c}
      title={`${T.trainee} 명부`}
      actions={
        <>
          {can(c, 'trainee.write') ? (
            <>
              <a class="btn" href={`/admin/trainees/new${courseId ? `?course=${courseId}` : ''}`}>
                {T.trainee} 등록
              </a>
              <a class="btn ghost" href={`/admin/trainees/import${courseId ? `?course=${courseId}` : ''}`}>
                일괄 등록(CSV)
              </a>
            </>
          ) : null}
          {can(c, 'export') ? (
            <a class="btn ghost" href={`/admin/trainees.csv?${exportQs}`}>
              명부 내려받기
            </a>
          ) : null}
        </>
      }
    >
      <Card>
        <form method="get" class="filter">
          <Select name="course" options={[['', '전체 과정'], ...courseOptions(courses)]} value={courseId || ''} />
          <Select name="status" options={[['', '전체 상태'], ...TRAINEE_STATUS.map((s) => [s, s] as [string, string])]} value={status} />
          <input name="q" placeholder="성명 검색" value={q} maxlength={30} />
          <button class="btn sm">조회</button>
        </form>
        {results.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>성명</th>
                  <th>생년월일</th>
                  <th>과정</th>
                  <th>상태</th>
                  {sel ? <th>출석률</th> : null}
                  <th>연락처</th>
                  <th>비고</th>
                </tr>
              </thead>
              <tbody>
                {results.map((t) => (
                  <tr>
                    <td>
                      <a href={`/admin/trainees/${t.id}`}>{t.name}</a>
                    </td>
                    <td class="nowrap">{maskBirth(t.birth)}</td>
                    <td class="small">
                      {t.course_name} {t.cohort}
                    </td>
                    <td>
                      <Badge s={t.status} />
                    </td>
                    {sel ? (
                      <td>
                        <Meter value={rates.get(t.id) ?? 0} warn={c.get('tenant').policy.minRate} />
                      </td>
                    ) : null}
                    <td class="nowrap">{maskPhone(t.phone)}</td>
                    <td class="small muted">{t.allowance_excluded ? '장려금 제외' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">목록의 개인정보는 일부 가림 처리됨. 상세 화면에서 권한 보유자만 전체 확인 가능.</p>
      </Card>
    </Shell>,
  );
});

admin.get('/trainees.csv', need('export'), async (c) => {
  const courseId = Number(c.req.query('course') || 0);
  const status = c.req.query('status') ?? '';
  let sql = 'SELECT t.*, c.name AS course_name, c.cohort FROM trainees t JOIN courses c ON c.id = t.course_id WHERE t.tenant_id = ?';
  const args: (string | number)[] = [tid(c)];
  if (courseId) {
    sql += ' AND t.course_id = ?';
    args.push(courseId);
  }
  if (status) {
    sql += ' AND t.status = ?';
    args.push(status);
  }
  const { results } = await c.env.DB.prepare(sql + ' ORDER BY c.start_date DESC, t.name')
    .bind(...args)
    .all<Trainee & { course_name: string; cohort: string }>();
  await audit(c, 'export.trainees', courseId ? `course:${courseId}` : 'all', `${results.length}명`);
  const csv = toCsv(
    ['과정명', '기수', '성명', '생년월일', '연락처', '이메일', '상태', '등록일', '중도탈락일', '사유', '장려금 제외'],
    results.map((t) => [t.course_name, t.cohort, t.name, t.birth, t.phone, t.email, t.status, t.enrolled_at, t.dropped_at, t.drop_reason, t.allowance_excluded ? 'Y' : '']),
  );
  return csvResponse(c, `훈련생명부_${todayKST()}.csv`, csv);
});



function TraineeForm({ c, t, courses, action }: { c: Ctx; t: Partial<Trainee>; courses: Course[]; action: string }) {
  return (
    <form method="post" action={action} class="form-grid">
      <Field label="과정" wide>
        <Select name="course_id" options={courseOptions(courses)} value={t.course_id ?? ''} required />
      </Field>
      <Field label="성명">
        <input name="name" required maxlength={30} value={t.name ?? ''} />
      </Field>
      <Field label="생년월일">
        <input name="birth" type="date" value={t.birth ?? ''} />
      </Field>
      <Field label="연락처">
        <input name="phone" maxlength={20} value={t.phone ?? ''} placeholder="010-0000-0000" />
      </Field>
      <Field label="이메일">
        <input name="email" type="email" maxlength={80} value={t.email ?? ''} />
      </Field>
      <Field label="등록일">
        <input name="enrolled_at" type="date" value={t.enrolled_at ?? todayKST()} />
      </Field>
      <label class="check field">
        <input type="checkbox" name="allowance_excluded" value="1" checked={!!t.allowance_excluded} /> 훈련장려금 지급 제외 (구직급여 수급, 근로계약 체결 등)
      </label>
      <label class="check field">
        <input type="checkbox" name="outcome_excluded" value="1" checked={!!t.outcome_excluded} /> 취업률 산정 제외 (훈련 시작 당시 재직, 불가피 사유 등)
      </label>
      <Field label="수료증 기재: 핵심 직무역량" wide hint="훈련개요서의 역량 중 실제 획득 역량. 쉼표로 구분">
        <input name="cert_competency" maxlength={300} value={t.cert_competency ?? ''} />
      </Field>
      <Field label="수료증 기재: 수행 프로젝트" wide hint="프로젝트명 / 주요 역할 / 사용 기술 형식, 여러 건은 줄바꿈">
        <textarea name="cert_project" rows={2} maxlength={600}>
          {t.cert_project ?? ''}
        </textarea>
      </Field>
      <Field label="메모" wide>
        <textarea name="memo" rows={2} maxlength={500}>
          {t.memo ?? ''}
        </textarea>
      </Field>
      <div class="form-actions wide">
        <button class="btn">저장</button>
        <a class="btn ghost" href={t.id ? `/admin/trainees/${t.id}` : '/admin/trainees'}>
          취소
        </a>
      </div>
    </form>
  );
}

async function readTrainee(c: Ctx) {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course_id, 10));
  const name = str(f.name, 30);
  if (!course || !name) return null;
  const birth = str(f.birth, 10);
  const enrolled = str(f.enrolled_at, 10);
  return {
    course,
    name,
    birth: isDate(birth) ? birth : null,
    phone: str(f.phone, 20) || null,
    email: str(f.email, 80) || null,
    enrolled_at: isDate(enrolled) ? enrolled : course.start_date,
    allowance_excluded: f.allowance_excluded === '1' ? 1 : 0,
    outcome_excluded: f.outcome_excluded === '1' ? 1 : 0,
    cert_competency: str(f.cert_competency, 300) || null,
    cert_project: str(f.cert_project, 600) || null,
    memo: str(f.memo, 500) || null,
  };
}

admin.get('/trainees/new', need('trainee.write'), async (c) => {
  const courses = await listCourses(c);
  return c.html(
    <Shell c={c} title={`${terms(c).trainee} 등록`}>
      <Card>
        <TraineeForm c={c} t={{ course_id: Number(c.req.query('course')) || courses[0]?.id }} courses={courses} action="/admin/trainees" />
      </Card>
    </Shell>,
  );
});

admin.post('/trainees', need('trainee.write'), async (c) => {
  const x = await readTrainee(c);
  if (!x) return go(c, '/admin/trainees/new', 'e:invalid');
  const row = await c.env.DB.prepare(
    `INSERT INTO trainees (tenant_id, course_id, name, birth, phone, email, enrolled_at, allowance_excluded, outcome_excluded, cert_competency, cert_project, memo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(tid(c), x.course.id, x.name, x.birth, x.phone, x.email, x.enrolled_at, x.allowance_excluded, x.outcome_excluded, x.cert_competency, x.cert_project, x.memo)
    .first<{ id: number }>();
  await audit(c, 'trainee.create', x.name, `${x.course.name} ${x.course.cohort}`);
  return go(c, `/admin/trainees/${row!.id}`, 'created');
});

admin.get('/trainees/import', need('trainee.write'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  return c.html(
    <Shell c={c} title={`${terms(c).trainee} 일괄 등록`}>
      <Card>
        <ul class="dash">
          <li>첫 줄은 머리글: 성명, 생년월일, 연락처, 이메일 (성명 외 생략 가능)</li>
          <li>엑셀에서 범위를 복사해 붙여넣기 가능 (탭 구분 자동 인식)</li>
          <li>같은 과정에 같은 성명과 생년월일이 이미 있으면 제외함</li>
        </ul>
        <form method="post" action="/admin/trainees/import" enctype="multipart/form-data" class="stack">
          <Field label="과정">
            <Select name="course_id" options={courseOptions(courses)} value={course?.id} />
          </Field>
          <Field label="CSV 파일">
            <input type="file" name="file" accept=".csv,text/csv,text/plain" />
          </Field>
          <Field label="또는 직접 붙여넣기">
            <textarea name="text" rows={8} placeholder={'성명,생년월일,연락처,이메일\n홍길동,1995-03-12,010-0000-1234,hong@example.com'}></textarea>
          </Field>
          <button class="btn">등록</button>
        </form>
      </Card>
    </Shell>,
  );
});



admin.post('/trainees/import', need('trainee.write'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course_id, 10));
  if (!course) return go(c, '/admin/trainees/import', 'e:invalid');
  const rows = parseCsv(await readUpload(f));
  if (rows.length < 2) return go(c, `/admin/trainees/import?course=${course.id}`, 'e:empty');
  const [head, ...body] = rows;
  const iName = findCol(head, ['성명', '이름', '훈련생명', '수강생명']);
  const iBirth = findCol(head, ['생년월일', '생일']);
  const iPhone = findCol(head, ['연락처', '휴대폰', '전화번호', '핸드폰']);
  const iEmail = findCol(head, ['이메일', 'email', 'E-mail']);
  if (iName < 0) return go(c, `/admin/trainees/import?course=${course.id}`, 'e:invalid');
  const { results: existing } = await c.env.DB.prepare('SELECT name, birth FROM trainees WHERE course_id = ?').bind(course.id).all<{ name: string; birth: string | null }>();
  const seen = new Set(existing.map((e) => `${e.name}|${e.birth ?? ''}`));
  const stmts: D1PreparedStatement[] = [];
  let skip = 0;
  for (const row of body.slice(0, 1000)) {
    const name = str(row[iName] ?? '', 30);
    if (!name) continue;
    const birth = iBirth >= 0 ? normDate(row[iBirth] ?? '') : '';
    const key = `${name}|${birth}`;
    if (seen.has(key)) {
      skip++;
      continue;
    }
    seen.add(key);
    stmts.push(
      c.env.DB.prepare('INSERT INTO trainees (tenant_id, course_id, name, birth, phone, email, enrolled_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(
        tid(c),
        course.id,
        name,
        birth || null,
        iPhone >= 0 ? str(row[iPhone] ?? '', 20) || null : null,
        iEmail >= 0 ? str(row[iEmail] ?? '', 80) || null : null,
        course.start_date,
      ),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'trainee.import', `${course.name} ${course.cohort}`, `${stmts.length}명`);
  return go(c, `/admin/trainees?course=${course.id}`, 'imported', { n: stmts.length, skip });
});

admin.get('/trainees/:id', need('trainee.read'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const course = (await getCourse(c, t.course_id))!;
  const policy = c.get('tenant').policy;
  const T = terms(c);
  const pii = can(c, 'pii.read');
  const db = c.env.DB;
  const [days, att, counsel, emp, scores, account] = await Promise.all([
    scheduleOf(c, course),
    attendanceOf(c, course.id),
    hasTable('counseling')
      ? db.prepare('SELECT * FROM counseling WHERE trainee_id = ? ORDER BY date DESC').bind(t.id).all<{ id: number; date: string; kind: string; content: string; action: string | null; counselor: string | null }>()
      : Promise.resolve({ results: [] as { id: number; date: string; kind: string; content: string; action: string | null; counselor: string | null }[] }),
    hasTable('employment')
      ? db.prepare('SELECT * FROM employment WHERE trainee_id = ?').bind(t.id).first<{ company: string; employed_at: string; kind: string; insured: number; related: number; note: string | null }>()
      : Promise.resolve(null),
    hasTable('assessments')
      ? db
          .prepare('SELECT a.name, a.weight, a.max_score, s.score FROM assessments a LEFT JOIN scores s ON s.assessment_id = a.id AND s.trainee_id = ? WHERE a.course_id = ? ORDER BY a.date')
          .bind(t.id, course.id)
          .all<{ name: string; weight: number; max_score: number; score: number | null }>()
      : Promise.resolve({ results: [] as { name: string; weight: number; max_score: number; score: number | null }[] }),
    t.user_id ? db.prepare('SELECT login_id, active FROM users WHERE id = ?').bind(t.user_id).first<{ login_id: string; active: number }>() : Promise.resolve(null),
  ]);
  if (pii) await audit(c, 'trainee.view', t.name, `id:${t.id}`);
  const td = daysFor(days, t);
  const rec = statusMap(att.get(t.id));
  const t0 = today();
  const periods = unitPeriods(course.start_date, course.end_date).filter((p) => p.from <= t0);
  const total = summarize(td, rec, t0, policy.lateToAbsent);
  const score = weightedScore(scores.results.map((s) => ({ weight: s.weight, max: s.max_score, score: s.score })));
  const recent = [...(att.get(t.id)?.values() ?? [])].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 15);

  return c.html(
    <Shell c={c} title={t.name} sub={`${course.name} ${course.cohort}`} actions={can(c, 'trainee.write') ? <a class="btn sm" href={`/admin/trainees/${t.id}/edit`}>정보 수정</a> : null}>
      <div class="stats">
        <Stat label="상태" value={<Badge s={t.status} />} note={t.dropped_at ? `${dateLabel(t.dropped_at)} ${t.drop_reason ?? ''}` : undefined} />
        <Stat label="누적 출석률" value={pct(total.rate)} tone={total.rate < policy.minRate ? 'warn' : ''} note={`${total.attended}/${total.scheduled}일 인정`} />
        <Stat label="결석" value={`${total.absent + total.missing}일`} note={`환산 결석 ${total.converted}일`} />
        <Stat label="지각, 조퇴, 외출" value={`${total.late + total.early + total.out}회`} />
        <Stat label="공가" value={`${total.leave}일`} />
        <Stat label="평가 점수" value={score === null ? '-' : `${score}점`} />
      </div>
      <div class="grid2">
        <Card title="인적 사항">
          <dl class="kv">
            <dt>생년월일</dt>
            <dd>{pii ? t.birth : maskBirth(t.birth)}</dd>
            <dt>연락처</dt>
            <dd>{pii ? t.phone : maskPhone(t.phone)}</dd>
            <dt>이메일</dt>
            <dd>{pii ? t.email : '***'}</dd>
            <dt>등록일</dt>
            <dd>{dateLabel(t.enrolled_at)}</dd>
            <dt>장려금</dt>
            <dd>{t.allowance_excluded ? '지급 제외' : '지급 대상'}</dd>
            <dt>포털 계정</dt>
            <dd>{account ? `${account.login_id}${account.active ? '' : ' (중지)'}` : '미발급'}</dd>
            <dt>메모</dt>
            <dd class="pre">{t.memo ?? ''}</dd>
          </dl>
          {can(c, 'trainee.write') && !account ? (
            <form method="post" action={`/admin/trainees/${t.id}/account`} class="inline-form">
              <input name="login_id" placeholder="아이디" required pattern="[A-Za-z0-9._\-]{4,40}" />
              <input name="password" type="password" placeholder="임시 비밀번호" required minlength={8} autocomplete="new-password" />
              <button class="btn sm">포털 계정 발급</button>
            </form>
          ) : null}
        </Card>
        {can(c, 'trainee.write') ? (
          <Card title="학적 변동">
            <form method="post" action={`/admin/trainees/${t.id}/status`} class="stack">
              <Field label="상태">
                <Select name="status" options={TRAINEE_STATUS} value={t.status} />
              </Field>
              <Field label="변동일" hint="중도탈락, 조기취업 시 마지막 훈련 참여일">
                <input type="date" name="date" value={t.dropped_at ?? ''} />
              </Field>
              <Field label="사유">
                <input name="reason" maxlength={100} value={t.drop_reason ?? ''} />
              </Field>
              <button class="btn">변동 처리</button>
            </form>
            <p class="hint">중도탈락 처리 시 HRD-Net 중도탈락 신고는 별도 처리 필요.</p>
          </Card>
        ) : null}
      </div>

      <Card title="단위기간별 출석">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>단위기간</th>
                <th class="r">소정일수</th>
                <th class="r">출석</th>
                <th class="r">지각</th>
                <th class="r">조퇴</th>
                <th class="r">외출</th>
                <th class="r">결석</th>
                <th class="r">공가</th>
                <th>출석률</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => {
                const s = summarize(
                  td.filter((d) => d >= p.from && d <= p.to),
                  rec,
                  t0,
                  policy.lateToAbsent,
                );
                return (
                  <tr>
                    <td class="nowrap">
                      {p.no}차 ({dateLabel(p.from)}~{dateLabel(p.to)})
                    </td>
                    <td class="r">{s.scheduled}</td>
                    <td class="r">{s.present}</td>
                    <td class="r">{s.late}</td>
                    <td class="r">{s.early}</td>
                    <td class="r">{s.out}</td>
                    <td class="r">{s.absent + s.missing}</td>
                    <td class="r">{s.leave}</td>
                    <td>
                      <Meter value={s.rate} warn={policy.minRate} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div class="grid2">
        <Card title="최근 출결 기록">
          {recent.length === 0 ? (
            <Empty />
          ) : (
            <table class="dense">
              <tbody>
                {recent.map((a) => (
                  <tr>
                    <td class="nowrap">{dateLabel(a.date)}</td>
                    <td>
                      <Badge s={a.status} />
                    </td>
                    <td class="small">
                      {a.check_in ?? '-'} ~ {a.check_out ?? '-'}
                    </td>
                    <td class="small muted">{a.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="평가 및 취업">
          {scores.results.length ? (
            <table class="dense">
              <tbody>
                {scores.results.map((s) => (
                  <tr>
                    <td>{s.name}</td>
                    <td class="small muted">가중치 {s.weight}</td>
                    <td class="r">{s.score === null ? '-' : `${s.score}/${s.max_score}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>평가 자료 없음</Empty>
          )}
          <h3>취업</h3>
          {emp ? (
            <ul class="dash">
              <li>
                취업처: {emp.company} ({emp.kind})
              </li>
              <li>취업일: {dateLabel(emp.employed_at)}</li>
              <li>
                고용보험: {emp.insured ? '가입' : '미가입'}, 훈련 관련 직종: {emp.related ? '해당' : '비해당'}
              </li>
            </ul>
          ) : (
            <p class="muted">취업 정보 없음</p>
          )}
        </Card>
      </div>

      {mod(c, 'counseling') ? (
        <Card title="상담 기록">
          {can(c, 'counsel.write') ? (
            <form method="post" action="/admin/counseling" class="form-grid compact">
              <input type="hidden" name="trainee_id" value={String(t.id)} />
              <input type="hidden" name="back" value={`/admin/trainees/${t.id}`} />
              <Field label="일자">
                <input type="date" name="date" value={todayKST()} required />
              </Field>
              <Field label="구분">
                <Select name="kind" options={COUNSEL_KINDS} />
              </Field>
              <Field label="상담 내용" wide>
                <textarea name="content" rows={2} required maxlength={2000}></textarea>
              </Field>
              <Field label="조치 사항" wide>
                <input name="action" maxlength={300} />
              </Field>
              <div class="form-actions wide">
                <button class="btn sm">상담 기록 추가</button>
              </div>
            </form>
          ) : null}
          {counsel.results.length === 0 ? (
            <Empty>상담 기록 없음</Empty>
          ) : (
            <ul class="timeline">
              {counsel.results.map((x) => (
                <li>
                  <div class="tl-head">
                    {dateLabel(x.date)} <Badge s={x.kind} tone="n" /> <span class="muted small">{x.counselor}</span>
                  </div>
                  <div class="pre">{x.content}</div>
                  {x.action ? <div class="small">조치: {x.action}</div> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
      <TraineeCases c={c} traineeId={t.id} />
      <TraineeAcks c={c} traineeId={t.id} courseId={t.course_id} />
      <TraineeEvidence c={c} traineeId={t.id} />
      <p class="muted small">{T.trainee} 개인정보 열람 기록은 감사 로그에 남음.</p>
    </Shell>,
  );
});

admin.get('/trainees/:id/edit', need('trainee.write'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const courses = await listCourses(c);
  return c.html(
    <Shell c={c} title={`${t.name} 정보 수정`}>
      <Card>
        <TraineeForm c={c} t={t} courses={courses} action={`/admin/trainees/${t.id}`} />
      </Card>
      <Card title="삭제">
        <p class="hint">출결, 상담, 평가 기록이 함께 삭제됨. 수료 및 정산 자료 보존 기간을 확인 후 처리 바람.</p>
        <Confirm action={`/admin/trainees/${t.id}/delete`} label={`${terms(c).trainee} 삭제`} message="관련 기록이 모두 삭제됨. 되돌릴 수 없음." tone="danger" />
      </Card>
    </Shell>,
  );
});

admin.post('/trainees/:id', need('trainee.write'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const x = await readTrainee(c);
  if (!x) return go(c, `/admin/trainees/${t.id}/edit`, 'e:invalid');
  await c.env.DB.prepare(
    `UPDATE trainees SET course_id = ?, name = ?, birth = ?, phone = ?, email = ?, enrolled_at = ?, allowance_excluded = ?, outcome_excluded = ?,
       cert_competency = ?, cert_project = ?, memo = ? WHERE id = ? AND tenant_id = ?`,
  )
    .bind(x.course.id, x.name, x.birth, x.phone, x.email, x.enrolled_at, x.allowance_excluded, x.outcome_excluded, x.cert_competency, x.cert_project, x.memo, t.id, tid(c))
    .run();
  if (x.course.id !== t.course_id) await c.env.DB.prepare('UPDATE attendance SET course_id = ? WHERE trainee_id = ?').bind(x.course.id, t.id).run();
  await audit(c, 'trainee.update', x.name);
  return go(c, `/admin/trainees/${t.id}`, 'saved');
});

admin.post('/trainees/:id/status', need('trainee.write'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const f = await c.req.parseBody();
  const status = str(f.status, 10);
  if (!TRAINEE_STATUS.includes(status)) return go(c, `/admin/trainees/${t.id}`, 'e:invalid');
  const date = str(f.date, 10);
  const leaving = status === '중도탈락' || status === '조기취업';
  if (leaving && !isDate(date)) return go(c, `/admin/trainees/${t.id}`, 'e:invalid');
  await c.env.DB.prepare('UPDATE trainees SET status = ?, dropped_at = ?, drop_reason = ? WHERE id = ? AND tenant_id = ?')
    .bind(status, leaving ? date : null, leaving ? str(f.reason, 100) || null : null, t.id, tid(c))
    .run();
  await audit(c, 'trainee.status', t.name, `${t.status} -> ${status}`);
  discordStatusChanged(c, t.id);
  return go(c, `/admin/trainees/${t.id}`, 'saved');
});

admin.post('/trainees/:id/account', need('trainee.write'), async (c) => {
  if (c.get('demo')) return go(c, `/admin/trainees/${c.req.param('id')}`, 'e:demo');
  const t = await getTrainee(c, c.req.param('id'));
  if (!t || t.user_id) return go(c, '/admin/trainees', 'e:invalid');
  const f = await c.req.parseBody();
  const loginId = str(f.login_id, 40);
  const pw = typeof f.password === 'string' ? f.password : '';
  if (!/^[A-Za-z0-9._-]{4,40}$/.test(loginId)) return go(c, `/admin/trainees/${t.id}`, 'e:invalid');
  if (passwordProblem(pw)) return go(c, `/admin/trainees/${t.id}`, 'e:password');
  const dup = await c.env.DB.prepare('SELECT id FROM users WHERE login_id = ?').bind(loginId).first();
  if (dup) return go(c, `/admin/trainees/${t.id}`, 'e:dup');
  const u = await c.env.DB.prepare("INSERT INTO users (tenant_id, login_id, name, role, password_hash) VALUES (?, ?, ?, 'trainee', ?) RETURNING id")
    .bind(tid(c), loginId, t.name, await hashPassword(pw, iterations(c)))
    .first<{ id: number }>();
  await c.env.DB.prepare('UPDATE trainees SET user_id = ? WHERE id = ?').bind(u!.id, t.id).run();
  await audit(c, 'user.create', loginId, `훈련생 포털 계정: ${t.name}`);
  return go(c, `/admin/trainees/${t.id}`, 'created');
});

admin.post('/trainees/:id/delete', need('trainee.write'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const db = c.env.DB;
  if (hasTable('evidence_files')) await purgeFiles(c.env, 'trainee_id = ? AND tenant_id = ?', [t.id, tid(c)]);
  await db.batch([
    db.prepare('DELETE FROM attendance WHERE trainee_id = ?').bind(t.id),
    ...(hasTable('case_steps') ? [db.prepare('DELETE FROM case_steps WHERE case_id IN (SELECT id FROM cases WHERE trainee_id = ?)').bind(t.id)] : []),
    ...['counseling', 'scores', 'employment', 'leave_requests', 'cases', 'ack_records', 'discord_links'].filter(hasTable).map((tb) => db.prepare(`DELETE FROM ${tb} WHERE trainee_id = ?`).bind(t.id)),
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').bind(t.user_id ?? 0),
    db.prepare('DELETE FROM trainees WHERE id = ? AND tenant_id = ?').bind(t.id, tid(c)),
  ]);
  await audit(c, 'trainee.delete', t.name);
  return go(c, `/admin/trainees?course=${t.course_id}`, 'deleted');
});

export default defineModule({
  key: 'trainees',
  label: '훈련생 명부',
  desc: '등록, CSV 일괄 등록, 학적 변동, 개인정보 가림 표시',
  core: true,
  requires: ['courses'],
  tableNames: ['trainees'],
  tables: [
    `CREATE TABLE IF NOT EXISTS trainees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    user_id INTEGER,
    name TEXT NOT NULL,
    birth TEXT,
    phone TEXT,
    email TEXT,
    status TEXT NOT NULL DEFAULT '수강중',
    enrolled_at TEXT,
    dropped_at TEXT,
    drop_reason TEXT,
    allowance_excluded INTEGER NOT NULL DEFAULT 0,
    outcome_excluded INTEGER NOT NULL DEFAULT 0,
    cert_competency TEXT,
    cert_project TEXT,
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE INDEX IF NOT EXISTS idx_trainees_course ON trainees (course_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_trainees_tenant ON trainees (tenant_id)`,
  ],
  menu: [
    { section: '과정 운영', href: '/admin/trainees', label: (t) => `${t.trainee} 명부`, perm: 'trainee.read', order: 20 },
  ],
  admin,
});
