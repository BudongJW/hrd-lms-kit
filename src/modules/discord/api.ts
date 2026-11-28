/**
 * Discord over HTTP only (no Gateway connection, so it runs on Cloudflare Workers and the Node server alike)
 *
 * - REST API v10 with the bot token: roles, channel messages, slash-command registration
 * - Webhooks: channel messages without a bot
 * - OAuth2 authorization code grant (identify, guilds.join): link a trainee's account and add them to the server
 * - Interactions endpoint: Ed25519 signature check on X-Signature-Ed25519 over X-Signature-Timestamp + raw body
 *
 * References: https://docs.discord.com/developers/interactions/overview,
 * https://docs.discord.com/developers/topics/oauth2, https://docs.discord.com/developers/resources/guild,
 * https://docs.discord.com/developers/topics/rate-limits
 */

export interface DiscordEnv {
  DISCORD_APP_ID?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** API base, normally https://discord.com/api/v10 (overridable for tests or an egress proxy) */
  DISCORD_API?: string;
}

export const apiBase = (env: DiscordEnv) => (env.DISCORD_API || 'https://discord.com/api/v10').replace(/\/$/, '');
export const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';

/** Permissions the bot asks for when invited: view channels, send messages, embed links, manage roles, create invite (needed to add members) */
export const BOT_PERMISSIONS = (1n << 0n) | (1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 28n);

export function inviteUrl(appId: string): string {
  return `${AUTHORIZE_URL}?client_id=${encodeURIComponent(appId)}&scope=bot%20applications.commands&permissions=${BOT_PERMISSIONS}`;
}

export function authorizeUrl(appId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: appId, response_type: 'code', redirect_uri: redirectUri, scope: 'identify guilds.join', state, prompt: 'consent' });
  return `${AUTHORIZE_URL}?${q}`;
}

export class DiscordError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const hexToBytes = (hex: string) => {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/** True when the request really comes from Discord (Ed25519 over timestamp + body) */
export async function verifyInteraction(publicKeyHex: string, signatureHex: string | null | undefined, timestamp: string | null | undefined, body: string): Promise<boolean> {
  if (!signatureHex || !timestamp) return false;
  const key = hexToBytes(publicKeyHex);
  const sig = hexToBytes(signatureHex);
  if (!key || key.length !== 32 || !sig || sig.length !== 64) return false;
  try {
    const k = await crypto.subtle.importKey('raw', key, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, sig, new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

/**
 * Bot request. Honors one 429 with a short wait (Discord asks clients to read retry_after rather than hard-code limits).
 * Returns the parsed JSON body, or null for 204.
 */
export async function botRequest<T = unknown>(env: DiscordEnv, method: string, path: string, body?: unknown): Promise<T | null> {
  if (!env.DISCORD_BOT_TOKEN) throw new DiscordError(0, '봇 토큰(DISCORD_BOT_TOKEN)이 설정되지 않았음');
  const send = () =>
    fetch(apiBase(env) + path, {
      method,
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'User-Agent': 'DiscordBot (https://github.com/BudongJW/hrd-lms-kit, 1)',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  let res = await send();
  if (res.status === 429) {
    const j = (await res.json().catch(() => ({}))) as { retry_after?: number };
    const wait = Math.min(Number(j.retry_after) || 1, 2);
    await new Promise((r) => setTimeout(r, wait * 1000));
    res = await send();
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) throw new DiscordError(res.status, discordMessage(res.status, text));
  return text ? (JSON.parse(text) as T) : null;
}

/** Korean explanation for the errors staff will actually meet */
function discordMessage(status: number, text: string): string {
  let code = 0;
  let msg = text.slice(0, 160);
  try {
    const j = JSON.parse(text) as { code?: number; message?: string };
    code = j.code ?? 0;
    msg = j.message ?? msg;
  } catch {
    /* not JSON */
  }
  if (status === 401) return '봇 토큰이 올바르지 않음';
  if (code === 50013) return '봇 권한 부족 (역할 관리 권한, 또는 봇 역할이 대상 역할보다 위에 있어야 함)';
  if (code === 50001) return '봇이 채널 또는 서버에 접근할 수 없음';
  if (code === 10004) return '서버 ID가 올바르지 않거나 봇이 서버에 없음';
  if (code === 10003) return '채널 ID가 올바르지 않음';
  if (code === 10011) return '역할 ID가 올바르지 않음';
  if (code === 10007) return '서버에 없는 사용자';
  if (status === 429) return '디스코드 요청 한도 초과. 잠시 후 다시 시도 바람';
  return `디스코드 오류 ${status}: ${msg}`;
}

/** Message through a webhook URL (no bot needed) */
export async function postWebhook(url: string, payload: MessagePayload): Promise<void> {
  if (!/^https:\/\/(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(url) && !url.startsWith('http://127.0.0.1'))
    throw new DiscordError(0, '웹후크 주소 형식이 올바르지 않음');
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
  if (!res.ok && res.status !== 204) throw new DiscordError(res.status, discordMessage(res.status, await res.text()));
}

export interface MessagePayload {
  content: string;
  allowed_mentions: { parse: string[] };
  flags?: number;
}

/** OAuth2: code to user. The access token is used once to add the member and then dropped */
export async function exchangeCode(env: DiscordEnv, code: string, redirectUri: string): Promise<{ accessToken: string; user: { id: string; username: string; global_name?: string | null } }> {
  if (!env.DISCORD_APP_ID || !env.DISCORD_CLIENT_SECRET) throw new DiscordError(0, 'DISCORD_APP_ID 또는 DISCORD_CLIENT_SECRET 미설정');
  const res = await fetch(`${apiBase(env)}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${btoa(`${env.DISCORD_APP_ID}:${env.DISCORD_CLIENT_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
    signal: AbortSignal.timeout(10000),
  });
  const tok = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !tok.access_token) throw new DiscordError(res.status, `디스코드 인증 실패 (${tok.error ?? res.status})`);
  const me = await fetch(`${apiBase(env)}/users/@me`, { headers: { Authorization: `Bearer ${tok.access_token}` }, signal: AbortSignal.timeout(10000) });
  if (!me.ok) throw new DiscordError(me.status, '디스코드 사용자 정보를 읽을 수 없음');
  return { accessToken: tok.access_token, user: (await me.json()) as { id: string; username: string; global_name?: string | null } };
}

/** Slash commands (names localized to Korean; Hangul has no case, so it passes Discord's lowercase rule) */
export const COMMANDS = [
  {
    name: 'attendance',
    name_localizations: { ko: '출석' },
    description: 'My attendance rate and how many absences are left',
    description_localizations: { ko: '내 출석률과 기준까지 남은 결석 일수' },
    type: 1,
  },
  { name: 'notices', name_localizations: { ko: '공지' }, description: 'Latest notices', description_localizations: { ko: '최근 공지사항' }, type: 1 },
  { name: 'link', name_localizations: { ko: '계정연결' }, description: 'How to link your account', description_localizations: { ko: '디스코드 계정 연결 방법' }, type: 1 },
];
