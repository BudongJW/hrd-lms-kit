/** Password hashing (PBKDF2-SHA256) and sessions */
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Role } from '../config';
import type { Ctx, SessionUser } from '../types';

const enc = new TextEncoder();
export const SESSION_COOKIE = 'lms_sid';
/** Over HTTPS the cookie uses the __Host- prefix: Secure, path=/ and no Domain are then enforced by the browser */
const secure = (c: Ctx) => new URL(c.req.url).protocol === 'https:';
const cookieName = (c: Ctx) => (secure(c) ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE);
const SESSION_HOURS = 12;

function b64(buf: ArrayBuffer | Uint8Array): string {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}

async function derive(pw: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(pw: string, iterations = 100000): Promise<string> {
  const it = Math.min(Math.max(iterations, 10000), 100000);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pw, salt, it);
  return `pbkdf2$${it}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, it, s, h] = stored.split('$');
  if (alg !== 'pbkdf2' || !it || !s || !h) return false;
  const hash = await derive(pw, unb64(s), Number(it));
  const expect = unb64(h);
  if (hash.length !== expect.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ expect[i];
  return diff === 0;
}

export function iterations(c: Ctx): number {
  return Number(c.env.PBKDF2_ITERATIONS) || 100000;
}

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Password rule: 8+ characters with letters and digits */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return '비밀번호는 8자 이상이어야 함';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '비밀번호는 영문과 숫자를 모두 포함해야 함';
  return null;
}

export async function createSession(c: Ctx, userId: number, tenantId: number): Promise<void> {
  const id = randomToken();
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString();
  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, tenant_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, userId, tenantId, expires, clientIp(c), (c.req.header('user-agent') ?? '').slice(0, 200))
    .run();
  await c.env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(userId).run();
  setCookie(c, cookieName(c), id, {
    httpOnly: true,
    secure: secure(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function loadSession(c: Ctx): Promise<SessionUser | null> {
  const sid = getCookie(c, cookieName(c));
  if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.tenant_id AS active_tenant_id, s.expires_at, s.created_at AS session_created,
            u.id, u.tenant_id, u.login_id, u.name, u.role, u.active
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
  )
    .bind(sid)
    .first<{
      session_id: string;
      active_tenant_id: number;
      expires_at: string;
      session_created: string;
      id: number;
      tenant_id: number;
      login_id: string;
      name: string;
      role: Role;
      active: number;
    }>();
  if (!row || !row.active || row.expires_at < new Date().toISOString()) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    login_id: row.login_id,
    name: row.name,
    role: row.role,
    session_id: row.session_id,
    active_tenant_id: row.role === 'super' ? row.active_tenant_id : row.tenant_id,
    session_created: row.session_created,
    session_expires: row.expires_at,
  };
}

export async function destroySession(c: Ctx): Promise<void> {
  const sid = getCookie(c, cookieName(c));
  if (sid) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
  deleteCookie(c, cookieName(c), { path: '/', secure: secure(c) });
}

export function clientIp(c: Ctx): string {
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
}
