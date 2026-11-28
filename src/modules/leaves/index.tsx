/** Leave requests: trainee requests and approval as excused attendance */
import { Hono } from 'hono';
import { ATT_STATUS, WEEKDAY_LABEL, LEAVE_KINDS } from '../../config';
import { audit, attendanceOf, can, daysFor, getCourse, go, need, resolveCourse, scheduleOf, statusMap, terms, tid, today, traineesOf, mod } from '../../lib/ctx';
import { addDays, allowance, judgeTimes, summarize, unitPeriods, weekday, type AttStatus } from '../../lib/rules';
import { dateLabel, findCol, isDate, isTime, normDate, normTime, parseCsv, pct, str, toCsv, won, timeKST, todayKST } from '../../lib/util';
import type { AppEnv, Course, Ctx, Trainee, AttRow } from '../../types';
import { Badge, Card, CourseSelect, Empty, Field, Meter, Select, Shell, Stat, Public } from '../../views/ui';
import { clientIp } from '../../lib/auth';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';
import { EvidenceLinks, attachFromForm, evidenceFor, readFile } from '../evidence';

const admin = new Hono<AppEnv>();
const portal = new Hono<AppEnv>();

/* ---------- Leave requests ---------- */

admin.get('/leaves', need('attendance.write', 'leaves'), async (c) => {
  const status = c.req.query('status') ?? '신청';
  const { results } = await c.env.DB.prepare(
    `SELECT l.*, t.name, c.name AS course_name, c.cohort FROM leave_requests l
       JOIN trainees t ON t.id = l.trainee_id JOIN courses c ON c.id = l.course_id
      WHERE l.tenant_id = ? AND (? = '' OR l.status = ?) ORDER BY l.date DESC LIMIT 300`,
  )
    .bind(tid(c), status === '전체' ? '' : status, status)
    .all<{ id: number; trainee_id: number; name: string; course_name: string; cohort: string; date: string; kind: string; reason: string | null; status: string; created_at: string }>();
  const withEvidence = mod(c, 'evidence') && can(c, 'pii.read');
  const ev = withEvidence ? await evidenceFor(c, 'leave', results.map((l) => l.id)) : new Map();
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
                  {withEvidence ? <th>증빙</th> : null}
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
                    {withEvidence ? (
                      <td class="small">
                        <EvidenceLinks rows={ev.get(l.id)} />
                      </td>
                    ) : null}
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
        <p class="hint">
          공가 인정 사유와 증빙 기준은 사업별 지침 확인 필요.{' '}
          {withEvidence ? <>첨부 증빙은 <a href="/admin/evidence?type=leave">증빙 서류</a> 화면에서 검토.</> : '증빙 원본은 기관 내부 규정에 따라 별도 보관.'}
        </p>
      </Card>
    </Shell>,
  );
});

admin.post('/leaves/:id/:act{approve|reject}', need('attendance.write', 'leaves'), async (c) => {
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

portal.post('/leave', async (c) => {
  if (!mod(c, 'leaves')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const f = await c.req.parseBody();
  const date = str(f.date, 10);
  const kind = LEAVE_KINDS.includes(str(f.kind, 20)) ? str(f.kind, 20) : '기타';
  const reason = str(f.reason, 200);
  if (!isDate(date) || !reason) return go(c, '/me', 'e:invalid');
  const dup = await c.env.DB.prepare("SELECT id FROM leave_requests WHERE trainee_id = ? AND date = ? AND status != '반려'").bind(t.id, date).first();
  if (dup) return go(c, '/me', 'e:dup');
  // Optional evidence file: checked before anything is saved
  const hasFile = mod(c, 'evidence') && f.file && typeof f.file === 'object' && (f.file as File).size > 0;
  const health = hasFile && (kind === '병가' || f.health === '1');
  if (hasFile && c.get('demo')) return go(c, '/me', 'e:demo');
  if (health && f.consent !== '1') return go(c, '/me', 'e:consent');
  const file = hasFile ? await readFile(f.file) : null;
  if (file && 'error' in file) return go(c, '/me', `e:${file.error}`);
  const row = await c.env.DB.prepare('INSERT INTO leave_requests (tenant_id, course_id, trainee_id, date, kind, reason) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(c.get('tenant').id, t.course_id, t.id, date, kind, reason)
    .first<{ id: number }>();
  await audit(c, 'leave.request', t.name, `${date} ${kind}`);
  if (file && row) await attachFromForm(c, file, { traineeId: t.id, courseId: t.course_id, ownerType: 'leave', ownerId: row.id, title: `${kind} 증빙`, relatedDate: date, health: !!health });
  return go(c, '/me', 'created');
});

export default defineModule({
  key: 'leaves',
  label: '공가 신청',
  desc: '예비군, 면접, 병가 등 출석 인정 신청 및 승인',
  requires: ['attendance'],
  tableNames: ['leave_requests'],
  tables: [
    `CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT '신청',
    reviewed_by INTEGER,
    reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE INDEX IF NOT EXISTS idx_leaves_tenant ON leave_requests (tenant_id, status)`,
  ],
  menu: [
    { section: '출결 및 수당', href: '/admin/leaves', label: '공가 신청', perm: 'attendance.write', order: 30 },
  ],
  admin,
  portal,
});
