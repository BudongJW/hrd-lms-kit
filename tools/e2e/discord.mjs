// End-to-end check of the Discord module against a local mock of the Discord API.
// Nothing is sent to Discord. Run only against an empty local non-demo instance.
//
// 1. node tools/e2e/discord.mjs keygen ./discord-key.json        (writes an Ed25519 key pair; prints the public key)
// 2. Start the instance with the mock API and that public key, for example
//      npx wrangler dev --port 8796 --persist-to /tmp/hrd-discord --var SETUP_TOKEN:<token> \
//        --var DISCORD_API:http://127.0.0.1:8795/api/v10 --var DISCORD_APP_ID:111111111111111111 \
//        --var DISCORD_CLIENT_SECRET:test-secret --var DISCORD_BOT_TOKEN:test-bot-token --var DISCORD_PUBLIC_KEY:<public key>
// 3. node tools/e2e/discord.mjs run http://localhost:8796 ./e2e-creds.json ./discord-key.json
//    (e2e-creds.json as for tools/e2e/run.mjs: setupToken, adminPw, traineePw)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';

const [cmd, ...args] = process.argv.slice(2);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

if (cmd === 'keygen') {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pub = hex(await crypto.subtle.exportKey('raw', kp.publicKey));
  writeFileSync(args[0], JSON.stringify({ publicHex: pub, privateJwk: await crypto.subtle.exportKey('jwk', kp.privateKey) }));
  console.log(pub);
  process.exit(0);
}

const [BASE, CREDS, KEYFILE] = args;
const creds = JSON.parse(readFileSync(CREDS, 'utf8'));
const key = JSON.parse(readFileSync(KEYFILE, 'utf8'));
const priv = await crypto.subtle.importKey('jwk', key.privateJwk, { name: 'Ed25519' }, false, ['sign']);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36';
const G = '900000000000000001';
const STAFF = '900000000000000002';
const NOTICE = '900000000000000003';
const ALUMNI = '900000000000000004';
const ROLE = '900000000000000011';
const CH = '900000000000000012';
const DUSER = '800000000000000077';

/* ---------- Mock Discord ---------- */
const calls = [];
let throttleOnce = true;
const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const u = req.url;
    calls.push({ method: req.method, path: u, auth: req.headers.authorization ?? '', body });
    const json = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(obj === undefined ? '' : JSON.stringify(obj));
    };
    if (u === '/api/v10/oauth2/token') {
      const ok = req.headers.authorization === `Basic ${Buffer.from('111111111111111111:test-secret').toString('base64')}` && body.includes('code=good-code');
      return ok ? json(200, { access_token: 'user-access', token_type: 'Bearer', expires_in: 600, scope: 'identify guilds.join' }) : json(400, { error: 'invalid_grant' });
    }
    if (u === '/api/v10/users/@me') return req.headers.authorization === 'Bearer user-access' ? json(200, { id: DUSER, username: 'tester', global_name: '테스터' }) : json(401, { message: '401' });
    if (req.headers.authorization !== 'Bot test-bot-token') return json(401, { message: '401: Unauthorized', code: 0 });
    if (req.method === 'GET' && u === `/api/v10/guilds/${G}`) return json(200, { id: G, name: '테스트 서버' });
    if (req.method === 'PUT' && u === `/api/v10/applications/111111111111111111/guilds/${G}/commands`) return json(200, JSON.parse(body));
    if (req.method === 'PUT' && u === `/api/v10/guilds/${G}/members/${DUSER}`) return json(201, { user: { id: DUSER } });
    if (/^\/api\/v10\/guilds\/\d+\/members\/\d+\/roles\/\d+$/.test(u)) return json(204);
    if (req.method === 'POST' && /^\/api\/v10\/channels\/\d+\/messages$/.test(u)) {
      if (throttleOnce && u.includes(CH)) {
        throttleOnce = false;
        return json(429, { message: 'You are being rate limited.', retry_after: 0.2, global: false });
      }
      return json(200, { id: '1', channel_id: u.split('/')[4] });
    }
    json(404, { message: 'Unknown', code: 0 });
  });
});
await new Promise((r) => mock.listen(8795, '127.0.0.1', r));

/* ---------- App client ---------- */
class Client {
  jar = new Map();
  async req(method, path, body, extra = {}) {
    const headers = { 'user-agent': UA, cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '), ...extra };
    if (method === 'POST') headers.origin = BASE;
    const r = await fetch(BASE + path, { method, headers, body: body instanceof FormData || typeof body === 'string' ? body : body ? new URLSearchParams(body) : undefined, redirect: 'manual' });
    for (const sc of r.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(sc)) this.jar.delete(kv.slice(0, i));
      else this.jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    return { status: r.status, loc: r.headers.get('location') ?? '', text: await r.text() };
  }
}
const results = [];
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
const flash = (loc) => (loc.match(/[?&](ok|err)=([^&]+)/) ?? []).slice(1).join(':');
const idFrom = (loc, re) => Number((loc.match(re) ?? [])[1]);
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const since = () => calls.length;
const callsAfter = (n) => calls.slice(n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const a = new Client();
  await a.req('POST', '/setup', { token: creds.setupToken, org: '디스코드점검원', login_id: 'dcadmin', name: '점검관리자', password: creds.adminPw });
  let r = await a.req('POST', '/login', { login_id: 'dcadmin', password: creds.adminPw });
  ok('admin login', r.loc.startsWith('/admin'), r.loc);
  const courseId = idFrom((await a.req('POST', '/admin/courses', { program: 'KDT', name: '디스코드 점검 과정', cohort: '1기', status: '운영', start_date: addDays(today, -20), end_date: addDays(today, 120), start_time: '09:00', end_time: '18:00', daily_hours: 8 })).loc, /courses\/(\d+)/);
  const tId = idFrom((await a.req('POST', '/admin/trainees', { course_id: courseId, name: '김디코', birth: '2000-01-01' })).loc, /trainees\/(\d+)/);
  await a.req('POST', `/admin/trainees/${tId}/account`, { login_id: 'dctrainee', password: creds.traineePw });

  r = await a.req('POST', '/admin/discord/settings', { guild_id: G, staff_channel_id: STAFF, notice_channel_id: NOTICE, alumni_role_id: ALUMNI, staff_webhook: 'http://evil.example/hook', mask_names: '1', digest: '1' });
  ok('bad webhook URL refused', flash(r.loc) === 'err:invalid', r.loc);
  r = await a.req('POST', '/admin/discord/settings', { guild_id: G, staff_channel_id: STAFF, notice_channel_id: NOTICE, alumni_role_id: ALUMNI, mask_names: '1', digest: '1' });
  ok('settings saved', flash(r.loc) === 'ok:saved', r.loc);
  r = await a.req('POST', '/admin/discord/courses', { [`role_${courseId}`]: ROLE, [`channel_${courseId}`]: CH });
  ok('course role and channel saved', flash(r.loc) === 'ok:saved', r.loc);

  let n = since();
  r = await a.req('POST', '/admin/discord/check');
  ok('server check calls GET /guilds', flash(r.loc) === 'ok:saved' && callsAfter(n).some((x) => x.method === 'GET' && x.path.endsWith(`/guilds/${G}`)), r.loc);
  n = since();
  r = await a.req('POST', '/admin/discord/commands');
  const reg = callsAfter(n).find((x) => x.path.endsWith('/commands'));
  ok('commands registered as guild commands', flash(r.loc) === 'ok:saved' && reg && JSON.parse(reg.body).map((x) => x.name).join(',') === 'attendance,notices,link', reg?.path);

  /* Account link */
  const t = new Client();
  r = await t.req('POST', '/login', { login_id: 'dctrainee', password: creds.traineePw });
  ok('trainee login', r.loc.startsWith('/me'), r.loc);
  r = await t.req('POST', '/me/discord/connect', {});
  ok('link refused without consent', flash(r.loc) === 'err:consent', r.loc);
  r = await t.req('POST', '/me/discord/connect', { consent: '1' });
  const auth = new URL(r.loc);
  ok('redirects to Discord authorize', auth.origin === 'https://discord.com' && auth.searchParams.get('scope') === 'identify guilds.join' && !!auth.searchParams.get('state'), r.loc.slice(0, 80));
  const state = auth.searchParams.get('state');
  r = await t.req('GET', `/discord/oauth?code=good-code&state=forged`);
  ok('forged state refused', flash(r.loc) === 'err:invalid', r.loc);
  r = await t.req('POST', '/me/discord/connect', { consent: '1' });
  const state2 = new URL(r.loc).searchParams.get('state');
  n = since();
  r = await t.req('GET', `/discord/oauth?code=good-code&state=${state2}`);
  const join = callsAfter(n).find((x) => x.method === 'PUT' && x.path.endsWith(`/members/${DUSER}`));
  ok('account linked and added with the course role', flash(r.loc) === 'ok:saved' && join && JSON.parse(join.body).access_token === 'user-access' && JSON.parse(join.body).roles[0] === ROLE, r.loc);
  ok('old state is single-use', state !== state2);
  const page = await t.req('GET', '/me/discord');
  ok('portal shows the linked account', page.text.includes('테스터'));

  /* Slash commands */
  const sign = async (body, ts = String(Math.floor(Date.now() / 1000))) => ({
    'content-type': 'application/json',
    'x-signature-timestamp': ts,
    'x-signature-ed25519': hex(await crypto.subtle.sign({ name: 'Ed25519' }, priv, new TextEncoder().encode(ts + body))),
  });
  const ping = '{"type":1}';
  r = await new Client().req('POST', '/discord/interactions', ping, await sign(ping));
  ok('PING answered with PONG', r.status === 200 && JSON.parse(r.text).type === 1, r.text);
  r = await new Client().req('POST', '/discord/interactions', ping, { 'content-type': 'application/json', 'x-signature-timestamp': '1', 'x-signature-ed25519': '00'.repeat(64) });
  ok('bad signature gets 401', r.status === 401, String(r.status));
  const cmdBody = (user, name) => JSON.stringify({ type: 2, guild_id: G, member: { user: { id: user } }, data: { name } });
  let b = cmdBody(DUSER, 'attendance');
  r = await new Client().req('POST', '/discord/interactions', b, await sign(b));
  let j = JSON.parse(r.text);
  ok('/출석 replies only to the trainee', j.type === 4 && j.data.flags === 64 && j.data.content.includes('김디코 님 출결') && j.data.allowed_mentions.parse.length === 0, j.data?.content?.split('\n')[0]);
  b = cmdBody('800000000000000099', 'attendance');
  r = await new Client().req('POST', '/discord/interactions', b, await sign(b));
  ok('unlinked user is told to link first', JSON.parse(r.text).data.content.includes('연결된 교육생 계정이 없음'));

  /* Notice to the course channel, with one 429 retried */
  n = since();
  r = await a.req('POST', '/admin/notices', { course_id: courseId, title: '디스코드 공지 점검', body: '@everyone 본문 확인', discord: '1' });
  const posts = callsAfter(n).filter((x) => x.path.endsWith(`/channels/${CH}/messages`));
  const msg = posts.length ? JSON.parse(posts[posts.length - 1].body) : null;
  ok('notice posted to the course channel after a 429 retry', flash(r.loc) === 'ok:created' && posts.length === 2 && msg.content.includes('디스코드 공지 점검') && msg.allowed_mentions.parse.length === 0, `${posts.length} attempts`);

  /* Staff digest */
  n = since();
  r = await a.req('POST', '/admin/discord/digest');
  const dg = callsAfter(n).find((x) => x.path.endsWith(`/channels/${STAFF}/messages`));
  ok('staff digest sent with masked names', flash(r.loc) === 'ok:saved' && dg && JSON.parse(dg.body).content.includes('운영 알림') && !JSON.parse(dg.body).content.includes('김디코'), r.loc);

  /* Dropout removes the cohort role (after the response) */
  n = since();
  r = await a.req('POST', `/admin/trainees/${tId}/status`, { status: '중도탈락', date: today, reason: '점검' });
  await wait(1500);
  const del = callsAfter(n).filter((x) => x.method === 'DELETE' && x.path.includes(`/members/${DUSER}/roles/`));
  ok('dropout takes the course role back', flash(r.loc) === 'ok:saved' && del.some((x) => x.path.endsWith(ROLE)), del.map((x) => x.path.split('/').pop()).join(','));
  n = since();
  await a.req('POST', `/admin/trainees/${tId}/status`, { status: '수료' });
  await wait(1500);
  const grant = callsAfter(n).filter((x) => x.method === 'PUT' && x.path.includes(`/members/${DUSER}/roles/`)).map((x) => x.path.split('/').pop());
  ok('completion gives course and alumni roles', grant.includes(ROLE) && grant.includes(ALUMNI), grant.join(','));

  n = since();
  r = await a.req('POST', '/admin/discord/sync');
  ok('bulk sync', flash(r.loc) === 'ok:saved' && callsAfter(n).length >= 2, r.loc);

  /* Unlink */
  n = since();
  r = await t.req('POST', '/me/discord/unlink');
  ok('unlink removes the link and the course role', flash(r.loc) === 'ok:deleted' && callsAfter(n).some((x) => x.method === 'DELETE' && x.path.endsWith(ROLE)), r.loc);
  const adminPage = await a.req('GET', '/admin/discord');
  ok('admin page lists send log', adminPage.text.includes('notice') && adminPage.text.includes('digest'));
  ok('no token leaks into pages', !adminPage.text.includes('test-bot-token') && !adminPage.text.includes('test-secret'));
} catch (e) {
  results.push(`FAIL exception | ${e.stack}`);
} finally {
  mock.close();
}
console.log(results.join('\n'));
console.log(`${results.filter((x) => x.startsWith('PASS')).length}/${results.length} passed`);
if (results.some((x) => x.startsWith('FAIL'))) process.exitCode = 1;
