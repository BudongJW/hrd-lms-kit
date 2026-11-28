/**
 * Cloudflare Turnstile (optional bot check on the login and application forms)
 *
 * Enabled only when both TURNSTILE_SITE_KEY (var) and TURNSTILE_SECRET (secret) are set,
 * and never in demo mode. Create a widget in the Cloudflare dashboard (Turnstile > Add widget)
 * for your hostname, then:
 *   npx wrangler secret put TURNSTILE_SECRET
 */
import type { FC } from 'hono/jsx';
import { clientIp } from './auth';
import type { Ctx } from '../types';

export const turnstileOn = (c: Ctx): boolean => !!(c.env.TURNSTILE_SITE_KEY && c.env.TURNSTILE_SECRET) && !c.get('demo');

export const Turnstile: FC<{ c: Ctx }> = ({ c }) =>
  turnstileOn(c) ? (
    <>
      <div class="cf-turnstile" data-sitekey={c.env.TURNSTILE_SITE_KEY} data-language="ko" data-theme="light"></div>
      <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
    </>
  ) : null;

/** true when the check is off or the token is valid */
export async function turnstileOk(c: Ctx, form: Record<string, unknown>): Promise<boolean> {
  if (!turnstileOn(c)) return true;
  const token = typeof form['cf-turnstile-response'] === 'string' ? form['cf-turnstile-response'] : '';
  if (!token || token.length > 2048) return false;
  const body = new FormData();
  body.append('secret', c.env.TURNSTILE_SECRET!);
  body.append('response', token);
  const ip = clientIp(c);
  if (ip) body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const j = (await res.json()) as { success?: boolean };
    return j.success === true;
  } catch {
    return false; // fail closed: a broken check must not let bots through
  }
}
