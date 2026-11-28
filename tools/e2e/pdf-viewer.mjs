// Does Chrome's PDF viewer render an evidence PDF under each Content-Security-Policy?
// Opens the real evidence route (signed in with the e2e admin account) and the same PDF from a tiny local server
// under the evidence-file policy, the site-wide policy, a sandbox policy and no policy, and saves a screenshot of each.
// Usage: node tools/e2e/pdf-viewer.mjs <chrome-or-edge-executable> <out-dir> <app-base> <e2e-creds.json> <pdf-evidence-id>
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [CHROME, OUT, APP, CREDS, PDF_ID] = process.argv.slice(2);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 18 Tf 40 100 Td (Sample PDF evidence) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const POLICIES = {
  file: "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'none'",
  site: "default-src 'self'; base-uri 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
  sandbox: "sandbox; default-src 'none'",
};
const srv = createServer((req, res) => {
  const k = req.url.slice(1);
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="t.pdf"', 'x-content-type-options': 'nosniff', ...(POLICIES[k] ? { 'content-security-policy': POLICIES[k] } : {}) });
  res.end(PDF);
}).listen(8799);

// Session cookie for the app route
const creds = JSON.parse(readFileSync(CREDS, 'utf8'));
const lr = await fetch(APP + '/login', { method: 'POST', redirect: 'manual', headers: { origin: APP, 'user-agent': 'Mozilla/5.0 Chrome/130.0' }, body: new URLSearchParams({ login_id: 'e2eadmin', password: creds.adminPw }) });
const sid = lr.headers.getSetCookie().map((s) => s.split(';')[0]).find((s) => s.startsWith('lms_sid='))?.split('=')[1];

const dir = mkdtempSync(join(tmpdir(), 'pdfchk-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${dir}`, '--no-first-run', '--disable-gpu', '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });
let ver;
for (let i = 0; i < 40 && !ver; i++) {
  await new Promise((r) => setTimeout(r, 250));
  ver = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()).catch(() => null);
}
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) pending.get(d.id)(d);
  else if (d.method) events.push(d);
};
const send = (method, params = {}, sessionId) =>
  new Promise((r) => {
    const id = ++n;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

const cases = [
  ['app-route (real evidence URL)', `${APP}/admin/evidence/${PDF_ID}/file`],
  ['app-png (image evidence)', `${APP}/admin/evidence/${PDF_ID - 1}/file`],
  ['file policy', 'http://localhost:8799/file'],
  ['site-wide policy', 'http://localhost:8799/site'],
  ['sandbox policy', 'http://localhost:8799/sandbox'],
  ['no policy', 'http://localhost:8799/none'],
];
const report = [];
for (const [label, url] of cases) {
  const { result } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: att } = await send('Target.attachToTarget', { targetId: result.targetId, flatten: true });
  const s = att.sessionId;
  await send('Network.enable', {}, s);
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36' }, s);
  await send('Log.enable', {}, s);
  await send('Runtime.enable', {}, s);
  if (url.startsWith(APP) && sid) await send('Network.setCookie', { name: 'lms_sid', value: sid, url: APP }, s);
  const mark = events.length;
  await send('Page.enable', {}, s);
  await send('Page.navigate', { url }, s);
  await new Promise((r) => setTimeout(r, 3500));
  const ev = await send('Runtime.evaluate', { expression: "JSON.stringify({type: document.contentType, embed: document.querySelector('embed')?.getAttribute('type') ?? null, body: document.body?.innerText?.slice(0,80) ?? ''})", returnByValue: true }, s);
  const shot = await send('Page.captureScreenshot', { format: 'png' }, s);
  const file = join(OUT, `pdf-${label.split(' ')[0]}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  const logs = events.slice(mark).filter((e) => e.sessionId === s && (e.method === 'Log.entryAdded' || e.method === 'Runtime.consoleAPICalled' || e.method === 'Network.loadingFailed'))
    .map((e) => e.params.entry?.text ?? e.params.blockedReason ?? e.params.errorText ?? JSON.stringify(e.params.args?.map((a) => a.value)));
  report.push({ label, page: JSON.parse(ev.result.result.value), problems: logs.slice(0, 3), screenshot: file });
  await send('Target.closeTarget', { targetId: result.targetId });
}
console.log(JSON.stringify({ chrome: ver.Browser, report }, null, 1));
ws.close();
chrome.kill();
srv.close();
setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(0); }, 800);
