/** Dashboard, courses, schedule */
import { Hono } from 'hono';
import { COURSE_STATUS, PROGRAMS, WEEKDAY_LABEL } from '../config';
import { audit, can, getCourse, go, listCourses, mod, need, terms, tid, today } from '../lib/ctx';
import { addDays, diffDays, weekday } from '../lib/rules';
import { courseStats } from '../lib/stats';
import { dateLabel, float, int, isDate, isTime, periodLabel, str } from '../lib/util';
import type { AppEnv, Course, Ctx } from '../types';
import { Badge, Card, Confirm, Empty, Field, Meter, Select, Shell, Stat } from '../views/ui';

const r = new Hono<AppEnv>();

/* ---------- Dashboard ---------- */

r.get('/', async (c) => {
  const T = terms(c);
  const t0 = today();
  const db = c.env.DB;
  const courses = await listCourses(c);
  const running = courses.filter((x) => x.status === '운영');
  const statsList = await Promise.all(running.map((x) => courseStats(c, x)));

  const enrolled = statsList.reduce((a, s) => a + s.stats.filter((x) => x.t.status === '수강중').length, 0);
  const risks = statsList.flatMap((s, i) => s.risks.map((r) => ({ ...r, course: running[i] })));
  const todayIn = statsList.reduce(
    (a, s) => a + s.stats.filter((x) => x.t.status === '수강중' && x.t && s.att.get(x.t.id)?.get(t0)?.check_in).length,
    0,
  );
  const isTrainingToday = statsList.some((s) => s.days.includes(t0));

  const [leaves, recruit, notices] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM leave_requests WHERE tenant_id = ? AND status = '신청'").bind(tid(c)).first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM applicants a JOIN courses c ON c.id = a.course_id WHERE a.tenant_id = ? AND c.status = '모집' AND a.status = '접수'")
      .bind(tid(c))
      .first<{ n: number }>(),
    db.prepare('SELECT id, title, created_at FROM notices WHERE tenant_id = ? ORDER BY pinned DESC, created_at DESC LIMIT 5').bind(tid(c)).all<{ id: number; title: string; created_at: string }>(),
  ]);

  // Missing training logs (last 30 days)
  let missingLogs = 0;
  if (mod(c, 'logs')) {
    for (let i = 0; i < running.length; i++) {
      const recent = statsList[i].days.filter((d) => d < t0 && d >= addDays(t0, -30));
      if (!recent.length) continue;
      const { results } = await db
        .prepare('SELECT date FROM training_logs WHERE course_id = ? AND date >= ?')
        .bind(running[i].id, recent[0])
        .all<{ date: string }>();
      const have = new Set(results.map((x) => x.date));
      missingLogs += recent.filter((d) => !have.has(d)).length;
    }
  }

  return c.html(
    <Shell c={c} title="대시보드" sub={`${dateLabel(t0)} 기준`}>
      <div class="stats">
        <Stat label={`운영 중 ${T.course}`} value={`${running.length}개`} note={`전체 ${courses.length}개`} href="/admin/courses" />
        <Stat label={`재적 ${T.trainee}`} value={`${enrolled}명`} href="/admin/trainees" />
        <Stat
          label="오늘 입실"
          value={isTrainingToday ? `${todayIn}명` : '훈련일 아님'}
          note={isTrainingToday ? `재적 ${enrolled}명 중` : undefined}
          href="/admin/attendance"
        />
        <Stat label="중도탈락 위험" value={`${risks.length}명`} tone={risks.length ? 'warn' : ''} note="출석률 또는 연속 결석 기준" />
        {mod(c, 'leaves') ? <Stat label="공가 승인 대기" value={`${leaves?.n ?? 0}건`} tone={leaves?.n ? 'warn' : ''} href="/admin/leaves" /> : null}
        {mod(c, 'applicants') ? <Stat label="서류 검토 대기" value={`${recruit?.n ?? 0}명`} href="/admin/applicants" /> : null}
        {mod(c, 'logs') ? <Stat label="훈련일지 미작성" value={`${missingLogs}일`} tone={missingLogs ? 'warn' : ''} note="최근 30일" href="/admin/logs" /> : null}
      </div>

      <Card title={`운영 중 ${T.course}`}>
        {running.length === 0 ? (
          <Empty>운영 중인 과정 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>과정</th>
                  <th>훈련기간</th>
                  <th>진행</th>
                  <th class="r">재적/정원</th>
                  <th>평균 출석률</th>
                  <th class="r">위험</th>
                </tr>
              </thead>
              <tbody>
                {running.map((x, i) => {
                  const s = statsList[i];
                  const done = s.days.filter((d) => d < t0).length;
                  return (
                    <tr>
                      <td>
                        <a href={`/admin/courses/${x.id}`}>
                          {x.name} {x.cohort}
                        </a>
                        <div class="muted small">{x.program}</div>
                      </td>
                      <td class="nowrap">{periodLabel(x.start_date, x.end_date)}</td>
                      <td class="nowrap">
                        {done}/{s.days.length}일
                      </td>
                      <td class="r">
                        {s.stats.filter((v) => v.t.status === '수강중').length}/{x.capacity}
                      </td>
                      <td>
                        <Meter value={s.avgRate} warn={c.get('tenant').policy.minRate} />
                      </td>
                      <td class="r">{s.risks.length ? <span class="tag r">{s.risks.length}명</span> : '0'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div class="grid2">
        <Card title="중도탈락 위험 명단">
          {risks.length === 0 ? (
            <Empty>해당자 없음</Empty>
          ) : (
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>성명</th>
                    <th>과정</th>
                    <th>사유</th>
                    <th class="r">출석률</th>
                  </tr>
                </thead>
                <tbody>
                  {risks.map((x) => (
                    <tr>
                      <td>{can(c, 'trainee.read') ? <a href={`/admin/trainees/${x.t.id}`}>{x.t.name}</a> : x.t.name}</td>
                      <td class="small">
                        {x.course.name} {x.course.cohort}
                      </td>
                      <td>
                        <span class="tag r">{x.risk}</span>
                      </td>
                      <td class="r">{x.sum.rate.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="최근 공지" right={mod(c, 'notices') && can(c, 'notice.write') ? <a href="/admin/notices">전체</a> : null}>
          {notices.results.length === 0 ? (
            <Empty />
          ) : (
            <ul class="list">
              {notices.results.map((n) => (
                <li>
                  <span>{n.title}</span>
                  <span class="muted small">{dateLabel(n.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Shell>,
  );
});

/* ---------- Course list ---------- */

r.get('/courses', async (c) => {
  const T = terms(c);
  const courses = await listCourses(c);
  const { results: counts } = await c.env.DB.prepare(
    "SELECT course_id, SUM(CASE WHEN status = '수강중' THEN 1 ELSE 0 END) AS active, COUNT(*) AS total FROM trainees WHERE tenant_id = ? GROUP BY course_id",
  )
    .bind(tid(c))
    .all<{ course_id: number; active: number; total: number }>();
  const cnt = new Map(counts.map((x) => [x.course_id, x]));
  const t0 = today();
  return c.html(
    <Shell
      c={c}
      title={`${T.course} 관리`}
      actions={
        can(c, 'course.write') ? (
          <a class="btn" href="/admin/courses/new">
            {T.course} 등록
          </a>
        ) : null
      }
    >
      <Card>
        {courses.length === 0 ? (
          <Empty>등록된 과정 없음. 상단 등록 버튼으로 첫 과정을 등록 바람.</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>상태</th>
                  <th>사업</th>
                  <th>과정명</th>
                  <th>훈련기간</th>
                  <th>시간</th>
                  <th class="r">재적/등록/정원</th>
                  <th>진행률</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((x) => {
                  const total = diffDays(x.start_date, x.end_date) + 1;
                  const done = Math.max(0, Math.min(total, diffDays(x.start_date, t0)));
                  const k = cnt.get(x.id);
                  return (
                    <tr>
                      <td>
                        <Badge s={x.status} />
                      </td>
                      <td>{x.program}</td>
                      <td>
                        <a href={`/admin/courses/${x.id}`}>
                          {x.name} {x.cohort}
                        </a>
                        {x.hrd_course_id ? <div class="muted small">HRD-Net {x.hrd_course_id}</div> : null}
                      </td>
                      <td class="nowrap">{periodLabel(x.start_date, x.end_date)}</td>
                      <td class="nowrap">
                        {x.start_time}~{x.end_time}
                      </td>
                      <td class="r">
                        {k?.active ?? 0}/{k?.total ?? 0}/{x.capacity}
                      </td>
                      <td>
                        <Meter value={(done / total) * 100} warn={0} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Shell>,
  );
});

/* ---------- Create and edit course ---------- */

function CourseForm({ c, x, action }: { c: Ctx; x: Partial<Course>; action: string }) {
  const wd = new Set((x.weekdays ?? '1,2,3,4,5').split(','));
  return (
    <form method="post" action={action} class="form-grid">
      <Field label="사업 구분">
        <Select name="program" options={PROGRAMS} value={x.program ?? 'KDT'} />
      </Field>
      <Field label="상태">
        <Select name="status" options={COURSE_STATUS} value={x.status ?? '모집'} />
      </Field>
      <Field label="과정명" wide>
        <input name="name" required maxlength={80} value={x.name ?? ''} />
      </Field>
      <Field label="기수(회차)">
        <input name="cohort" required maxlength={20} value={x.cohort ?? '1기'} />
      </Field>
      <Field label="정원">
        <input name="capacity" type="number" min={1} max={500} value={x.capacity ?? 30} />
      </Field>
      <Field label="HRD-Net 훈련과정 ID" hint="KDT 등 HRD-Net 등록 과정만 입력">
        <input name="hrd_course_id" maxlength={40} value={x.hrd_course_id ?? ''} />
      </Field>
      <Field label="HRD-Net 회차">
        <input name="hrd_round" maxlength={10} value={x.hrd_round ?? ''} />
      </Field>
      <Field label="NCS 분류 코드">
        <input name="ncs_code" maxlength={20} value={x.ncs_code ?? ''} />
      </Field>
      <Field label="훈련 장소">
        <input name="location" maxlength={60} value={x.location ?? ''} />
      </Field>
      <Field label="훈련 시작일">
        <input name="start_date" type="date" required value={x.start_date ?? ''} />
      </Field>
      <Field label="훈련 종료일">
        <input name="end_date" type="date" required value={x.end_date ?? ''} />
      </Field>
      <Field label="1일 시작 시각">
        <input name="start_time" type="time" required value={x.start_time ?? '09:00'} />
      </Field>
      <Field label="1일 종료 시각">
        <input name="end_time" type="time" required value={x.end_time ?? '18:00'} />
      </Field>
      <Field label="1일 훈련시간">
        <input name="daily_hours" type="number" step="0.5" min={1} max={12} value={x.daily_hours ?? 8} />
      </Field>
      <div class="field wide">
        <span class="field-label">훈련 요일</span>
        <div class="checks">
          {WEEKDAY_LABEL.map((l, i) => (
            <label class="check">
              <input type="checkbox" name="weekdays" value={String(i)} checked={wd.has(String(i))} /> {l}
            </label>
          ))}
        </div>
      </div>
      <Field label="모집 시작일">
        <input name="recruit_start" type="date" value={x.recruit_start ?? ''} />
      </Field>
      <Field label="모집 종료일">
        <input name="recruit_end" type="date" value={x.recruit_end ?? ''} />
      </Field>
      <Field label="과정 소개 (모집 공고 표시)" wide>
        <textarea name="description" rows={3} maxlength={1000}>
          {x.description ?? ''}
        </textarea>
      </Field>
      <div class="form-actions wide">
        <button class="btn">저장</button>
        <a class="btn ghost" href={x.id ? `/admin/courses/${x.id}` : '/admin/courses'}>
          취소
        </a>
      </div>
    </form>
  );
}

async function readCourse(c: Ctx) {
  const f = await c.req.parseBody({ all: true });
  const one = (k: string) => {
    const v = f[k];
    return Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '';
  };
  const wdRaw = f.weekdays;
  const wd = (Array.isArray(wdRaw) ? wdRaw : wdRaw ? [wdRaw] : []).map(String).filter((v) => /^[0-6]$/.test(v));
  const x = {
    program: PROGRAMS.includes(one('program')) ? one('program') : 'KDT',
    status: COURSE_STATUS.includes(one('status')) ? one('status') : '모집',
    name: str(one('name'), 80),
    cohort: str(one('cohort'), 20) || '1기',
    capacity: Math.max(1, int(one('capacity'), 30)),
    hrd_course_id: str(one('hrd_course_id'), 40) || null,
    hrd_round: str(one('hrd_round'), 10) || null,
    ncs_code: str(one('ncs_code'), 20) || null,
    location: str(one('location'), 60) || null,
    start_date: one('start_date'),
    end_date: one('end_date'),
    start_time: one('start_time'),
    end_time: one('end_time'),
    daily_hours: float(one('daily_hours'), 8),
    weekdays: (wd.length ? wd : ['1', '2', '3', '4', '5']).join(','),
    recruit_start: isDate(one('recruit_start')) ? one('recruit_start') : null,
    recruit_end: isDate(one('recruit_end')) ? one('recruit_end') : null,
    description: str(one('description'), 1000) || null,
  };
  const ok = x.name && isDate(x.start_date) && isDate(x.end_date) && x.start_date <= x.end_date && isTime(x.start_time) && isTime(x.end_time);
  return ok ? x : null;
}

r.get('/courses/new', need('course.write'), (c) =>
  c.html(
    <Shell c={c} title={`${terms(c).course} 등록`}>
      <Card>
        <CourseForm c={c} x={{}} action="/admin/courses" />
      </Card>
    </Shell>,
  ),
);

r.post('/courses', need('course.write'), async (c) => {
  const x = await readCourse(c);
  if (!x) return go(c, '/admin/courses/new', 'e:invalid');
  const row = await c.env.DB.prepare(
    `INSERT INTO courses (tenant_id, program, status, name, cohort, capacity, hrd_course_id, hrd_round, ncs_code, location,
       start_date, end_date, start_time, end_time, daily_hours, weekdays, recruit_start, recruit_end, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(tid(c), x.program, x.status, x.name, x.cohort, x.capacity, x.hrd_course_id, x.hrd_round, x.ncs_code, x.location, x.start_date, x.end_date, x.start_time, x.end_time, x.daily_hours, x.weekdays, x.recruit_start, x.recruit_end, x.description)
    .first<{ id: number }>();
  await audit(c, 'course.create', `${x.name} ${x.cohort}`);
  return go(c, `/admin/courses/${row!.id}`, 'created');
});

r.get('/courses/:id/edit', need('course.write'), async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  return c.html(
    <Shell c={c} title={`${x.name} ${x.cohort} 수정`}>
      <Card>
        <CourseForm c={c} x={x} action={`/admin/courses/${x.id}`} />
      </Card>
    </Shell>,
  );
});

r.post('/courses/:id', need('course.write'), async (c) => {
  const cur = await getCourse(c, c.req.param('id'));
  if (!cur) return c.notFound();
  const x = await readCourse(c);
  if (!x) return go(c, `/admin/courses/${cur.id}/edit`, 'e:invalid');
  await c.env.DB.prepare(
    `UPDATE courses SET program = ?, status = ?, name = ?, cohort = ?, capacity = ?, hrd_course_id = ?, hrd_round = ?, ncs_code = ?, location = ?,
       start_date = ?, end_date = ?, start_time = ?, end_time = ?, daily_hours = ?, weekdays = ?, recruit_start = ?, recruit_end = ?, description = ?
     WHERE id = ? AND tenant_id = ?`,
  )
    .bind(x.program, x.status, x.name, x.cohort, x.capacity, x.hrd_course_id, x.hrd_round, x.ncs_code, x.location, x.start_date, x.end_date, x.start_time, x.end_time, x.daily_hours, x.weekdays, x.recruit_start, x.recruit_end, x.description, cur.id, tid(c))
    .run();
  await audit(c, 'course.update', `${x.name} ${x.cohort}`);
  return go(c, `/admin/courses/${cur.id}`, 'saved');
});

r.post('/courses/:id/delete', need('course.write'), async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM trainees WHERE course_id = ?').bind(x.id).first<{ n: number }>();
  if (n?.n) return go(c, `/admin/courses/${x.id}`, 'e:dup');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM course_days WHERE course_id = ?').bind(x.id),
    c.env.DB.prepare('DELETE FROM applicants WHERE course_id = ?').bind(x.id),
    c.env.DB.prepare('DELETE FROM courses WHERE id = ? AND tenant_id = ?').bind(x.id, tid(c)),
  ]);
  await audit(c, 'course.delete', `${x.name} ${x.cohort}`);
  return go(c, '/admin/courses', 'deleted');
});

/* ---------- Course detail ---------- */

r.get('/courses/:id', async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  const T = terms(c);
  const s = await courseStats(c, x);
  const t0 = today();
  const policy = c.get('tenant').policy;
  const count = (st: string) => s.stats.filter((v) => v.t.status === st).length;
  const links: [string, string, boolean][] = [
    [`/admin/attendance?course=${x.id}`, '일일 출결', can(c, 'attendance.write')],
    [`/admin/attendance/monthly?course=${x.id}`, '월별 출석부', can(c, 'attendance.write')],
    [`/admin/allowance?course=${x.id}`, '훈련장려금', can(c, 'allowance.read') && mod(c, 'allowance')],
    [`/admin/assessments?course=${x.id}`, '평가', can(c, 'assessment.write') && mod(c, 'assessments')],
    [`/admin/completion?course=${x.id}`, '수료 판정', can(c, 'completion.write') && mod(c, 'completion')],
    [`/admin/employment?course=${x.id}`, '취업 관리', can(c, 'employment.write') && mod(c, 'employment')],
    [`/admin/logs?course=${x.id}`, '훈련일지', can(c, 'log.write') && mod(c, 'logs')],
    [`/admin/applicants?course=${x.id}`, '지원자', can(c, 'applicant.write') && mod(c, 'applicants')],
  ];
  return c.html(
    <Shell
      c={c}
      title={`${x.name} ${x.cohort}`}
      sub={`${x.program} | ${periodLabel(x.start_date, x.end_date)}`}
      actions={
        <>
          {links
            .filter((l) => l[2])
            .map(([href, label]) => (
              <a class="btn ghost sm" href={href}>
                {label}
              </a>
            ))}
          {can(c, 'course.write') ? (
            <a class="btn sm" href={`/admin/courses/${x.id}/edit`}>
              과정 정보 수정
            </a>
          ) : null}
        </>
      }
    >
      <div class="stats">
        <Stat label="소정훈련일수" value={`${s.days.length}일`} note={`총 ${Math.round(s.days.length * x.daily_hours)}시간`} />
        <Stat label="진행" value={`${s.days.filter((d) => d < t0).length}일`} note={`잔여 ${s.days.filter((d) => d >= t0).length}일`} />
        <Stat label={`재적 ${T.trainee}`} value={`${count('수강중')}명`} note={`정원 ${x.capacity}명`} />
        <Stat label="중도탈락" value={`${count('중도탈락')}명`} note={`조기취업 ${count('조기취업')}명`} />
        <Stat label="평균 출석률" value={`${s.avgRate.toFixed(1)}%`} tone={s.avgRate < policy.minRate ? 'warn' : ''} />
        <Stat label="수료" value={`${count('수료')}명`} note={`미수료 ${count('미수료')}명`} />
      </div>
      <div class="grid2">
        <Card title="과정 정보">
          <dl class="kv">
            <dt>상태</dt>
            <dd>
              <Badge s={x.status} />
            </dd>
            <dt>HRD-Net 과정 ID</dt>
            <dd>
              {x.hrd_course_id ?? '-'} {x.hrd_round ? `(${x.hrd_round}회차)` : ''}
            </dd>
            <dt>NCS 분류</dt>
            <dd>{x.ncs_code ?? '-'}</dd>
            <dt>훈련 시간</dt>
            <dd>
              {x.start_time}~{x.end_time}, 1일 {x.daily_hours}시간
            </dd>
            <dt>훈련 요일</dt>
            <dd>
              {x.weekdays
                .split(',')
                .map((d) => WEEKDAY_LABEL[Number(d)])
                .join(', ')}
            </dd>
            <dt>훈련 장소</dt>
            <dd>{x.location ?? '-'}</dd>
            <dt>모집 기간</dt>
            <dd>{x.recruit_start ? periodLabel(x.recruit_start, x.recruit_end ?? x.start_date) : '-'}</dd>
          </dl>
          {can(c, 'course.write') ? (
            <div class="row-actions">
              <a class="btn ghost sm" href={`/admin/courses/${x.id}/schedule`}>
                훈련일정 관리
              </a>
              {s.trainees.length === 0 ? (
                <Confirm action={`/admin/courses/${x.id}/delete`} label="과정 삭제" message="과정을 삭제함. 되돌릴 수 없음." tone="danger" />
              ) : null}
            </div>
          ) : null}
        </Card>
        <Card title={`${T.trainee} 출석 현황`} right={can(c, 'trainee.read') ? <a href={`/admin/trainees?course=${x.id}`}>명부</a> : null}>
          {s.stats.length === 0 ? (
            <Empty>등록된 {T.trainee} 없음</Empty>
          ) : (
            <div class="table-wrap short">
              <table>
                <thead>
                  <tr>
                    <th>성명</th>
                    <th>상태</th>
                    <th>출석률</th>
                    <th class="r">결석</th>
                  </tr>
                </thead>
                <tbody>
                  {s.stats.map((v) => (
                    <tr class={v.risk ? 'warn-row' : ''}>
                      <td>{can(c, 'trainee.read') ? <a href={`/admin/trainees/${v.t.id}`}>{v.t.name}</a> : v.t.name}</td>
                      <td>
                        <Badge s={v.t.status} />
                      </td>
                      <td>
                        <Meter value={v.sum.rate} warn={policy.minRate} />
                      </td>
                      <td class="r">{v.sum.absent + v.sum.missing + v.sum.converted}</td>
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

/* ---------- Schedule ---------- */

r.get('/courses/:id/schedule', need('course.write'), async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  const { results: rows } = await c.env.DB.prepare('SELECT * FROM course_days WHERE course_id = ? ORDER BY date')
    .bind(x.id)
    .all<{ date: string; is_holiday: number; subject: string | null; instructor: string | null; note: string | null }>();
  const byDate = new Map(rows.map((v) => [v.date, v]));
  const wd = new Set(x.weekdays.split(',').map(Number));
  const tenantHol = new Set(c.get('tenant').policy.holidays);
  const list: { date: string; kind: string }[] = [];
  for (let d = x.start_date; d <= x.end_date; d = addDays(d, 1)) {
    const o = byDate.get(d);
    const regular = wd.has(weekday(d));
    if (o?.is_holiday) list.push({ date: d, kind: '과정 휴강' });
    else if (regular && tenantHol.has(d) && !o) list.push({ date: d, kind: '기관 휴강' });
    else if (regular) list.push({ date: d, kind: '훈련일' });
    else if (o) list.push({ date: d, kind: '보강일' });
  }
  const trainingCount = list.filter((v) => v.kind === '훈련일' || v.kind === '보강일').length;
  return c.html(
    <Shell c={c} title="훈련일정 관리" sub={`${x.name} ${x.cohort} | 소정훈련일수 ${trainingCount}일, 총 ${Math.round(trainingCount * x.daily_hours)}시간`}>
      <Card title="보강일 추가">
        <form method="post" action={`/admin/courses/${x.id}/schedule/extra`} class="inline-form">
          <input type="date" name="date" required min={x.start_date} max={x.end_date} />
          <input name="subject" placeholder="교과목" maxlength={60} />
          <button class="btn sm">추가</button>
        </form>
        <p class="hint">훈련 요일이 아닌 날에 훈련을 진행하는 경우 등록. 시간표 변경은 HRD-Net 변경 신고 기한 준수 필요.</p>
      </Card>
      <Card title="일자별 일정">
        <form method="post" action={`/admin/courses/${x.id}/schedule`}>
          <div class="table-wrap tall">
            <table class="dense">
              <thead>
                <tr>
                  <th>일자</th>
                  <th>구분</th>
                  <th>휴강</th>
                  <th>교과목</th>
                  <th>{terms(c).instructor}</th>
                  <th>비고</th>
                </tr>
              </thead>
              <tbody>
                {list.map((v) => {
                  const o = byDate.get(v.date);
                  const off = v.kind.includes('휴강');
                  return (
                    <tr class={off ? 'off-row' : ''}>
                      <td class="nowrap">
                        {dateLabel(v.date)} ({WEEKDAY_LABEL[weekday(v.date)]})
                        <input type="hidden" name="dates" value={v.date} />
                      </td>
                      <td>{v.kind}</td>
                      <td>
                        {v.kind === '기관 휴강' ? (
                          <span class="muted small">운영 기준</span>
                        ) : v.kind === '보강일' ? (
                          <label class="small">
                            <input type="checkbox" name={`off_${v.date}`} value="1" /> 삭제
                          </label>
                        ) : (
                          <input type="checkbox" name={`off_${v.date}`} value="1" checked={!!o?.is_holiday} aria-label="휴강" />
                        )}
                      </td>
                      <td>
                        <input name={`subject_${v.date}`} value={o?.subject ?? ''} maxlength={60} disabled={v.kind === '기관 휴강'} />
                      </td>
                      <td>
                        <input name={`instructor_${v.date}`} value={o?.instructor ?? ''} maxlength={30} class="w-s" disabled={v.kind === '기관 휴강'} />
                      </td>
                      <td>
                        <input name={`note_${v.date}`} value={o?.note ?? ''} maxlength={100} disabled={v.kind === '기관 휴강'} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div class="form-actions">
            <button class="btn">일정 저장</button>
          </div>
        </form>
      </Card>
    </Shell>,
  );
});

r.post('/courses/:id/schedule', need('course.write'), async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  const f = await c.req.parseBody({ all: true });
  const dates = (Array.isArray(f.dates) ? f.dates : f.dates ? [f.dates] : []).map(String).filter(isDate);
  const get = (k: string) => (typeof f[k] === 'string' ? str(f[k] as string, 100) : '');
  const { results: existing } = await c.env.DB.prepare('SELECT date, is_holiday FROM course_days WHERE course_id = ?').bind(x.id).all<{ date: string; is_holiday: number }>();
  const extra = new Set(existing.filter((e) => !e.is_holiday).map((e) => e.date));
  const wd = new Set(x.weekdays.split(',').map(Number));
  const stmts: D1PreparedStatement[] = [];
  for (const d of dates) {
    if (d < x.start_date || d > x.end_date) continue;
    const off = f[`off_${d}`] === '1' ? 1 : 0;
    const subject = get(`subject_${d}`);
    const instructor = get(`instructor_${d}`);
    const note = get(`note_${d}`);
    const isExtra = extra.has(d) && !wd.has(weekday(d));
    if (isExtra && off) {
      stmts.push(c.env.DB.prepare('DELETE FROM course_days WHERE course_id = ? AND date = ?').bind(x.id, d));
      continue;
    }
    if (!off && !subject && !instructor && !note && !isExtra) {
      stmts.push(c.env.DB.prepare('DELETE FROM course_days WHERE course_id = ? AND date = ?').bind(x.id, d));
      continue;
    }
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO course_days (course_id, date, is_holiday, subject, instructor, note) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(course_id, date) DO UPDATE SET is_holiday = excluded.is_holiday, subject = excluded.subject, instructor = excluded.instructor, note = excluded.note`,
      ).bind(x.id, d, isExtra ? 0 : off, subject || null, instructor || null, note || null),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  await audit(c, 'schedule.update', `${x.name} ${x.cohort}`);
  return go(c, `/admin/courses/${x.id}/schedule`, 'saved');
});

r.post('/courses/:id/schedule/extra', need('course.write'), async (c) => {
  const x = await getCourse(c, c.req.param('id'));
  if (!x) return c.notFound();
  const f = await c.req.parseBody();
  const d = str(f.date, 10);
  if (!isDate(d) || d < x.start_date || d > x.end_date) return go(c, `/admin/courses/${x.id}/schedule`, 'e:invalid');
  await c.env.DB.prepare(
    `INSERT INTO course_days (course_id, date, is_holiday, subject) VALUES (?, ?, 0, ?)
     ON CONFLICT(course_id, date) DO UPDATE SET is_holiday = 0, subject = excluded.subject`,
  )
    .bind(x.id, d, str(f.subject, 60) || null)
    .run();
  await audit(c, 'schedule.extra', `${x.name} ${x.cohort}`, d);
  return go(c, `/admin/courses/${x.id}/schedule`, 'created');
});

export default r;
