/**
 * HRD LMS Kit entry point
 * Cloudflare Workers + D1 + Hono (server-side JSX)
 */
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { botGuard } from './lib/bots';
import { clientIp } from './lib/auth';
import { ensureSchema } from './db/schema';
import { seedDemo } from './db/seed';
import { DIGEST_CRON, sendDigests } from './modules/discord';
import { loadSession } from './lib/auth';
import { adminGuard, portalGuard } from './lib/ctx';
import { applyPreview, tenantById, tenantByHost } from './lib/tenant';
import { DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY } from './config';
import type { AppEnv, Env, Tenant } from './types';
import { Public } from './views/ui';
import { MODULE_LIST } from './modules';

const app = new Hono<AppEnv>();

const FALLBACK_TENANT: Tenant = {
  id: 0,
  slug: 'setup',
  name: DEFAULT_BRAND.orgName,
  domains: '',
  active: 1,
  brand: DEFAULT_BRAND,
  policy: DEFAULT_POLICY,
  modules: DEFAULT_MODULES,
};

/* 1. Crawler policy: AI crawlers and scraping tools get 403 before any database work (src/lib/bots.ts) */
app.use('*', botGuard);

/* 2. Security headers */
const TURNSTILE = 'https://challenges.cloudflare.com';
// YouTube player for the video lecture module (iframe API script and the privacy-enhanced embed)
const YOUTUBE = ['https://www.youtube.com', 'https://www.youtube-nocookie.com'];
// Evidence files (PDF and images) get a policy that lets the browser's PDF viewer run and nothing else.
// Registered before secureHeaders so it runs after it on the way out and replaces its policy.
app.use('*', async (c, next) => {
  await next();
  if (/^\/(admin|me)\/evidence\/\d+\/file$/.test(c.req.path) && c.res.status === 200)
    c.res.headers.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'none'");
});
app.use(
  '*',
  secureHeaders({
    strictTransportSecurity: 'max-age=63072000; includeSubDomains',
    xFrameOptions: 'DENY',
    referrerPolicy: 'same-origin',
    crossOriginOpenerPolicy: 'same-origin',
    crossOriginResourcePolicy: 'same-origin',
    permissionsPolicy: {
      camera: [],
      microphone: [],
      geolocation: [],
      payment: [],
      usb: [],
      serial: [],
      bluetooth: [],
      hid: [],
      browsingTopics: [],
    },
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'data:'],
      imgSrc: ["'self'", 'https:', 'data:'],
      scriptSrc: ["'self'", TURNSTILE, YOUTUBE[0]],
      frameSrc: [TURNSTILE, ...YOUTUBE],
      mediaSrc: ["'self'", 'https:', 'blob:'],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  }),
);

/* 3. Indexing and AI-use signals. App screens are never indexed; nothing may be used for AI training */
const PUBLIC_PAGE = /^\/(intro|download)?$/;
app.use('*', async (c, next) => {
  await next();
  const open = c.get('demo') && PUBLIC_PAGE.test(c.req.path);
  if (!c.res.headers.has('X-Robots-Tag')) c.res.headers.set('X-Robots-Tag', open ? 'noai, noimageai' : 'noindex, nofollow, noai, noimageai');
  c.res.headers.set('tdm-reservation', '1');
});

/* 4. Request size and rate limits for form posts (bindings are optional, see wrangler.jsonc) */
app.use('*', async (c, next) => {
  if (c.req.method !== 'POST') return next();
  // Lecture heartbeats are paced per viewing session on the server, so a classroom behind one address is not throttled
  if (/^\/me\/lectures\/\d+\/(beat|start)$/.test(c.req.path)) return next();
  const ip = clientIp(c) || 'unknown';
  const auth = /^\/(login|setup|apply|tour)(\/|$)/.test(c.req.path);
  const limiter = auth ? c.env.RL_AUTH : c.env.RL_WRITE;
  if (limiter) {
    const { success } = await limiter.limit({ key: `${auth ? 'auth' : 'write'}:${ip}` });
    if (!success) return c.text('요청이 너무 많음. 1분 후 다시 시도 바람.', 429, { 'Retry-After': '60' });
  }
  return next();
});
app.use('*', bodyLimit({ maxSize: 4 * 1024 * 1024, onError: (c) => c.text('요청 용량 초과 (최대 4MB)', 413) }));
app.use('*', csrf());

/* Schema, demo data, session, tenant resolution */
let demoChecked = false;
app.use('*', async (c, next) => {
  const db = c.env.DB;
  const demo = c.env.DEMO_MODE === 'true';
  c.set('demo', demo);
  await ensureSchema(db);

  if (demo && !demoChecked) {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM tenants').first<{ n: number }>();
    if (!row?.n) await seedDemo(db);
    demoChecked = true;
  }

  const user = await loadSession(c);
  c.set('user', user);

  let tenant: Tenant | null = null;
  if (user) tenant = await tenantById(db, user.active_tenant_id);
  if (!tenant) tenant = await tenantByHost(db, c.req.header('host') ?? '');
  if (!tenant) tenant = FALLBACK_TENANT;

  let previewing = false;
  if (demo && tenant.id) {
    const p = applyPreview(c, tenant);
    tenant = p.tenant;
    previewing = p.previewing;
  }
  c.set('tenant', tenant);
  c.set('previewing', previewing);

  // Idle logout (개인정보의 안전성 확보조치 기준 제6조④): the session end slides with activity,
  // never past 12 hours from sign-in. Written at most once a minute per session.
  if (user?.session_created && user.session_expires) {
    const idleMin = user.role === 'trainee' ? 180 : Math.min(Math.max(tenant.policy.idleMinutes || 30, 5), 720);
    const created = Date.parse(user.session_created.replace(' ', 'T') + 'Z');
    const deadline = Math.min(created + 12 * 3600 * 1000, Date.now() + idleMin * 60 * 1000);
    if (Math.abs(deadline - Date.parse(user.session_expires)) > 60 * 1000)
      await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(new Date(deadline).toISOString(), user.session_id).run();
  }

  if (user?.role === 'super') {
    const { results } = await db.prepare('SELECT id, name FROM tenants WHERE active = 1 ORDER BY id').all<{ id: number; name: string }>();
    c.set('tenantList', results);
  } else c.set('tenantList', []);

  // First run: no users yet, go to setup
  const path = c.req.path;
  if (!demo && tenant.id === 0 && !path.startsWith('/setup') && path !== '/health') {
    const u = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    if (!u?.n) return c.redirect('/setup');
  }
  await next();
});

app.get('/health', (c) => c.json({ ok: true }));

app.use('/admin', adminGuard);
app.use('/admin/*', adminGuard);

app.use('/me', portalGuard);
app.use('/me/*', portalGuard);

// Mount every installed module (see src/modules/index.ts)
for (const m of MODULE_LIST) {
  if (m.web) app.route('/', m.web);
  if (m.portal) app.route('/me', m.portal);
  if (m.admin) app.route('/admin', m.admin);
}

app.notFound((c) =>
  c.html(
    <Public c={c} title="찾을 수 없음">
      <div class="card narrow">
        <h2>요청한 화면을 찾을 수 없음</h2>
        <p>
          <a href="/">처음 화면으로 이동</a>
        </p>
      </div>
    </Public>,
    404,
  ),
);

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse(); // e.g. CSRF rejection (403)
  console.error(err);
  if (!c.get('tenant')) c.set('tenant', FALLBACK_TENANT);
  return c.html(
    <Public c={c} title="오류">
      <div class="card narrow">
        <h2>처리 중 오류가 발생하였음</h2>
        <p>잠시 후 다시 시도 바람. 같은 오류가 반복되면 관리자에게 문의 바람.</p>
        <p>
          <a href="/">처음 화면으로 이동</a>
        </p>
      </div>
    </Public>,
    500,
  );
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // 40 0 * * 1-5 (09:40 KST on weekdays): Discord staff alerts for institutions that turned them on
    if (event.cron === DIGEST_CRON) {
      ctx.waitUntil(
        (async () => {
          await ensureSchema(env.DB);
          await sendDigests(env);
        })(),
      );
      return;
    }
    if (env.DEMO_MODE !== 'true') return;
    ctx.waitUntil(
      (async () => {
        await ensureSchema(env.DB);
        await seedDemo(env.DB);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
