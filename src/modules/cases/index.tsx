/**
 * Dropout and dismissal cases (운영규정 제35조, 제38조)
 *
 * A case walks through fixed steps in order. Nothing changes a trainee's status on its own:
 * the 학적 변경 step does it when staff record it, and an upheld appeal restores the earlier status.
 */
import { Hono } from 'hono';
import type { FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { attendanceOf, audit, can, daysFor, getCourse, getTrainee, go, isDemo, listCourses, mod, need, scheduleOf, statusMap, terms, tid, today, traineesOf } from '../../lib/ctx';
import { unitPeriods } from '../../lib/rules';
import { dateLabel, isDate, str } from '../../lib/util';
import type { AppEnv, Course, Ctx, Trainee } from '../../types';
import { Badge, Card, Empty, Field, Logo, Shell } from '../../views/ui';
import { rosterDue } from '../deadlines/rules';
import { defineModule } from '../types';
import { ACCEPT, MAX_UPLOAD } from '../evidence';
import { discordStatusChanged } from '../discord';
import {
  GROUNDS, KINDS, appealDeadline, closesCase, discretionaryAllowed, finalOutcome, leaveType, mandatoryCause, mandatoryDismissalDate, nextStep,
  type CaseKind, type StepDef,
} from './rules';

const admin = new Hono<AppEnv>();

type CaseRow = {
  id: number;
  tenant_id: number;
  course_id: number;
  trainee_id: number;
  kind: CaseKind;
  ground: string;
  ground_text: string;
  cause_date: string;
  state: string;
  outcome: string | null;
  prev_status: string | null;
  prev_dropped_at: string | null;
  prev_reason: string | null;
  created_at: string;
  closed_at: string | null;
  name?: string;
  course_name?: string;
  cohort?: string;
};
type StepRow = { id: number; case_id: number; step: string; date: string; due: string | null; result: string | null; note: string | null; user_name: string | null; created_at: string };

async function loadCase(c: Ctx, id: number | string | undefined) {
  if (!id) return null;
  const k = await c.env.DB.prepare(
    `SELECT k.*, t.name, c.name AS course_name, c.cohort FROM cases k JOIN trainees t ON t.id = k.trainee_id JOIN courses c ON c.id = k.course_id
      WHERE k.id = ? AND k.tenant_id = ?`,
  )
    .bind(Number(id), tid(c))
    .first<CaseRow>();
  if (!k) return null;
  const { results: steps } = await c.env.DB.prepare('SELECT * FROM case_steps WHERE case_id = ? ORDER BY id').bind(k.id).all<StepRow>();
  return { k, steps };
}

/** Key dates shown on lists and the case page */
function keyDates(k: CaseRow, steps: StepRow[], course: Pick<Course, 'start_date' | 'end_date'>) {
  const s = new Map(steps.map((x) => [x.step, x]));
  const out: { label: string; date: string; tone?: string }[] = [];
  if (k.kind === 'mandatory') out.push({ label: '제적일', date: mandatoryDismissalDate(k.cause_date) });
  if (k.kind === 'discretionary') {
    if (s.get('warning')?.due) out.push({ label: '개선 기한', date: s.get('warning')!.due! });
    const dd = s.get('status')?.date ?? s.get('notify')?.date;
    if (dd) out.push({ label: '이의심사 신청 기한', date: appealDeadline(dd) });
  }
  if (k.kind === 'withdrawal') out.push({ label: '훈련생 등록기간 종료', date: rosterDue(course.start_date, course.end_date).due });
  return out;
}

const dday = (date: string) => {
  const t = today();
  const n = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(t + 'T00:00:00Z')) / 86400000);
  return n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `${-n}일 경과`;
};

/* ---------- Mandatory causes found in attendance ---------- */

type Found = { t: Trainee; course: Course; ground: string; date: string; text: string };

async function findCauses(c: Ctx): Promise<Found[]> {
  const policy = c.get('tenant').policy;
  const running = (await listCourses(c)).filter((x) => x.status === '운영');
  const { results: open } = await c.env.DB.prepare("SELECT trainee_id FROM cases WHERE tenant_id = ? AND kind = 'mandatory' AND state != '취소'").bind(tid(c)).all<{ trainee_id: number }>();
  const handled = new Set(open.map((x) => x.trainee_id));
  const t0 = today();
  const out: Found[] = [];
  for (const course of running) {
    const [days, trainees, att] = await Promise.all([scheduleOf(c, course), traineesOf(c, course.id), attendanceOf(c, course.id)]);
    const periods = unitPeriods(course.start_date, course.end_date);
    for (const t of trainees) {
      if (t.status !== '수강중' || handled.has(t.id)) continue;
      const cause = mandatoryCause(daysFor(days, t), statusMap(att.get(t.id)), periods, t0, policy);
      if (cause) out.push({ t, course, ground: cause.ground, date: cause.date, text: cause.text });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/* ---------- List ---------- */

admin.get('/cases', need('trainee.write', 'cases'), async (c) => {
  const state = ['진행', '종결', '전체'].includes(c.req.query('state') ?? '') ? c.req.query('state')! : '진행';
  const T = terms(c);
  const [found, { results }] = await Promise.all([
    findCauses(c),
    c.env.DB.prepare(
      `SELECT k.*, t.name, c.name AS course_name, c.cohort, c.start_date, c.end_date FROM cases k
         JOIN trainees t ON t.id = k.trainee_id JOIN courses c ON c.id = k.course_id
        WHERE k.tenant_id = ? AND (? = '' OR k.state = ? OR (? = '종결' AND k.state = '취소')) ORDER BY k.created_at DESC LIMIT 200`,
    )
      .bind(tid(c), state === '전체' ? '' : state, state, state)
      .all<CaseRow & { start_date: string; end_date: string }>(),
  ]);
  const ids = results.map((k) => k.id);
  const steps = ids.length
    ? (await c.env.DB.prepare(`SELECT * FROM case_steps WHERE case_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<StepRow>()).results
    : [];
  const byCase = new Map<number, StepRow[]>();
  for (const s of steps) byCase.set(s.case_id, [...(byCase.get(s.case_id) ?? []), s]);
  const t0 = today();
  return c.html(
    <Shell
      c={c}
      title="중도탈락 및 제적"
      sub="제적 사유 확인부터 통보, 학적 변경, HRD-Net 입력까지 단계별 처리 기록 (운영규정 제35조, 제38조)"
      actions={
        <a class="btn" href="/admin/cases/new">
          사건 등록
        </a>
      }
    >
      <Card title="출결 기준 제적 사유 발생" right={<span class="muted small">운영 중 과정, 오늘 기준</span>}>
        {found.length === 0 ? (
          <Empty>제적 기준에 해당하는 {T.trainee} 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{T.trainee}</th>
                  <th>사유</th>
                  <th>사유 발생일</th>
                  <th>제적일</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {found.map((f) => {
                  const dd = mandatoryDismissalDate(f.date);
                  return (
                    <tr>
                      <td class="nowrap">
                        <a href={`/admin/trainees/${f.t.id}`}>{f.t.name}</a>
                        <div class="muted small">
                          {f.course.name} {f.course.cohort}
                        </div>
                      </td>
                      <td class="small">{f.text}</td>
                      <td class="nowrap">{dateLabel(f.date)}</td>
                      <td class="nowrap">
                        {dateLabel(dd)} <span class={`tag ${dd < t0 ? 'r' : 'y'}`}>{dday(dd)}</span>
                      </td>
                      <td>
                        <form method="post" action="/admin/cases" class="inline">
                          <input type="hidden" name="trainee_id" value={String(f.t.id)} />
                          <input type="hidden" name="ground" value={f.ground} />
                          <input type="hidden" name="cause_date" value={f.date} />
                          <input type="hidden" name="note" value={f.text} />
                          <button class="btn sm">처리 시작</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">
          정책 설정의 제적 기준(총 결석 {c.get('tenant').policy.dropTotalRate}% 초과, 14일 이상 단위기간 결석 {c.get('tenant').policy.dropPeriodRate}% 이상) 적용. 의무 제적은 사유 발생일 다음 날 처리 (제35조①). 출결 정정으로 사유가 해소되면 목록에서 사라짐
        </p>
      </Card>

      <div class="tabs">
        {['진행', '종결', '전체'].map((s) => (
          <a href={`/admin/cases?state=${encodeURIComponent(s)}`} class={s === state ? 'on' : ''}>
            {s}
          </a>
        ))}
      </div>
      <Card>
        {results.length === 0 ? (
          <Empty>{state === '진행' ? '진행 중인 사건 없음' : '자료 없음'}</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>등록일</th>
                  <th>{T.trainee}</th>
                  <th>구분</th>
                  <th>사유</th>
                  <th>다음 단계</th>
                  <th>기한</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {results.map((k) => {
                  const st = byCase.get(k.id) ?? [];
                  const next = k.state === '진행' ? nextStep(k.kind, st) : null;
                  const dates = k.state === '진행' ? keyDates(k, st, k).filter((d) => d.label !== '훈련생 등록기간 종료') : [];
                  return (
                    <tr>
                      <td class="nowrap small">{dateLabel(k.created_at)}</td>
                      <td class="nowrap">
                        <a href={`/admin/cases/${k.id}`}>{k.name}</a>
                        <div class="muted small">
                          {k.course_name} {k.cohort}
                        </div>
                      </td>
                      <td class="nowrap small">{KINDS[k.kind].label}</td>
                      <td class="small">{GROUNDS[k.ground]?.label ?? k.ground}</td>
                      <td class="nowrap">{next ? <a href={`/admin/cases/${k.id}`}>{next.label}</a> : '-'}</td>
                      <td class="nowrap small">
                        {dates.map((d) => (
                          <div>
                            {d.label} {dateLabel(d.date)}
                          </div>
                        ))}
                      </td>
                      <td class="nowrap">
                        <Badge s={k.state === '진행' ? '진행' : k.outcome ?? k.state} />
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

/* ---------- New case ---------- */

admin.get('/cases/new', need('trainee.write', 'cases'), async (c) => {
  const T = terms(c);
  const pre = await getTrainee(c, c.req.query('trainee'));
  const running = (await listCourses(c)).filter((x) => x.status === '운영');
  const options: [number, string][] = [];
  for (const course of running) for (const t of await traineesOf(c, course.id)) if (t.status === '수강중') options.push([t.id, `${t.name} (${course.name} ${course.cohort})`]);
  return c.html(
    <Shell c={c} title="사건 등록" sub="재량 제적, 중도 포기, 출결 외 사유의 의무 제적">
      <Card>
        <form method="post" action="/admin/cases" class="form-grid">
          <Field label={T.trainee}>
            <select name="trainee_id" required>
              {pre && !options.some(([id]) => id === pre.id) ? <option value={pre.id}>{pre.name}</option> : null}
              {options.map(([id, l]) => (
                <option value={id} selected={id === pre?.id}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="사유">
            <select name="ground" required>
              {(Object.keys(KINDS) as CaseKind[]).map((kind) => (
                <optgroup label={`${KINDS[kind].label} (${KINDS[kind].basis})`}>
                  {Object.entries(GROUNDS)
                    .filter(([g, v]) => v.kind === kind && g !== 'absence_total' && g !== 'absence_period')
                    .map(([g, v]) => (
                      <option value={g}>{v.label}</option>
                    ))}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label="사유 발생일 (중도 포기는 의사 확인일)">
            <input type="date" name="cause_date" value={today()} required />
          </Field>
          <Field label="구체적 사유" wide hint="경고서와 통보서에 그대로 들어감. 일시, 장소, 행위를 구체적으로 기록">
            <textarea name="note" rows={3} maxlength={1000} required></textarea>
          </Field>
          <div class="form-actions wide">
            <button class="btn">등록</button>
            <a class="btn ghost" href="/admin/cases">
              취소
            </a>
          </div>
        </form>
        <ul class="dash hint">
          <li>재량 제적은 훈련일수의 80% 미만을 수강한 {T.trainee}에게만 가능하며, 서면 경고 후 개선되지 않은 경우에 한함 (제35조②)</li>
          <li>출결 기준 의무 제적은 사건 목록의 제적 사유 발생 표에서 처리</li>
          <li>훈련생 등록기간 안의 중도 포기는 수강철회, 이후는 미수료(중도포기)로 구분됨 (제38조①)</li>
        </ul>
      </Card>
    </Shell>,
  );
});

admin.post('/cases', need('trainee.write', 'cases'), async (c) => {
  const f = await c.req.parseBody();
  const t = await getTrainee(c, str(f.trainee_id, 12));
  const ground = str(f.ground, 20);
  const date = str(f.cause_date, 10);
  const note = str(f.note, 1000).trim();
  const g = GROUNDS[ground];
  if (!t || !g || !isDate(date) || !note) return go(c, '/admin/cases/new', 'e:invalid');
  if (t.status !== '수강중') return go(c, `/admin/trainees/${t.id}`, 'e:notactive');
  const dup = await c.env.DB.prepare("SELECT id FROM cases WHERE trainee_id = ? AND state = '진행'").bind(t.id).first<{ id: number }>();
  if (dup) return go(c, `/admin/cases/${dup.id}`, 'e:dup');
  const course = (await getCourse(c, t.course_id))!;
  if (g.kind === 'discretionary') {
    const days = daysFor(await scheduleOf(c, course), t);
    if (!discretionaryAllowed(days, today()).allowed) return go(c, '/admin/cases/new', 'e:late80');
  }
  const u = c.get('user')!;
  const row = await c.env.DB.prepare(
    "INSERT INTO cases (tenant_id, course_id, trainee_id, kind, ground, ground_text, cause_date, state, opened_by) VALUES (?, ?, ?, ?, ?, ?, ?, '진행', ?) RETURNING id",
  )
    .bind(tid(c), t.course_id, t.id, g.kind, ground, note, date, u.id)
    .first<{ id: number }>();
  // The opening form is the first step (사유 확인 or 사유 기록)
  const first = KINDS[g.kind].steps[0];
  await c.env.DB.prepare('INSERT INTO case_steps (case_id, step, date, note, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?)').bind(row!.id, first.key, date, note, u.id, u.name).run();
  await audit(c, 'case.open', t.name, `${KINDS[g.kind].label} ${g.label}`);
  return go(c, `/admin/cases/${row!.id}`, 'created');
});

/* ---------- Case page ---------- */

admin.get('/cases/:id', need('trainee.write', 'cases'), async (c) => {
  const got = await loadCase(c, c.req.param('id'));
  if (!got) return c.notFound();
  const { k, steps } = got;
  const T = terms(c);
  const course = (await getCourse(c, k.course_id))!;
  const def = KINDS[k.kind];
  const done = new Map(steps.map((s) => [s.step, s]));
  const next = k.state === '진행' ? nextStep(k.kind, steps) : null;
  const dates = keyDates(k, steps, course);
  const confirmDate = done.get('confirm')?.date ?? k.cause_date;
  const regEnd = rosterDue(course.start_date, course.end_date).due;
  const lt = leaveType(confirmDate, regEnd);
  const statusDone = done.has('status');
  const days = k.kind === 'discretionary' ? daysFor(await scheduleOf(c, course), { dropped_at: null }) : [];
  const eighty = k.kind === 'discretionary' ? discretionaryAllowed(days, today()) : null;
  const ev = mod(c, 'evidence') && can(c, 'pii.read')
    ? (await c.env.DB.prepare("SELECT id, title, filename, status FROM evidence_files WHERE tenant_id = ? AND owner_type = 'case' AND owner_id = ? AND status != '대체' ORDER BY id DESC").bind(tid(c), k.id).all<{ id: number; title: string; filename: string; status: string }>()).results
    : null;
  return c.html(
    <Shell
      c={c}
      title={`${k.name} ${def.label}`}
      sub={`${k.course_name} ${k.cohort} | ${def.basis} | 등록 ${dateLabel(k.created_at)}`}
      actions={
        <a class="btn ghost" href="/admin/cases">
          목록
        </a>
      }
    >
      <div class="grid-side">
        <div>
          <Card title="처리 단계">
            <ol class="case-steps">
              {def.steps.map((s, i) => {
                const d = done.get(s.key);
                const isNext = next?.key === s.key;
                return (
                  <li class={d ? 'done' : isNext ? 'now' : 'todo'}>
                    <span class="cs-no" aria-hidden="true">
                      {d ? '✓' : i + 1}
                    </span>
                    <div class="cs-body">
                      <div class="cs-head">
                        <strong>{s.label}</strong>
                        {d ? (
                          <span class="muted small">
                            {s.dateLabel} {dateLabel(d.date)}
                            {d.due ? ` | ${s.due} ${dateLabel(d.due)}` : ''}
                            {d.result ? ` | ${d.result}` : ''} | {d.user_name}
                          </span>
                        ) : null}
                      </div>
                      {d?.note ? <div class="pre small">{d.note}</div> : null}
                      {d && s.key === 'warning' ? (
                        <a class="small" href={`/admin/cases/${k.id}/letter/warning`} target="_blank" rel="noopener">
                          서면 경고서 인쇄
                        </a>
                      ) : null}
                      {d && s.key === 'notify' ? (
                        <a class="small" href={`/admin/cases/${k.id}/letter/dismissal`} target="_blank" rel="noopener">
                          제적 통보서 인쇄
                        </a>
                      ) : null}
                      {isNext ? <StepForm c={c} k={k} s={s} steps={steps} lt={lt} /> : !d ? <p class="muted small">{s.hint}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            {k.state === '진행' && !statusDone ? (
              <form method="post" action={`/admin/cases/${k.id}/cancel`} class="cancel-case" data-confirm="사건을 취소함. 처리 기록은 남음">
                <input name="reason" maxlength={200} required placeholder="취소 사유 (예: 출결 정정으로 사유 해소)" aria-label="취소 사유" />
                <button class="btn ghost sm">사건 취소</button>
              </form>
            ) : null}
          </Card>
        </div>
        <div>
          <Card title="사건 정보">
            <dl class="kv">
              <dt>상태</dt>
              <dd>
                <Badge s={k.state === '진행' ? '진행' : k.outcome ?? k.state} />
              </dd>
              <dt>{T.trainee}</dt>
              <dd>
                <a href={`/admin/trainees/${k.trainee_id}`}>{k.name}</a>
              </dd>
              <dt>사유</dt>
              <dd>{GROUNDS[k.ground]?.label ?? k.ground}</dd>
              <dt>사유 발생일</dt>
              <dd>{dateLabel(k.cause_date)}</dd>
              {dates.map((d) => (
                <>
                  <dt>{d.label}</dt>
                  <dd>
                    {dateLabel(d.date)} {k.state === '진행' && d.label !== '훈련생 등록기간 종료' ? <span class="tag n">{dday(d.date)}</span> : null}
                  </dd>
                </>
              ))}
              {k.kind === 'withdrawal' ? (
                <>
                  <dt>처리 구분</dt>
                  <dd>
                    <Badge s={lt} tone={lt === '수강철회' ? 'b' : 'y'} />
                  </dd>
                </>
              ) : null}
              {k.prev_status ? (
                <>
                  <dt>변경 전 학적</dt>
                  <dd>{k.prev_status}</dd>
                </>
              ) : null}
            </dl>
            {eighty && k.state === '진행' && !statusDone ? (
              <p class={`small ${eighty.allowed ? 'muted' : 'warn-text'}`}>
                수강 {eighty.taken}일 / 훈련일수 {eighty.total}일 ({Math.round((eighty.taken / Math.max(1, eighty.total)) * 100)}%).{' '}
                {eighty.allowed ? '80% 미만이므로 재량 제적 가능' : '80% 이상 수강하여 재량 제적 불가 (제35조②). 사건 취소 검토'}
              </p>
            ) : null}
          </Card>
          {ev ? (
            <Card title="증빙" right={<a href="/admin/evidence?type=case">검토함</a>}>
              {ev.length ? (
                <ul class="dash">
                  {ev.map((e) => (
                    <li>
                      <a href={`/admin/evidence/${e.id}/file`} target="_blank" rel="noopener">
                        {e.title}
                      </a>{' '}
                      <Badge s={e.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>등록된 증빙 없음</Empty>
              )}
              <form method="post" action="/admin/evidence" enctype="multipart/form-data" class="stack">
                <input type="hidden" name="trainee_id" value={String(k.trainee_id)} />
                <input type="hidden" name="owner_type" value="case" />
                <input type="hidden" name="owner_id" value={String(k.id)} />
                <input type="hidden" name="back" value={`/admin/cases/${k.id}`} />
                <input name="title" maxlength={60} required placeholder="서류명 (예: 경고서 수령 확인)" aria-label="서류명" />
                <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} required disabled={isDemo(c)} aria-label="파일" />
                <button class="btn sm" disabled={isDemo(c)}>
                  증빙 등록
                </button>
                {isDemo(c) ? <span class="hint">데모 환경에서는 파일 등록 불가</span> : null}
              </form>
            </Card>
          ) : null}
        </div>
      </div>
    </Shell>,
  );
});

const StepForm: FC<{ c: Ctx; k: CaseRow; s: StepDef; steps: StepRow[]; lt: string }> = ({ c, k, s, steps, lt }) => {
  const t0 = today();
  const notifyDate = steps.find((x) => x.step === 'notify')?.date;
  const defDate =
    s.key === 'status' && k.kind === 'mandatory' ? mandatoryDismissalDate(k.cause_date) : s.key === 'status' && notifyDate ? notifyDate : t0;
  const warn =
    s.key === 'review' && steps.find((x) => x.step === 'warning')?.due && steps.find((x) => x.step === 'warning')!.due! > t0
      ? '개선 기한이 지나지 않았음. 기한 이후 판단 권장'
      : s.key === 'appeal' && steps.find((x) => x.step === 'status') && appealDeadline(steps.find((x) => x.step === 'status')!.date) >= t0
        ? `이의심사 신청 기한(${dateLabel(appealDeadline(steps.find((x) => x.step === 'status')!.date))})이 지나지 않았음`
        : null;
  return (
    <form method="post" action={`/admin/cases/${k.id}/step`} class="cs-form" data-confirm={s.applies ? `학적을 중도탈락으로 변경함${k.kind === 'withdrawal' ? ` (${lt})` : ''}` : undefined}>
      <input type="hidden" name="step" value={s.key} />
      <p class="small">{s.hint}</p>
      {warn ? <p class="small warn-text">{warn}</p> : null}
      <div class="form-grid compact">
        <Field label={s.dateLabel}>
          <input type="date" name="date" value={defDate} required />
        </Field>
        {s.due ? (
          <Field label={s.due}>
            <input type="date" name="due" required min={t0} />
          </Field>
        ) : null}
        {s.result ? (
          <Field label={s.result.label}>
            <select name="result" required>
              {s.result.options.map((o) => (
                <option>{o}</option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={s.key === 'notify' || s.key === 'warning' ? '통보 방법 및 내용' : '비고'} wide>
          <input name="note" maxlength={500} placeholder={s.key === 'notify' || s.key === 'warning' ? '예: 서면 교부, 수령 서명 받음' : ''} />
        </Field>
      </div>
      <button class="btn sm">{s.applies ? '학적 변경 반영' : `${s.label} 기록`}</button>
    </form>
  );
};

admin.post('/cases/:id/step', need('trainee.write', 'cases'), async (c) => {
  const got = await loadCase(c, c.req.param('id'));
  if (!got) return c.notFound();
  const { k, steps } = got;
  const back = `/admin/cases/${k.id}`;
  if (k.state !== '진행') return go(c, back, 'e:closed_case');
  const f = await c.req.parseBody();
  const s = nextStep(k.kind, steps);
  if (!s || str(f.step, 20) !== s.key) return go(c, back, 'e:order');
  const date = str(f.date, 10);
  const due = str(f.due, 10);
  const result = str(f.result, 30);
  const note = str(f.note, 500).trim();
  if (!isDate(date) || (s.due && !isDate(due)) || (s.result && !s.result.options.includes(result))) return go(c, back, 'e:invalid');
  const u = c.get('user')!;
  const db = c.env.DB;
  const t = (await getTrainee(c, k.trainee_id))!;
  const course = (await getCourse(c, k.course_id))!;
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT INTO case_steps (case_id, step, date, due, result, note, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(k.id, s.key, date, due || null, result || null, note || null, u.id, u.name),
  ];
  if (s.applies) {
    if (t.status !== '수강중') return go(c, back, 'e:notactive');
    const lt = leaveType(steps.find((x) => x.step === 'confirm')?.date ?? k.cause_date, rosterDue(course.start_date, course.end_date).due);
    const reason = k.kind === 'withdrawal' ? `${lt}: ${k.ground_text}` : `제적(${KINDS[k.kind].basis.replace('운영규정 ', '')}): ${GROUNDS[k.ground]?.label ?? ''}`;
    stmts.push(
      db.prepare('UPDATE cases SET prev_status = ?, prev_dropped_at = ?, prev_reason = ? WHERE id = ?').bind(t.status, t.dropped_at, t.drop_reason, k.id),
      db.prepare("UPDATE trainees SET status = '중도탈락', dropped_at = ?, drop_reason = ? WHERE id = ? AND tenant_id = ?").bind(date, reason.slice(0, 100), t.id, tid(c)),
    );
  }
  const early = closesCase(s.key, result);
  const finished = !early && !nextStep(k.kind, [...steps, { step: s.key, result }] as StepRow[]);
  if (early === '원상회복') {
    // Upheld appeal: restore what the trainee had before the status step
    stmts.push(
      db.prepare('UPDATE trainees SET status = ?, dropped_at = ?, drop_reason = ? WHERE id = ? AND tenant_id = ?').bind(k.prev_status ?? '수강중', k.prev_dropped_at, k.prev_reason, t.id, tid(c)),
    );
  }
  if (early || finished) {
    const outcome = early ?? finalOutcome(k.kind, leaveType(steps.find((x) => x.step === 'confirm')?.date ?? k.cause_date, rosterDue(course.start_date, course.end_date).due));
    stmts.push(db.prepare("UPDATE cases SET state = '종결', outcome = ?, closed_at = datetime('now') WHERE id = ?").bind(outcome, k.id));
  }
  await db.batch(stmts);
  await audit(c, `case.${s.key}`, t.name, `${KINDS[k.kind].label} ${s.label}${result ? ` ${result}` : ''}`);
  if (s.applies) await audit(c, 'trainee.status', t.name, `${t.status} -> 중도탈락 (사건 ${k.id})`);
  if (s.applies || early === '원상회복') discordStatusChanged(c, t.id);
  if (early === '원상회복') await audit(c, 'trainee.status', t.name, `중도탈락 -> ${k.prev_status ?? '수강중'} (이의심사 인용, 사건 ${k.id})`);
  return go(c, back, 'saved');
});

admin.post('/cases/:id/cancel', need('trainee.write', 'cases'), async (c) => {
  const got = await loadCase(c, c.req.param('id'));
  if (!got) return c.notFound();
  const { k, steps } = got;
  const f = await c.req.parseBody();
  const reason = str(f.reason, 200).trim();
  if (k.state !== '진행' || steps.some((s) => s.step === 'status') || !reason) return go(c, `/admin/cases/${k.id}`, 'e:invalid');
  await c.env.DB.prepare("UPDATE cases SET state = '취소', outcome = '취소', closed_at = datetime('now'), ground_text = ground_text || ? WHERE id = ?")
    .bind(`\n[취소 사유] ${reason}`, k.id)
    .run();
  await audit(c, 'case.cancel', k.name ?? '', reason);
  return go(c, '/admin/cases', 'saved');
});

/* ---------- Letters (written notice under 제35조② and the dismissal notice) ---------- */

admin.get('/cases/:id/letter/:type{warning|dismissal}', need('trainee.write', 'cases'), async (c) => {
  const got = await loadCase(c, c.req.param('id'));
  if (!got) return c.notFound();
  const { k, steps } = got;
  const type = c.req.param('type');
  const s = new Map(steps.map((x) => [x.step, x]));
  const warning = s.get('warning');
  const notify = s.get('notify');
  if ((type === 'warning' && !warning) || (type === 'dismissal' && !notify)) return go(c, `/admin/cases/${k.id}`, 'e:notfound');
  const t = (await getTrainee(c, k.trainee_id))!;
  const course = (await getCourse(c, k.course_id))!;
  const b = c.get('tenant').brand;
  const T = terms(c);
  const dismissDate = k.kind === 'mandatory' ? mandatoryDismissalDate(k.cause_date) : notify?.date ?? '';
  await audit(c, `case.letter.${type}`, t.name, `사건 ${k.id}`);
  const color = /^#[0-9a-fA-F]{6}$/.test(b.primary) ? b.primary : '#1f4fbf';
  return c.html(
    <>
      {raw('<!doctype html>')}
      <html lang="ko">
        <head>
          <meta charset="utf-8" />
          <title>{`${type === 'warning' ? '서면 경고서' : '제적 통보서'} ${t.name}`}</title>
          <link rel="stylesheet" href="/assets/app.css?v=8" />
          <style dangerouslySetInnerHTML={{ __html: `:root{--brand:${color}}` }} />
          <script src="/assets/app.js?v=1" defer></script>
        </head>
        <body class="cert-body">
          <div class="no-print cert-tools">
            <button type="button" class="btn" data-print>
              인쇄
            </button>
          </div>
          <div class="letter">
            <h1>{type === 'warning' ? '서면 경고 통지서' : '제적 통보서'}</h1>
            <table class="letter-table">
              <tbody>
                <tr>
                  <th>성명</th>
                  <td>{t.name}</td>
                  <th>생년월일</th>
                  <td>{dateLabel(t.birth)}</td>
                </tr>
                <tr>
                  <th>{T.course}명</th>
                  <td colSpan={3}>
                    {course.name} {course.cohort} ({dateLabel(course.start_date)} ~ {dateLabel(course.end_date)})
                  </td>
                </tr>
                <tr>
                  <th>{type === 'warning' ? '경고 사유' : '제적 사유'}</th>
                  <td colSpan={3} class="pre">
                    {GROUNDS[k.ground]?.label}
                    {'\n'}
                    {k.ground_text}
                  </td>
                </tr>
                {type === 'warning' ? (
                  <tr>
                    <th>개선 기한</th>
                    <td colSpan={3}>{warning?.due ? dateLabel(warning.due) : ''}</td>
                  </tr>
                ) : (
                  <tr>
                    <th>제적일</th>
                    <td colSpan={3}>{dateLabel(dismissDate)}</td>
                  </tr>
                )}
                <tr>
                  <th>근거</th>
                  <td colSpan={3}>국민내일배움카드 운영규정 {k.kind === 'mandatory' ? '제35조제1항' : '제35조제2항'}</td>
                </tr>
              </tbody>
            </table>
            {type === 'warning' ? (
              <p class="letter-text">
                위 사유로 서면 경고함. 개선 기한까지 개선되지 않을 경우 국민내일배움카드 운영규정 제35조제2항에 따라 제적될 수 있음.
              </p>
            ) : (
              <>
                <p class="letter-text">위 사유로 제적되었음을 통보함. 제적일 이후의 훈련은 출석으로 인정되지 않음.</p>
                {k.kind === 'discretionary' ? (
                  <p class="letter-note">
                    이의가 있는 경우 제적일부터 3일 이내({dateLabel(appealDeadline(dismissDate))}까지) 관할 지방고용노동관서에 이의심사를 신청할 수 있음 (운영규정
                    제35조제3항). 심사 결과 부당한 제적으로 판정되면 제적 시까지 지급된 훈련비가 계좌 잔액에 다시 반영될 수 있음.
                  </p>
                ) : null}
              </>
            )}
            <p class="cert-date">{dateLabel(type === 'warning' ? warning!.date : notify!.date)}</p>
            <div class="cert-sign">
              <Logo c={c} />
              <strong>{b.certIssuer || `${b.orgName}장`}</strong>
              <span class="seal">직인</span>
            </div>
            <div class="letter-receipt">
              수령 확인: 위 통지서를 수령하였음. <span>{dateLabel(type === 'warning' ? warning!.date : notify!.date)}</span>
              <span>
                성명 {t.name} <span class="sign-line">(서명)</span>
              </span>
            </div>
          </div>
        </body>
      </html>
    </>,
  );
});

/** Cases on the trainee page */
export async function TraineeCases({ c, traineeId }: { c: Ctx; traineeId: number }) {
  if (!mod(c, 'cases') || !can(c, 'trainee.write')) return null;
  const { results } = await c.env.DB.prepare('SELECT * FROM cases WHERE trainee_id = ? AND tenant_id = ? ORDER BY id DESC').bind(traineeId, tid(c)).all<CaseRow>();
  return (
    <Card title="중도탈락 및 제적 처리" right={<a href={`/admin/cases/new?trainee=${traineeId}`}>사건 등록</a>}>
      {results.length === 0 ? (
        <Empty>처리 기록 없음</Empty>
      ) : (
        <ul class="dash">
          {results.map((k) => (
            <li>
              <a href={`/admin/cases/${k.id}`}>
                {dateLabel(k.created_at)} {KINDS[k.kind].label} ({GROUNDS[k.ground]?.label ?? k.ground})
              </a>{' '}
              <Badge s={k.state === '진행' ? '진행' : k.outcome ?? k.state} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default defineModule({
  key: 'cases',
  label: '중도탈락 및 제적',
  desc: '제적 사유 확인, 서면 경고, 통보, 이의심사, 학적 변경, HRD-Net 입력 확인',
  requires: ['attendance'],
  tableNames: ['cases', 'case_steps'],
  tables: [
    `CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    ground TEXT NOT NULL,
    ground_text TEXT NOT NULL,
    cause_date TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT '진행',
    outcome TEXT,
    prev_status TEXT,
    prev_dropped_at TEXT,
    prev_reason TEXT,
    opened_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT
  )`,
    `CREATE INDEX IF NOT EXISTS idx_cases_tenant ON cases (tenant_id, state)`,
    `CREATE INDEX IF NOT EXISTS idx_cases_trainee ON cases (trainee_id)`,
    `CREATE TABLE IF NOT EXISTS case_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    step TEXT NOT NULL,
    date TEXT NOT NULL,
    due TEXT,
    result TEXT,
    note TEXT,
    user_id INTEGER,
    user_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (case_id, step)
  )`,
  ],
  menu: [{ section: '과정 운영', href: '/admin/cases', label: '중도탈락 및 제적', perm: 'trainee.write', order: 35 }],
  admin,
});
