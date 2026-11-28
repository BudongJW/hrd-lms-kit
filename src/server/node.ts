/**
 * Self-hosted server (Node.js 22.13+ or 24, SQLite file). Same app as the Cloudflare build.
 *
 *   node dist/server.mjs                 start the server
 *   node dist/server.mjs backup [file]   write a consistent copy of the database and exit
 *
 * Settings come from environment variables (see .env.example). Build with `npm run build:node`.
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import { LocalD1 } from './d1-sqlite';
import { MemoryRateLimit } from './ratelimit';

const envs = process.env;
const DB_PATH = resolve(envs.DB_PATH || './data/hrd-lms.sqlite');
const PUBLIC_DIR = envs.PUBLIC_DIR || './public';
const PORT = Number(envs.PORT) || 8080;
const HOST = envs.HOST || '0.0.0.0';
const TRUST_PROXY = envs.TRUST_PROXY === '1' || envs.TRUST_PROXY === 'true';
const BACKUP_DIR = envs.BACKUP_DIR ?? join(dirname(DB_PATH), 'backups');
const BACKUP_KEEP = Math.max(Number(envs.BACKUP_KEEP) || 14, 1);

mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new LocalD1(DB_PATH);

function backup(file?: string): string {
  const out = resolve(file || join(BACKUP_DIR, `hrd-lms-${new Date().toISOString().slice(0, 10)}.sqlite`));
  mkdirSync(dirname(out), { recursive: true });
  rmSync(out, { force: true });
  db.backupTo(out);
  return out;
}

if (process.argv[2] === 'backup') {
  console.log(`backup written: ${backup(process.argv[3])}`);
  db.close();
  process.exit(0);
}

// Optional modules chosen by MODULES (comma list) are read by src/modules/index.ts at load time
(globalThis as { HRD_MODULES?: string }).HRD_MODULES = (envs.MODULES ?? '').trim();
const { default: worker } = await import('../index');

const env = {
  DB: db as unknown as D1Database,
  DEMO_MODE: envs.DEMO_MODE,
  SETUP_TOKEN: envs.SETUP_TOKEN,
  PBKDF2_ITERATIONS: envs.PBKDF2_ITERATIONS,
  SITE_URL: envs.SITE_URL,
  BOT_POLICY: envs.BOT_POLICY,
  POLICY_PRESET: envs.POLICY_PRESET,
  GOOGLE_SITE_VERIFICATION: envs.GOOGLE_SITE_VERIFICATION,
  NAVER_SITE_VERIFICATION: envs.NAVER_SITE_VERIFICATION,
  TURNSTILE_SITE_KEY: envs.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET: envs.TURNSTILE_SECRET,
  DATA_GO_KR_KEY: envs.DATA_GO_KR_KEY,
  WORK24_COURSE_KEY: envs.WORK24_COURSE_KEY,
  WORK24_JOB_KEY: envs.WORK24_JOB_KEY,
  HRDNET_KEY: envs.HRDNET_KEY,
  DISCORD_APP_ID: envs.DISCORD_APP_ID,
  DISCORD_PUBLIC_KEY: envs.DISCORD_PUBLIC_KEY,
  DISCORD_BOT_TOKEN: envs.DISCORD_BOT_TOKEN,
  DISCORD_CLIENT_SECRET: envs.DISCORD_CLIENT_SECRET,
  DISCORD_API: envs.DISCORD_API,
  RL_AUTH: new MemoryRateLimit(Number(envs.RATE_LIMIT_AUTH) || 60, 60) as unknown as RateLimit,
  RL_WRITE: new MemoryRateLimit(Number(envs.RATE_LIMIT_WRITE) || 300, 60) as unknown as RateLimit,
};
const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error(e)), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

const app = new Hono();

// Requests over the 4 MB body limit get a 413 page. The body is read and thrown away first: answering while
// the browser is still uploading and then closing makes it show a connection error instead of the message.
// Bodies over 64 MB are not worth draining; those connections are simply closed.
const MAX_BODY = 4 * 1024 * 1024;
const MAX_DRAIN = 64 * 1024 * 1024;
app.use('*', async (c, next) => {
  const len = Number(c.req.header('content-length') ?? 0);
  if (len > MAX_BODY) {
    if (len > MAX_DRAIN || !c.req.raw.body) return c.text('요청 용량 초과 (최대 4MB)', 413, { Connection: 'close' });
    const reader = c.req.raw.body.getReader();
    while (!(await reader.read()).done) {
      /* discard */
    }
    return c.text('요청 용량 초과 (최대 4MB)', 413);
  }
  await next();
});

// Static files, with the same headers public/_headers gives them on Cloudflare
app.use('/assets/*', async (c, next) => {
  await next();
  if (c.res.status !== 200) return;
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
  c.res.headers.set('X-Robots-Tag', 'noai, noimageai');
  c.res.headers.set('tdm-reservation', '1');
  c.res.headers.set('Cache-Control', /\/assets\/img\//.test(c.req.path) ? 'public, max-age=604800' : 'public, max-age=86400');
});
app.use('/assets/*', serveStatic({ root: PUBLIC_DIR }));

// Everything else goes to the app. The client address and scheme are set here, never taken from the client,
// unless TRUST_PROXY is on (behind Caddy, nginx or a load balancer that sets X-Forwarded-*)
app.all('*', (c) => {
  const req = c.req.raw;
  const url = new URL(req.url);
  const headers = new Headers(req.headers);
  headers.delete('cf-connecting-ip');
  let ip = getConnInfo(c).remote.address ?? '';
  if (TRUST_PROXY) {
    const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (fwd) ip = fwd;
    const proto = req.headers.get('x-forwarded-proto');
    if (proto === 'https' || proto === 'http') url.protocol = `${proto}:`;
    const host = req.headers.get('x-forwarded-host');
    if (host) url.host = host;
  } else headers.delete('x-forwarded-for');
  if (ip) headers.set('cf-connecting-ip', ip.replace(/^::ffff:/, ''));
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const forwarded = new Request(url, { method: req.method, headers, body: hasBody ? req.body : undefined, duplex: hasBody ? 'half' : undefined } as RequestInit);
  return worker.fetch!(forwarded as never, env, ctx);
});

const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  console.log(`HRD LMS Kit listening on http://${HOST}:${info.port} (database ${DB_PATH})`);
  if (!envs.SETUP_TOKEN && envs.DEMO_MODE !== 'true') console.warn('SETUP_TOKEN is not set: the first-run setup screen will refuse to continue');
});

/* Daily jobs: demo reset at 19:00 UTC (04:00 KST), database backup at 18:30 UTC (03:30 KST) */
function daily(hourUtc: number, minuteUtc: number, job: () => void | Promise<void>) {
  const schedule = () => {
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc, minuteUtc));
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
    setTimeout(async () => {
      try {
        await job();
      } catch (e) {
        console.error(e);
      }
      schedule();
    }, next.getTime() - now.getTime()).unref();
  };
  schedule();
}

if (envs.DEMO_MODE === 'true') daily(19, 0, () => worker.scheduled!({ cron: '0 19 * * *', scheduledTime: Date.now() } as never, env, ctx));
// Discord staff alerts at 09:40 KST on weekdays (00:40 UTC, Monday to Friday)
daily(0, 40, () => {
  const d = new Date().getUTCDay();
  if (d >= 1 && d <= 5) return worker.scheduled!({ cron: '40 0 * * 1-5', scheduledTime: Date.now() } as never, env, ctx);
});
if (BACKUP_DIR && envs.BACKUP_DISABLED !== 'true')
  daily(18, 30, () => {
    const file = backup();
    const old = readdirSync(BACKUP_DIR)
      .filter((f) => /^hrd-lms-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f))
      .sort()
      .slice(0, -BACKUP_KEEP);
    for (const f of old) rmSync(join(BACKUP_DIR, f), { force: true });
    console.log(`backup written: ${file}`);
  });

const stop = () => {
  server.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
