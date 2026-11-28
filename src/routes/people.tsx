/** Trainee roster, recruitment, counseling, employment */
import { Hono } from 'hono';
import { APPLICANT_STATUS, COUNSEL_KINDS, EMPLOY_KINDS, TRAINEE_STATUS } from '../config';
import { hashPassword, iterations, passwordProblem } from '../lib/auth';
import { audit, attendanceOf, can, daysFor, getCourse, getTrainee, go, listCourses, mod, need, resolveCourse, scheduleOf, statusMap, terms, tid, today } from '../lib/ctx';
import { addDays, summarize, unitPeriods, weightedScore } from '../lib/rules';
import { courseStats } from '../lib/stats';
import { dateLabel, findCol, float, isDate, maskBirth, maskPhone, normDate, parseCsv, pct, str, toCsv, todayKST } from '../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../types';
import { Badge, Card, Confirm, CourseSelect, Empty, Field, Meter, Select, Shell, Stat } from '../views/ui';

const r = new Hono<AppEnv>();

const courseOptions = (courses: Course[]): [number, string][] => courses.map((x) => [x.id, `[${x.status}] ${x.name} ${x.cohort}`]);

/* =====================================================================
 * Trainee roster
 * ===================================================================== */

r.get('/trainees', need('trainee.read'), async (c) => {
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

r.get('/trainees.csv', need('export'), async (c) => {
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

export function csvResponse(c: Ctx, filename: string, csv: string) {
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  c.header('Cache-Control', 'no-store');
  return c.body(csv);
}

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

r.get('/trainees/new', need('trainee.write'), async (c) => {
  const courses = await listCourses(c);
  return c.html(
    <Shell c={c} title={`${terms(c).trainee} 등록`}>
      <Card>
        <TraineeForm c={c} t={{ course_id: Number(c.req.query('course')) || courses[0]?.id }} courses={courses} action="/admin/trainees" />
      </Card>
    </Shell>,
  );
});

r.post('/trainees', need('trainee.write'), async (c) => {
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

r.get('/trainees/import', need('trainee.write'), async (c) => {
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

export async function readUpload(f: Record<string, unknown>): Promise<string> {
  const file = f.file;
  if (file && typeof file === 'object' && 'text' in file && (file as File).size > 0) {
    if ((file as File).size > 2 * 1024 * 1024) return '';
    const buf = await (file as File).arrayBuffer();
    // Try UTF-8 first, then EUC-KR (Excel default for Korean)
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buf);
    } catch {
      try {
        return new TextDecoder('euc-kr').decode(buf);
      } catch {
        return '';
      }
    }
  }
  return typeof f.text === 'string' ? f.text.slice(0, 2 * 1024 * 1024) : '';
}

r.post('/trainees/import', need('trainee.write'), async (c) => {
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

r.get('/trainees/:id', need('trainee.read'), async (c) => {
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
    db.prepare('SELECT * FROM counseling WHERE trainee_id = ? ORDER BY date DESC').bind(t.id).all<{ id: number; date: string; kind: string; content: string; action: string | null; counselor: string | null }>(),
    db.prepare('SELECT * FROM employment WHERE trainee_id = ?').bind(t.id).first<{ company: string; employed_at: string; kind: string; insured: number; related: number; note: string | null }>(),
    db
      .prepare('SELECT a.name, a.weight, a.max_score, s.score FROM assessments a LEFT JOIN scores s ON s.assessment_id = a.id AND s.trainee_id = ? WHERE a.course_id = ? ORDER BY a.date')
      .bind(t.id, course.id)
      .all<{ name: string; weight: number; max_score: number; score: number | null }>(),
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
      <p class="muted small">{T.trainee} 개인정보 열람 기록은 감사 로그에 남음.</p>
    </Shell>,
  );
});

r.get('/trainees/:id/edit', need('trainee.write'), async (c) => {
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

r.post('/trainees/:id', need('trainee.write'), async (c) => {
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

r.post('/trainees/:id/status', need('trainee.write'), async (c) => {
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
  return go(c, `/admin/trainees/${t.id}`, 'saved');
});

r.post('/trainees/:id/account', need('trainee.write'), async (c) => {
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

r.post('/trainees/:id/delete', need('trainee.write'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const db = c.env.DB;
  await db.batch([
    db.prepare('DELETE FROM attendance WHERE trainee_id = ?').bind(t.id),
    db.prepare('DELETE FROM counseling WHERE trainee_id = ?').bind(t.id),
    db.prepare('DELETE FROM scores WHERE trainee_id = ?').bind(t.id),
    db.prepare('DELETE FROM employment WHERE trainee_id = ?').bind(t.id),
    db.prepare('DELETE FROM leave_requests WHERE trainee_id = ?').bind(t.id),
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').bind(t.user_id ?? 0),
    db.prepare('DELETE FROM trainees WHERE id = ? AND tenant_id = ?').bind(t.id, tid(c)),
  ]);
  await audit(c, 'trainee.delete', t.name);
  return go(c, `/admin/trainees?course=${t.course_id}`, 'deleted');
});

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

r.get('/applicants', need('applicant.write', 'applicants'), async (c) => {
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

r.post('/applicants/save', need('applicant.write', 'applicants'), async (c) => {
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

r.post('/applicants/enroll', need('applicant.write', 'applicants'), async (c) => {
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

r.get('/applicants.csv', need('export'), async (c) => {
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

/* =====================================================================
 * Counseling log
 * ===================================================================== */

r.get('/counseling', need('counsel.write', 'counseling'), async (c) => {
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

function safeBack(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.startsWith('/admin/') && !v.startsWith('//') ? v : fallback;
}

r.post('/counseling', need('counsel.write', 'counseling'), async (c) => {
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

r.post('/counseling/:id/delete', need('counsel.write', 'counseling'), async (c) => {
  const f = await c.req.parseBody();
  await c.env.DB.prepare('DELETE FROM counseling WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).run();
  await audit(c, 'counsel.delete', `id:${c.req.param('id')}`);
  return go(c, safeBack(f.back, '/admin/counseling'), 'deleted');
});

/* =====================================================================
 * Employment
 * ===================================================================== */

r.get('/employment', need('employment.write', 'employment'), async (c) => {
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

r.post('/employment', need('employment.write', 'employment'), async (c) => {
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

r.post('/employment/:tid/delete', need('employment.write', 'employment'), async (c) => {
  const f = await c.req.parseBody();
  const t = await getTrainee(c, c.req.param('tid'));
  if (t) await c.env.DB.prepare('DELETE FROM employment WHERE trainee_id = ? AND tenant_id = ?').bind(t.id, tid(c)).run();
  await audit(c, 'employment.delete', t?.name ?? '');
  return go(c, `/admin/employment?course=${str(f.course, 10)}`, 'deleted');
});

r.get('/employment.csv', need('export'), async (c) => {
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

export default r;
