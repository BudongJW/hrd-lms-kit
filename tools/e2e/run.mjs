// End-to-end check of a real (non-demo) instance: evidence uploads, portal, notices, privacy requests, destruction.
// It creates an institution, accounts, courses and trainees, so run it only against an empty local instance.
//
// 1. Start an empty instance with a setup token, for example
//      npx wrangler dev --port 8792 --persist-to /tmp/hrd-e2e --var SETUP_TOKEN:<token>
//    or the self-hosted server:  PORT=8793 DB_PATH=/tmp/hrd-e2e/db.sqlite SETUP_TOKEN=<token> npm start
// 2. Write a file named like e2e-creds.json: {"setupToken": "<token>", "adminPw": "<8+ chars, letters and digits>", "traineePw": "<same rule>"}
// 3. node tools/e2e/run.mjs http://localhost:8792 ./e2e-creds.json setup
//    node tools/e2e/run.mjs http://localhost:8792 ./e2e-creds.json run
//    With an R2 bucket bound as FILES (see docs/05-modules.md section 9): phases r2, then r2purge
// Ids created by the setup phase are kept next to the creds file (e2e-state.json).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

const [BASE, CREDS, PHASE = 'run'] = process.argv.slice(2);
const creds = JSON.parse(readFileSync(CREDS, 'utf8'));
const STATE = CREDS.replace('creds.json', 'state.json');
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 1));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const results = [];
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

class Client {
  constructor() { this.jar = new Map(); }
  cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async req(method, path, body) {
    const headers = { 'user-agent': UA, cookie: this.cookie() };
    if (method === 'POST') headers.origin = BASE;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body) payload = new URLSearchParams(body);
    const r = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' });
    for (const sc of r.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      this.jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    return { status: r.status, loc: r.headers.get('location') ?? '', headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b); }
  async html(p) { return (await this.get(p)).buf.toString('utf8'); }
}

const form = (fields, files = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  for (const [k, [name, bytes, type]] of Object.entries(files)) fd.append(k, new Blob([bytes], { type: type ?? 'application/octet-stream' }), name);
  return fd;
};

/* Test files */
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (size) => Buffer.concat([PNG_SIG, randomBytes(size - 8)]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 40 100 Td (Sample PDF evidence) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), randomBytes(64)]);
const FAKE = Buffer.from('<html><script>alert(1)</script></html>');

const idFrom = (loc, re) => Number((loc.match(re) ?? [])[1]);
const flash = (loc) => (loc.match(/[?&](ok|err)=([^&]+)/) ?? []).slice(1).join(':');

async function setup() {
  const a = new Client();
  let r = await a.post('/setup', { token: creds.setupToken, org: '실전점검훈련원', login_id: 'e2eadmin', name: '점검관리자', password: creds.adminPw });
  ok('setup creates institution', r.status === 303 || r.status === 302, `${r.status} ${r.loc}`);
  r = await a.post('/login', { login_id: 'e2eadmin', password: creds.adminPw });
  ok('admin login', r.loc.startsWith('/admin'), r.loc);
  const course = async (f) => idFrom((await a.post('/admin/courses', { program: 'KDT', start_time: '09:00', end_time: '18:00', daily_hours: 8, weekdays: '1', ...f })).loc, /courses\/(\d+)/);
  state.running = await course({ name: '실전 점검 과정', cohort: '1기', status: '운영', start_date: addDays(today, -30), end_date: addDays(today, 150) });
  state.old = await course({ name: '보존 기간 경과 과정', cohort: '1기', status: '종료', start_date: '2019-03-04', end_date: '2019-08-30' });
  ok('courses created', state.running > 0 && state.old > 0, `${state.running}, ${state.old}`);
  const trainee = async (courseId, name) => idFrom((await a.post('/admin/trainees', { course_id: courseId, name, birth: '2000-01-01', phone: '010-0000-0000' })).loc, /trainees\/(\d+)/);
  state.t1 = await trainee(state.running, '김점검');
  state.t2 = await trainee(state.running, '이점검');
  state.o1 = await trainee(state.old, '박보존');
  state.o2 = await trainee(state.old, '최보존');
  ok('trainees created', [state.t1, state.t2, state.o1, state.o2].every((x) => x > 0));
  r = await a.post(`/admin/trainees/${state.t1}/account`, { login_id: 'e2etrainee1', password: creds.traineePw });
  ok('trainee account t1', flash(r.loc) !== '' && !r.loc.includes('err'), r.loc);
  r = await a.post(`/admin/trainees/${state.o1}/account`, { login_id: 'e2eold1', password: creds.traineePw });
  ok('trainee account o1', !r.loc.includes('err'), r.loc);
  save();
}

async function run() {
  const a = new Client();
  await a.post('/login', { login_id: 'e2eadmin', password: creds.adminPw });

  /* Staff uploads */
  const big = png(3 * 1024 * 1024);
  let r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'attendance', title: '대용량 확인' }, { file: ['scan.png', big, 'image/png'] }));
  ok('staff uploads 3 MB PNG', flash(r.loc) === 'ok:uploaded', r.loc);
  const page = await a.html(`/admin/trainees/${state.t2}`);
  const fileId = Number((page.match(/\/admin\/evidence\/(\d+)\/file/) ?? [])[1]);
  r = await a.get(`/admin/evidence/${fileId}/file`);
  ok('3 MB file reads back byte for byte', sha(r.buf) === sha(big), `${r.buf.length} bytes`);
  ok('file response headers', r.headers.get('cache-control') === 'private, no-store' && r.headers.get('x-content-type-options') === 'nosniff' && (r.headers.get('content-security-policy') ?? '').startsWith("default-src 'none'"), r.headers.get('content-security-policy'));
  state.bigId = fileId;

  r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'other', title: '위장 파일' }, { file: ['fake.png', FAKE, 'image/png'] }));
  ok('disguised HTML refused', flash(r.loc) === 'err:filetype', r.loc);
  r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'other', title: '초과' }, { file: ['over.png', png(3 * 1024 * 1024 + 10), 'image/png'] }));
  ok('over 3 MB refused', flash(r.loc) === 'err:filesize', r.loc);
  r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'other', title: '요청 한도' }, { file: ['huge.png', png(5 * 1024 * 1024), 'image/png'] }));
  ok('over 4 MB request rejected', r.status === 413, String(r.status));
  r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'other', title: 'PDF 확인' }, { file: ['문서.pdf', PDF, 'application/pdf'] }));
  ok('PDF upload', flash(r.loc) === 'ok:uploaded', r.loc);
  r = await a.post('/admin/evidence', form({ trainee_id: state.t2, owner_type: 'other', title: 'HEIC 확인' }, { file: ['photo.heic', HEIC, 'image/heic'] }));
  ok('HEIC upload', flash(r.loc) === 'ok:uploaded', r.loc);
  const p2 = await a.html(`/admin/trainees/${state.t2}`);
  const ids = [...p2.matchAll(/\/admin\/evidence\/(\d+)\/file/g)].map((m) => Number(m[1]));
  const uniq = [...new Set(ids)].sort((x, y) => y - x);
  r = await a.get(`/admin/evidence/${uniq[0]}/file`);
  ok('HEIC downloads as attachment', (r.headers.get('content-disposition') ?? '').startsWith('attachment') && r.headers.get('content-type') === 'image/heic', r.headers.get('content-disposition'));
  r = await a.get(`/admin/evidence/${uniq[1]}/file`);
  ok('PDF served inline', (r.headers.get('content-disposition') ?? '').startsWith('inline') && r.headers.get('content-type') === 'application/pdf', r.headers.get('content-type'));
  state.pdfId = uniq[1];
  r = await a.post('/admin/evidence', form({ trainee_id: state.o1, owner_type: 'employment', title: '보존 과정 증빙' }, { file: ['old.png', png(600 * 1024), 'image/png'] }));
  ok('upload for old-course trainee', flash(r.loc) === 'ok:uploaded', r.loc);
  const po = await a.html(`/admin/trainees/${state.o1}`);
  state.oldFileId = Number((po.match(/\/admin\/evidence\/(\d+)\/file/) ?? [])[1]);

  /* Trainee portal */
  const t = new Client();
  r = await t.post('/login', { login_id: 'e2etrainee1', password: creds.traineePw });
  ok('trainee login', r.loc.startsWith('/me'), r.loc);
  const day = addDays(today, 3);
  r = await t.post('/me/leave', form({ date: day, kind: '병가', reason: '독감' }, { file: ['진단서.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2000)]), 'image/jpeg'] }));
  ok('sick leave with file needs health consent', flash(r.loc) === 'err:consent', r.loc);
  r = await t.post('/me/leave', form({ date: day, kind: '병가', reason: '독감', health: 1, consent: 1 }, { file: ['진단서.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2000)]), 'image/jpeg'] }));
  ok('sick leave with consent and file', flash(r.loc) === 'ok:created', r.loc);
  r = await t.post('/me/evidence', form({ owner_type: 'employment', title: '재직증명서' }, { file: ['emp.pdf', PDF, 'application/pdf'] }));
  ok('portal evidence upload', flash(r.loc) === 'ok:uploaded', r.loc);
  const leaves = await a.html('/admin/leaves');
  ok('leave list shows the attached certificate', leaves.includes('병가 증빙'));
  const inbox = await a.html('/admin/evidence');
  const empId = Number((inbox.match(/\/admin\/evidence\/(\d+)\/file[^>]*>\s*재직증명서/) ?? [])[1]);
  const healthId = Number((inbox.match(/\/admin\/evidence\/(\d+)\/file[^>]*>\s*병가 증빙/) ?? [])[1]);
  ok('inbox lists both trainee files', empId > 0 && healthId > 0, `${empId} ${healthId}`);
  r = await a.get(`/admin/evidence/${healthId}/file`);
  const audit = await a.html('/admin/audit');
  ok('health file view audited separately', audit.includes('evidence.view.health'));
  r = await a.post(`/admin/evidence/${empId}/review`, { act: 'more', note: '발급일이 보이도록 다시 제출 바람', back: '/admin/evidence' });
  ok('ask for more', flash(r.loc) === 'ok:more', r.loc);
  r = await t.post('/me/evidence', form({ replaces: empId }, { file: ['emp2.pdf', PDF, 'application/pdf'] }));
  ok('trainee resubmits', flash(r.loc) === 'ok:uploaded', r.loc);
  const mine = await t.html('/me/evidence');
  ok('old version marked replaced', mine.includes('대체'));
  r = await t.get(`/me/evidence/${state.bigId}/file`);
  ok("trainee cannot open another trainee's file", r.status === 404, String(r.status));
  r = await t.get(`/admin/evidence/${healthId}/file`);
  ok('trainee cannot use admin file route', r.status !== 200, String(r.status));

  /* Notices */
  r = await a.post('/admin/acks/docs/defaults', {});
  ok('default notices created', flash(r.loc) === 'ok:created', r.loc);
  const ackPage = await t.html('/me/acks');
  const forms = [...ackPage.matchAll(/action="\/me\/acks\/(\d+)"[\s\S]*?name="hash" value="([0-9a-f]{64})"/g)];
  ok('trainee sees 5 documents to confirm', forms.length === 5, String(forms.length));
  for (const [, id, hash] of forms) await t.post(`/me/acks/${id}`, { hash, agreed: 1 });
  const grid = await a.html(`/admin/acks?course=${state.running}`);
  ok('grid shows confirmations', (grid.match(/class="ack ok"/g) ?? []).length >= 5);

  /* Privacy request from the portal and export */
  r = await t.post('/me/privacy', { kind: '열람', detail: '출결 기록 열람' });
  ok('portal privacy request', flash(r.loc) === 'ok:created', r.loc);
  r = await a.get(`/admin/privacy/export/${state.t1}`);
  const j = JSON.parse(r.buf.toString('utf8'));
  ok('export has evidence and acknowledgements', (j['증빙 파일']?.length ?? 0) >= 2 && (j['고지 확인']?.length ?? 0) === 5, `${j['증빙 파일']?.length} files, ${j['고지 확인']?.length} acks`);

  /* Destruction */
  r = await a.post(`/admin/privacy/purge/course/${state.running}`, { confirm: '파기' });
  ok('running course not due', flash(r.loc) === 'err:notdue', r.loc);
  r = await a.post('/admin/privacy/hold', { course_id: state.old, reason: '점검 진행 중' });
  r = await a.post(`/admin/privacy/purge/course/${state.old}`, { confirm: '파기' });
  ok('legal hold blocks', flash(r.loc) === 'err:hold', r.loc);
  const priv = await a.html('/admin/privacy');
  const holdId = Number((priv.match(/\/admin\/privacy\/hold\/(\d+)\/release/) ?? [])[1]);
  await a.post(`/admin/privacy/hold/${holdId}/release`, {});
  r = await a.post('/admin/cases', { trainee_id: state.o2, ground: 'fraud', cause_date: '2019-05-02', note: '대리 출석' });
  const caseId = idFrom(r.loc, /cases\/(\d+)/);
  r = await a.post(`/admin/privacy/purge/course/${state.old}`, { confirm: '파기' });
  ok('open case blocks', flash(r.loc) === 'err:hold', r.loc);
  await a.post(`/admin/cases/${caseId}/cancel`, { reason: '점검용' });
  r = await a.post(`/admin/privacy/purge/course/${state.old}`, { confirm: '삭제' });
  ok('wrong confirmation word refused', flash(r.loc) === 'err:confirm', r.loc);
  r = await a.post(`/admin/privacy/purge/course/${state.old}`, { confirm: '파기' });
  ok('purge runs', flash(r.loc) === 'ok:purged', r.loc);
  r = await a.get(`/admin/trainees/${state.o1}`);
  ok('purged trainee gone', r.status === 404, String(r.status));
  r = await a.get(`/admin/evidence/${state.oldFileId}/file`);
  ok('purged file gone', r.status === 404, String(r.status));
  const o = new Client();
  r = await o.post('/login', { login_id: 'e2eold1', password: creds.traineePw });
  ok('purged trainee cannot log in', !r.loc.startsWith('/me'), r.loc);
  const reg = await a.html('/admin/privacy');
  ok('register keeps anonymous counts', reg.includes('보존 기간 경과 과정') && reg.includes('훈련생 2') && !reg.includes('박보존'));
  r = await a.post('/admin/privacy/purge/logs', { confirm: '파기' });
  ok('log purge runs', flash(r.loc) === 'ok:purged', r.loc);

  /* Deleting a trainee removes their files */
  r = await a.post(`/admin/trainees/${state.t2}/delete`, {});
  r = await a.get(`/admin/evidence/${state.bigId}/file`);
  ok('trainee delete removes files', r.status === 404, String(r.status));
  save();
}

async function r2() {
  const a = new Client();
  await a.post('/login', { login_id: 'e2eadmin', password: creds.adminPw });
  // A file uploaded before R2 was bound (trainee t1's resubmitted PDF) must still open from the database
  const page = await a.html(`/admin/trainees/${state.t1}`);
  const dbFile = Number((page.match(/\/admin\/evidence\/(\d+)\/file/) ?? [])[1]);
  const before = await a.get(`/admin/evidence/${dbFile}/file`);
  ok('file stored in the database still opens after R2 is bound', before.status === 200 && before.buf.length > 0, `${before.status} id ${dbFile}`);
  const t = await a.post('/admin/trainees', { course_id: state.running, name: '정알투' });
  state.t3 = idFrom(t.loc, /trainees\/(\d+)/);
  const big = png(2 * 1024 * 1024);
  let r = await a.post('/admin/evidence', form({ trainee_id: state.t3, owner_type: 'other', title: 'R2 확인' }, { file: ['r2.png', big, 'image/png'] }));
  ok('upload with R2 bound', flash(r.loc) === 'ok:uploaded', r.loc);
  const p = await a.html(`/admin/trainees/${state.t3}`);
  state.r2Id = Number((p.match(/\/admin\/evidence\/(\d+)\/file/) ?? [])[1]);
  r = await a.get(`/admin/evidence/${state.r2Id}/file`);
  ok('R2 file reads back byte for byte', sha(r.buf) === sha(big), `${r.buf.length}`);
  save();
}

async function r2purge() {
  const a = new Client();
  await a.post('/login', { login_id: 'e2eadmin', password: creds.adminPw });
  await a.post(`/admin/trainees/${state.t3}/delete`, {});
  const r = await a.get(`/admin/evidence/${state.r2Id}/file`);
  ok('R2 file gone after trainee delete', r.status === 404, String(r.status));
}

const phases = { setup, run, r2, r2purge };
await phases[PHASE]();
console.log(results.join('\n'));
console.log(`${results.filter((x) => x.startsWith('PASS')).length}/${results.length} passed`);
if (results.some((x) => x.startsWith('FAIL'))) process.exitCode = 1;
