/** Daily attendance, monthly sheet, import, leave requests, allowances */
import { Hono } from 'hono';
import { ATT_STATUS, WEEKDAY_LABEL } from '../config';
import { audit, attendanceOf, daysFor, getCourse, go, need, resolveCourse, scheduleOf, statusMap, terms, tid, today, traineesOf } from '../lib/ctx';
import { addDays, allowance, judgeTimes, summarize, unitPeriods, weekday, type AttStatus } from '../lib/rules';
import { dateLabel, findCol, isDate, isTime, normDate, normTime, parseCsv, pct, str, toCsv, won } from '../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../types';
import { Badge, Card, CourseSelect, Empty, Field, Meter, Select, Shell, Stat } from '../views/ui';
import { csvResponse, readUpload } from './people';

const r = new Hono<AppEnv>();

const NO_COURSE = (c: Ctx, title: string) =>
  c.html(
    <Shell c={c} title={title}>
      <Empty>등록된 과정 없음</Empty>
    </Shell>,
  );

/** Trainees enrolled on a given day */
function enrolledOn(list: Trainee[], d: string) {
  return list.filter((t) => (!t.dropped_at || t.dropped_at >= d) && (!t.enrolled_at || t.enrolled_at <= d || true));
}

/* ---------- Daily attendance ---------- */

r.get('/attendance', need('attendance.write'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course) return NO_COURSE(c, '일일 출결');
  const days = await scheduleOf(c, course);
  const t0 = today();
  const q = c.req.query('date') ?? '';
  const date = isDate(q) ? q : days.includes(t0) ? t0 : ([...days].reverse().find((d) => d <= t0) ?? days[0] ?? t0);
  const isDay = days.includes(date);
  const idx = days.indexOf(date);
  const prev = idx > 0 ? days[idx - 1] : [...days].reverse().find((d) => d < date);
  const next = idx >= 0 && idx < days.length - 1 ? days[idx + 1] : days.find((d) => d > date);
  const trainees = enrolledOn(await traineesOf(c, course.id), date);
  const att = await attendanceOf(c, course.id, date, date);
  const counts = Object.fromEntries(ATT_STATUS.map((s) => [s, 0])) as Record<string, number>;
  let blank = 0;
  for (const t of trainees) {
    const a = att.get(t.id)?.get(date);
    if (a) counts[a.status] = (counts[a.status] ?? 0) + 1;
    else blank++;
  }
  const opts: [string, string][] = [['', '미입력'], ['auto', '시각 기준 판정'], ...ATT_STATUS.map((s) => [s, s] as [string, string])];
  return c.html(
    <Shell c={c} title="일일 출결" sub={`${course.name} ${course.cohort} | 훈련시간 ${course.start_time}~${course.end_time}`}>
      <CourseSelect courses={courses} course={course} action="/admin/attendance" />
      <div class="daynav">
        {prev ? (
          <a class="btn ghost sm" href={`/admin/attendance?course=${course.id}&date=${prev}`}>
            이전 훈련일
          </a>
        ) : null}
        <form method="get" class="inline">
          <input type="hidden" name="course" value={String(course.id)} />
          <input type="date" name="date" value={date} data-autosubmit min={course.start_date} max={course.end_date} />
        </form>
        <strong>
          {dateLabel(date)} ({WEEKDAY_LABEL[weekday(date)]})
        </strong>
        {next ? (
          <a class="btn ghost sm" href={`/admin/attendance?course=${course.id}&date=${next}`}>
            다음 훈련일
          </a>
        ) : null}
        {date !== t0 && days.includes(t0) ? (
          <a class="btn ghost sm" href={`/admin/attendance?course=${course.id}`}>
            오늘
          </a>
        ) : null}
      </div>
      {!isDay ? <div class="flash err">훈련일이 아님 (휴강일 또는 훈련 요일 외). 기록은 저장되지만 출석률 계산에서 제외됨.</div> : null}
      <div class="stats compact">
        {ATT_STATUS.map((s) => (
          <Stat label={s} value={`${counts[s]}명`} />
        ))}
        <Stat label="미입력" value={`${blank}명`} tone={blank && date < t0 ? 'warn' : ''} />
      </div>
      <Card
        title={`${terms(c).trainee} 출결 (${trainees.length}명)`}
        right={
          <button type="button" class="btn ghost sm" data-fill-select="att" data-fill-value="출석">
            미입력자 출석으로 채우기
          </button>
        }
      >
        {trainees.length === 0 ? (
          <Empty>재적 {terms(c).trainee} 없음</Empty>
        ) : (
          <form method="post" action="/admin/attendance">
            <input type="hidden" name="course" value={String(course.id)} />
            <input type="hidden" name="date" value={date} />
            <div class="table-wrap">
              <table class="dense">
                <thead>
                  <tr>
                    <th>성명</th>
                    <th>상태</th>
                    <th>입실</th>
                    <th>퇴실</th>
                    <th>비고</th>
                    <th>입력 경로</th>
                  </tr>
                </thead>
                <tbody>
                  {trainees.map((t) => {
                    const a = att.get(t.id)?.get(date);
                    return (
                      <tr>
                        <td class="nowrap">
                          {t.name}
                          <input type="hidden" name="ids" value={String(t.id)} />
                        </td>
                        <td>
                          <select name={`st_${t.id}`} data-fill="att">
                            {opts.map(([v, l]) => (
                              <option value={v} selected={(a?.status ?? '') === v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input type="time" name={`in_${t.id}`} value={a?.check_in ?? ''} />
                        </td>
                        <td>
                          <input type="time" name={`out_${t.id}`} value={a?.check_out ?? ''} />
                        </td>
                        <td>
                          <input name={`note_${t.id}`} value={a?.note ?? ''} maxlength={100} />
                        </td>
                        <td class="small muted">{a ? ({ self: '본인 입퇴실', import: '자료 업로드', manual: '직접 입력' } as Record<string, string>)[a.source ?? 'manual'] : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div class="form-actions">
              <button class="btn">출결 저장</button>
              <span class="hint">시각 기준 판정: 입실 {course.start_time} 이후 지각, 퇴실 {course.end_time} 이전 조퇴, 참여 시간 {c.get('tenant').policy.halfDayRule}% 미만 결석</span>
            </div>
          </form>
        )}
      </Card>
    </Shell>,
  );
});

r.post('/attendance', need('attendance.write'), async (c) => {
  const f = await c.req.parseBody({ all: true });
  const course = await getCourse(c, String(f.course));
  const date = String(f.date ?? '');
  if (!course || !isDate(date)) return go(c, '/admin/attendance', 'e:invalid');
  const policy = c.get('tenant').policy;
  const ids = (Array.isArray(f.ids) ? f.ids : f.ids ? [f.ids] : []).map(Number).filter(Boolean);
  const valid = new Set((await traineesOf(c, course.id)).map((t) => t.id));
  const g = (k: string) => (typeof f[k] === 'string' ? (f[k] as string).trim() : '');
  const uid = c.get('user')!.id;
  const stmts: D1PreparedStatement[] = [];
  for (const id of ids) {
    if (!valid.has(id)) continue;
    let st = g(`st_${id}`);
    const inn = isTime(g(`in_${id}`)) ? g(`in_${id}`) : null;
    const out = isTime(g(`out_${id}`)) ? g(`out_${id}`) : null;
    const note = str(g(`note_${id}`), 100) || null;
    if (st === '') {
      stmts.push(c.env.DB.prepare('DELETE FROM attendance WHERE trainee_id = ? AND date = ?').bind(id, date));
      continue;
    }
    if (st === 'auto') st = judgeTimes(inn, out, course.start_time, course.end_time, policy);
    if (!(ATT_STATUS as readonly string[]).includes(st)) continue;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO attendance (course_id, trainee_id, date, status, check_in, check_out, note, source, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, datetime('now'))
         ON CONFLICT(trainee_id, date) DO UPDATE SET status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out,
           note = excluded.note, source = CASE WHEN attendance.status = excluded.status AND attendance.check_in IS excluded.check_in AND attendance.check_out IS excluded.check_out THEN attendance.source ELSE 'manual' END,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(course.id, id, date, st, inn, out, note, uid),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'attendance.save', `${course.name} ${course.cohort}`, date);
  return go(c, `/admin/attendance?course=${course.id}&date=${date}`, 'saved', { n: stmts.length });
});

/* ---------- Monthly sheet ---------- */

const MARK: Record<string, string> = { 출석: '○', 지각: '지', 조퇴: '조', 외출: '외', 결석: '×', 공가: '공' };

async function monthly(c: Ctx, course: Course, month: string) {
  const days = (await scheduleOf(c, course)).filter((d) => d.startsWith(month));
  const trainees = await traineesOf(c, course.id);
  const att = await attendanceOf(c, course.id, `${month}-01`, `${month}-31`);
  return { days, trainees, att };
}

function monthsOf(course: Course): string[] {
  const out: string[] = [];
  let m = course.start_date.slice(0, 7);
  const end = course.end_date.slice(0, 7);
  while (m <= end && out.length < 60) {
    out.push(m);
    const [y, mm] = m.split('-').map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
  }
  return out;
}

r.get('/attendance/monthly', need('attendance.write'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course) return NO_COURSE(c, '월별 출석부');
  const months = monthsOf(course);
  const q = c.req.query('month') ?? '';
  const cur = today().slice(0, 7);
  const month = months.includes(q) ? q : months.includes(cur) ? cur : months[months.length - 1];
  const { days, trainees, att } = await monthly(c, course, month);
  const t0 = today();
  const policy = c.get('tenant').policy;
  return c.html(
    <Shell
      c={c}
      title="월별 출석부"
      sub={`${course.name} ${course.cohort} | ${month.replace('-', '년 ')}월`}
      actions={
        <>
          <button type="button" class="btn ghost" data-print>
            인쇄
          </button>
          <a class="btn ghost" href={`/admin/attendance/monthly.csv?course=${course.id}&month=${month}`}>
            CSV 내려받기
          </a>
          <a class="btn ghost" href={`/admin/attendance/requests?course=${course.id}&month=${month}`}>
            출석입력요청대장
          </a>
        </>
      }
    >
      <div class="no-print">
        <CourseSelect courses={courses} course={course} action="/admin/attendance/monthly" />
        <div class="tabs">
          {months.map((m) => (
            <a href={`/admin/attendance/monthly?course=${course.id}&month=${m}`} class={m === month ? 'on' : ''}>
              {Number(m.slice(5))}월
            </a>
          ))}
        </div>
      </div>
      <div class="print-only print-head">
        <h2>
          출석부 ({course.name} {course.cohort}, {month.replace('-', '년 ')}월)
        </h2>
        <p>{c.get('tenant').brand.orgName}</p>
      </div>
      <Card>
        <div class="table-wrap">
          <table class="grid-table">
            <thead>
              <tr>
                <th class="sticky">성명</th>
                {days.map((d) => (
                  <th class={weekday(d) === 1 ? 'wk' : ''}>
                    {Number(d.slice(8))}
                    <br />
                    <span class="small muted">{WEEKDAY_LABEL[weekday(d)]}</span>
                  </th>
                ))}
                <th>출석</th>
                <th>지각</th>
                <th>조퇴</th>
                <th>외출</th>
                <th>결석</th>
                <th>공가</th>
                <th>월 출석률</th>
              </tr>
            </thead>
            <tbody>
              {trainees.map((t) => {
                const rec = att.get(t.id);
                const s = summarize(daysFor(days, t), statusMap(rec), t0, policy.lateToAbsent);
                return (
                  <tr>
                    <td class="sticky nowrap">
                      {t.name}
                      {t.status !== '수강중' ? <span class="small muted"> ({t.status})</span> : null}
                    </td>
                    {days.map((d) => {
                      const a = rec?.get(d);
                      const after = t.dropped_at && d > t.dropped_at;
                      return (
                        <td class={`mk ${a ? `m-${a.status}` : ''}`} title={a ? `${a.status} ${a.check_in ?? ''}~${a.check_out ?? ''} ${a.note ?? ''}` : ''}>
                          {after ? '-' : a ? MARK[a.status] : ''}
                        </td>
                      );
                    })}
                    <td class="r">{s.present}</td>
                    <td class="r">{s.late}</td>
                    <td class="r">{s.early}</td>
                    <td class="r">{s.out}</td>
                    <td class="r">{s.absent + s.missing}</td>
                    <td class="r">{s.leave}</td>
                    <td class="r">{s.scheduled ? pct(s.rate) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p class="hint">○ 출석, 지 지각, 조 조퇴, 외 외출, × 결석, 공 공가(출석 인정), - 중도탈락 이후. 지각, 조퇴, 외출 {policy.lateToAbsent}회는 결석 1일로 환산.</p>
      </Card>
    </Shell>,
  );
});

r.get('/attendance/monthly.csv', need('attendance.write'), async (c) => {
  const course = await getCourse(c, c.req.query('course'));
  const month = c.req.query('month') ?? '';
  if (!course || !/^\d{4}-\d{2}$/.test(month)) return c.notFound();
  const { days, trainees, att } = await monthly(c, course, month);
  const policy = c.get('tenant').policy;
  const rows = trainees.map((t) => {
    const rec = att.get(t.id);
    const s = summarize(daysFor(days, t), statusMap(rec), today(), policy.lateToAbsent);
    return [t.name, t.status, ...days.map((d) => rec?.get(d)?.status ?? ''), s.present, s.late, s.early, s.out, s.absent + s.missing, s.leave, s.rate];
  });
  await audit(c, 'export.attendance', `${course.name} ${course.cohort}`, month);
  return csvResponse(c, `출석부_${course.name}_${course.cohort}_${month}.csv`, toCsv(['성명', '상태', ...days, '출석', '지각', '조퇴', '외출', '결석', '공가', '출석률'], rows));
});

/* ---------- Manual entry ledger ---------- */

r.get('/attendance/requests', need('attendance.write'), async (c) => {
  const course = await getCourse(c, c.req.query('course'));
  const month = c.req.query('month') ?? today().slice(0, 7);
  if (!course || !/^\d{4}-\d{2}$/.test(month)) return c.notFound();
  const { results } = await c.env.DB.prepare(
    `SELECT a.date, a.status, a.check_in, a.check_out, a.note, a.updated_at, t.name FROM attendance a JOIN trainees t ON t.id = a.trainee_id
      WHERE a.course_id = ? AND a.source = 'manual' AND a.status != '공가' AND a.date >= ? AND a.date <= ? ORDER BY a.date, t.name`,
  )
    .bind(course.id, `${month}-01`, `${month}-31`)
    .all<{ date: string; status: string; check_in: string | null; check_out: string | null; note: string | null; updated_at: string; name: string }>();
  return c.html(
    <Shell
      c={c}
      title="출석입력요청대장"
      sub={`${course.name} ${course.cohort} | ${month.replace('-', '년 ')}월 | 직접 입력(수기 정정)된 출결 기록`}
      actions={
        <button type="button" class="btn ghost" data-print>
          인쇄
        </button>
      }
    >
      <div class="print-only print-head">
        <h2>출석입력요청대장 ({course.name} {course.cohort})</h2>
        <p>{c.get('tenant').brand.orgName}</p>
      </div>
      <Card>
        {results.length === 0 ? (
          <Empty>해당 월 직접 입력 기록 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>발생일</th>
                  <th>입력일</th>
                  <th>성명</th>
                  <th>사유</th>
                  <th>입실(외출)</th>
                  <th>퇴실(귀원)</th>
                  <th>처리 상태</th>
                  <th>훈련생 서명</th>
                  <th>관리자 서명</th>
                </tr>
              </thead>
              <tbody>
                {results.map((x) => (
                  <tr>
                    <td class="nowrap">{dateLabel(x.date)}</td>
                    <td class="nowrap small">{dateLabel(x.updated_at)}</td>
                    <td class="nowrap">{x.name}</td>
                    <td class="small">{x.note ?? ''}</td>
                    <td>{x.check_in ?? ''}</td>
                    <td>{x.check_out ?? ''}</td>
                    <td>
                      <Badge s={x.status} />
                    </td>
                    <td class="sign"></td>
                    <td class="sign"></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ul class="dash hint">
          <li>카드 분실, 단말기 고장 등으로 HRD-Net(고용24) 출석입력을 요청한 경우 사유 발생 다음날까지 요청 필요</li>
          <li>훈련생은 사유 발생일 당일 훈련 종료 후 자필 서명, 대장은 기관에 비치 (현장 실무인재 양성 운영규정 별지 제13호 서식 참고)</li>
          <li>비고 칸에 사유를 입력해 두면 이 대장에 표시됨</li>
        </ul>
      </Card>
    </Shell>,
  );
});

/* ---------- Attendance import ---------- */

r.get('/attendance/import', need('attendance.write'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course) return NO_COURSE(c, '출결 자료 업로드');
  return c.html(
    <Shell c={c} title="출결 자료 업로드" sub="HRD-Net 전자출결 내려받기 자료 또는 출입 기록을 일괄 반영">
      <Card title="자료 형식">
        <ul class="dash">
          <li>첫 줄은 머리글. 필수 열: 성명(또는 훈련생명), 일자(또는 출결일자)</li>
          <li>선택 열: 생년월일, 입실시간, 퇴실시간, 출결상태</li>
          <li>출결상태 열이 있으면 그 값을 사용, 없으면 입실 및 퇴실 시각으로 판정</li>
          <li>동명이인은 생년월일 열이 있어야 구분 가능 (없으면 해당 행 제외)</li>
          <li>이미 입력된 같은 날짜 기록은 업로드 자료로 바뀜</li>
          <li>엑셀 파일은 CSV(UTF-8 또는 기본 형식)로 저장 후 업로드, 또는 범위를 복사해 붙여넣기</li>
        </ul>
      </Card>
      <Card>
        <form method="post" action="/admin/attendance/import" enctype="multipart/form-data" class="stack">
          <Field label="과정">
            <Select name="course_id" options={courses.map((x) => [x.id, `[${x.status}] ${x.name} ${x.cohort}`] as [number, string])} value={course.id} />
          </Field>
          <Field label="CSV 파일">
            <input type="file" name="file" accept=".csv,text/csv,text/plain" />
          </Field>
          <Field label="또는 직접 붙여넣기">
            <textarea name="text" rows={8} placeholder={'훈련생명,생년월일,출결일자,입실시간,퇴실시간\n홍길동,1995-03-12,2026-11-02,08:52,18:03'}></textarea>
          </Field>
          <button class="btn">업로드</button>
        </form>
      </Card>
    </Shell>,
  );
});

r.post('/attendance/import', need('attendance.write'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course_id, 10));
  if (!course) return go(c, '/admin/attendance/import', 'e:invalid');
  const back = `/admin/attendance/import?course=${course.id}`;
  const rows = parseCsv(await readUpload(f));
  if (rows.length < 2) return go(c, back, 'e:empty');
  const [head, ...body] = rows;
  const col = {
    name: findCol(head, ['훈련생명', '성명', '이름', '수강생명']),
    birth: findCol(head, ['생년월일', '생일']),
    date: findCol(head, ['출결일자', '훈련일자', '일자', '날짜', '출석일']),
    in: findCol(head, ['입실시간', '입실시각', '입실', '출근']),
    out: findCol(head, ['퇴실시간', '퇴실시각', '퇴실', '퇴근']),
    status: findCol(head, ['출결상태', '출석상태', '상태', '출결']),
  };
  if (col.name < 0 || col.date < 0) return go(c, back, 'e:invalid');
  const trainees = await traineesOf(c, course.id);
  const byName = new Map<string, Trainee[]>();
  for (const t of trainees) byName.set(t.name, [...(byName.get(t.name) ?? []), t]);
  const policy = c.get('tenant').policy;
  const uid = c.get('user')!.id;
  const stmts: D1PreparedStatement[] = [];
  let skip = 0;
  for (const row of body.slice(0, 5000)) {
    const name = (row[col.name] ?? '').trim();
    const date = normDate(row[col.date] ?? '');
    const cands = byName.get(name) ?? [];
    let t: Trainee | undefined = cands.length === 1 ? cands[0] : undefined;
    if (cands.length > 1 && col.birth >= 0) {
      const b = normDate(row[col.birth] ?? '');
      t = cands.find((x) => x.birth === b);
    }
    if (!t || !date || date < course.start_date || date > course.end_date) {
      skip++;
      continue;
    }
    const inn = col.in >= 0 ? normTime(row[col.in] ?? '') || null : null;
    const out = col.out >= 0 ? normTime(row[col.out] ?? '') || null : null;
    const given = col.status >= 0 ? (row[col.status] ?? '').trim() : '';
    const matched = ATT_STATUS.find((s) => given.startsWith(s));
    const st: AttStatus = matched ?? (given.includes('인정') || given.includes('공결') ? '공가' : judgeTimes(inn, out, course.start_time, course.end_time, policy));
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO attendance (course_id, trainee_id, date, status, check_in, check_out, source, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'import', ?, datetime('now'))
         ON CONFLICT(trainee_id, date) DO UPDATE SET status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out,
           source = 'import', updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(course.id, t.id, date, st, inn, out, uid),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'attendance.import', `${course.name} ${course.cohort}`, `${stmts.length}건, 제외 ${skip}건`);
  return go(c, back, 'imported', { n: stmts.length, skip });
});

/* ---------- Leave requests ---------- */

r.get('/leaves', need('attendance.write', 'leaves'), async (c) => {
  const status = c.req.query('status') ?? '신청';
  const { results } = await c.env.DB.prepare(
    `SELECT l.*, t.name, c.name AS course_name, c.cohort FROM leave_requests l
       JOIN trainees t ON t.id = l.trainee_id JOIN courses c ON c.id = l.course_id
      WHERE l.tenant_id = ? AND (? = '' OR l.status = ?) ORDER BY l.date DESC LIMIT 300`,
  )
    .bind(tid(c), status === '전체' ? '' : status, status)
    .all<{ id: number; trainee_id: number; name: string; course_name: string; cohort: string; date: string; kind: string; reason: string | null; status: string; created_at: string }>();
  return c.html(
    <Shell c={c} title="공가 신청" sub="승인 시 해당 일자 출결이 공가(출석 인정)로 반영됨">
      <div class="tabs">
        {['신청', '승인', '반려', '전체'].map((s) => (
          <a href={`/admin/leaves?status=${encodeURIComponent(s)}`} class={s === status ? 'on' : ''}>
            {s}
          </a>
        ))}
      </div>
      <Card>
        {results.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>대상일</th>
                  <th>성명</th>
                  <th>과정</th>
                  <th>사유</th>
                  <th>내용</th>
                  <th>신청일</th>
                  <th>상태</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {results.map((l) => (
                  <tr>
                    <td class="nowrap">{dateLabel(l.date)}</td>
                    <td class="nowrap">
                      <a href={`/admin/trainees/${l.trainee_id}`}>{l.name}</a>
                    </td>
                    <td class="small">
                      {l.course_name} {l.cohort}
                    </td>
                    <td>{l.kind}</td>
                    <td class="small">{l.reason ?? ''}</td>
                    <td class="nowrap small">{dateLabel(l.created_at)}</td>
                    <td>
                      <Badge s={l.status} />
                    </td>
                    <td class="nowrap">
                      {l.status === '신청' ? (
                        <>
                          <form method="post" action={`/admin/leaves/${l.id}/approve`} class="inline">
                            <button class="btn sm">승인</button>
                          </form>
                          <form method="post" action={`/admin/leaves/${l.id}/reject`} class="inline">
                            <button class="btn ghost sm">반려</button>
                          </form>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">공가 인정 사유와 증빙 기준은 사업별 지침 확인 필요. 증빙 원본은 기관 내부 규정에 따라 별도 보관.</p>
      </Card>
    </Shell>,
  );
});

r.post('/leaves/:id/:act{approve|reject}', need('attendance.write', 'leaves'), async (c) => {
  const id = Number(c.req.param('id'));
  const act = c.req.param('act');
  const l = await c.env.DB.prepare("SELECT * FROM leave_requests WHERE id = ? AND tenant_id = ? AND status = '신청'")
    .bind(id, tid(c))
    .first<{ id: number; course_id: number; trainee_id: number; date: string; kind: string }>();
  if (!l) return go(c, '/admin/leaves', 'e:notfound');
  const uid = c.get('user')!.id;
  const stmts = [c.env.DB.prepare("UPDATE leave_requests SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").bind(act === 'approve' ? '승인' : '반려', uid, id)];
  if (act === 'approve')
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO attendance (course_id, trainee_id, date, status, note, source, updated_by) VALUES (?, ?, ?, '공가', ?, 'manual', ?)
         ON CONFLICT(trainee_id, date) DO UPDATE SET status = '공가', note = excluded.note, updated_by = excluded.updated_by, updated_at = datetime('now')`,
      ).bind(l.course_id, l.trainee_id, l.date, `${l.kind} 승인`, uid),
    );
  await c.env.DB.batch(stmts);
  await audit(c, `leave.${act}`, `id:${id}`, `${l.date} ${l.kind}`);
  return go(c, '/admin/leaves', act === 'approve' ? 'approved' : 'rejected');
});

/* ---------- Training allowance ---------- */

async function allowanceRows(c: Ctx, course: Course, periodNo: number) {
  const policy = c.get('tenant').policy;
  const periods = unitPeriods(course.start_date, course.end_date);
  const p = periods.find((x) => x.no === periodNo) ?? periods[0];
  const days = await scheduleOf(c, course);
  const trainees = await traineesOf(c, course.id);
  const att = await attendanceOf(c, course.id, p.from, p.to);
  const t0 = today();
  const pd = days.filter((d) => d >= p.from && d <= p.to);
  const hours = { dailyHours: course.daily_hours, totalHours: days.length * course.daily_hours };
  const rows = trainees
    .filter((t) => !t.dropped_at || t.dropped_at >= p.from)
    .map((t) => {
      const s = summarize(daysFor(pd, t), statusMap(att.get(t.id)), t0 < p.to ? addDays(t0, -1) : p.to, policy.lateToAbsent);
      const a = allowance(s, policy, hours, !!t.allowance_excluded);
      return { t, s, a };
    });
  return { periods, p, rows, ongoing: t0 <= p.to, pd, hours };
}

r.get('/allowance', need('allowance.read', 'allowance'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course) return NO_COURSE(c, '훈련장려금');
  const policy = c.get('tenant').policy;
  const t0 = today();
  const all = unitPeriods(course.start_date, course.end_date);
  const current = all.find((x) => x.from <= t0 && t0 <= x.to)?.no ?? all.filter((x) => x.to < t0).pop()?.no ?? 1;
  const periodNo = Number(c.req.query('period')) || current;
  const { periods, p, rows, ongoing, pd, hours } = await allowanceRows(c, course, periodNo);
  const eligible = rows.filter((x) => x.a.eligible);
  const totalBase = eligible.reduce((a, x) => a + x.a.base, 0);
  const totalExtra = eligible.reduce((a, x) => a + x.a.extra, 0);
  const short = hours.dailyHours < policy.shortDayHours;
  const showExtra = policy.extraDaily > 0;
  return c.html(
    <Shell
      c={c}
      title="훈련장려금 산정"
      sub={`${course.name} ${course.cohort}`}
      actions={
        <a class="btn ghost" href={`/admin/allowance.csv?course=${course.id}&period=${p.no}`}>
          지급 명단 내려받기
        </a>
      }
    >
      <CourseSelect courses={courses} course={course} action="/admin/allowance" />
      <div class="tabs">
        {periods.map((x) => (
          <a href={`/admin/allowance?course=${course.id}&period=${x.no}`} class={x.no === p.no ? 'on' : ''}>
            {x.no}차 {x.from <= t0 && t0 <= x.to ? '(진행)' : x.from > t0 ? '(예정)' : ''}
          </a>
        ))}
      </div>
      {ongoing ? <div class="flash warn">진행 중인 단위기간임. 전일까지 기록 기준 잠정 산정 결과임.</div> : null}
      <div class="stats">
        <Stat label="단위기간" value={`${p.no}차`} note={`${dateLabel(p.from)} ~ ${dateLabel(p.to)}`} />
        <Stat label="소정훈련일수" value={`${pd.length}일`} />
        <Stat label="지급 대상" value={`${eligible.length}명`} note={`산정 대상 ${rows.length}명`} />
        <Stat label="훈련장려금 합계" value={won(totalBase)} note={`1일 ${won(short ? policy.dailyAllowanceShort : policy.dailyAllowance)}, 상한 ${won(short ? policy.monthlyCapShort : policy.monthlyCap)}`} />
        {showExtra ? <Stat label={`${policy.extraLabel} 합계`} value={won(totalExtra)} note={`1일 ${won(policy.extraDaily)}, 상한 ${won(policy.extraCap)}`} /> : null}
        <Stat label="총 지급 예정액" value={won(totalBase + totalExtra)} note={`과정 총 ${Math.round(hours.totalHours)}시간`} />
      </div>
      <Card>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>성명</th>
                <th>상태</th>
                <th class="r">소정</th>
                <th class="r">출석</th>
                <th class="r">지각/조퇴/외출</th>
                <th class="r">결석</th>
                <th class="r">공가</th>
                <th class="r">환산결석</th>
                <th>출석률</th>
                <th>지급</th>
                <th class="r">장려금</th>
                {showExtra ? <th class="r">{policy.extraLabel}</th> : null}
                <th class="r">합계</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ t, s, a }) => (
                <tr class={a.eligible ? '' : 'muted-row'}>
                  <td class="nowrap">
                    <a href={`/admin/trainees/${t.id}`}>{t.name}</a>
                  </td>
                  <td>
                    <Badge s={t.status} />
                  </td>
                  <td class="r">{s.scheduled}</td>
                  <td class="r">{s.present}</td>
                  <td class="r">
                    {s.late}/{s.early}/{s.out}
                  </td>
                  <td class="r">{s.absent + s.missing}</td>
                  <td class="r">{s.leave}</td>
                  <td class="r">{s.converted}</td>
                  <td>
                    <Meter value={s.rate} warn={policy.minRate} />
                  </td>
                  <td>{a.eligible ? <span class="tag g">대상</span> : <span class="tag r">{a.reason}</span>}</td>
                  <td class="r">{won(a.base)}</td>
                  {showExtra ? <td class="r">{won(a.extra)}</td> : null}
                  <td class="r strong">{won(a.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul class="dash hint">
          <li>
            지급 기준: 총 {policy.allowanceMinHours}시간 이상 과정, 단위기간 출석률 {policy.minRate}% 이상, 출석 인정 일수 x 1일 단가 (1일 {policy.shortDayHours}시간 미만 과정은 단시간 단가), 10원 미만 버림
          </li>
          {showExtra ? (
            <li>
              {policy.extraLabel}: 총 {policy.extraMinHours}시간 이상이고 1일 {policy.shortDayHours}시간 이상인 과정, 출석 인정 일수 x {won(policy.extraDaily)}, 상한 {won(policy.extraCap)}
            </li>
          ) : null}
          <li>출석률 = (출석 + 지각 + 조퇴 + 외출 + 공가 - 환산결석) / 소정훈련일수, 소수점 둘째 자리에서 반올림</li>
          <li>구직급여 수급, 기숙사 이용, 만족도 조사 미입력(마지막 단위기간) 등 미지급 사유는 훈련생별 지급 제외 설정으로 반영</li>
          <li>장려금과 수당은 고용노동부가 훈련생에게 직접 지급함. 이 화면은 HRD-Net(고용24) 산정 결과와 대조하기 위한 자료임</li>
        </ul>
      </Card>
    </Shell>,
  );
});

r.get('/allowance.csv', need('allowance.read', 'allowance'), async (c) => {
  const course = await getCourse(c, c.req.query('course'));
  if (!course) return c.notFound();
  const policy = c.get('tenant').policy;
  const { p, rows } = await allowanceRows(c, course, Number(c.req.query('period')) || 1);
  await audit(c, 'export.allowance', `${course.name} ${course.cohort}`, `${p.no}차`);
  return csvResponse(
    c,
    `훈련장려금_${course.name}_${course.cohort}_${p.no}차.csv`,
    toCsv(
      ['과정명', '기수', '단위기간', '시작일', '종료일', '성명', '생년월일', '상태', '소정훈련일수', '출석', '지각', '조퇴', '외출', '결석', '공가', '환산결석', '출석인정일수', '출석률', '지급여부', '사유', '훈련장려금', policy.extraLabel, '합계'],
      rows.map(({ t, s, a }) => [
        course.name, course.cohort, `${p.no}차`, p.from, p.to, t.name, t.birth, t.status, s.scheduled, s.present, s.late, s.early, s.out, s.absent + s.missing, s.leave, s.converted, s.attended, s.rate,
        a.eligible ? 'Y' : 'N', a.reason, a.base, a.extra, a.total,
      ]),
    ),
  );
});

export default r;
