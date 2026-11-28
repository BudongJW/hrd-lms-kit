/** Training allowance: unit-period rates, eligibility, allowance and special allowance */
import { Hono } from 'hono';
import { ATT_STATUS, WEEKDAY_LABEL } from '../../config';
import { audit, attendanceOf, daysFor, getCourse, go, need, resolveCourse, scheduleOf, statusMap, terms, tid, today, traineesOf } from '../../lib/ctx';
import { addDays, allowance, judgeTimes, summarize, unitPeriods, weekday, type AttStatus } from '../../lib/rules';
import { dateLabel, findCol, isDate, isTime, normDate, normTime, parseCsv, pct, str, toCsv, won } from '../../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../../types';
import { Badge, Card, CourseSelect, Empty, Field, Meter, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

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

admin.get('/allowance', need('allowance.read', 'allowance'), async (c) => {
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

admin.get('/allowance.csv', need('allowance.read', 'allowance'), async (c) => {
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

export default defineModule({
  key: 'allowance',
  label: '훈련장려금',
  desc: '단위기간 출석률 산정, 지급 대상, 장려금 및 특별훈련수당 명단',
  requires: ['attendance'],
  menu: [
    { section: '출결 및 수당', href: '/admin/allowance', label: '훈련장려금', perm: 'allowance.read', order: 40 },
  ],
  admin,
});
