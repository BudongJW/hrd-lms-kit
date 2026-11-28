/** Per-request helpers: permissions, terminology, audit log, shared queries */
import { PERMS, type ModuleKey, type Perm } from '../config';
import type { AttRow, Course, Ctx, Trainee } from '../types';
import { clientIp } from './auth';
import { ipMatches } from './net';
import { noCheckout, trainingDays, weekday, type DayOverride } from './rules';
import { todayKST } from './util';
import { getModule } from '../modules';

export function can(c: Ctx, perm: Perm): boolean {
  const u = c.get('user');
  if (!u) return false;
  return PERMS[u.role].includes(perm);
}

/** Permission middleware */
export function need(perm: Perm, module?: ModuleKey) {
  return async (c: Ctx, next: () => Promise<void>) => {
    if (!can(c, perm)) return go(c, '/admin', 'e:perm');
    if (module && !mod(c, module)) return go(c, '/admin', 'e:perm');
    await next();
  };
}

/** Admin area guard: signed in and not a trainee */
export async function adminGuard(c: Ctx, next: () => Promise<void>) {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  if (u.role === 'trainee') return c.redirect('/me');
  const policy = c.get('tenant').policy;
  // Admin screens only from allowed addresses (개인정보의 안전성 확보조치 기준 제6조①)
  if (policy.adminIps && !ipMatches(clientIp(c), policy.adminIps)) return go(c, '/account', 'e:adminip');
  // Two-step login required for staff: send them to set it up first
  if (policy.mfaRequired && !c.get('demo')) {
    const m = await c.env.DB.prepare('SELECT enabled_at FROM user_mfa WHERE user_id = ?').bind(u.id).first<{ enabled_at: string | null }>();
    if (!m?.enabled_at) return go(c, '/account/mfa', 'e:mfa_required');
  }
  await next();
}

/** Trainee portal guard: signed in as a trainee */
export async function portalGuard(c: Ctx, next: () => Promise<void>) {
  const u = c.get('user');
  if (!u) return c.redirect('/login');
  if (u.role !== 'trainee') return c.redirect('/admin');
  await next();
}

/** Module is in this build and not switched off for the tenant (core modules are always on) */
export function mod(c: Ctx, key: ModuleKey): boolean {
  const m = getModule(key);
  if (!m) return false;
  if (m.core) return true;
  return c.get('tenant').modules[key] !== false;
}

export function terms(c: Ctx) {
  const b = c.get('tenant').brand;
  return { trainee: b.termTrainee, course: b.termCourse, instructor: b.termInstructor };
}

export function tid(c: Ctx): number {
  return c.get('tenant').id;
}

export function isDemo(c: Ctx): boolean {
  return c.get('demo');
}

export async function audit(c: Ctx, action: string, target = '', detail = ''): Promise<void> {
  const u = c.get('user');
  await c.env.DB.prepare(
    'INSERT INTO audit_logs (tenant_id, user_id, user_name, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(c.get('tenant')?.id ?? null, u?.id ?? null, u?.name ?? null, action, target.slice(0, 200), detail.slice(0, 500), clientIp(c))
    .run();
}

/** Redirect after save. ok/err codes map to messages in views/ui.tsx (MSG) */
export function go(c: Ctx, path: string, code: string, extra: Record<string, string | number> = {}) {
  const u = new URL(path, 'http://x');
  const key = code.startsWith('e:') ? 'err' : 'ok';
  u.searchParams.set(key, code.replace(/^e:/, ''));
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, String(v));
  return c.redirect(u.pathname + u.search, 303);
}

/* ---------- Queries ---------- */

const STATUS_ORDER = "CASE status WHEN '운영' THEN 0 WHEN '모집' THEN 1 ELSE 2 END";

export async function listCourses(c: Ctx): Promise<Course[]> {
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM courses WHERE tenant_id = ? ORDER BY ${STATUS_ORDER}, start_date DESC`,
  )
    .bind(tid(c))
    .all<Course>();
  return results;
}

export async function getCourse(c: Ctx, id: number | string | undefined): Promise<Course | null> {
  if (!id) return null;
  return c.env.DB.prepare('SELECT * FROM courses WHERE id = ? AND tenant_id = ?').bind(Number(id), tid(c)).first<Course>();
}

/** Course from ?course=, otherwise the first running course */
export async function resolveCourse(c: Ctx, filter?: (x: Course) => boolean) {
  const all = await listCourses(c);
  const courses = filter ? all.filter(filter) : all;
  const q = Number(c.req.query('course'));
  const course = courses.find((x) => x.id === q) ?? courses.find((x) => x.status === '운영') ?? courses[0] ?? null;
  return { courses, course };
}

export async function getTrainee(c: Ctx, id: number | string | undefined): Promise<Trainee | null> {
  if (!id) return null;
  return c.env.DB.prepare('SELECT * FROM trainees WHERE id = ? AND tenant_id = ?').bind(Number(id), tid(c)).first<Trainee>();
}

export async function traineesOf(c: Ctx, courseId: number): Promise<Trainee[]> {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM trainees WHERE course_id = ? AND tenant_id = ? ORDER BY CASE status WHEN '중도탈락' THEN 1 ELSE 0 END, name",
  )
    .bind(courseId, tid(c))
    .all<Trainee>();
  return results;
}

/** Scheduled training days (tenant holidays, course holidays, make-up days) */
export async function scheduleOf(c: Ctx, course: Course): Promise<string[]> {
  const { results } = await c.env.DB.prepare('SELECT date, is_holiday FROM course_days WHERE course_id = ?')
    .bind(course.id)
    .all<DayOverride>();
  const wd = course.weekdays.split(',').map(Number).filter((n) => n >= 0 && n <= 6);
  // only holidays and make-up days on non-training weekdays are overrides
  const overrides = results.filter((o) => o.is_holiday || !wd.includes(weekday(o.date)));
  return trainingDays(course.start_date, course.end_date, wd, c.get('tenant').policy.holidays, overrides);
}

/** Attendance per trainee: Map<trainee_id, Map<date, AttRow>> */
export async function attendanceOf(c: Ctx, courseId: number, from?: string, to?: string) {
  let sql = 'SELECT trainee_id, date, status, check_in, check_out, note, source FROM attendance WHERE course_id = ?';
  const args: (string | number)[] = [courseId];
  if (from) {
    sql += ' AND date >= ?';
    args.push(from);
  }
  if (to) {
    sql += ' AND date <= ?';
    args.push(to);
  }
  const { results } = await c.env.DB.prepare(sql).bind(...args).all<AttRow>();
  const map = new Map<number, Map<string, AttRow>>();
  for (const r of results) {
    if (!map.has(r.trainee_id)) map.set(r.trainee_id, new Map());
    map.get(r.trainee_id)!.set(r.date, r);
  }
  return map;
}

/**
 * Status per date as used for rates. A past day checked in with the trainee's own button but never checked out
 * counts as 결석: 운영규정 제34조② requires a check at the start and at the end of the day, and HRD-Net shows such
 * days as 결석. Staff entries and imports are taken as given.
 */
export function statusMap(rows: Map<string, AttRow> | undefined): Map<string, string> {
  const m = new Map<string, string>();
  const t0 = todayKST();
  if (rows) for (const [d, r] of rows) m.set(d, noCheckout(r, d, t0) ? '결석' : r.status);
  return m;
}


/** Dropouts and early employment count only up to their leaving date */
export function daysFor(days: string[], t: Pick<Trainee, 'dropped_at'>): string[] {
  return t.dropped_at ? days.filter((d) => d <= t.dropped_at!) : days;
}

export function today(): string {
  return todayKST();
}
