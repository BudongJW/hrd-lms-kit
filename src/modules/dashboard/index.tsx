/** Dashboard: running courses, check-ins, dropout risk, pending work */
import { Hono } from 'hono';
import { COURSE_STATUS, PROGRAMS, WEEKDAY_LABEL } from '../../config';
import { audit, can, getCourse, go, listCourses, mod, need, terms, tid, today } from '../../lib/ctx';
import { addDays, diffDays, weekday } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { dateLabel, float, int, isDate, isTime, periodLabel, str } from '../../lib/util';
import type { AppEnv, Course, Ctx } from '../../types';
import { Badge, Card, Confirm, Empty, Field, Meter, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';
import { openRequests } from '../privacy';

const admin = new Hono<AppEnv>();

/* ---------- Dashboard ---------- */

admin.get('/', async (c) => {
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

  const [leaves, recruit, notices, evidence] = await Promise.all([
    mod(c, 'leaves') ? db.prepare("SELECT COUNT(*) AS n FROM leave_requests WHERE tenant_id = ? AND status = '신청'").bind(tid(c)).first<{ n: number }>() : Promise.resolve(null),
    mod(c, 'applicants')
      ? db
          .prepare("SELECT COUNT(*) AS n FROM applicants a JOIN courses c ON c.id = a.course_id WHERE a.tenant_id = ? AND c.status = '모집' AND a.status = '접수'")
          .bind(tid(c))
          .first<{ n: number }>()
      : Promise.resolve(null),
    mod(c, 'notices')
      ? db.prepare('SELECT id, title, created_at FROM notices WHERE tenant_id = ? ORDER BY pinned DESC, created_at DESC LIMIT 5').bind(tid(c)).all<{ id: number; title: string; created_at: string }>()
      : Promise.resolve({ results: [] as { id: number; title: string; created_at: string }[] }),
    mod(c, 'evidence') && can(c, 'pii.read')
      ? db.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE tenant_id = ? AND status = '제출' AND storage != 'pending'").bind(tid(c)).first<{ n: number }>()
      : Promise.resolve(null),
  ]);

  const privacyReq = await openRequests(c);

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
        {privacyReq ? <Stat label="정보주체 요구 처리" value={`${privacyReq.n}건`} tone={privacyReq.late ? 'warn' : ''} note={privacyReq.late ? `기한 경과 ${privacyReq.late}건` : '10일 이내 처리'} href="/admin/privacy/requests" /> : null}
        {evidence ? <Stat label="증빙 검토 대기" value={`${evidence.n}건`} tone={evidence.n ? 'warn' : ''} href="/admin/evidence" /> : null}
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

export default defineModule({
  key: 'dashboard',
  label: '대시보드',
  desc: '운영 현황, 오늘 입실, 중도탈락 위험, 처리 대기 건수',
  core: true,
  menu: [
    { section: '현황', href: '/admin', label: '대시보드', exact: true, order: 0 },
  ],
  admin,
});
