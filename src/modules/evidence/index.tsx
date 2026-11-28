/**
 * Evidence files: upload by trainees and staff, review inbox, audited viewing
 *
 * Basis: 국민내일배움카드 운영규정 별표3 (공가 증빙), 제34조④ (출결 정정), 제40조③ (취업 증빙),
 * 제58조 (5-year retention). Medical certificates are health data (개인정보 보호법 제23조):
 * they need a separate consent and every view is logged.
 */
import { Hono } from 'hono';
import type { FC } from 'hono/jsx';
import { audit, can, getTrainee, go, isDemo, mod, need, terms, tid } from '../../lib/ctx';
import { me } from '../../lib/portal';
import { dateLabel, isDate, str } from '../../lib/util';
import type { AppEnv, Ctx } from '../../types';
import { Badge, Card, Empty, Field, Public, Select, Shell } from '../../views/ui';
import { defineModule } from '../types';
import { hasTable } from '../index';
import { safeBack } from '../../lib/http';
import { EVIDENCE_STATUS, MAX_FILE_BYTES, OWNER_TYPES, TABLES, getBytes, isOwnerType, purgeFiles, readFile, saveFile, type OwnerType } from './store';

export { OWNER_TYPES, purgeFiles } from './store';

const admin = new Hono<AppEnv>();
const portal = new Hono<AppEnv>();

export type EvidenceRow = {
  id: number;
  trainee_id: number;
  course_id: number;
  owner_type: string;
  owner_id: number | null;
  title: string;
  related_date: string | null;
  filename: string;
  mime: string;
  size: number;
  status: string;
  review_note: string | null;
  health: number;
  by_trainee: number;
  created_at: string;
  name?: string;
  course_name?: string;
  cohort?: string;
};

export const MAX_UPLOAD = String(MAX_FILE_BYTES);
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/jpeg,image/png,image/heic';
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** Evidence attached to one record (e.g. a leave request), newest first, without replaced versions */
export async function evidenceFor(c: Ctx, ownerType: OwnerType, ownerIds: number[]): Promise<Map<number, EvidenceRow[]>> {
  const map = new Map<number, EvidenceRow[]>();
  if (!ownerIds.length || !mod(c, 'evidence')) return map;
  const q = ownerIds.map(() => '?').join(',');
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM evidence_files WHERE tenant_id = ? AND owner_type = ? AND owner_id IN (${q}) AND status != '대체' AND storage != 'pending' ORDER BY id DESC`,
  )
    .bind(tid(c), ownerType, ...ownerIds)
    .all<EvidenceRow>();
  for (const r of results) {
    if (!map.has(r.owner_id!)) map.set(r.owner_id!, []);
    map.get(r.owner_id!)!.push(r);
  }
  return map;
}

/** Small link list for tables in other modules (leave requests, employment) */
export const EvidenceLinks: FC<{ rows?: EvidenceRow[]; base?: string }> = ({ rows, base = '/admin/evidence' }) =>
  rows?.length ? (
    <span class="ev-links">
      {rows.map((r) => (
        <span class="nowrap">
          <a href={`${base}/${r.id}/file`} target="_blank" rel="noopener">
            {r.title}
          </a>{' '}
          <Badge s={r.status} />
        </span>
      ))}
    </span>
  ) : (
    <span class="muted">없음</span>
  );

/* ---------- Admin: inbox ---------- */

const TABS = ['제출', '보완요청', '승인', '반려', '전체'] as const;

admin.get('/evidence', need('pii.read', 'evidence'), async (c) => {
  const status = (TABS as readonly string[]).includes(c.req.query('status') ?? '') ? c.req.query('status')! : '제출';
  const type = isOwnerType(c.req.query('type') ?? '') ? c.req.query('type')! : '';
  const T = terms(c);
  const db = c.env.DB;
  const [{ results }, { results: counts }] = await Promise.all([
    db
      .prepare(
        `SELECT e.*, t.name, c.name AS course_name, c.cohort FROM evidence_files e
           JOIN trainees t ON t.id = e.trainee_id JOIN courses c ON c.id = e.course_id
          WHERE e.tenant_id = ? AND e.storage != 'pending' AND e.status != '대체'
            AND (? = '' OR e.status = ?) AND (? = '' OR e.owner_type = ?)
          ORDER BY e.created_at DESC LIMIT 300`,
      )
      .bind(tid(c), status === '전체' ? '' : status, status, type, type)
      .all<EvidenceRow>(),
    db
      .prepare("SELECT status, COUNT(*) AS n FROM evidence_files WHERE tenant_id = ? AND storage != 'pending' GROUP BY status")
      .bind(tid(c))
      .all<{ status: string; n: number }>(),
  ]);
  const count = new Map(counts.map((x) => [x.status, x.n]));
  const qs = (s: string, t = type) => `?status=${encodeURIComponent(s)}${t ? `&type=${t}` : ''}`;
  return c.html(
    <Shell c={c} title="증빙 서류" sub={`공가, 출결 정정, 취업, 중도탈락 관련 증빙 검토 | 열람 기록은 감사 로그에 남음`}>
      <div class="tabs">
        {TABS.map((s) => (
          <a href={`/admin/evidence${qs(s)}`} class={s === status ? 'on' : ''}>
            {s}
            {s !== '전체' && count.get(s) ? <span class="tab-n">{count.get(s)}</span> : null}
          </a>
        ))}
      </div>
      <form method="get" action="/admin/evidence" class="filter">
        <input type="hidden" name="status" value={status} />
        <select name="type" data-autosubmit aria-label="구분">
          <option value="">전체 구분</option>
          {Object.entries(OWNER_TYPES).map(([k, l]) => (
            <option value={k} selected={k === type}>
              {l}
            </option>
          ))}
        </select>
        <noscript>
          <button class="btn sm">조회</button>
        </noscript>
      </form>
      <Card>
        {results.length === 0 ? (
          <Empty>{status === '제출' ? '검토 대기 서류 없음' : '자료 없음'}</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>제출일</th>
                  <th>{T.trainee}</th>
                  <th>구분</th>
                  <th>서류</th>
                  <th>관련일</th>
                  <th>상태</th>
                  <th>검토</th>
                </tr>
              </thead>
              <tbody>
                {results.map((e) => (
                  <tr>
                    <td class="nowrap small">{dateLabel(e.created_at)}</td>
                    <td class="nowrap">
                      <a href={`/admin/trainees/${e.trainee_id}`}>{e.name}</a>
                      <div class="muted small">
                        {e.course_name} {e.cohort}
                      </div>
                    </td>
                    <td class="small nowrap">{OWNER_TYPES[e.owner_type as OwnerType] ?? e.owner_type}</td>
                    <td>
                      <FileLink e={e} />
                    </td>
                    <td class="nowrap small">{e.related_date ? dateLabel(e.related_date) : ''}</td>
                    <td>
                      <Badge s={e.status} />
                      {e.review_note ? <div class="small muted">{e.review_note}</div> : null}
                    </td>
                    <td>
                      <Review e={e} back={`/admin/evidence${qs(status)}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ul class="dash hint">
          <li>제출 형식: PDF, JPG, PNG, HEIC (파일당 최대 {kb(MAX_FILE_BYTES)}). 파일 내용으로 형식을 확인하며 확장자만 바꾼 파일은 거부됨</li>
          <li>진단서 등 건강 정보는 별도 동의를 받은 경우에만 제출 가능하며, 열람할 때마다 감사 로그에 기록됨</li>
          <li>보존 기간: 제출일로부터 5년 (국민내일배움카드 운영규정 제58조). 원 기록을 삭제하면 증빙 파일도 함께 삭제됨</li>
        </ul>
      </Card>
    </Shell>,
  );
});

const FileLink: FC<{ e: EvidenceRow; base?: string }> = ({ e, base = '/admin/evidence' }) => (
  <span>
    <a href={`${base}/${e.id}/file`} target="_blank" rel="noopener">
      {e.title}
    </a>
    {e.health ? (
      <>
        {' '}
        <span class="tag r" title="건강 정보 포함">
          건강정보
        </span>
      </>
    ) : null}
    <div class="muted small">
      {e.filename} | {kb(e.size)}
    </div>
  </span>
);

const Review: FC<{ e: EvidenceRow; back: string }> = ({ e, back }) =>
  e.status === '대체' ? null : (
    <details class="ev-review">
      <summary class="btn ghost sm">{e.status === '제출' ? '검토' : '변경'}</summary>
      <form method="post" action={`/admin/evidence/${e.id}/review`} class="stack">
        <input type="hidden" name="back" value={back} />
        <textarea name="note" rows={2} maxlength={300} placeholder="반려 또는 보완 요청 사유 (승인 시 생략 가능)" aria-label="검토 의견"></textarea>
        <div class="row-actions">
          <button class="btn sm" name="act" value="approve">
            승인
          </button>
          <button class="btn ghost sm" name="act" value="more">
            보완 요청
          </button>
          <button class="btn ghost sm danger" name="act" value="reject">
            반려
          </button>
        </div>
      </form>
    </details>
  );

admin.post('/evidence/:id/review', need('pii.read', 'evidence'), async (c) => {
  const id = Number(c.req.param('id'));
  const f = await c.req.parseBody();
  const act = str(f.act, 10);
  const note = str(f.note, 300).trim();
  const back = typeof f.back === 'string' && f.back.startsWith('/admin/') && !f.back.startsWith('//') ? f.back : '/admin/evidence';
  const next = act === 'approve' ? '승인' : act === 'reject' ? '반려' : act === 'more' ? '보완요청' : '';
  if (!next || (next !== '승인' && !note)) return go(c, back, 'e:note');
  const e = await c.env.DB.prepare("SELECT id, title FROM evidence_files WHERE id = ? AND tenant_id = ? AND status != '대체'").bind(id, tid(c)).first<{ id: number; title: string }>();
  if (!e) return go(c, back, 'e:notfound');
  await c.env.DB.prepare("UPDATE evidence_files SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?")
    .bind(next, note || null, c.get('user')!.id, id)
    .run();
  await audit(c, `evidence.${act}`, `id:${id}`, `${e.title}${note ? ` | ${note}` : ''}`);
  return go(c, back, next === '승인' ? 'approved' : next === '반려' ? 'rejected' : 'more');
});

/* ---------- Viewing (always audited) ---------- */

async function sendFile(c: Ctx, e: { id: number; storage: string; storage_key: string; mime: string; filename: string }) {
  const bytes = await getBytes(c.env, e);
  if (!bytes) return c.text('파일을 찾을 수 없음', 404);
  const inline = e.mime !== 'image/heic' && c.req.query('download') !== '1';
  c.header('Content-Type', e.mime);
  c.header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(e.filename)}`);
  c.header('Cache-Control', 'private, no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  return c.body(bytes as unknown as ArrayBuffer);
}

type StoredRow = EvidenceRow & { storage: string; storage_key: string };

admin.get('/evidence/:id/file', need('pii.read', 'evidence'), async (c) => {
  const e = await c.env.DB.prepare('SELECT * FROM evidence_files WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).first<StoredRow>();
  if (!e) return c.notFound();
  await audit(c, e.health ? 'evidence.view.health' : 'evidence.view', `id:${e.id}`, `${e.title} (trainee:${e.trainee_id})`);
  return sendFile(c, e);
});

/* ---------- Staff upload and delete ---------- */

admin.post('/evidence', need('trainee.write', 'evidence'), async (c) => {
  const f = await c.req.parseBody();
  const t = await getTrainee(c, str(f.trainee_id, 12));
  const back = safeBack(f.back, t ? `/admin/trainees/${t.id}#evidence` : '/admin/evidence');
  if (!t) return go(c, back, 'e:notfound');
  if (isDemo(c)) return go(c, back, 'e:demo');
  const ownerType = str(f.owner_type, 20);
  const title = str(f.title, 60).trim();
  const date = str(f.related_date, 10);
  if (!isOwnerType(ownerType) || !title || (date && !isDate(date))) return go(c, back, 'e:invalid');
  const health = f.health === '1';
  if (health && f.consent !== '1') return go(c, back, 'e:consent');
  // A case file must belong to this trainee's case
  let ownerId: number | null = null;
  if (ownerType === 'case' && f.owner_id) {
    const k = hasTable('cases') ? await c.env.DB.prepare('SELECT id FROM cases WHERE id = ? AND trainee_id = ? AND tenant_id = ?').bind(Number(str(f.owner_id, 12)), t.id, tid(c)).first<{ id: number }>() : null;
    if (!k) return go(c, back, 'e:invalid');
    ownerId = k.id;
  }
  const v = await readFile(f.file);
  if ('error' in v) return go(c, back, `e:${v.error}`);
  const id = await saveFile(c.env, v, {
    tenantId: tid(c), traineeId: t.id, courseId: t.course_id, ownerType, ownerId, title, relatedDate: date || null,
    health, consentAt: health ? new Date().toISOString() : null, uploadedBy: c.get('user')!.id, byTrainee: false, status: '승인',
  });
  await audit(c, 'evidence.upload', `id:${id}`, `${t.name} ${title}`);
  return go(c, back, 'uploaded');
});

admin.post('/evidence/:id/delete', need('trainee.write', 'evidence'), async (c) => {
  const id = Number(c.req.param('id'));
  const e = await c.env.DB.prepare('SELECT id, trainee_id, title FROM evidence_files WHERE id = ? AND tenant_id = ?').bind(id, tid(c)).first<{ id: number; trainee_id: number; title: string }>();
  if (!e) return go(c, '/admin/evidence', 'e:notfound');
  await purgeFiles(c.env, 'id = ? AND tenant_id = ?', [id, tid(c)]);
  await audit(c, 'evidence.delete', `id:${id}`, e.title);
  return go(c, `/admin/trainees/${e.trainee_id}#evidence`, 'deleted');
});

/** Evidence section on the trainee detail page */
export async function TraineeEvidence({ c, traineeId }: { c: Ctx; traineeId: number }) {
  if (!mod(c, 'evidence') || !can(c, 'pii.read')) return null;
  const { results } = await c.env.DB.prepare("SELECT * FROM evidence_files WHERE trainee_id = ? AND tenant_id = ? AND storage != 'pending' ORDER BY id DESC")
    .bind(traineeId, tid(c))
    .all<EvidenceRow>();
  const demo = isDemo(c);
  return (
    <Card title="증빙 서류" right={<a href="/admin/evidence">검토함</a>}>
      <div id="evidence"></div>
      {results.length === 0 ? (
        <Empty>제출된 증빙 없음</Empty>
      ) : (
        <div class="table-wrap">
          <table class="dense">
            <tbody>
              {results.map((e) => (
                <tr class={e.status === '대체' ? 'muted' : ''}>
                  <td class="nowrap small">{dateLabel(e.created_at)}</td>
                  <td class="small">{OWNER_TYPES[e.owner_type as OwnerType] ?? e.owner_type}</td>
                  <td>
                    <FileLink e={e} />
                  </td>
                  <td class="nowrap small">{e.by_trainee ? '본인 제출' : '담당자 등록'}</td>
                  <td>
                    <Badge s={e.status} />
                  </td>
                  <td class="nowrap">
                    <Review e={e} back={`/admin/trainees/${traineeId}#evidence`} />
                    {can(c, 'trainee.write') ? (
                      <form method="post" action={`/admin/evidence/${e.id}/delete`} class="inline" data-confirm="파일을 삭제함. 되돌릴 수 없음">
                        <button class="btn ghost sm">삭제</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {can(c, 'trainee.write') ? (
        <form method="post" action="/admin/evidence" enctype="multipart/form-data" class="form-grid compact">
          <input type="hidden" name="trainee_id" value={String(traineeId)} />
          <Field label="구분">
            <Select name="owner_type" options={Object.entries(OWNER_TYPES).map(([k, l]) => [k, l] as [string, string])} value="attendance" />
          </Field>
          <Field label="서류명">
            <input name="title" maxlength={60} required placeholder="예: 재직증명서" />
          </Field>
          <Field label="관련일">
            <input type="date" name="related_date" />
          </Field>
          <Field label="파일" hint="PDF, JPG, PNG, HEIC, 최대 3MB">
            <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} required disabled={demo} />
          </Field>
          <div class="wide checks">
            <label class="check">
              <input type="checkbox" name="health" value="1" /> 진단서 등 건강 정보 포함
            </label>
            <label class="check">
              <input type="checkbox" name="consent" value="1" /> 건강 정보 처리 별도 동의서 확보
            </label>
          </div>
          <div class="form-actions wide">
            <button class="btn sm" disabled={demo}>
              증빙 등록
            </button>
            {demo ? <span class="hint">데모 환경에서는 파일 등록 불가. 예시 서류로 검토 기능 확인 가능</span> : null}
          </div>
        </form>
      ) : null}
    </Card>
  );
}

/* ---------- Trainee portal ---------- */

portal.get('/evidence', async (c) => {
  if (!mod(c, 'evidence')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const db = c.env.DB;
  const [{ results }, leaves] = await Promise.all([
    db.prepare("SELECT * FROM evidence_files WHERE trainee_id = ? AND storage != 'pending' ORDER BY id DESC").bind(t.id).all<EvidenceRow>(),
    mod(c, 'leaves')
      ? db.prepare("SELECT id, date, kind FROM leave_requests WHERE trainee_id = ? AND status != '반려' ORDER BY date DESC LIMIT 20").bind(t.id).all<{ id: number; date: string; kind: string }>()
      : Promise.resolve({ results: [] as { id: number; date: string; kind: string }[] }),
  ]);
  const demo = isDemo(c);
  const pending = results.filter((e) => e.status === '보완요청');
  const types: [string, string][] = [
    ...(mod(c, 'leaves') ? [['leave', OWNER_TYPES.leave] as [string, string]] : []),
    ['attendance', OWNER_TYPES.attendance],
    ['employment', OWNER_TYPES.employment],
    ['other', OWNER_TYPES.other],
  ];
  return c.html(
    <Public c={c} title="제출 서류" wide>
      <p>
        <a href="/me">포털로 돌아가기</a>
      </p>
      {pending.length ? (
        <Card title="보완 요청">
          <ul class="ev-todo">
            {pending.map((e) => (
              <li>
                <div>
                  <strong>{e.title}</strong> <Badge s={e.status} />
                  <div class="small">{e.review_note}</div>
                </div>
                <form method="post" action="/me/evidence" enctype="multipart/form-data" class="inline-upload">
                  <input type="hidden" name="replaces" value={String(e.id)} />
                  <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} required disabled={demo} aria-label={`${e.title} 다시 제출`} />
                  <button class="btn sm" disabled={demo}>
                    다시 제출
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <div class="grid2">
        <Card title="서류 제출">
          <form method="post" action="/me/evidence" enctype="multipart/form-data" class="stack">
            <Field label="구분">
              <Select name="owner_type" options={types} />
            </Field>
            {leaves.results.length ? (
              <Field label="관련 공가 신청" hint="공가 증빙인 경우 선택">
                <Select name="leave_id" options={[['', '선택 안 함'], ...leaves.results.map((l) => [l.id, `${dateLabel(l.date)} ${l.kind}`] as [number, string])]} />
              </Field>
            ) : null}
            <Field label="서류명">
              <input name="title" maxlength={60} required placeholder="예: 예비군 소집 통지서" />
            </Field>
            <Field label="파일" hint="PDF, JPG, PNG, HEIC (사진 촬영본 가능), 최대 3MB">
              <input type="file" name="file" accept={ACCEPT} data-max={MAX_UPLOAD} required disabled={demo} />
            </Field>
            <HealthConsent />
            <button class="btn" disabled={demo}>
              제출
            </button>
            {demo ? <p class="hint">데모 환경에서는 파일 제출 불가</p> : null}
          </form>
        </Card>
        <Card title="제출 내역">
          {results.length === 0 ? (
            <Empty>제출한 서류 없음</Empty>
          ) : (
            <table class="dense">
              <tbody>
                {results.map((e) => (
                  <tr class={e.status === '대체' ? 'muted' : ''}>
                    <td class="nowrap small">{dateLabel(e.created_at)}</td>
                    <td>
                      <a href={`/me/evidence/${e.id}/file`} target="_blank" rel="noopener">
                        {e.title}
                      </a>
                      {e.review_note && e.status !== '승인' ? <div class="small muted">{e.review_note}</div> : null}
                    </td>
                    <td>
                      <Badge s={e.status} />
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

/** Separate consent for health data (개인정보 보호법 제23조), shown wherever a trainee can attach a file */
export const HealthConsent: FC = () => (
  <details class="consent">
    <summary>진단서 등 건강 정보가 포함된 경우</summary>
    <label class="check">
      <input type="checkbox" name="health" value="1" /> 건강 정보가 포함된 서류임
    </label>
    <label class="check">
      <input type="checkbox" name="consent" value="1" /> 출석 인정 심사 목적의 건강 정보 처리에 동의함 (보존 5년, 미동의 시 서면 원본 제출)
    </label>
  </details>
);

portal.post('/evidence', async (c) => {
  if (!mod(c, 'evidence')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  if (isDemo(c)) return go(c, '/me/evidence', 'e:demo');
  const f = await c.req.parseBody();
  const db = c.env.DB;
  let ownerType: OwnerType;
  let ownerId: number | null = null;
  let title: string;
  let relatedDate: string | null = null;
  let health = f.health === '1';
  const replaces = Number(str(f.replaces, 12)) || null;
  if (replaces) {
    // Resubmission after a request for more: same record, same title
    const old = await db.prepare("SELECT * FROM evidence_files WHERE id = ? AND trainee_id = ? AND status = '보완요청'").bind(replaces, t.id).first<EvidenceRow>();
    if (!old) return go(c, '/me/evidence', 'e:notfound');
    ownerType = old.owner_type as OwnerType;
    ownerId = old.owner_id;
    title = old.title;
    relatedDate = old.related_date;
    health = health || !!old.health;
    if (health && !old.health && f.consent !== '1') return go(c, '/me/evidence', 'e:consent');
  } else {
    const ot = str(f.owner_type, 20);
    if (!isOwnerType(ot) || ot === 'case' || ot === 'schedule') return go(c, '/me/evidence', 'e:invalid');
    ownerType = ot;
    title = str(f.title, 60).trim();
    if (!title) return go(c, '/me/evidence', 'e:invalid');
    const leaveId = Number(str(f.leave_id, 12)) || 0;
    if (ot === 'leave' && leaveId) {
      const l = await db.prepare('SELECT id, date FROM leave_requests WHERE id = ? AND trainee_id = ?').bind(leaveId, t.id).first<{ id: number; date: string }>();
      if (!l) return go(c, '/me/evidence', 'e:invalid');
      ownerId = l.id;
      relatedDate = l.date;
    }
    if (health && f.consent !== '1') return go(c, '/me/evidence', 'e:consent');
  }
  const v = await readFile(f.file);
  if ('error' in v) return go(c, '/me/evidence', `e:${v.error}`);
  const id = await saveFile(c.env, v, {
    tenantId: tid(c), traineeId: t.id, courseId: t.course_id, ownerType, ownerId, title, relatedDate,
    health, consentAt: health ? new Date().toISOString() : null, uploadedBy: c.get('user')!.id, byTrainee: true, status: '제출', replaces,
  });
  await audit(c, 'evidence.submit', `id:${id}`, `${t.name} ${title}`);
  return go(c, '/me/evidence', 'uploaded');
});

portal.get('/evidence/:id/file', async (c) => {
  if (!mod(c, 'evidence')) return c.notFound();
  const t = await me(c);
  if (!t) return c.notFound();
  const e = await c.env.DB.prepare('SELECT * FROM evidence_files WHERE id = ? AND trainee_id = ?').bind(Number(c.req.param('id')), t.id).first<StoredRow>();
  if (!e) return c.notFound();
  return sendFile(c, e);
});

/**
 * Attach a file sent with another form (the portal leave request). Returns an error code or null.
 * The caller validates first with readFile() so nothing is created when the file is bad.
 */
export async function attachFromForm(
  c: Ctx,
  v: Awaited<ReturnType<typeof readFile>>,
  o: { traineeId: number; courseId: number; ownerType: OwnerType; ownerId: number; title: string; relatedDate: string; health: boolean },
): Promise<void> {
  if ('error' in v) return;
  const id = await saveFile(c.env, v, {
    tenantId: tid(c), traineeId: o.traineeId, courseId: o.courseId, ownerType: o.ownerType, ownerId: o.ownerId, title: o.title,
    relatedDate: o.relatedDate, health: o.health, consentAt: o.health ? new Date().toISOString() : null, uploadedBy: c.get('user')!.id,
    byTrainee: true, status: '제출',
  });
  await audit(c, 'evidence.submit', `id:${id}`, o.title);
}

export { readFile } from './store';
export { EVIDENCE_STATUS };

export default defineModule({
  key: 'evidence',
  label: '증빙 서류',
  desc: '공가, 출결 정정, 취업 증빙 파일 제출과 검토, 열람 기록',
  requires: ['trainees'],
  tableNames: ['evidence_files', 'evidence_chunks'],
  tables: TABLES,
  menu: [{ section: '기록', href: '/admin/evidence', label: '증빙 서류', perm: 'pii.read', order: 20 }],
  admin,
  portal,
});
