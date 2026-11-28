/** Self check-in and check-out from the trainee portal */
import { Hono } from 'hono';
import { LEAVE_KINDS, WEEKDAY_LABEL } from '../../config';
import { clientIp } from '../../lib/auth';
import { audit, daysFor, getCourse, go, mod, scheduleOf, statusMap, terms } from '../../lib/ctx';
import { allowance, judgeTimes, summarize, unitPeriods, weekday } from '../../lib/rules';
import { dateLabel, isDate, pct, str, timeKST, todayKST, won } from '../../lib/util';
import type { AppEnv, AttRow, Ctx, Trainee } from '../../types';
import { Badge, Card, Empty, Field, Meter, Public, Select, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const portal = new Hono<AppEnv>();

portal.post('/checkin', async (c) => {
  if (!mod(c, 'selfCheckin')) return go(c, '/me', 'e:perm');
  if (!ipAllowed(c)) return go(c, '/me', 'e:ip');
  const t = await me(c);
  if (!t || t.status !== '수강중') return go(c, '/me', 'e:perm');
  const course = (await getCourse(c, t.course_id))!;
  const d = todayKST();
  if (!c.get('demo') && !(await scheduleOf(c, course)).includes(d)) return go(c, '/me', 'e:noday');
  const now = timeKST();
  const st = judgeTimes(now, null, course.start_time, course.end_time, c.get('tenant').policy);
  await c.env.DB.prepare(
    `INSERT INTO attendance (course_id, trainee_id, date, status, check_in, source) VALUES (?, ?, ?, ?, ?, 'self')
     ON CONFLICT(trainee_id, date) DO NOTHING`,
  )
    .bind(course.id, t.id, d, st, now)
    .run();
  await audit(c, 'attendance.checkin', t.name, now);
  return go(c, '/me', 'checkin');
});

portal.post('/checkout', async (c) => {
  if (!mod(c, 'selfCheckin')) return go(c, '/me', 'e:perm');
  if (!ipAllowed(c)) return go(c, '/me', 'e:ip');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const course = (await getCourse(c, t.course_id))!;
  const d = todayKST();
  const row = await c.env.DB.prepare('SELECT * FROM attendance WHERE trainee_id = ? AND date = ?').bind(t.id, d).first<AttRow>();
  if (!row?.check_in || row.check_out) return go(c, '/me', 'e:invalid');
  const now = timeKST();
  const st = judgeTimes(row.check_in, now, course.start_time, course.end_time, c.get('tenant').policy);
  await c.env.DB.prepare("UPDATE attendance SET check_out = ?, status = ?, updated_at = datetime('now') WHERE trainee_id = ? AND date = ?").bind(now, st, t.id, d).run();
  await audit(c, 'attendance.checkout', t.name, now);
  return go(c, '/me', 'checkout');
});

export default defineModule({
  key: 'selfCheckin',
  label: '자가 입퇴실',
  desc: '훈련생 포털 입실 및 퇴실 버튼 (허용 IP 설정 가능)',
  requires: ['attendance'],
  portal,
});
