// Renders tools/og/og.html to public/assets/img/og.png (1200x630) and the 180x180 apple-touch-icon,
// and optionally the intro deck PDF, using a local Chrome or Edge in headless mode.
//   node tools/og/render.mjs            share image and touch icon
//   node tools/og/render.mjs --pdf URL  also print URL (e.g. http://localhost:8787/intro?print=1) to the deck PDF
// Set CHROME=path/to/chrome if it is not found automatically.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const candidates = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chrome = candidates.find((p) => fs.existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME=/path/to/chrome');

const port = 9300 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'og-'));
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch {}
  await sleep(200);
}
if (!ws) throw new Error('Chrome did not start');
if (ws.readyState !== WebSocket.OPEN) await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) pending.get(d.id)(d), pending.delete(d.id);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
// A normal browser User-Agent, because the app refuses headless clients (src/lib/bots.ts)
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
await send('Network.setUserAgentOverride', { userAgent: BROWSER_UA });

async function shot(url, width, height, out, scale = 1) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  await send('Page.navigate', { url });
  await sleep(2500);
  const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
  fs.writeFileSync(out, Buffer.from(r.result.data, 'base64'));
  console.log('wrote', path.relative(root, out));
}

await send('Page.enable');
await shot(pathToFileURL(path.join(root, 'tools/og/og.html')).href, 1200, 630, path.join(root, 'public/assets/img/og.png'));
// The SVG has no fixed size, so it fills the 180x180 viewport
await shot(pathToFileURL(path.join(root, 'public/assets/img/logo.svg')).href, 180, 180, path.join(root, 'public/assets/img/apple-touch-icon.png'));

ws.close();
proc.kill();

// The deck PDF uses Chrome's own print command (Page.printToPDF over DevTools can stall in headless mode)
const pdfAt = process.argv.indexOf('--pdf');
if (pdfAt > 0 && process.argv[pdfAt + 1]) {
  const out = path.join(root, 'public/assets/download/hrd-lms-kit-intro.pdf');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = spawnSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-'))}`, `--user-agent=${BROWSER_UA}`, '--virtual-time-budget=6000', `--print-to-pdf=${out}`, process.argv[pdfAt + 1]],
    { stdio: 'inherit', timeout: 90000 },
  );
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error('PDF export failed');
  console.log('wrote', path.relative(root, out));
}
process.exit(0);
