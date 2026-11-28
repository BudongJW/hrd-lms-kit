/** Trainee portal home: today, attendance rate, expected allowance, notices */
import { Hono } from 'hono';
import { LEAVE_KINDS, WEEKDAY_LABEL } from '../../config';
import { clientIp } from '../../lib/auth';
import { audit, daysFor, getCourse, go, mod, scheduleOf, statusMap, terms } from '../../lib/ctx';
import { allowance, judgeTimes, summarize, unitPeriods, weekday } from '../../lib/rules';
import { dateLabel, isDate, pct, str, timeKST, todayKST, won } from '../../lib/util';
import type { AppEnv, AttRow, Ctx, Trainee } from '../../types';
import { Badge, Card, Empty, Field, Meter, Public, Select, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';
import { ACCEPT, HealthConsent, MAX_UPLOAD } from '../evidence';
import { pendingCount } from '../acks';

const portal = new Hono<AppEnv>();

portal.use('*', async (c, next) => {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  if (u.role !== 'trainee') return c.redirect('/admin');
  await next();
});


portal.get('/', async (c) => {
  const t = await me(c);
  const T = terms(c);
  if (!t)
    return c.html(
      <Public c={c} title={`${T.trainee} 포털`}>
        <div class="card narrow">계정에 연결된 {T.trainee} 정보가 없음. 운영 담당자에게 문의 바람.</div>
      </Public>,
    );
  const course = (await getCourse(c, t.course_id))!;
  const policy = c.get('tenant').policy;
  const t0 = todayKST();
  const db = c.env.DB;
  const [days, { results: rows }, { results: leaves }, { results: notices }] = await Promise.all([
    scheduleOf(c, course),
    db.prepare('SELECT * FROM attendance WHERE trainee_id = ? ORDER BY date DESC').bind(t.id).all<AttRow>(),
    mod(c, 'leaves')
      ? db.prepare('SELECT * FROM leave_requests WHERE trainee_id = ? ORDER BY date DESC LIMIT 10').bind(t.id).all<{ id: number; date: string; kind: string; reason: string | null; status: string }>()
      : Promise.resolve({ results: [] as { id: number; date: string; kind: string; reason: string | null; status: string }[] }),
    mod(c, 'notices')
      ? db
          .prepare('SELECT * FROM notices WHERE tenant_id = ? AND (course_id IS NULL OR course_id = ?) ORDER BY pinned DESC, created_at DESC LIMIT 10')
          .bind(c.get('tenant').id, course.id)
          .all<{ id: number; title: string; body: string; pinned: number; created_at: string }>()
      : Promise.resolve({ results: [] as { id: number; title: string; body: string; pinned: number; created_at: string }[] }),
  ]);
  const rec = new Map(rows.map((x) => [x.date, x]));
  const st = statusMap(rec);
  const td = daysFor(days, t);
  const total = summarize(td, st, t0, policy.lateToAbsent);
  const todayRec = rec.get(t0);
  // Demo: allow check-in on any day so the tour works on weekends (records outside training days do not count)
  const isDay = td.includes(t0) || (c.get('demo') && t.status === '수강중');
  const periods = unitPeriods(course.start_date, course.end_date).filter((p) => p.from <= t0);
  const showAllowance = mod(c, 'allowance') && !t.allowance_excluded;
  const evidence = mod(c, 'evidence');
  const toAck = await pendingCount(c, t.id, course.id);
  const more = evidence
    ? ((await db.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE trainee_id = ? AND status = '보완요청'").bind(t.id).first<{ n: number }>())?.n ?? 0)
    : 0;
  return c.html(
    <Public c={c} title={`${T.trainee} 포털`} wide>
      {toAck ? (
        <a class="ack-banner" href="/me/acks">
          <strong>확인이 필요한 고지 문서 {toAck}건</strong>
          <span>내용을 읽고 확인 또는 동의 처리 필요</span>
        </a>
      ) : null}
      <div class="portal-head">
        <div>
          <h2>{t.name} 님</h2>
          <p class="muted">
            {course.name} {course.cohort} | {dateLabel(course.start_date)} ~ {dateLabel(course.end_date)}
          </p>
        </div>
        <form method="post" action="/logout">
          <button class="btn ghost sm">로그아웃</button>
        </form>
      </div>

      <div class="grid2">
        <Card title={`오늘 (${dateLabel(t0)} ${WEEKDAY_LABEL[weekday(t0)]})`}>
          {!isDay ? (
            <p class="muted">오늘은 훈련일이 아님</p>
          ) : (
            <>
              <div class="today">
                <div>
                  <div class="muted small">입실</div>
                  <div class="big">{todayRec?.check_in ?? '-'}</div>
                </div>
                <div>
                  <div class="muted small">퇴실</div>
                  <div class="big">{todayRec?.check_out ?? '-'}</div>
                </div>
                <div>
                  <div class="muted small">상태</div>
                  <div class="big">{todayRec ? <Badge s={todayRec.status} /> : '미입력'}</div>
                </div>
              </div>
              {mod(c, 'selfCheckin') ? (
                <div class="row-actions">
                  {!todayRec?.check_in ? (
                    <form method="post" action="/me/checkin">
                      <button class="btn big-btn">입실</button>
                    </form>
                  ) : !todayRec.check_out ? (
                    <form method="post" action="/me/checkout" data-confirm={`퇴실 처리함. 종료 시각(${course.end_time}) 이전 퇴실은 조퇴로 기록됨.`}>
                      <button class="btn big-btn">퇴실</button>
                    </form>
                  ) : (
                    <span class="muted">오늘 입퇴실 완료</span>
                  )}
                </div>
              ) : (
                <p class="hint">입퇴실은 HRD-Net(고용24) 출결 앱 또는 기관 출입 장치로 처리함.</p>
              )}
              <p class="hint">
                훈련시간 {course.start_time}~{course.end_time}. 시작 이후 입실은 지각, 종료 전 퇴실은 조퇴, 참여 시간 {policy.halfDayRule}% 미만은 결석 처리.
              </p>
            </>
          )}
        </Card>
        <Card title="누적 출석">
          <div class="stats compact">
            <Stat label="출석률" value={pct(total.rate)} tone={total.rate < policy.minRate ? 'warn' : ''} />
            <Stat label="결석" value={`${total.absent + total.missing}일`} />
            <Stat label="지각, 조퇴, 외출" value={`${total.late + total.early + total.out}회`} note={`${policy.lateToAbsent}회당 결석 1일`} />
            <Stat label="공가" value={`${total.leave}일`} />
          </div>
          <Meter value={total.rate} warn={policy.completionRate} />
          <p class="hint">
            수료 기준 출석률 {policy.completionRate}% 이상. {showAllowance ? `훈련장려금은 단위기간 출석률 ${policy.minRate}% 이상 시 지급.` : ''}
          </p>
        </Card>
      </div>

      <Card title="단위기간별 출석 및 예상 훈련장려금">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>단위기간</th>
                <th class="r">소정일수</th>
                <th class="r">인정일수</th>
                <th>출석률</th>
                {showAllowance ? <th class="r">예상 장려금</th> : null}
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => {
                const s = summarize(
                  td.filter((d) => d >= p.from && d <= p.to),
                  st,
                  t0,
                  policy.lateToAbsent,
                );
                const a = allowance(s, policy, { dailyHours: course.daily_hours, totalHours: days.length * course.daily_hours });
                return (
                  <tr>
                    <td class="nowrap">
                      {p.no}차 ({dateLabel(p.from)}~{dateLabel(p.to)})
                    </td>
                    <td class="r">{s.scheduled}</td>
                    <td class="r">{s.attended}</td>
                    <td>
                      <Meter value={s.rate} warn={policy.minRate} />
                    </td>
                    {showAllowance ? <td class="r">{a.eligible ? won(a.total) : <span class="tag r">{a.reason}</span>}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p class="hint">예상 금액(장려금과 수당 합계)은 참고용이며 실제 지급액은 고용노동부 산정 결과에 따름. 만족도 조사를 입력하지 않으면 마지막 단위기간 장려금이 지급되지 않음.</p>
      </Card>

      <div class="grid2">
        {mod(c, 'leaves') ? (
          <Card title="공가(출석 인정) 신청">
            <form method="post" action="/me/leave" class="stack" enctype="multipart/form-data">
              <Field label="대상일">
                <input type="date" name="date" required min={course.start_date} max={course.end_date} />
              </Field>
              <Field label="사유">
                <Select name="kind" options={LEAVE_KINDS} />
              </Field>
              <Field label="내용" hint={evidence ? undefined : '증빙서류 원본은 운영팀에 별도 제출'}>
                <input name="reason" maxlength={200} required />
              </Field>
              {evidence ? (
                <>
                  <Field label="증빙 파일" hint={c.get('demo') ? '데모 환경에서는 파일 첨부 불가' : 'PDF, JPG, PNG, HEIC (사진 촬영본 가능), 최대 3MB. 나중에 제출해도 됨'}>
                    <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} disabled={c.get('demo')} />
                  </Field>
                  <HealthConsent />
                </>
              ) : null}
              <button class="btn">신청</button>
            </form>
            {evidence ? (
              <p class="small">
                <a href="/me/evidence">제출 서류 보기</a>
                {more ? <span class="tag y">보완 요청 {more}건</span> : null}
              </p>
            ) : null}
            {leaves.length ? (
              <table class="dense">
                <tbody>
                  {leaves.map((l) => (
                    <tr>
                      <td class="nowrap">{dateLabel(l.date)}</td>
                      <td>{l.kind}</td>
                      <td>
                        <Badge s={l.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </Card>
        ) : null}
        <Card title="최근 출결">
          {rows.length === 0 ? (
            <Empty />
          ) : (
            <table class="dense">
              <tbody>
                {rows.slice(0, 12).map((a) => (
                  <tr>
                    <td class="nowrap">{dateLabel(a.date)}</td>
                    <td>
                      <Badge s={a.status} />
                    </td>
                    <td class="small">
                      {a.check_in ?? '-'} ~ {a.check_out ?? '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {mod(c, 'notices') ? (
        <Card title="공지사항">
          {notices.length === 0 ? (
            <Empty />
          ) : (
            <ul class="timeline">
              {notices.map((n) => (
                <li>
                  <div class="tl-head">
                    {n.pinned ? <span class="tag b">고정</span> : null} <strong>{n.title}</strong> <span class="muted small">{dateLabel(n.created_at)}</span>
                  </div>
                  <div class="pre">{n.body}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
      <p class="portal-links small">
        {mod(c, 'acks') ? <a href="/me/acks">고지 문서</a> : null}
        {mod(c, 'evidence') ? <a href="/me/evidence">제출 서류</a> : null}
        {mod(c, 'privacy') ? <a href="/me/privacy">개인정보 열람 및 정정 요구</a> : null}
        {mod(c, 'discord') ? <a href="/me/discord">디스코드 연결</a> : null}
      </p>
    </Public>,
  );
});

export default defineModule({
  key: 'portal',
  label: '훈련생 포털',
  desc: '오늘 출결, 출석률, 예상 장려금, 공지',
  core: true,
  requires: ['attendance'],
  portal,
});
