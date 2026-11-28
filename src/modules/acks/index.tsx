/**
 * Written notices and acknowledgements (운영규정 제35조④, 제57조)
 *
 * Documents are versioned: editing one publishes a new version and every trainee confirms it again.
 * A confirmation stores the version, the text hash, the time and the IP (portal), or the staff member
 * and an optional scan of the signed paper (paper).
 */
import { Hono } from 'hono';
import type { FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { clientIp } from '../../lib/auth';
import { audit, can, getTrainee, go, isDemo, listCourses, mod, need, resolveCourse, terms, tid, today, traineesOf } from '../../lib/ctx';
import { csvResponse } from '../../lib/http';
import { me } from '../../lib/portal';
import { dateLabel, isDate, str, toCsv } from '../../lib/util';
import type { AppEnv, Ctx } from '../../types';
import { Badge, Card, CourseSelect, Empty, Field, Logo, Public, Select, Shell } from '../../views/ui';
import { defineModule } from '../types';
import { ACCEPT, MAX_UPLOAD, readFile } from '../evidence';
import { saveFile } from '../evidence/store';
import { DOC_KINDS, docHash, templates } from './templates';

const admin = new Hono<AppEnv>();
const portal = new Hono<AppEnv>();

export type Doc = {
  id: number;
  family: number;
  course_id: number | null;
  kind: string;
  title: string;
  body: string;
  version: number;
  hash: string;
  consent: number;
  created_at: string;
  retired_at: string | null;
};
type Ack = { id: number; doc_id: number; family: number; version: number; trainee_id: number; method: string; agreed: number; created_at: string; recorded_by_name: string | null };

/** Current documents that apply to a course (institution-wide ones plus the course's own) */
export async function currentDocs(c: Ctx, courseId: number | null): Promise<Doc[]> {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM ack_docs WHERE tenant_id = ? AND retired_at IS NULL AND (course_id IS NULL OR course_id = ?) ORDER BY family',
  )
    .bind(tid(c), courseId ?? 0)
    .all<Doc>();
  return results;
}

async function acksOf(c: Ctx, traineeIds: number[]): Promise<Ack[]> {
  if (!traineeIds.length) return [];
  const out: Ack[] = [];
  for (let i = 0; i < traineeIds.length; i += 90) {
    const part = traineeIds.slice(i, i + 90);
    const { results } = await c.env.DB.prepare(
      `SELECT a.*, d.family, d.version FROM ack_records a JOIN ack_docs d ON d.id = a.doc_id WHERE a.tenant_id = ? AND a.trainee_id IN (${part.map(() => '?').join(',')})`,
    )
      .bind(tid(c), ...part)
      .all<Ack>();
    out.push(...results);
  }
  return out;
}

/** Number of current documents a trainee has not confirmed (portal banner) */
export async function pendingCount(c: Ctx, traineeId: number, courseId: number): Promise<number> {
  if (!mod(c, 'acks')) return 0;
  const docs = await currentDocs(c, courseId);
  if (!docs.length) return 0;
  const signed = new Set((await acksOf(c, [traineeId])).map((a) => a.doc_id));
  return docs.filter((d) => !signed.has(d.id)).length;
}

/* ---------- Admin: status by course ---------- */

admin.get('/acks', need('trainee.read', 'acks'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  const T = terms(c);
  const docs = await currentDocs(c, course?.id ?? null);
  const trainees = course ? await traineesOf(c, course.id) : [];
  const acks = await acksOf(c, trainees.map((t) => t.id));
  const byKey = new Map(acks.map((a) => [`${a.trainee_id}:${a.doc_id}`, a]));
  const older = new Map<string, Ack>();
  for (const a of acks) older.set(`${a.trainee_id}:f${a.family}`, a);
  const write = can(c, 'trainee.write');
  const done = (docId: number) => trainees.filter((t) => byKey.has(`${t.id}:${docId}`)).length;
  return c.html(
    <Shell
      c={c}
      title="서면 고지 및 동의"
      sub="제적 기준, 개인정보 동의, 만족도 조사 안내, 안전 및 보험, 훈련생 관리 기준 | 운영규정 제35조④, 제57조"
      actions={
        <>
          {course ? (
            <a class="btn ghost" href={`/admin/acks/print?course=${course.id}`} target="_blank" rel="noopener">
              서명용 인쇄
            </a>
          ) : null}
          {course && can(c, 'export') ? (
            <a class="btn ghost" href={`/admin/acks.csv?course=${course.id}`}>
              CSV
            </a>
          ) : null}
          {write ? (
            <a class="btn" href="/admin/acks/docs">
              문서 관리
            </a>
          ) : null}
        </>
      }
    >
      <CourseSelect courses={courses} course={course} action="/admin/acks" />
      {!docs.length ? (
        <Card>
          <Empty>
            등록된 고지 문서 없음.{' '}
            {write ? (
              <form method="post" action="/admin/acks/docs/defaults" class="inline">
                <button class="btn sm">기본 문서 5종 만들기</button>
              </form>
            ) : null}
          </Empty>
        </Card>
      ) : (
        <Card>
          <div class="table-wrap">
            <table class="ack-grid">
              <thead>
                <tr>
                  <th>{T.trainee}</th>
                  {docs.map((d) => (
                    <th title={d.title}>
                      {DOC_KINDS[d.kind] ?? d.title}
                      <div class="muted small">
                        {d.version}판 | {done(d.id)}/{trainees.length}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trainees.map((t) => (
                  <tr class={t.status === '중도탈락' ? 'muted' : ''}>
                    <td class="nowrap">
                      <a href={`/admin/trainees/${t.id}`}>{t.name}</a>
                      {t.status !== '수강중' ? <span class="muted small"> {t.status}</span> : null}
                    </td>
                    {docs.map((d) => {
                      const a = byKey.get(`${t.id}:${d.id}`);
                      const prev = !a ? older.get(`${t.id}:f${d.family}`) : undefined;
                      return (
                        <td class="nowrap small">
                          {a ? (
                            <span class={`ack ${d.consent && !a.agreed ? 'no' : 'ok'}`} title={`${a.method === 'paper' ? '서면' : '포털'} ${a.created_at}`}>
                              {d.consent ? (a.agreed ? '동의' : '미동의') : '확인'} {dateLabel(a.created_at).slice(6)}
                              <span class="muted"> {a.method === 'paper' ? '서면' : '포털'}</span>
                            </span>
                          ) : prev ? (
                            <span class="ack old">{prev.version}판만 확인</span>
                          ) : (
                            <span class="ack none">미확인</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul class="dash hint">
            <li>{T.trainee}는 포털에서 문서를 읽고 확인 또는 동의함. 확인 시각, IP, 문서 해시가 기록됨</li>
            <li>서면으로 받은 경우 아래에서 직접 기록하고 서명본 스캔을 첨부할 수 있음</li>
            <li>문서를 고치면 새 판이 만들어지고 모든 {T.trainee}가 다시 확인해야 함. 이전 판 확인 기록은 그대로 보관됨</li>
          </ul>
        </Card>
      )}
      {docs.length && write && course ? (
        <Card title="서면 확인 기록">
          <form method="post" action="/admin/acks/paper" enctype="multipart/form-data" class="form-grid compact">
            <input type="hidden" name="course" value={String(course.id)} />
            <Field label={T.trainee}>
              <Select name="trainee_id" options={trainees.map((t) => [t.id, t.name] as [number, string])} />
            </Field>
            <Field label="문서">
              <Select name="doc_id" options={docs.map((d) => [d.id, `${d.title} (${d.version}판)`] as [number, string])} />
            </Field>
            <Field label="서명일">
              <input type="date" name="date" value={today()} required />
            </Field>
            <Field label="동의 여부" hint="동의서가 아닌 문서는 확인으로 기록됨">
              <Select name="agreed" options={[['1', '확인 또는 동의'], ['0', '미동의']]} />
            </Field>
            <Field label="서명본 스캔 (선택)" hint="PDF, JPG, PNG, HEIC, 최대 3MB">
              <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} disabled={isDemo(c)} />
            </Field>
            <div class="form-actions wide">
              <button class="btn sm">기록</button>
              {isDemo(c) ? <span class="hint">데모 환경에서는 스캔 첨부 불가</span> : null}
            </div>
          </form>
        </Card>
      ) : null}
    </Shell>,
  );
});

admin.get('/acks.csv', need('export', 'acks'), async (c) => {
  const { course } = await resolveCourse(c);
  if (!course) return c.notFound();
  const docs = await currentDocs(c, course.id);
  const trainees = await traineesOf(c, course.id);
  const acks = await acksOf(c, trainees.map((t) => t.id));
  const byKey = new Map(acks.map((a) => [`${a.trainee_id}:${a.doc_id}`, a]));
  const header = ['성명', '학적', ...docs.map((d) => `${d.title} ${d.version}판`)];
  const rows: (string | number)[][] = [];
  for (const t of trainees)
    rows.push([
      t.name,
      t.status,
      ...docs.map((d) => {
        const a = byKey.get(`${t.id}:${d.id}`);
        return a ? `${d.consent ? (a.agreed ? '동의' : '미동의') : '확인'} ${a.created_at} ${a.method === 'paper' ? '서면' : '포털'}` : '미확인';
      }),
    ]);
  await audit(c, 'acks.export', `${course.name} ${course.cohort}`);
  return csvResponse(c, `고지확인_${course.name}_${course.cohort}.csv`, toCsv(header, rows));
});

/* ---------- Documents ---------- */

admin.get('/acks/docs', need('trainee.write', 'acks'), async (c) => {
  const courses = await listCourses(c);
  const { results } = await c.env.DB.prepare('SELECT * FROM ack_docs WHERE tenant_id = ? ORDER BY family, version DESC').bind(tid(c)).all<Doc>();
  const current = results.filter((d) => !d.retired_at);
  const history = new Map<number, Doc[]>();
  for (const d of results.filter((x) => x.retired_at)) history.set(d.family, [...(history.get(d.family) ?? []), d]);
  const editId = Number(c.req.query('edit')) || 0;
  const edit = current.find((d) => d.id === editId);
  const courseName = (id: number | null) => (id ? courses.find((x) => x.id === id)?.name ?? '' : '전체 과정');
  return c.html(
    <Shell c={c} title="고지 문서 관리" sub="문서를 고치면 새 판으로 게시되고 이전 판과 확인 기록은 보관됨">
      <p>
        <a href="/admin/acks">확인 현황으로</a>
      </p>
      <div class="grid-side">
        <div>
          {current.length === 0 ? (
            <Card>
              <Empty>
                문서 없음.{' '}
                <form method="post" action="/admin/acks/docs/defaults" class="inline">
                  <button class="btn sm">기본 문서 5종 만들기</button>
                </form>
              </Empty>
            </Card>
          ) : (
            current.map((d) => (
              <Card
                title={
                  <>
                    {d.title} <span class="tag n">{d.version}판</span> {d.consent ? <span class="tag b">동의서</span> : null}
                  </>
                }
                right={<a href={`/admin/acks/docs?edit=${d.id}#form`}>수정</a>}
              >
                <div class="muted small">
                  {courseName(d.course_id)} | 게시 {dateLabel(d.created_at)} | 해시 {d.hash.slice(0, 12)}
                </div>
                <details class="doc-body">
                  <summary>본문 보기</summary>
                  <div class="pre small">{d.body}</div>
                </details>
                {history.get(d.family)?.length ? (
                  <div class="muted small">
                    이전 판: {history.get(d.family)!.map((h) => `${h.version}판 (${dateLabel(h.created_at)})`).join(', ')}
                  </div>
                ) : null}
                <form method="post" action={`/admin/acks/docs/${d.id}/retire`} class="inline" data-confirm="게시를 중단함. 확인 기록은 보관됨">
                  <button class="btn ghost sm">게시 중단</button>
                </form>
              </Card>
            ))
          )}
        </div>
        <Card title={edit ? `${edit.title} 수정 (${edit.version + 1}판으로 게시)` : '새 문서'}>
          <form method="post" action="/admin/acks/docs" class="stack" id="form">
            {edit ? <input type="hidden" name="replace" value={String(edit.id)} /> : null}
            <Field label="종류">
              <Select name="kind" options={Object.entries(DOC_KINDS).map(([k, l]) => [k, l] as [string, string])} value={edit?.kind ?? 'other'} />
            </Field>
            <Field label="적용 과정">
              <Select name="course_id" options={[['', '전체 과정'], ...courses.map((x) => [x.id, `${x.name} ${x.cohort}`] as [number, string])]} value={edit?.course_id ?? ''} />
            </Field>
            <Field label="제목">
              <input name="title" maxlength={80} required value={edit?.title ?? ''} />
            </Field>
            <Field label="본문" hint="대괄호 부분은 기관 내용으로 바꿔 넣기">
              <textarea name="body" rows={16} maxlength={8000} required>
                {edit?.body ?? ''}
              </textarea>
            </Field>
            <label class="check">
              <input type="checkbox" name="consent" value="1" checked={!!edit?.consent} /> 동의 여부를 받는 문서 (개인정보 동의 등)
            </label>
            <button class="btn">{edit ? '새 판으로 게시' : '게시'}</button>
          </form>
        </Card>
      </div>
    </Shell>,
  );
});

admin.post('/acks/docs/defaults', need('trainee.write', 'acks'), async (c) => {
  const exists = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM ack_docs WHERE tenant_id = ? AND retired_at IS NULL').bind(tid(c)).first<{ n: number }>();
  if (exists?.n) return go(c, '/admin/acks/docs', 'e:dup');
  await insertDefaults(c.env.DB, tid(c), c.get('tenant').policy);
  await audit(c, 'acks.defaults', '기본 문서');
  return go(c, '/admin/acks/docs', 'created');
});

/** Creates the five starting documents for a tenant (also used by the demo seed) */
export async function insertDefaults(db: D1Database, tenantId: number, policy: { dropTotalRate: number; dropPeriodRate: number; lateToAbsent: number }, createdAt?: string) {
  // One batch: insert the five, then point each new row's family at itself
  const stmts: D1PreparedStatement[] = [];
  for (const t of templates(policy)) {
    const hash = await docHash(t.title, t.body);
    stmts.push(
      db
        .prepare(`INSERT INTO ack_docs (tenant_id, family, course_id, kind, title, body, version, hash, consent, created_at) VALUES (?, 0, NULL, ?, ?, ?, 1, ?, ?, COALESCE(?, datetime('now')))`)
        .bind(tenantId, t.kind, t.title, t.body, hash, t.consent ? 1 : 0, createdAt ?? null),
    );
  }
  stmts.push(db.prepare('UPDATE ack_docs SET family = id WHERE tenant_id = ? AND family = 0').bind(tenantId));
  await db.batch(stmts);
}

admin.post('/acks/docs', need('trainee.write', 'acks'), async (c) => {
  const f = await c.req.parseBody();
  const title = str(f.title, 80).trim();
  const body = str(f.body, 8000).replace(/\r\n/g, '\n').trim();
  const kind = str(f.kind, 20) in DOC_KINDS ? str(f.kind, 20) : 'other';
  const courseId = Number(str(f.course_id, 12)) || null;
  if (!title || !body) return go(c, '/admin/acks/docs', 'e:invalid');
  if (courseId && !(await listCourses(c)).some((x) => x.id === courseId)) return go(c, '/admin/acks/docs', 'e:invalid');
  const hash = await docHash(title, body);
  const replaceId = Number(str(f.replace, 12)) || 0;
  const db = c.env.DB;
  let family = 0;
  let version = 1;
  if (replaceId) {
    const old = await db.prepare('SELECT * FROM ack_docs WHERE id = ? AND tenant_id = ? AND retired_at IS NULL').bind(replaceId, tid(c)).first<Doc>();
    if (!old) return go(c, '/admin/acks/docs', 'e:notfound');
    if (old.hash === hash && old.course_id === courseId && old.consent === (f.consent === '1' ? 1 : 0)) return go(c, '/admin/acks/docs', 'e:nochange');
    family = old.family;
    version = old.version + 1;
    await db.prepare("UPDATE ack_docs SET retired_at = datetime('now') WHERE id = ?").bind(old.id).run();
  }
  const row = await db
    .prepare('INSERT INTO ack_docs (tenant_id, family, course_id, kind, title, body, version, hash, consent, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(tid(c), family, courseId, kind, title, body, version, hash, f.consent === '1' ? 1 : 0, c.get('user')!.id)
    .first<{ id: number }>();
  if (!family) await db.prepare('UPDATE ack_docs SET family = id WHERE id = ?').bind(row!.id).run();
  await audit(c, 'acks.publish', title, `${version}판 ${hash.slice(0, 12)}`);
  return go(c, '/admin/acks/docs', 'saved');
});

admin.post('/acks/docs/:id/retire', need('trainee.write', 'acks'), async (c) => {
  const d = await c.env.DB.prepare('SELECT id, title FROM ack_docs WHERE id = ? AND tenant_id = ? AND retired_at IS NULL').bind(Number(c.req.param('id')), tid(c)).first<{ id: number; title: string }>();
  if (!d) return go(c, '/admin/acks/docs', 'e:notfound');
  await c.env.DB.prepare("UPDATE ack_docs SET retired_at = datetime('now') WHERE id = ?").bind(d.id).run();
  await audit(c, 'acks.retire', d.title);
  return go(c, '/admin/acks/docs', 'saved');
});

/* ---------- Paper confirmations ---------- */

admin.post('/acks/paper', need('trainee.write', 'acks'), async (c) => {
  const f = await c.req.parseBody();
  const back = `/admin/acks?course=${Number(str(f.course, 12)) || ''}`;
  const t = await getTrainee(c, str(f.trainee_id, 12));
  const date = str(f.date, 10);
  if (!t || !isDate(date)) return go(c, back, 'e:invalid');
  const doc = (await currentDocs(c, t.course_id)).find((d) => d.id === Number(str(f.doc_id, 12)));
  if (!doc) return go(c, back, 'e:invalid');
  const hasFile = f.file && typeof f.file === 'object' && (f.file as File).size > 0;
  if (hasFile && isDemo(c)) return go(c, back, 'e:demo');
  const file = hasFile ? await readFile(f.file) : null;
  if (file && 'error' in file) return go(c, back, `e:${file.error}`);
  const u = c.get('user')!;
  const agreed = doc.consent ? (f.agreed === '0' ? 0 : 1) : 1;
  const row = await c.env.DB.prepare(
    `INSERT INTO ack_records (tenant_id, doc_id, trainee_id, method, agreed, hash, ip, recorded_by, recorded_by_name, created_at)
     VALUES (?, ?, ?, 'paper', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(doc_id, trainee_id) DO UPDATE SET method = 'paper', agreed = excluded.agreed, recorded_by = excluded.recorded_by,
       recorded_by_name = excluded.recorded_by_name, created_at = excluded.created_at RETURNING id`,
  )
    .bind(tid(c), doc.id, t.id, agreed, doc.hash, clientIp(c), u.id, u.name, `${date} 00:00:00`)
    .first<{ id: number }>();
  if (file && !('error' in file) && row) {
    await saveFile(c.env, file, {
      tenantId: tid(c), traineeId: t.id, courseId: t.course_id, ownerType: 'ack', ownerId: row.id, title: `${doc.title} 서명본`, relatedDate: date,
      health: false, consentAt: null, uploadedBy: u.id, byTrainee: false, status: '승인',
    });
  }
  await audit(c, 'acks.paper', t.name, `${doc.title} ${doc.version}판 ${agreed ? '확인' : '미동의'}`);
  return go(c, back, 'saved');
});

/* ---------- Print pack for signatures ---------- */

admin.get('/acks/print', need('trainee.read', 'acks'), async (c) => {
  const { course } = await resolveCourse(c);
  if (!course) return c.notFound();
  const docs = await currentDocs(c, course.id);
  const one = c.req.query('trainee') ? await getTrainee(c, c.req.query('trainee')) : null;
  const trainees = one ? [one] : (await traineesOf(c, course.id)).filter((t) => t.status === '수강중');
  const b = c.get('tenant').brand;
  const color = /^#[0-9a-fA-F]{6}$/.test(b.primary) ? b.primary : '#1f4fbf';
  return c.html(
    <>
      {raw('<!doctype html>')}
      <html lang="ko">
        <head>
          <meta charset="utf-8" />
          <title>{`고지 문서 서명본 ${course.name} ${course.cohort}`}</title>
          <link rel="stylesheet" href="/assets/app.css?v=7" />
          <style dangerouslySetInnerHTML={{ __html: `:root{--brand:${color}}` }} />
          <script src="/assets/app.js?v=1" defer></script>
        </head>
        <body class="cert-body">
          <div class="no-print cert-tools">
            <button type="button" class="btn" data-print>
              인쇄
            </button>{' '}
            <span class="muted small">{trainees.length}명, 1인당 {docs.length}개 문서</span>
          </div>
          {trainees.map((t) =>
            docs.map((d) => (
              <div class="letter ack-page">
                <div class="muted small">
                  {b.orgName} | {course.name} {course.cohort} | {d.version}판 {d.hash.slice(0, 12)}
                </div>
                <h1 class="ack-title">{d.title}</h1>
                <div class="pre ack-text">{d.body}</div>
                <div class="ack-sign">
                  {d.consent ? (
                    <p>
                      위 내용을 읽고 이해하였으며 이에 <span class="box"></span> 동의함 <span class="box"></span> 동의하지 않음
                    </p>
                  ) : (
                    <p>위 내용을 안내받았음을 확인함.</p>
                  )}
                  <p class="ack-line">
                    <span>20 . . .</span>
                    <span>
                      성명 {t.name} <span class="sign-line">(서명)</span>
                    </span>
                  </p>
                  <div class="cert-sign">
                    <Logo c={c} />
                    <strong>{b.certIssuer || `${b.orgName}장`} 귀하</strong>
                  </div>
                </div>
              </div>
            )),
          )}
        </body>
      </html>
    </>,
  );
});

/** Status on the trainee page */
export async function TraineeAcks({ c, traineeId, courseId }: { c: Ctx; traineeId: number; courseId: number }) {
  if (!mod(c, 'acks')) return null;
  const docs = await currentDocs(c, courseId);
  if (!docs.length) return null;
  const acks = new Map((await acksOf(c, [traineeId])).map((a) => [a.doc_id, a]));
  return (
    <Card title="서면 고지 및 동의" right={<a href={`/admin/acks/print?course=${courseId}&trainee=${traineeId}`} target="_blank" rel="noopener">서명용 인쇄</a>}>
      <table class="dense">
        <tbody>
          {docs.map((d) => {
            const a = acks.get(d.id);
            return (
              <tr>
                <td>
                  {d.title} <span class="muted small">{d.version}판</span>
                </td>
                <td class="nowrap small">
                  {a ? (
                    <>
                      <Badge s={d.consent ? (a.agreed ? '동의' : '미동의') : '확인'} tone={d.consent && !a.agreed ? 'r' : 'g'} /> {dateLabel(a.created_at)} {a.method === 'paper' ? '서면' : '포털'}
                    </>
                  ) : (
                    <Badge s="미확인" tone="y" />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/* ---------- Trainee portal ---------- */

const DocView: FC<{ d: Doc; signed?: { agreed: number; created_at: string; method: string } }> = ({ d, signed }) => (
  <Card
    title={
      <>
        {d.title} <span class="muted small">{d.version}판</span>
      </>
    }
    class={signed ? 'ack-done' : 'ack-todo'}
  >
    {signed ? (
      <details class="doc-body">
        <summary>
          {d.consent ? (signed.agreed ? '동의함' : '동의하지 않음') : '확인함'} ({dateLabel(signed.created_at)}, {signed.method === 'paper' ? '서면' : '포털'}) 본문 다시 보기
        </summary>
        <div class="pre small">{d.body}</div>
      </details>
    ) : (
      <>
        <div class="pre ack-text-portal">{d.body}</div>
        <form method="post" action={`/me/acks/${d.id}`} class="ack-actions">
          <input type="hidden" name="hash" value={d.hash} />
          {d.consent ? (
            <>
              <button class="btn" name="agreed" value="1">
                동의함
              </button>
              <button class="btn ghost" name="agreed" value="0">
                동의하지 않음
              </button>
            </>
          ) : (
            <button class="btn" name="agreed" value="1">
              위 내용을 확인함
            </button>
          )}
        </form>
      </>
    )}
  </Card>
);

portal.get('/acks', async (c) => {
  if (!mod(c, 'acks')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const docs = await currentDocs(c, t.course_id);
  const acks = new Map((await acksOf(c, [t.id])).map((a) => [a.doc_id, a]));
  const todo = docs.filter((d) => !acks.has(d.id));
  const done = docs.filter((d) => acks.has(d.id));
  return c.html(
    <Public c={c} title="고지 문서 확인" wide>
      <p>
        <a href="/me">포털로 돌아가기</a>
      </p>
      {todo.length ? <p class="flash ok">확인이 필요한 문서 {todo.length}건. 끝까지 읽은 뒤 확인 바람</p> : <p class="muted">모든 문서를 확인하였음</p>}
      {todo.map((d) => (
        <DocView d={d} />
      ))}
      {done.map((d) => (
        <DocView d={d} signed={acks.get(d.id)} />
      ))}
    </Public>,
  );
});

portal.post('/acks/:id', async (c) => {
  if (!mod(c, 'acks')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const f = await c.req.parseBody();
  const d = (await currentDocs(c, t.course_id)).find((x) => x.id === Number(c.req.param('id')));
  // The hash proves the trainee saw this exact text; a document edited meanwhile is refused
  if (!d || str(f.hash, 64) !== d.hash) return go(c, '/me/acks', 'e:changed');
  const agreed = d.consent ? (f.agreed === '0' ? 0 : 1) : 1;
  await c.env.DB.prepare(
    `INSERT INTO ack_records (tenant_id, doc_id, trainee_id, method, agreed, hash, ip, user_agent, recorded_by) VALUES (?, ?, ?, 'portal', ?, ?, ?, ?, ?)
     ON CONFLICT(doc_id, trainee_id) DO NOTHING`,
  )
    .bind(tid(c), d.id, t.id, agreed, d.hash, clientIp(c), (c.req.header('user-agent') ?? '').slice(0, 200), c.get('user')!.id)
    .run();
  await audit(c, 'acks.confirm', t.name, `${d.title} ${d.version}판 ${agreed ? (d.consent ? '동의' : '확인') : '미동의'}`);
  return go(c, '/me/acks', 'saved');
});

export default defineModule({
  key: 'acks',
  label: '서면 고지 및 동의',
  desc: '제적 기준, 개인정보 동의, 만족도 조사 안내 등 판 관리와 훈련생 확인 기록',
  requires: ['trainees'],
  tableNames: ['ack_docs', 'ack_records'],
  tables: [
    `CREATE TABLE IF NOT EXISTS ack_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    family INTEGER NOT NULL DEFAULT 0,
    course_id INTEGER,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    consent INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    retired_at TEXT
  )`,
    `CREATE INDEX IF NOT EXISTS idx_ack_docs_tenant ON ack_docs (tenant_id, retired_at)`,
    `CREATE TABLE IF NOT EXISTS ack_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    doc_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    method TEXT NOT NULL,
    agreed INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    recorded_by INTEGER,
    recorded_by_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (doc_id, trainee_id)
  )`,
    `CREATE INDEX IF NOT EXISTS idx_ack_records_trainee ON ack_records (trainee_id)`,
  ],
  menu: [{ section: '과정 운영', href: '/admin/acks', label: '서면 고지 및 동의', perm: 'trainee.read', order: 40 }],
  admin,
  portal,
});
