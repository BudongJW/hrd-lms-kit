/**
 * Retention, destruction and data-subject requests
 *
 * Nothing is destroyed automatically. The list shows what is due; the privacy officer (an institution
 * admin) approves each destruction, which runs at once and is written to the destruction register with
 * anonymous counts kept for statistics. Legal holds and open dropout cases block destruction.
 */
import { Hono } from 'hono';
import { audit, can, getTrainee, go, isDemo, listCourses, mod, need, tid, today } from '../../lib/ctx';
import { me } from '../../lib/portal';
import { dateLabel, isDate, str } from '../../lib/util';
import type { AppEnv, Ctx, Env } from '../../types';
import { Badge, Card, Empty, Field, Public, Select, Shell } from '../../views/ui';
import { hasTable } from '../index';
import { defineModule } from '../types';
import { purgeFiles } from '../evidence/store';
import {
  DEFAULT_RETENTION, PERM_ACTIONS, REQUEST_BASIS, REQUEST_KINDS, applicantDue, clampRetention, courseDue, logCutoff, requestDue, type Retention,
} from './rules';

const admin = new Hono<AppEnv>();
const portal = new Hono<AppEnv>();

/* ---------- Settings ---------- */

async function settings(c: Ctx): Promise<{ r: Retention; officer: string }> {
  const row = await c.env.DB.prepare('SELECT retention, officer FROM privacy_settings WHERE tenant_id = ?').bind(tid(c)).first<{ retention: string; officer: string | null }>();
  let r = DEFAULT_RETENTION;
  try {
    if (row?.retention) r = clampRetention(JSON.parse(row.retention));
  } catch {
    /* keep defaults */
  }
  return { r, officer: row?.officer ?? '' };
}

const PERM_SQL = PERM_ACTIONS.map((p) => (p.endsWith('%') ? 'action LIKE ?' : 'action = ?')).join(' OR ');

type Hold = { id: number; scope: string; target_id: number; reason: string; created_by_name: string | null; created_at: string; released_at: string | null; label?: string };
type Purge = { id: number; kind: string; target: string; detail: string; approved_by_name: string; created_at: string };

/* ---------- Overview ---------- */

admin.get('/privacy', need('audit.read', 'privacy'), async (c) => {
  const db = c.env.DB;
  const { r, officer } = await settings(c);
  const t0 = today();
  const courses = await listCourses(c);
  const [{ results: counts }, { results: holds }, { results: purges }, { results: openCases }] = await Promise.all([
    db.prepare('SELECT course_id, COUNT(*) AS n FROM trainees WHERE tenant_id = ? GROUP BY course_id').bind(tid(c)).all<{ course_id: number; n: number }>(),
    db.prepare('SELECT * FROM legal_holds WHERE tenant_id = ? AND released_at IS NULL ORDER BY id DESC').bind(tid(c)).all<Hold>(),
    db.prepare('SELECT * FROM purge_log WHERE tenant_id = ? ORDER BY id DESC LIMIT 50').bind(tid(c)).all<Purge>(),
    hasTable('cases')
      ? db.prepare("SELECT DISTINCT course_id FROM cases WHERE tenant_id = ? AND state = '진행'").bind(tid(c)).all<{ course_id: number }>()
      : Promise.resolve({ results: [] as { course_id: number }[] }),
  ]);
  const count = new Map(counts.map((x) => [x.course_id, x.n]));
  const heldCourses = new Set(holds.filter((h) => h.scope === 'course').map((h) => h.target_id));
  const heldTrainees = holds.filter((h) => h.scope === 'trainee').map((h) => h.target_id);
  const heldTraineeCourses = new Set<number>();
  if (heldTrainees.length) {
    const { results } = await db.prepare(`SELECT id, name, course_id FROM trainees WHERE id IN (${heldTrainees.map(() => '?').join(',')})`).bind(...heldTrainees).all<{ id: number; name: string; course_id: number }>();
    for (const t of results) {
      heldTraineeCourses.add(t.course_id);
      for (const h of holds) if (h.scope === 'trainee' && h.target_id === t.id) h.label = t.name;
    }
  }
  for (const h of holds) if (h.scope === 'course') h.label = courses.find((x) => x.id === h.target_id)?.name ?? `과정 ${h.target_id}`;
  const busy = new Set(openCases.map((x) => x.course_id));
  const ended = courses.filter((x) => x.status === '종료' || x.end_date < t0).sort((a, b) => (a.end_date < b.end_date ? -1 : 1));
  const rows = ended.map((x) => {
    const due = courseDue(x.end_date, r);
    const n = count.get(x.id) ?? 0;
    const block = heldCourses.has(x.id) ? '파기 보류' : heldTraineeCourses.has(x.id) ? '훈련생 파기 보류' : busy.has(x.id) ? '진행 중 사건' : '';
    return { x, due, n, isDue: n > 0 && due <= t0, block };
  });
  const dueApplicants = hasTable('applicants')
    ? await db
        .prepare(`SELECT COUNT(*) AS n FROM applicants a JOIN courses c ON c.id = a.course_id WHERE a.tenant_id = ? AND a.status != '등록' AND c.start_date <= ?`)
        .bind(tid(c), addMonthsBack(t0, r.applicantMonths))
        .first<{ n: number }>()
    : null;
  const [oldAccess, oldPerm] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM audit_logs WHERE tenant_id = ? AND created_at < ? AND NOT (${PERM_SQL})`).bind(tid(c), logCutoff(t0, r.accessYears), ...PERM_ACTIONS).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM audit_logs WHERE tenant_id = ? AND created_at < ? AND (${PERM_SQL})`).bind(tid(c), logCutoff(t0, r.permYears), ...PERM_ACTIONS).first<{ n: number }>(),
  ]);
  const demo = isDemo(c);
  const Confirm = ({ action, label }: { action: string; label: string }) => (
    <form method="post" action={action} class="purge-form" data-confirm="복구할 수 없게 삭제함. 진행 여부 확인">
      <input name="confirm" placeholder="파기" required pattern="파기" aria-label="확인 문구 파기 입력" title="파기 라고 입력" />
      <button class="btn sm danger" disabled={demo}>
        {label}
      </button>
    </form>
  );
  return c.html(
    <Shell
      c={c}
      title="개인정보 보존 및 파기"
      sub="보존 기간이 지난 개인정보를 확인하고 보호책임자 승인으로 파기 | 개인정보 보호법 제21조, 운영규정 제58조"
      actions={
        <a class="btn ghost" href="/admin/privacy/requests">
          정보주체 요구
        </a>
      }
    >
      {demo ? <p class="flash err">데모 환경에서는 파기 실행 불가. 목록과 일정 확인만 가능</p> : null}
      <Card title="훈련 기록" right={<span class="muted small">과정 종료일부터 {r.courseYears}년 보존</span>}>
        {rows.length === 0 ? (
          <Empty>종료된 과정 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>과정</th>
                  <th>종료일</th>
                  <th>파기 예정일</th>
                  <th class="r">남은 훈련생</th>
                  <th>상태</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ x, due, n, isDue, block }) => (
                  <tr>
                    <td>
                      {x.name} {x.cohort}
                    </td>
                    <td class="nowrap">{dateLabel(x.end_date)}</td>
                    <td class="nowrap">{dateLabel(due)}</td>
                    <td class="r">{n}명</td>
                    <td class="nowrap">
                      {n === 0 ? <Badge s="파기 완료" tone="n" /> : block ? <Badge s={block} tone="y" /> : isDue ? <Badge s="파기 대상" tone="r" /> : <Badge s="보존 중" tone="g" />}
                    </td>
                    <td>{isDue && !block ? <Confirm action={`/admin/privacy/purge/course/${x.id}`} label="파기 승인" /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ul class="dash hint">
          <li>
            파기 범위: 훈련생 명부, 출결, 공가, 상담, 평가, 취업, 증빙 파일, 고지 확인, 중도탈락 사건, 영상 강의 기록, 지원서, 훈련생 계정. 과정 정보와 훈련일지는 남음
          </li>
          <li>파기 전 수료, 미수료, 중도탈락, 취업 인원은 개인을 알 수 없는 통계로 파기 대장에 남음</li>
          <li>파기 보류 대상이거나 진행 중인 중도탈락 사건이 있으면 파기 불가</li>
        </ul>
      </Card>

      <div class="grid2">
        <Card title="미등록 지원자" right={<span class="muted small">개강일부터 {r.applicantMonths}개월</span>}>
          <p>
            파기 대상 <strong>{dueApplicants?.n ?? 0}명</strong>
          </p>
          {dueApplicants?.n ? <Confirm action="/admin/privacy/purge/applicants" label="파기 승인" /> : null}
        </Card>
        <Card title="접속 기록" right={<span class="muted small">일반 {r.accessYears}년, 권한 변경 {r.permYears}년</span>}>
          <p>
            파기 대상 일반 기록 <strong>{oldAccess?.n ?? 0}건</strong>, 권한 변경 기록 <strong>{oldPerm?.n ?? 0}건</strong>
          </p>
          {oldAccess?.n || oldPerm?.n ? <Confirm action="/admin/privacy/purge/logs" label="파기 승인" /> : null}
          <p class="hint">개인정보의 안전성 확보조치 기준: 접속 기록 1년 이상(건강 정보 등 민감정보 처리 시 2년 이상), 권한 부여 및 변경 기록 3년 이상</p>
        </Card>
      </div>

      <div class="grid2">
        <Card title="파기 보류">
          {holds.length === 0 ? (
            <Empty>보류 중인 대상 없음</Empty>
          ) : (
            <ul class="dash">
              {holds.map((h) => (
                <li>
                  {h.scope === 'course' ? '과정' : '훈련생'} {h.label}: {h.reason} <span class="muted small">({dateLabel(h.created_at)}, {h.created_by_name})</span>
                  <form method="post" action={`/admin/privacy/hold/${h.id}/release`} class="inline">
                    <button class="btn ghost sm">해제</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form method="post" action="/admin/privacy/hold" class="form-grid compact">
            <Field label="과정">
              <Select name="course_id" options={[['', '선택'], ...courses.map((x) => [x.id, `${x.name} ${x.cohort}`] as [number, string])]} />
            </Field>
            <Field label="훈련생 번호 (선택)" hint="특정 훈련생만 보류할 때 훈련생 상세 주소의 번호">
              <input name="trainee_id" inputMode="numeric" pattern="[0-9]*" />
            </Field>
            <Field label="사유" wide>
              <input name="reason" maxlength={200} required placeholder="예: 훈련비 정산 점검 진행 중, 분쟁 진행 중" />
            </Field>
            <div class="form-actions wide">
              <button class="btn sm">보류 등록</button>
            </div>
          </form>
        </Card>
        <Card title="보존 기간 및 보호책임자">
          <form method="post" action="/admin/privacy/settings" class="form-grid compact">
            <Field label="훈련 기록 (년)" hint="최소 5년 (운영규정 제58조)">
              <input type="number" name="courseYears" min={5} max={20} value={String(r.courseYears)} />
            </Field>
            <Field label="미등록 지원자 (개월)">
              <input type="number" name="applicantMonths" min={1} max={120} value={String(r.applicantMonths)} />
            </Field>
            <Field label="접속 기록 (년)" hint="민감정보 처리 시 2년 이상">
              <input type="number" name="accessYears" min={1} max={10} value={String(r.accessYears)} />
            </Field>
            <Field label="권한 변경 기록 (년)" hint="최소 3년">
              <input type="number" name="permYears" min={3} max={10} value={String(r.permYears)} />
            </Field>
            <Field label="개인정보 보호책임자" wide>
              <input name="officer" maxlength={60} value={officer} placeholder="성명, 직위" />
            </Field>
            <div class="form-actions wide">
              <button class="btn sm">저장</button>
            </div>
          </form>
        </Card>
      </div>

      <Card title="파기 대장">
        {purges.length === 0 ? (
          <Empty>파기 기록 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>파기일</th>
                  <th>구분</th>
                  <th>대상</th>
                  <th>내용 (통계)</th>
                  <th>승인</th>
                </tr>
              </thead>
              <tbody>
                {purges.map((p) => (
                  <tr>
                    <td class="nowrap">{dateLabel(p.created_at)}</td>
                    <td class="nowrap">{p.kind}</td>
                    <td>{p.target}</td>
                    <td class="small">{summary(p.detail)}</td>
                    <td class="nowrap small">{p.approved_by_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">파기 방법: 데이터베이스와 파일 저장소에서 복구할 수 없도록 삭제. 이미 만든 백업에는 남아 있으므로 백업도 보존 기간에 맞춰 폐기 필요</p>
      </Card>
    </Shell>,
  );
});

const addMonthsBack = (d: string, months: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

function summary(detail: string): string {
  try {
    const d = JSON.parse(detail) as Record<string, number>;
    return Object.entries(d)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
  } catch {
    return detail;
  }
}

admin.post('/privacy/settings', need('audit.read', 'privacy'), async (c) => {
  const f = await c.req.parseBody();
  const r = clampRetention({ courseYears: Number(f.courseYears), applicantMonths: Number(f.applicantMonths), accessYears: Number(f.accessYears), permYears: Number(f.permYears) });
  const officer = str(f.officer, 60).trim();
  await c.env.DB.prepare(
    'INSERT INTO privacy_settings (tenant_id, retention, officer) VALUES (?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET retention = excluded.retention, officer = excluded.officer',
  )
    .bind(tid(c), JSON.stringify(r), officer || null)
    .run();
  await audit(c, 'settings.privacy', '보존 기간', JSON.stringify(r));
  return go(c, '/admin/privacy', 'saved');
});

admin.post('/privacy/hold', need('audit.read', 'privacy'), async (c) => {
  const f = await c.req.parseBody();
  const reason = str(f.reason, 200).trim();
  const traineeId = Number(str(f.trainee_id, 12)) || 0;
  const courseId = Number(str(f.course_id, 12)) || 0;
  if (!reason || (!traineeId && !courseId)) return go(c, '/admin/privacy', 'e:invalid');
  let scope = 'course';
  let target = courseId;
  if (traineeId) {
    const t = await getTrainee(c, traineeId);
    if (!t) return go(c, '/admin/privacy', 'e:notfound');
    scope = 'trainee';
    target = t.id;
  } else if (!(await listCourses(c)).some((x) => x.id === courseId)) return go(c, '/admin/privacy', 'e:notfound');
  await c.env.DB.prepare('INSERT INTO legal_holds (tenant_id, scope, target_id, reason, created_by_name) VALUES (?, ?, ?, ?, ?)')
    .bind(tid(c), scope, target, reason, c.get('user')!.name)
    .run();
  await audit(c, 'privacy.hold', `${scope}:${target}`, reason);
  return go(c, '/admin/privacy', 'saved');
});

admin.post('/privacy/hold/:id/release', need('audit.read', 'privacy'), async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare("UPDATE legal_holds SET released_at = datetime('now') WHERE id = ? AND tenant_id = ?").bind(id, tid(c)).run();
  await audit(c, 'privacy.hold.release', `id:${id}`);
  return go(c, '/admin/privacy', 'saved');
});

/* ---------- Destruction ---------- */

async function logPurge(c: Ctx, kind: string, target: string, detail: Record<string, number>) {
  await c.env.DB.prepare('INSERT INTO purge_log (tenant_id, kind, target, detail, approved_by_name) VALUES (?, ?, ?, ?, ?)')
    .bind(tid(c), kind, target, JSON.stringify(detail), c.get('user')!.name)
    .run();
  await audit(c, 'privacy.purge', `${kind} ${target}`, JSON.stringify(detail));
}

const confirmed = async (c: Ctx) => {
  const f = await c.req.parseBody();
  return str(f.confirm, 10).trim() === '파기';
};

/** Deletes every personal record of one course. Returns anonymous counts taken first */
export async function purgeCourse(env: Env, tenantId: number, courseId: number): Promise<Record<string, number>> {
  const db = env.DB;
  const { results: ts } = await db.prepare('SELECT id, user_id, status FROM trainees WHERE course_id = ? AND tenant_id = ?').bind(courseId, tenantId).all<{ id: number; user_id: number | null; status: string }>();
  const stats: Record<string, number> = { 훈련생: ts.length };
  for (const t of ts) stats[t.status] = (stats[t.status] ?? 0) + 1;
  if (hasTable('employment')) {
    const e = await db.prepare('SELECT COUNT(*) AS n, SUM(insured) AS ins FROM employment WHERE trainee_id IN (SELECT id FROM trainees WHERE course_id = ?)').bind(courseId).first<{ n: number; ins: number | null }>();
    stats['취업'] = e?.n ?? 0;
    stats['고용보험 취업'] = e?.ins ?? 0;
  }
  if (hasTable('evidence_files')) stats['증빙 파일'] = await purgeFiles(env, 'course_id = ? AND tenant_id = ?', [courseId, tenantId]);
  const sub = 'SELECT id FROM trainees WHERE course_id = ?';
  const users = ts.map((t) => t.user_id).filter((x): x is number => !!x);
  const stmts: D1PreparedStatement[] = [
    ...['attendance', 'counseling', 'scores', 'employment', 'leave_requests', 'ack_records', 'lecture_progress', 'lecture_logs', 'discord_links']
      .filter(hasTable)
      .map((tb) => db.prepare(`DELETE FROM ${tb} WHERE trainee_id IN (${sub})`).bind(courseId)),
    ...(hasTable('case_steps') ? [db.prepare(`DELETE FROM case_steps WHERE case_id IN (SELECT id FROM cases WHERE course_id = ?)`).bind(courseId)] : []),
    ...(hasTable('cases') ? [db.prepare('DELETE FROM cases WHERE course_id = ?').bind(courseId)] : []),
    ...(hasTable('applicants') ? [db.prepare('DELETE FROM applicants WHERE course_id = ?').bind(courseId)] : []),
  ];
  for (let i = 0; i < users.length; i += 50) {
    const part = users.slice(i, i + 50);
    const q = part.map(() => '?').join(',');
    stmts.push(
      db.prepare(`DELETE FROM sessions WHERE user_id IN (${q})`).bind(...part),
      ...(['user_mfa', 'login_challenges'].filter(hasTable).map((tb) => db.prepare(`DELETE FROM ${tb} WHERE user_id IN (${q})`).bind(...part))),
      db.prepare(`DELETE FROM users WHERE id IN (${q}) AND role = 'trainee'`).bind(...part),
    );
  }
  stmts.push(db.prepare('DELETE FROM trainees WHERE course_id = ? AND tenant_id = ?').bind(courseId, tenantId));
  await db.batch(stmts);
  return stats;
}

admin.post('/privacy/purge/course/:id', need('audit.read', 'privacy'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/privacy', 'e:demo');
  if (!(await confirmed(c))) return go(c, '/admin/privacy', 'e:confirm');
  const course = (await listCourses(c)).find((x) => x.id === Number(c.req.param('id')));
  if (!course) return go(c, '/admin/privacy', 'e:notfound');
  const { r } = await settings(c);
  if (courseDue(course.end_date, r) > today()) return go(c, '/admin/privacy', 'e:notdue');
  const db = c.env.DB;
  const hold = await db
    .prepare(
      "SELECT id FROM legal_holds WHERE tenant_id = ? AND released_at IS NULL AND ((scope = 'course' AND target_id = ?) OR (scope = 'trainee' AND target_id IN (SELECT id FROM trainees WHERE course_id = ?))) LIMIT 1",
    )
    .bind(tid(c), course.id, course.id)
    .first();
  const open = hasTable('cases') ? await db.prepare("SELECT id FROM cases WHERE course_id = ? AND state = '진행' LIMIT 1").bind(course.id).first() : null;
  if (hold || open) return go(c, '/admin/privacy', 'e:hold');
  const stats = await purgeCourse(c.env, tid(c), course.id);
  await logPurge(c, '훈련 기록', `${course.name} ${course.cohort} (${dateLabel(course.start_date)} ~ ${dateLabel(course.end_date)})`, stats);
  return go(c, '/admin/privacy', 'purged');
});

admin.post('/privacy/purge/applicants', need('audit.read', 'privacy'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/privacy', 'e:demo');
  if (!(await confirmed(c)) || !hasTable('applicants')) return go(c, '/admin/privacy', 'e:confirm');
  const { r } = await settings(c);
  const res = await c.env.DB.prepare(
    "DELETE FROM applicants WHERE tenant_id = ? AND status != '등록' AND course_id IN (SELECT id FROM courses WHERE tenant_id = ? AND start_date <= ?)",
  )
    .bind(tid(c), tid(c), addMonthsBack(today(), r.applicantMonths))
    .run();
  await logPurge(c, '미등록 지원자', `개강 후 ${r.applicantMonths}개월 경과`, { 지원자: Number(res.meta?.changes ?? 0) });
  return go(c, '/admin/privacy', 'purged');
});

admin.post('/privacy/purge/logs', need('audit.read', 'privacy'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/privacy', 'e:demo');
  if (!(await confirmed(c))) return go(c, '/admin/privacy', 'e:confirm');
  const { r } = await settings(c);
  const t0 = today();
  const db = c.env.DB;
  const a = await db.prepare(`DELETE FROM audit_logs WHERE tenant_id = ? AND created_at < ? AND NOT (${PERM_SQL})`).bind(tid(c), logCutoff(t0, r.accessYears), ...PERM_ACTIONS).run();
  const p = await db.prepare(`DELETE FROM audit_logs WHERE tenant_id = ? AND created_at < ? AND (${PERM_SQL})`).bind(tid(c), logCutoff(t0, r.permYears), ...PERM_ACTIONS).run();
  await logPurge(c, '접속 기록', `${r.accessYears}년 및 권한 변경 ${r.permYears}년 경과분`, { 일반: Number(a.meta?.changes ?? 0), '권한 변경': Number(p.meta?.changes ?? 0) });
  return go(c, '/admin/privacy', 'purged');
});

/* ---------- Data-subject requests ---------- */

type Req = {
  id: number;
  trainee_id: number | null;
  requester: string;
  kind: string;
  detail: string;
  received_at: string;
  due_at: string;
  status: string;
  result: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  via: string;
};

const dday = (date: string) => {
  const n = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000);
  return n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `${-n}일 지남`;
};

admin.get('/privacy/requests', need('audit.read', 'privacy'), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM privacy_requests WHERE tenant_id = ? ORDER BY CASE WHEN status IN (\'접수\', \'처리중\') THEN 0 ELSE 1 END, due_at, id DESC LIMIT 200')
    .bind(tid(c))
    .all<Req>();
  return c.html(
    <Shell c={c} title="정보주체 요구" sub="열람, 정정, 삭제, 처리정지 요구 접수와 10일 이내 처리 기록 | 개인정보 보호법 제35조~제37조">
      <p>
        <a href="/admin/privacy">보존 및 파기로</a>
      </p>
      <Card>
        {results.length === 0 ? (
          <Empty>접수된 요구 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>접수일</th>
                  <th>요구인</th>
                  <th>유형</th>
                  <th>내용</th>
                  <th>처리 기한</th>
                  <th>상태</th>
                  <th>처리</th>
                </tr>
              </thead>
              <tbody>
                {results.map((q) => {
                  const open = q.status === '접수' || q.status === '처리중';
                  return (
                    <tr>
                      <td class="nowrap small">
                        {dateLabel(q.received_at)}
                        <div class="muted">{q.via === 'portal' ? '포털' : '담당자 접수'}</div>
                      </td>
                      <td class="nowrap">
                        {q.trainee_id ? <a href={`/admin/trainees/${q.trainee_id}`}>{q.requester}</a> : q.requester}
                        {q.trainee_id && q.kind === '열람' ? (
                          <div>
                            <a class="small" href={`/admin/privacy/export/${q.trainee_id}`}>
                              개인정보 내려받기
                            </a>
                          </div>
                        ) : null}
                      </td>
                      <td class="nowrap">{q.kind}</td>
                      <td class="small">{q.detail}</td>
                      <td class="nowrap">
                        {dateLabel(q.due_at)} {open ? <span class={`tag ${q.due_at < today() ? 'r' : 'y'}`}>{dday(q.due_at)}</span> : null}
                      </td>
                      <td>
                        <Badge s={q.status} />
                        {q.result ? <div class="small muted">{q.result}</div> : null}
                      </td>
                      <td>
                        {open ? (
                          <details class="ev-review">
                            <summary class="btn ghost sm">처리</summary>
                            <form method="post" action={`/admin/privacy/requests/${q.id}`} class="stack">
                              <Select name="status" options={['처리중', '완료', '거절']} value={q.status === '접수' ? '처리중' : q.status} />
                              <textarea name="result" rows={2} maxlength={500} placeholder="처리 결과 또는 거절 사유와 근거" aria-label="처리 결과"></textarea>
                              <button class="btn sm">저장</button>
                            </form>
                          </details>
                        ) : (
                          <span class="muted small">
                            {q.handled_by_name} {q.handled_at ? dateLabel(q.handled_at) : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <ul class="dash hint">
          {REQUEST_KINDS.map((k) => (
            <li>
              {k}: {REQUEST_BASIS[k]}
            </li>
          ))}
          <li>보존 기간 중인 훈련 기록은 다른 법령에서 보존을 정하고 있어 삭제 요구를 거절할 수 있음 (개인정보 보호법 제36조① 단서). 거절 시 사유와 근거를 알려야 함</li>
        </ul>
      </Card>
      <Card title="요구 접수 (전화, 방문, 서면)">
        <form method="post" action="/admin/privacy/requests" class="form-grid compact">
          <Field label="요구인 성명">
            <input name="requester" maxlength={40} required />
          </Field>
          <Field label="훈련생 번호 (해당 시)">
            <input name="trainee_id" inputMode="numeric" pattern="[0-9]*" />
          </Field>
          <Field label="유형">
            <Select name="kind" options={[...REQUEST_KINDS]} />
          </Field>
          <Field label="접수일">
            <input type="date" name="received_at" value={today()} required />
          </Field>
          <Field label="요구 내용" wide>
            <input name="detail" maxlength={500} required />
          </Field>
          <div class="form-actions wide">
            <button class="btn sm">접수</button>
          </div>
        </form>
      </Card>
    </Shell>,
  );
});

admin.post('/privacy/requests', need('audit.read', 'privacy'), async (c) => {
  const f = await c.req.parseBody();
  const requester = str(f.requester, 40).trim();
  const kind = str(f.kind, 10);
  const detail = str(f.detail, 500).trim();
  const received = str(f.received_at, 10);
  const traineeId = Number(str(f.trainee_id, 12)) || null;
  if (!requester || !(REQUEST_KINDS as readonly string[]).includes(kind) || !detail || !isDate(received)) return go(c, '/admin/privacy/requests', 'e:invalid');
  if (traineeId && !(await getTrainee(c, traineeId))) return go(c, '/admin/privacy/requests', 'e:notfound');
  await c.env.DB.prepare("INSERT INTO privacy_requests (tenant_id, trainee_id, requester, kind, detail, received_at, due_at, status, via) VALUES (?, ?, ?, ?, ?, ?, ?, '접수', 'staff')")
    .bind(tid(c), traineeId, requester, kind, detail, received, requestDue(received))
    .run();
  await audit(c, 'privacy.request', requester, kind);
  return go(c, '/admin/privacy/requests', 'created');
});

admin.post('/privacy/requests/:id', need('audit.read', 'privacy'), async (c) => {
  const f = await c.req.parseBody();
  const status = str(f.status, 10);
  const result = str(f.result, 500).trim();
  if (!['처리중', '완료', '거절'].includes(status) || (status !== '처리중' && !result)) return go(c, '/admin/privacy/requests', 'e:note');
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare(
    `UPDATE privacy_requests SET status = ?, result = ?, handled_by_name = ?, handled_at = CASE WHEN ? IN ('완료', '거절') THEN datetime('now') ELSE handled_at END WHERE id = ? AND tenant_id = ?`,
  )
    .bind(status, result || null, c.get('user')!.name, status, id, tid(c))
    .run();
  await audit(c, 'privacy.request.update', `id:${id}`, `${status} ${result}`);
  return go(c, '/admin/privacy/requests', 'saved');
});

/** Everything held about one trainee, as JSON (answer to an access request) */
admin.get('/privacy/export/:id', need('audit.read', 'privacy'), async (c) => {
  const t = await getTrainee(c, c.req.param('id'));
  if (!t) return c.notFound();
  const db = c.env.DB;
  const pick = async (sql: string, ...args: (string | number)[]) => (await db.prepare(sql).bind(...args).all()).results;
  const out: Record<string, unknown> = {
    안내: '개인정보 보호법 제35조에 따른 열람 자료. 처리 목적과 보유 기간은 고지 문서(개인정보 수집 및 이용 동의) 참조',
    기관: c.get('tenant').brand.orgName,
    작성일: today(),
    훈련생: t,
    과정: await db.prepare('SELECT name, cohort, start_date, end_date FROM courses WHERE id = ?').bind(t.course_id).first(),
    계정: t.user_id ? await db.prepare('SELECT login_id, role, created_at FROM users WHERE id = ?').bind(t.user_id).first() : null,
  };
  const tables: [string, string][] = [
    ['출결', 'attendance'], ['공가', 'leave_requests'], ['상담', 'counseling'], ['평가', 'scores'], ['취업', 'employment'],
    ['고지 확인', 'ack_records'], ['영상 강의', 'lecture_progress'],
  ];
  for (const [label, tb] of tables) if (hasTable(tb)) out[label] = await pick(`SELECT * FROM ${tb} WHERE trainee_id = ?`, t.id);
  if (hasTable('evidence_files'))
    out['증빙 파일'] = await pick('SELECT id, owner_type, title, related_date, filename, mime, size, status, review_note, health, created_at FROM evidence_files WHERE trainee_id = ?', t.id);
  if (hasTable('cases')) out['중도탈락 및 제적'] = await pick('SELECT kind, ground, ground_text, cause_date, state, outcome, created_at, closed_at FROM cases WHERE trainee_id = ?', t.id);
  out['개인정보 열람 기록'] = await pick("SELECT created_at, user_name, action FROM audit_logs WHERE tenant_id = ? AND action = 'trainee.view' AND detail = ?", tid(c), `id:${t.id}`);
  await audit(c, 'privacy.export', t.name, `id:${t.id}`);
  c.header('Content-Type', 'application/json; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`개인정보_${t.name}_${today()}.json`)}`);
  c.header('Cache-Control', 'no-store');
  return c.body(JSON.stringify(out, null, 2));
});

/* ---------- Trainee portal ---------- */

portal.get('/privacy', async (c) => {
  if (!mod(c, 'privacy')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const [{ results }, s] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM privacy_requests WHERE trainee_id = ? ORDER BY id DESC').bind(t.id).all<Req>(),
    settings(c),
  ]);
  return c.html(
    <Public c={c} title="개인정보 열람 및 정정 요구" wide>
      <p>
        <a href="/me">포털로 돌아가기</a>
      </p>
      <div class="grid2">
        <Card title="요구 신청">
          <form method="post" action="/me/privacy" class="stack">
            <Field label="유형">
              <Select name="kind" options={[...REQUEST_KINDS]} />
            </Field>
            <Field label="내용" hint="예: 출결 기록 전체 열람, 연락처 정정">
              <textarea name="detail" rows={3} maxlength={500} required></textarea>
            </Field>
            <button class="btn">신청</button>
          </form>
          <p class="hint">
            접수일부터 10일 이내 처리 결과를 알림. 보존 기간 중인 훈련 기록은 법령에 따라 삭제가 제한될 수 있음.
            {s.officer ? ` 개인정보 보호책임자: ${s.officer}` : ''}
          </p>
        </Card>
        <Card title="신청 내역">
          {results.length === 0 ? (
            <Empty>신청 내역 없음</Empty>
          ) : (
            <table class="dense">
              <tbody>
                {results.map((q) => (
                  <tr>
                    <td class="nowrap small">{dateLabel(q.received_at)}</td>
                    <td>
                      {q.kind}
                      {q.result ? <div class="small muted">{q.result}</div> : null}
                    </td>
                    <td>
                      <Badge s={q.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </Public>,
  );
});

portal.post('/privacy', async (c) => {
  if (!mod(c, 'privacy')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const f = await c.req.parseBody();
  const kind = str(f.kind, 10);
  const detail = str(f.detail, 500).trim();
  if (!(REQUEST_KINDS as readonly string[]).includes(kind) || !detail) return go(c, '/me/privacy', 'e:invalid');
  const t0 = today();
  await c.env.DB.prepare("INSERT INTO privacy_requests (tenant_id, trainee_id, requester, kind, detail, received_at, due_at, status, via) VALUES (?, ?, ?, ?, ?, ?, ?, '접수', 'portal')")
    .bind(tid(c), t.id, t.name, kind, detail, t0, requestDue(t0))
    .run();
  await audit(c, 'privacy.request', t.name, kind);
  return go(c, '/me/privacy', 'created');
});

/** Open requests for the dashboard */
export async function openRequests(c: Ctx): Promise<{ n: number; late: number } | null> {
  if (!mod(c, 'privacy') || !can(c, 'audit.read')) return null;
  const r = await c.env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN due_at < ? THEN 1 ELSE 0 END) AS late FROM privacy_requests WHERE tenant_id = ? AND status IN ('접수', '처리중')")
    .bind(today(), tid(c))
    .first<{ n: number; late: number | null }>();
  return { n: r?.n ?? 0, late: r?.late ?? 0 };
}

export default defineModule({
  key: 'privacy',
  label: '개인정보 보존 및 파기',
  desc: '보존 기간별 파기 대상, 보호책임자 승인 파기와 파기 대장, 파기 보류, 정보주체 요구 처리',
  requires: ['trainees'],
  tableNames: ['privacy_settings', 'legal_holds', 'purge_log', 'privacy_requests'],
  tables: [
    `CREATE TABLE IF NOT EXISTS privacy_settings (
    tenant_id INTEGER PRIMARY KEY,
    retention TEXT NOT NULL,
    officer TEXT
  )`,
    `CREATE TABLE IF NOT EXISTS legal_holds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    scope TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_by_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    released_at TEXT
  )`,
    `CREATE TABLE IF NOT EXISTS purge_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL,
    approved_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE TABLE IF NOT EXISTS privacy_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    trainee_id INTEGER,
    requester TEXT NOT NULL,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL,
    received_at TEXT NOT NULL,
    due_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '접수',
    result TEXT,
    handled_by_name TEXT,
    handled_at TEXT,
    via TEXT NOT NULL DEFAULT 'staff',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE INDEX IF NOT EXISTS idx_privacy_requests ON privacy_requests (tenant_id, status, due_at)`,
  ],
  menu: [
    { section: '설정', href: '/admin/privacy', label: '개인정보 보존 및 파기', perm: 'audit.read', order: 80, exact: true },
    { section: '설정', href: '/admin/privacy/requests', label: '정보주체 요구', perm: 'audit.read', order: 81 },
  ],
  admin,
  portal,
});
