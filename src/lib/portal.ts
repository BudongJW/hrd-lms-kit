/** Trainee portal helpers shared by the portal, leave and self check-in modules */
import type { Ctx, Trainee } from '../types';
import { clientIp } from './auth';

/** The trainee record linked to the signed-in portal account */
export async function me(c: Ctx): Promise<Trainee | null> {
  return c.env.DB.prepare('SELECT * FROM trainees WHERE user_id = ? AND tenant_id = ? ORDER BY id DESC').bind(c.get('user')!.id, c.get('tenant').id).first<Trainee>();
}

/** Check the request IP against the tenant's allowed check-in prefixes */
export function ipAllowed(c: Ctx): boolean {
  const list = c.get('tenant').policy.checkinIps.split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return true;
  const ip = clientIp(c);
  return list.some((p) => ip === p || ip.startsWith(p));
}
