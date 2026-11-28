/**
 * Administrative deadline board: every report or entry the rules require, per course and trainee,
 * with D-day status and a completion record. HRD-Net stays the system of record; this board tracks
 * that the work was done there. Rules and dates: ./rules.ts
 */
import { Hono } from 'hono';
import { audit, go, listCourses, need, tid } from '../../lib/ctx';
import { dateLabel, str, todayKST } from '../../lib/util';
import type { AppEnv } from '../../types';
import { Card, Empty, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { attendanceRequestDuty, addDaysISO, bucketOf, courseDuties, daysBetween, dropDuty, type Bucket, type Duty } from './rules';

const TABLES = [
  `CREATE TABLE IF NOT EXISTS deadline_done (
    tenant_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    done_at TEXT NOT NULL DEFAULT (datetime('now')),
    done_by TEXT,
    note TEXT,
    PRIMARY KEY (tenant_id, key)
  )`,
];

const BUCKETS: [Bucket, string, string][] = [
  ['overdue', '기한 경과', 'r'],
  ['today', '오늘 마감', 'y'],
  ['week', '7일 이내', 'b'],
  ['later', '예정', 'n'],
  ['done', '처리 완료', 'g'],
];

const admin = new Hono<AppEnv>();

admin.get('/deadlines', need('course.write', 'deadlines'), async (c) => {
  const today = todayKST();
  const db = c.env.DB;
  const all = await listCourses(c);
  // Courses that still have open duties: running, recruiting soon, or ended within the last 8 months
  const courses = all.filter((x) => x.status === '운영' || (x.status === '모집' && x.start_date <= addDaysISO(today, 60)) || (x.status === '종료' && x.end_date >= addDaysISO(today, -245)));
  const pick = Number(c.req.query('course')) || 0;
  const scope = pick ? courses.filter((x) => x.id === pick) : courses;
  const ids = scope.map((x) => x.id);
  const name = new Map(scope.map((x) => [x.id, `${x.name} ${x.cohort}`]));

  const duties: Duty[] = scope.flatMap((x) => courseDuties({ id: x.id, name: `${x.name} ${x.cohort}`, start: x.start_date, end: x.end_date, status: x.status }));
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const since = addDaysISO(today, -60);
    const [req, drops] = await Promise.all([
      db
        .prepare(`SELECT course_id, date, COUNT(*) AS n FROM attendance WHERE course_id IN (${marks}) AND source = 'manual' AND status != '공가' AND date >= ? GROUP BY course_id, date`)
        .bind(...ids, since)
        .all<{ course_id: number; date: string; n: number }>(),
      db
        .prepare(`SELECT id, course_id, name, status, dropped_at FROM trainees WHERE tenant_id = ? AND course_id IN (${marks}) AND status IN ('중도탈락', '조기취업') AND dropped_at >= ?`)
        .bind(tid(c), ...ids, since)
        .all<{ id: number; course_id: number; name: string; status: string; dropped_at: string }>(),
    ]);
    for (const r of req.results) duties.push(attendanceRequestDuty(r.course_id, name.get(r.course_id) ?? '', r.date, r.n));
    for (const t of drops.results) duties.push(dropDuty(t.course_id, { id: t.id, name: `${t.name} (${name.get(t.course_id) ?? ''})`, status: t.status, droppedAt: t.dropped_at }));
  }

  const { results: doneRows } = await db.prepare('SELECT key, done_at, done_by, note FROM deadline_done WHERE tenant_id = ?').bind(tid(c)).all<{ key: string; done_at: string; done_by: string | null; note: string | null }>();
  const done = new Map(doneRows.map((d) => [d.key, d]));
  const horizon = addDaysISO(today, 90);
  const rows = duties
    .map((d) => ({ ...d, bucket: bucketOf(d.due, today, done.has(d.key)), doneRow: done.get(d.key) }))
    .filter((d) => (d.bucket === 'done' ? d.due >= addDaysISO(today, -30) : d.bucket === 'overdue' ? d.due >= addDaysISO(today, -180) : d.due <= horizon))
    .sort((a, b) => BUCKETS.findIndex((x) => x[0] === a.bucket) - BUCKETS.findIndex((x) => x[0] === b.bucket) || a.due.localeCompare(b.due));
  const count = (b: Bucket) => rows.filter((r) => r.bucket === b).length;

  return c.html(
    <Shell c={c} title="행정 기한" sub="국민내일배움카드 운영규정상 신고, 보고, 입력 기한. HRD-Net 처리 후 완료 표시">
      <form method="get" action="/admin/deadlines" class="filter">
        <Select name="course" options={[['', '전체 과정'], ...courses.map((x) => [x.id, `${x.name} ${x.cohort}`] as [number, string])]} value={pick || ''} />
        <button class="btn ghost sm">보기</button>
      </form>
      <div class="stats">
        {BUCKETS.slice(0, 4).map(([b, label, tone]) => (
          <Stat label={label} value={`${count(b)}건`} tone={b === 'overdue' && count(b) ? 'warn' : undefined} note={tone === 'r' ? '즉시 처리 필요' : undefined} />
        ))}
      </div>
      {rows.length === 0 ? (
        <Card>
          <Empty>표시할 기한 없음</Empty>
        </Card>
      ) : (
        BUCKETS.map(([b, label, tone]) => {
          const list = rows.filter((r) => r.bucket === b);
          if (!list.length) return null;
          return (
            <Card title={`${label} ${list.length}건`}>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>기한</th>
                      <th>구분</th>
                      <th>업무</th>
                      <th>대상</th>
                      <th>근거</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((d) => {
                      const left = daysBetween(today, d.due);
                      return (
                        <tr>
                          <td class="nowrap">
                            {dateLabel(d.due)}
                            <div class={`small ${b === 'overdue' ? 'strong' : 'muted'}`}>{b === 'done' ? '' : left === 0 ? 'D-DAY' : left > 0 ? `D-${left}` : `${-left}일 경과`}</div>
                          </td>
                          <td>
                            <span class={`tag ${tone}`}>{d.kind}</span>
                          </td>
                          <td>{d.link ? <a href={d.link}>{d.title}</a> : d.title}</td>
                          <td>{d.subject}</td>
                          <td class="small muted">{d.basis}</td>
                          <td class="nowrap">
                            {d.doneRow ? (
                              <form method="post" action="/admin/deadlines/undo" class="inline">
                                <input type="hidden" name="key" value={d.key} />
                                <span class="small muted">
                                  {d.doneRow.done_at.slice(0, 10)} {d.doneRow.done_by ?? ''}
                                </span>{' '}
                                <button class="btn ghost sm">취소</button>
                              </form>
                            ) : (
                              <form method="post" action="/admin/deadlines/done" class="inline">
                                <input type="hidden" name="key" value={d.key} />
                                <input type="hidden" name="label" value={`${d.title} ${d.subject}`} />
                                <button class="btn sm">완료</button>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })
      )}
      <p class="hint">
        기한은 규정 문언 그대로 계산함. 주말, 공휴일 순연 여부와 기산일 해석이 불분명한 경우 이른 날짜로 표시. 사업별 공모 지침에 별도 기한이 있으면 지침 우선.
      </p>
    </Shell>,
  );
});

admin.post('/deadlines/done', need('course.write', 'deadlines'), async (c) => {
  const f = await c.req.parseBody();
  const key = str(f.key, 80);
  if (!/^[a-z]+:[0-9:-]+$/.test(key)) return go(c, '/admin/deadlines', 'e:invalid');
  await c.env.DB.prepare('INSERT INTO deadline_done (tenant_id, key, done_by) VALUES (?, ?, ?) ON CONFLICT(tenant_id, key) DO NOTHING').bind(tid(c), key, c.get('user')!.name).run();
  await audit(c, 'deadline.done', str(f.label, 200), key);
  return c.redirect(c.req.header('referer')?.startsWith(new URL(c.req.url).origin) ? c.req.header('referer')! : '/admin/deadlines', 303);
});

admin.post('/deadlines/undo', need('course.write', 'deadlines'), async (c) => {
  const f = await c.req.parseBody();
  const key = str(f.key, 80);
  await c.env.DB.prepare('DELETE FROM deadline_done WHERE tenant_id = ? AND key = ?').bind(tid(c), key).run();
  await audit(c, 'deadline.undo', key);
  return c.redirect(c.req.header('referer')?.startsWith(new URL(c.req.url).origin) ? c.req.header('referer')! : '/admin/deadlines', 303);
});

export default defineModule({
  key: 'deadlines',
  label: '행정 기한',
  desc: '실시신고, 명단 신고, 출석입력 요청, 변동 신고, 수료 보고, 만족도 조사, 취업 입력 기한 관리',
  tables: TABLES,
  tableNames: ['deadline_done'],
  menu: [{ section: '현황', href: '/admin/deadlines', label: '행정 기한', perm: 'course.write', order: 10 }],
  admin,
});
