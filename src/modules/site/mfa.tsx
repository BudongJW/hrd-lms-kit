/**
 * Staff two-step login (TOTP) and account security
 *
 *   /login/otp           second step after a correct password, for users with OTP turned on
 *   /account/mfa         set up OTP with an authenticator app, recovery codes, turn off
 *
 * 개인정보의 안전성 확보조치 기준 제6조②: staff reaching personal data from outside need an extra
 * factor such as OTP. Institutions can require it for every staff account in the policy screen.
 */
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { clientIp, createSession, randomToken, verifyPassword } from '../../lib/auth';
import { audit, go } from '../../lib/ctx';
import { newRecoveryCodes, newSecret, otpauthUri, sha256, verifyTotp } from '../../lib/totp';
import { str } from '../../lib/util';
import type { AppEnv, Ctx } from '../../types';
import { Field, Public } from '../../views/ui';

export const MFA_TABLES = [
  `CREATE TABLE IF NOT EXISTS user_mfa (
    user_id INTEGER PRIMARY KEY,
    secret TEXT NOT NULL,
    enabled_at TEXT,
    last_step INTEGER NOT NULL DEFAULT 0,
    recovery TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS login_challenges (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    tenant_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  )`,
];

interface MfaRow {
  user_id: number;
  secret: string;
  enabled_at: string | null;
  last_step: number;
  recovery: string;
}

const CHALLENGE_COOKIE = 'lms_otp';
const CHALLENGE_SECONDS = 300;

export async function mfaOf(c: Ctx, userId: number): Promise<MfaRow | null> {
  return c.env.DB.prepare('SELECT * FROM user_mfa WHERE user_id = ?').bind(userId).first<MfaRow>();
}

export async function mfaEnabled(c: Ctx, userId: number): Promise<boolean> {
  return !!(await mfaOf(c, userId))?.enabled_at;
}

/** After a correct password: either sign in, or start the OTP step */
export async function finishLogin(c: Ctx, u: { id: number; tenant_id: number; role: string }, loginId: string) {
  const db = c.env.DB;
  if (u.role !== 'trainee' && (await mfaEnabled(c, u.id))) {
    const id = randomToken(24);
    await db.batch([
      db.prepare('DELETE FROM login_challenges WHERE expires_at < ?').bind(Math.floor(Date.now() / 1000)),
      db.prepare('INSERT INTO login_challenges (id, user_id, tenant_id, expires_at) VALUES (?, ?, ?, ?)').bind(id, u.id, u.tenant_id, Math.floor(Date.now() / 1000) + CHALLENGE_SECONDS),
    ]);
    setCookie(c, CHALLENGE_COOKIE, id, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/login', maxAge: CHALLENGE_SECONDS });
    return c.redirect('/login/otp', 303);
  }
  await createSession(c, u.id, u.tenant_id);
  await db.prepare("INSERT INTO audit_logs (tenant_id, user_id, action, target, ip) VALUES (?, ?, 'login', ?, ?)").bind(u.tenant_id, u.id, loginId, clientIp(c)).run();
  return c.redirect(u.role === 'trainee' ? '/me' : '/admin', 303);
}

/** Checks a 6-digit code or a recovery code, and records the step so it cannot be reused */
async function checkCode(c: Ctx, row: MfaRow, code: string): Promise<'totp' | 'recovery' | null> {
  const clean = code.trim().toLowerCase();
  const step = await verifyTotp(row.secret, clean.replace(/\s/g, ''), row.last_step);
  if (step > 0) {
    await c.env.DB.prepare('UPDATE user_mfa SET last_step = ? WHERE user_id = ?').bind(step, row.user_id).run();
    return 'totp';
  }
  const hashes: string[] = JSON.parse(row.recovery || '[]');
  const h = await sha256(clean);
  if (clean.length >= 10 && hashes.includes(h)) {
    await c.env.DB.prepare('UPDATE user_mfa SET recovery = ? WHERE user_id = ?').bind(JSON.stringify(hashes.filter((x) => x !== h)), row.user_id).run();
    return 'recovery';
  }
  return null;
}

export const mfa = new Hono<AppEnv>();

mfa.get('/login/otp', async (c) => {
  if (!getCookie(c, CHALLENGE_COOKIE)) return c.redirect('/login');
  return c.html(
    <Public c={c} title="2단계 인증">
      <div class="card narrow">
        <h2>2단계 인증</h2>
        <p class="muted">인증 앱에 표시된 6자리 번호 입력. 휴대전화를 사용할 수 없으면 복구 코드 입력</p>
        <form method="post" action="/login/otp" class="stack">
          <Field label="인증 번호">
            <input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength={12} autofocus />
          </Field>
          <button class="btn block">확인</button>
        </form>
        <p class="small muted">5분 안에 입력하지 않으면 처음부터 다시 로그인 필요</p>
      </div>
    </Public>,
  );
});

mfa.post('/login/otp', async (c) => {
  const id = getCookie(c, CHALLENGE_COOKIE) ?? '';
  const db = c.env.DB;
  const ch = await db.prepare('SELECT * FROM login_challenges WHERE id = ?').bind(id).first<{ id: string; user_id: number; tenant_id: number; expires_at: number; attempts: number }>();
  if (!ch || ch.expires_at < Math.floor(Date.now() / 1000) || ch.attempts >= 5) {
    if (ch) await db.prepare('DELETE FROM login_challenges WHERE id = ?').bind(ch.id).run();
    deleteCookie(c, CHALLENGE_COOKIE, { path: '/login' });
    return go(c, '/login', 'e:otp_expired');
  }
  const f = await c.req.parseBody();
  const row = await mfaOf(c, ch.user_id);
  const u = await db.prepare('SELECT id, tenant_id, role, login_id, active FROM users WHERE id = ?').bind(ch.user_id).first<{ id: number; tenant_id: number; role: string; login_id: string; active: number }>();
  const how = row && u?.active ? await checkCode(c, row, str(f.code, 20)) : null;
  if (!how || !u) {
    await db.prepare('UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?').bind(ch.id).run();
    await db.prepare("INSERT INTO audit_logs (tenant_id, user_id, action, target, ip) VALUES (?, ?, 'login.fail.otp', ?, ?)").bind(ch.tenant_id, ch.user_id, u?.login_id ?? '', clientIp(c)).run();
    return go(c, '/login/otp', 'e:otp');
  }
  await db.prepare('DELETE FROM login_challenges WHERE id = ?').bind(ch.id).run();
  deleteCookie(c, CHALLENGE_COOKIE, { path: '/login' });
  await createSession(c, u.id, u.tenant_id);
  await db
    .prepare('INSERT INTO audit_logs (tenant_id, user_id, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(u.tenant_id, u.id, 'login', u.login_id, how === 'recovery' ? '복구 코드 사용' : 'OTP', clientIp(c))
    .run();
  return c.redirect('/admin', 303);
});

mfa.get('/account/mfa', async (c) => {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  if (u.role === 'trainee') return c.redirect('/account');
  let row = await mfaOf(c, u.id);
  if (!row) {
    await c.env.DB.prepare('INSERT INTO user_mfa (user_id, secret) VALUES (?, ?)').bind(u.id, newSecret()).run();
    row = await mfaOf(c, u.id);
  }
  const required = c.get('tenant').policy.mfaRequired;
  const issuer = c.get('tenant').brand.shortName || 'HRD LMS';
  return c.html(
    <Public c={c} title="2단계 인증 설정">
      <div class="card narrow">
        <h2>2단계 인증 (OTP)</h2>
        {row!.enabled_at ? (
          <>
            <p>
              <span class="tag g">사용 중</span> {row!.enabled_at.slice(0, 10)}부터
            </p>
            {required ? (
              <p class="muted">기관 정책상 직원 계정의 2단계 인증 필수. 해제는 관리자에게 초기화 요청</p>
            ) : (
              <form method="post" action="/account/mfa/disable" class="stack">
                <Field label="현재 비밀번호">
                  <input name="password" type="password" required autocomplete="current-password" />
                </Field>
                <Field label="인증 번호 또는 복구 코드">
                  <input name="code" required maxlength={12} autocomplete="one-time-code" />
                </Field>
                <button class="btn danger">2단계 인증 해제</button>
              </form>
            )}
          </>
        ) : (
          <>
            {required ? <div class="flash warn">기관 정책상 직원 계정의 2단계 인증 설정 필요. 설정 완료 후 관리 화면 이용 가능</div> : null}
            <ol class="dash">
              <li>휴대전화에 인증 앱 설치 (Google Authenticator, Microsoft Authenticator, 네이버 OTP 등)</li>
              <li>앱에서 아래 QR 코드 촬영, 또는 설정 키 직접 입력</li>
              <li>앱에 표시된 6자리 번호 입력 후 확인</li>
            </ol>
            <div class="mfa-qr" data-otpauth={otpauthUri(issuer, u.login_id, row!.secret)}></div>
            <p class="small">
              설정 키: <code data-allow-copy>{row!.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            </p>
            <form method="post" action="/account/mfa/enable" class="stack">
              <Field label="인증 번호 (6자리)">
                <input name="code" inputmode="numeric" pattern="[0-9]{6}" required maxlength={6} autocomplete="one-time-code" />
              </Field>
              <button class="btn">확인 및 사용 시작</button>
            </form>
            <script src="/assets/vendor/qrcode.js" defer></script>
            <script src="/assets/mfa.js?v=1" defer></script>
          </>
        )}
        <p>
          <a href="/account">내 정보로 돌아가기</a>
        </p>
      </div>
    </Public>,
  );
});

mfa.post('/account/mfa/enable', async (c) => {
  const u = c.get('user');
  if (!u || u.role === 'trainee') return c.redirect('/login');
  const row = await mfaOf(c, u.id);
  const f = await c.req.parseBody();
  if (!row || row.enabled_at) return c.redirect('/account/mfa');
  const step = await verifyTotp(row.secret, str(f.code, 6), row.last_step);
  if (step < 0) return go(c, '/account/mfa', 'e:otp');
  const codes = newRecoveryCodes();
  const hashes = await Promise.all(codes.map((x) => sha256(x)));
  await c.env.DB.prepare("UPDATE user_mfa SET enabled_at = datetime('now'), last_step = ?, recovery = ? WHERE user_id = ?").bind(step, JSON.stringify(hashes), u.id).run();
  await audit(c, 'account.mfa.on', u.login_id);
  // Shown once in this response only (never put in a URL)
  c.header('Cache-Control', 'no-store');
  return c.html(
    <Public c={c} title="2단계 인증 설정 완료">
      <div class="card narrow">
        <h2>2단계 인증 사용 시작</h2>
        <div class="notice">
          <strong>복구 코드 (지금 한 번만 표시)</strong>
          <p class="mono" data-allow-copy>
            {codes.map((x) => (
              <span style="display:inline-block;margin:2px 12px 2px 0">{x}</span>
            ))}
          </p>
          <p class="small">휴대전화 분실 시 로그인용. 각 코드는 한 번만 사용 가능. 인쇄하거나 안전한 곳에 보관 바람</p>
        </div>
        <p>
          <a class="btn" href="/admin">
            관리 화면으로 이동
          </a>
        </p>
      </div>
    </Public>,
  );
});

mfa.post('/account/mfa/disable', async (c) => {
  const u = c.get('user');
  if (!u || u.role === 'trainee') return c.redirect('/login');
  if (c.get('tenant').policy.mfaRequired) return go(c, '/account/mfa', 'e:perm');
  const f = await c.req.parseBody();
  const row = await mfaOf(c, u.id);
  const user = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(u.id).first<{ password_hash: string }>();
  const pwOk = !!user && (await verifyPassword(typeof f.password === 'string' ? f.password : '', user.password_hash));
  if (!row?.enabled_at || !pwOk || !(await checkCode(c, row, str(f.code, 20)))) return go(c, '/account/mfa', 'e:otp');
  await c.env.DB.prepare('DELETE FROM user_mfa WHERE user_id = ?').bind(u.id).run();
  await audit(c, 'account.mfa.off', u.login_id);
  return go(c, '/account', 'mfa_off');
});
