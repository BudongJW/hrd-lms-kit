/** Public site: landing page, guided tours, login, first-run setup, account */
import { Hono } from 'hono';
import { DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY, POLICY_PRESETS, ROLE_LABEL } from '../../config';
import { DEMO_ACCOUNTS } from '../../db/seed';
import { clientIp, createSession, destroySession, hashPassword, iterations, passwordProblem, verifyPassword } from '../../lib/auth';
import { audit, go, mod } from '../../lib/ctx';
import { siteInfo } from '../../lib/seo';
import { Turnstile, turnstileOk } from '../../lib/turnstile';
import { periodLabel, str, todayKST } from '../../lib/util';
import type { AppEnv, Course, Ctx } from '../../types';
import { Field, Public } from '../../views/ui';
import { Landing } from '../../views/landing';
import { MFA_TABLES, finishLogin, mfa } from './mfa';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const web = new Hono<AppEnv>();

function home(c: Ctx) {
  const u = c.get('user');
  return u?.role === 'trainee' ? '/me' : '/admin';
}

/* ---------- Landing ---------- */

web.get('/', async (c) => {
  if (c.get('user')) return c.redirect(home(c));
  if (!c.get('demo')) return c.redirect('/login');
  return c.html(<Landing demo={c.get('demo')} site={siteInfo(c)} protect={mod(c, 'protect')} />);
});

/* ---------- Guided tours (demo only) ---------- */

const TOUR_ACCOUNT: Record<string, { login: string; start: string }> = {
  admin: { login: 'demo-admin', start: '/admin' },
  instructor: { login: 'demo-teacher', start: '/admin' },
  trainee: { login: 'demo-trainee', start: '/me' },
};

async function startTour(c: Ctx, role: string) {
  const t = TOUR_ACCOUNT[role];
  if (!c.get('demo') || !t) return c.redirect('/');
  const u = await c.env.DB.prepare('SELECT id, tenant_id FROM users WHERE login_id = ?').bind(t.login).first<{ id: number; tenant_id: number }>();
  if (!u) return c.redirect('/');
  if (c.get('user')) await destroySession(c);
  await createSession(c, u.id, u.tenant_id);
  return c.redirect(t.start + '?tour=' + role, 303);
}

web.post('/tour/start', async (c) => {
  const f = await c.req.parseBody();
  return startTour(c, str(f.role, 20));
});

web.get('/tour/:role{admin|instructor|trainee}', (c) => startTour(c, c.req.param('role')));

/* ---------- Login ---------- */

web.get('/login', (c) => {
  if (c.get('user')) return c.redirect(home(c));
  const b = c.get('tenant').brand;
  return c.html(
    <Public c={c} title="로그인">
      <div class="card narrow">
        <h2>로그인</h2>
        {b.loginNotice ? <p class="notice">{b.loginNotice}</p> : null}
        <form method="post" action="/login" class="stack">
          <Field label="아이디">
            <input name="login_id" autocomplete="username" required maxlength={60} />
          </Field>
          <Field label="비밀번호">
            <input name="password" type="password" autocomplete="current-password" required maxlength={200} />
          </Field>
          <Turnstile c={c} />
          <button class="btn block">로그인</button>
        </form>
        {c.get('demo') ? (
          <p class="muted">
            데모 환경은 <a href="/#demo">데모 계정</a>으로 접속 바람.
          </p>
        ) : null}
        {mod(c, 'applicants') ? (
          <p class="muted">
            훈련과정 지원은 <a href="/apply">모집 과정</a> 화면 이용.
          </p>
        ) : null}
      </div>
    </Public>,
  );
});

web.post('/login', async (c) => {
  const f = await c.req.parseBody();
  const loginId = str(f.login_id, 60);
  const pw = typeof f.password === 'string' ? f.password : '';
  const db = c.env.DB;
  if (!(await turnstileOk(c, f))) return go(c, '/login', 'e:bot');
  const fails = await db
    .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'login.fail' AND target = ? AND created_at > datetime('now', '-15 minutes')")
    .bind(loginId)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= 5) return go(c, '/login', 'e:locked');
  // Same address trying many accounts (password spraying)
  const ipFails = await db
    .prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'login.fail' AND ip = ? AND created_at > datetime('now', '-15 minutes')")
    .bind(clientIp(c))
    .first<{ n: number }>();
  if ((ipFails?.n ?? 0) >= 30) return go(c, '/login', 'e:locked');
  const u = await db
    .prepare('SELECT id, tenant_id, role, password_hash, active FROM users WHERE login_id = ?')
    .bind(loginId)
    .first<{ id: number; tenant_id: number; role: string; password_hash: string; active: number }>();
  if (!u || !u.active || !(await verifyPassword(pw, u.password_hash))) {
    await audit(c, 'login.fail', loginId);
    return go(c, '/login', 'e:login');
  }
  return finishLogin(c, u, loginId);
});

web.post('/login/demo', async (c) => {
  if (!c.get('demo')) return c.redirect('/login');
  const f = await c.req.parseBody();
  const loginId = str(f.login_id, 60);
  const allowed = [...DEMO_ACCOUNTS.map((a) => a.login_id), 'nuri-trainee'];
  if (!allowed.includes(loginId)) return c.redirect('/');
  const u = await c.env.DB.prepare('SELECT id, tenant_id, role FROM users WHERE login_id = ?').bind(loginId).first<{ id: number; tenant_id: number; role: string }>();
  if (!u) return c.redirect('/');
  await createSession(c, u.id, u.tenant_id);
  return c.redirect(u.role === 'trainee' ? '/me' : '/admin', 303);
});

web.post('/logout', async (c) => {
  await destroySession(c);
  return c.redirect('/', 303);
});

/* ---------- First-run setup ---------- */

web.get('/setup', async (c) => {
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  if (n?.n || c.get('demo')) return c.redirect('/login');
  const hasToken = !!c.env.SETUP_TOKEN;
  return c.html(
    <Public c={c} title="최초 설치">
      <div class="card narrow">
        <h2>최초 설치</h2>
        <ul class="dash">
          <li>기관 정보와 첫 관리자 계정을 등록하는 화면임</li>
          <li>등록한 계정은 플랫폼 관리자 권한을 가지며 기관 추가 및 사용자 등록 가능</li>
          <li>설치 완료 후 이 화면은 다시 열리지 않음</li>
        </ul>
        {!hasToken ? (
          <div class="flash err">
            서버에 SETUP_TOKEN 값이 없음. Cloudflare 대시보드의 Workers 설정(Variables and Secrets) 또는 명령어
            <code>npx wrangler secret put SETUP_TOKEN</code>로 먼저 등록 바람.
          </div>
        ) : null}
        <form method="post" action="/setup" class="stack">
          <Field label="설치 토큰" hint="SETUP_TOKEN 으로 등록한 값">
            <input name="token" type="password" required />
          </Field>
          <Field label="기관명">
            <input name="org" required maxlength={60} placeholder="예: 한빛디지털훈련원" />
          </Field>
          <Field label="관리자 아이디">
            <input name="login_id" required maxlength={40} pattern="[A-Za-z0-9._\-]{4,40}" />
          </Field>
          <Field label="관리자 성명">
            <input name="name" required maxlength={30} />
          </Field>
          <Field label="비밀번호" hint="8자 이상, 영문과 숫자 포함">
            <input name="password" type="password" required minlength={8} autocomplete="new-password" />
          </Field>
          <button class="btn block">설치</button>
        </form>
      </div>
    </Public>,
  );
});

web.post('/setup', async (c) => {
  const db = c.env.DB;
  const n = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  if (n?.n || c.get('demo')) return c.redirect('/login');
  const f = await c.req.parseBody();
  if (!c.env.SETUP_TOKEN) return go(c, '/setup', 'e:notoken');
  if (str(f.token, 200) !== c.env.SETUP_TOKEN) return go(c, '/setup', 'e:token');
  const org = str(f.org, 60);
  const loginId = str(f.login_id, 40);
  const name = str(f.name, 30);
  const pw = typeof f.password === 'string' ? f.password : '';
  if (!org || !/^[A-Za-z0-9._-]{4,40}$/.test(loginId) || !name) return go(c, '/setup', 'e:invalid');
  if (passwordProblem(pw)) return go(c, '/setup', 'e:password');
  const brand = { ...DEFAULT_BRAND, orgName: org, shortName: org.slice(0, 2), certIssuer: `${org}장` };
  const t = await db
    .prepare('INSERT INTO tenants (slug, name, brand, policy, modules) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind('main', org, JSON.stringify(brand), JSON.stringify({ ...DEFAULT_POLICY, ...(POLICY_PRESETS.find((p) => p.key === c.env.POLICY_PRESET)?.values ?? {}) }), JSON.stringify(DEFAULT_MODULES))
    .first<{ id: number }>();
  const hash = await hashPassword(pw, iterations(c));
  const u = await db
    .prepare("INSERT INTO users (tenant_id, login_id, name, role, password_hash) VALUES (?, ?, ?, 'super', ?) RETURNING id")
    .bind(t!.id, loginId, name, hash)
    .first<{ id: number }>();
  await createSession(c, u!.id, t!.id);
  await db.prepare("INSERT INTO audit_logs (tenant_id, user_id, user_name, action, target, ip) VALUES (?, ?, ?, 'setup', ?, ?)").bind(t!.id, u!.id, name, org, clientIp(c)).run();
  return c.redirect('/admin/settings/brand?ok=created', 303);
});


/* ---------- Account (password change) ---------- */

web.get('/account', async (c) => {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  return c.html(
    <Public c={c} title="내 정보">
      <div class="card narrow">
        <h2>내 정보</h2>
        <ul class="dash">
          <li>아이디: {u.login_id}</li>
          <li>성명: {u.name}</li>
          <li>역할: {ROLE_LABEL[u.role]}</li>
          <li>소속: {c.get('tenant').brand.orgName}</li>
        </ul>
        {u.role !== 'trainee' && !c.get('demo') ? (
          <p>
            <a class="btn ghost sm" href="/account/mfa">
              2단계 인증(OTP) 설정
            </a>
          </p>
        ) : null}
        <h3>비밀번호 변경</h3>
        {c.get('demo') ? (
          <p class="muted">데모 계정은 비밀번호를 사용하지 않음</p>
        ) : (
          <form method="post" action="/account/password" class="stack">
            <Field label="현재 비밀번호">
              <input name="current" type="password" required autocomplete="current-password" />
            </Field>
            <Field label="새 비밀번호" hint="8자 이상, 영문과 숫자 포함">
              <input name="next" type="password" required minlength={8} autocomplete="new-password" />
            </Field>
            <button class="btn">변경</button>
          </form>
        )}
        <p>
          <a href={home(c)}>돌아가기</a>
        </p>
      </div>
    </Public>,
  );
});

web.post('/account/password', async (c) => {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  if (c.get('demo')) return go(c, '/account', 'e:demo');
  const f = await c.req.parseBody();
  const cur = typeof f.current === 'string' ? f.current : '';
  const next = typeof f.next === 'string' ? f.next : '';
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(u.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(cur, row.password_hash))) return go(c, '/account', 'e:login');
  if (passwordProblem(next)) return go(c, '/account', 'e:password');
  await c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(next, iterations(c)), u.id).run();
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(u.id, u.session_id).run();
  await audit(c, 'user.password', u.login_id);
  return go(c, '/account', 'pw');
});

/* ---------- Static assets ---------- */

web.get('/favicon.svg', (c) => {
  const p = c.get('tenant').brand.primary;
  const color = /^#[0-9a-fA-F]{6}$/.test(p) ? p : '#1f4fbf';
  c.header('Content-Type', 'image/svg+xml');
  c.header('Cache-Control', 'public, max-age=600');
  return c.body(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><path d="M9 9h4v14H9zM19 9h4v14h-4zM13 14h6v4h-6z" fill="#fff"/></svg>`);
});

export default defineModule({
  key: 'site',
  label: '공개 화면',
  desc: '첫 화면, 체험 안내, 로그인, 최초 설치, 내 정보',
  core: true,
  tables: MFA_TABLES,
  tableNames: ['user_mfa', 'login_challenges'],
  web,
});

web.route('/', mfa);
