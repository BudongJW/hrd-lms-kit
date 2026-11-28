/**
 * Discord community: course roles, notices, staff alerts and slash commands
 *
 * Two levels, so an institution can start small:
 * 1. Webhooks only: paste a channel webhook URL and notices and the morning staff alert are posted there
 * 2. Bot: trainees link their Discord account from the portal (OAuth2 identify + guilds.join), are added to the
 *    server with their cohort role, lose it when they drop out (alumni role on completion), and can ask the bot
 *    /출석 (their own rate and how many absences are left) and /공지 (latest notices). Replies are visible only to them.
 *
 * Discord is an overseas service, so linking needs the trainee's consent (개인정보 보호법 제28조의8), names in
 * staff alerts are masked by default, and attendance is never posted to a shared channel. Check-in through Discord
 * is deliberately not offered: the request comes from Discord's servers, so the check-in place cannot be verified.
 */
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { audit, daysFor, getCourse, go, isDemo, listCourses, mod, need, scheduleOf, statusMap, tid, today } from '../../lib/ctx';
import { me } from '../../lib/portal';
import { summarize, unitPeriods } from '../../lib/rules';
import { courseStats } from '../../lib/stats';
import { tenantById } from '../../lib/tenant';
import { dateLabel, str } from '../../lib/util';
import type { AppEnv, Ctx, Env, Tenant } from '../../types';
import { Badge, Card, Empty, Field, Public, Shell } from '../../views/ui';
import { hasTable } from '../index';
import { defineModule } from '../types';
import { COMMANDS, DiscordError, authorizeUrl, botRequest, exchangeCode, inviteUrl, postWebhook, verifyInteraction } from './api';
import { noticeText, outlook, outlookText, splitMessage, staffDigest, type DigestInput } from './messages';

const admin = new Hono<AppEnv>();
const portal = new Hono<AppEnv>();
const web = new Hono<AppEnv>();

type Settings = {
  tenant_id: number;
  guild_id: string | null;
  staff_channel_id: string | null;
  notice_channel_id: string | null;
  alumni_role_id: string | null;
  staff_webhook: string | null;
  notice_webhook: string | null;
  invite_url: string | null;
  mask_names: number;
  digest: number;
};
type CourseMap = { course_id: number; role_id: string | null; channel_id: string | null };
type Link = { trainee_id: number; tenant_id: number; discord_user_id: string; discord_name: string; consent_at: string; linked_at: string; synced_at: string | null; sync_error: string | null };

const snowflake = (v: unknown) => {
  const s = str(v, 25).trim();
  return /^\d{15,22}$/.test(s) ? s : null;
};

async function settingsOf(env: Env, tenantId: number): Promise<Settings | null> {
  return env.DB.prepare('SELECT * FROM discord_settings WHERE tenant_id = ?').bind(tenantId).first<Settings>();
}

function readiness(env: Env, s: Settings | null) {
  return {
    bot: !!env.DISCORD_BOT_TOKEN,
    oauth: !!(env.DISCORD_APP_ID && env.DISCORD_CLIENT_SECRET && env.DISCORD_BOT_TOKEN && s?.guild_id),
    commands: !!(env.DISCORD_APP_ID && env.DISCORD_PUBLIC_KEY && env.DISCORD_BOT_TOKEN && s?.guild_id),
    staff: !!((env.DISCORD_BOT_TOKEN && s?.staff_channel_id) || s?.staff_webhook),
    notice: !!((env.DISCORD_BOT_TOKEN && s?.notice_channel_id) || s?.notice_webhook),
  };
}

async function log(env: Env, tenantId: number, kind: string, target: string, ok: boolean, detail = '') {
  await env.DB.prepare('INSERT INTO discord_log (tenant_id, kind, target, ok, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(tenantId, kind, target.slice(0, 120), ok ? 1 : 0, detail.slice(0, 300))
    .run()
    .catch(() => undefined);
}

/** Posts text to a channel through the bot, or to a webhook when there is no bot or channel */
async function sendText(env: Env, s: Settings, where: { channelId?: string | null; webhook?: string | null }, text: string): Promise<void> {
  for (const part of splitMessage(text).slice(0, 3)) {
    const payload = { content: part, allowed_mentions: { parse: [] as string[] } };
    if (env.DISCORD_BOT_TOKEN && where.channelId) await botRequest(env, 'POST', `/channels/${where.channelId}/messages`, payload);
    else if (where.webhook) await postWebhook(where.webhook, payload);
    else throw new DiscordError(0, '보낼 채널 또는 웹후크가 설정되지 않았음');
  }
}

/** Runs work after the response when the platform allows it */
function later(c: Ctx, p: Promise<unknown>) {
  const safe = p.catch((e) => console.error('discord', e));
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    void safe;
  }
}

/* ---------- Roles ---------- */

const KEEP_ROLE = ['수강중', '수료', '조기취업'];
const ALUMNI = ['수료', '조기취업'];

/** Gives a linked trainee the roles their status calls for: cohort role while enrolled or completed, alumni role after completion */
export async function syncTrainee(env: Env, tenantId: number, traineeId: number): Promise<{ ok: boolean; detail: string }> {
  const link = await env.DB.prepare('SELECT * FROM discord_links WHERE trainee_id = ? AND tenant_id = ?').bind(traineeId, tenantId).first<Link>();
  if (!link) return { ok: true, detail: '연결 안 됨' };
  const s = await settingsOf(env, tenantId);
  const t = await env.DB.prepare('SELECT status, course_id FROM trainees WHERE id = ?').bind(traineeId).first<{ status: string; course_id: number }>();
  if (!s?.guild_id || !env.DISCORD_BOT_TOKEN || !t) return { ok: false, detail: '봇 또는 서버 미설정' };
  const map = await env.DB.prepare('SELECT * FROM discord_courses WHERE course_id = ?').bind(t.course_id).first<CourseMap>();
  const base = `/guilds/${s.guild_id}/members/${link.discord_user_id}/roles`;
  const steps: [string, string | null | undefined, boolean][] = [
    ['과정 역할', map?.role_id, KEEP_ROLE.includes(t.status)],
    ['수료생 역할', s.alumni_role_id, ALUMNI.includes(t.status)],
  ];
  const done: string[] = [];
  try {
    for (const [label, role, want] of steps) {
      if (!role) continue;
      await botRequest(env, want ? 'PUT' : 'DELETE', `${base}/${role}`);
      done.push(`${label} ${want ? '부여' : '회수'}`);
    }
    await env.DB.prepare("UPDATE discord_links SET synced_at = datetime('now'), sync_error = NULL WHERE trainee_id = ?").bind(traineeId).run();
    return { ok: true, detail: done.join(', ') || '바꿀 역할 없음' };
  } catch (e) {
    const msg = (e as Error).message;
    await env.DB.prepare('UPDATE discord_links SET sync_error = ? WHERE trainee_id = ?').bind(msg.slice(0, 200), traineeId).run();
    return { ok: false, detail: msg };
  }
}

/** Call after a trainee's status changes (other modules use this) */
export function discordStatusChanged(c: Ctx, traineeId: number) {
  if (!mod(c, 'discord') || isDemo(c) || !c.env.DISCORD_BOT_TOKEN) return;
  later(
    c,
    syncTrainee(c.env, tid(c), traineeId).then((r) => log(c.env, tid(c), 'role', `trainee:${traineeId}`, r.ok, r.detail)),
  );
}

/** Posts a notice to the course channel (or the default notice channel). Used by the notices module */
export async function postNotice(c: Ctx, n: { title: string; body: string; courseId: number | null }): Promise<string | null> {
  if (!mod(c, 'discord')) return null;
  if (isDemo(c)) return '데모 환경에서는 디스코드로 보내지 않음';
  const s = await settingsOf(c.env, tid(c));
  if (!s) return '디스코드 설정 없음';
  const map = n.courseId ? await c.env.DB.prepare('SELECT * FROM discord_courses WHERE course_id = ?').bind(n.courseId).first<CourseMap>() : null;
  const course = n.courseId ? await getCourse(c, n.courseId) : null;
  const text = noticeText({ org: c.get('tenant').brand.orgName, course: course ? `${course.name} ${course.cohort}` : null, title: n.title, body: n.body, url: `${origin(c)}/me` });
  try {
    await sendText(c.env, s, { channelId: map?.channel_id || s.notice_channel_id, webhook: s.notice_webhook }, text);
    await log(c.env, tid(c), 'notice', n.title, true);
    return null;
  } catch (e) {
    await log(c.env, tid(c), 'notice', n.title, false, (e as Error).message);
    return (e as Error).message;
  }
}

const origin = (c: Ctx) => (c.env.SITE_URL || new URL(c.req.url).origin).replace(/\/$/, '');

/* ---------- Staff digest ---------- */

/** Minimal request context for scheduled jobs (helpers only read env and the tenant) */
function jobCtx(env: Env, tenant: Tenant): Ctx {
  return { env, get: (k: string) => (k === 'tenant' ? tenant : k === 'demo' ? env.DEMO_MODE === 'true' : null), req: { query: () => undefined } } as unknown as Ctx;
}

export async function buildDigest(c: Ctx, s: Settings | null): Promise<string> {
  const t0 = today();
  const db = c.env.DB;
  const policy = c.get('tenant').policy;
  const running = (await listCourses(c)).filter((x) => x.status === '운영');
  const nowMin = (() => {
    const d = new Date(Date.now() + 9 * 3600e3);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  })();
  const courses: DigestInput['courses'] = [];
  for (const course of running) {
    const st = await courseStats(c, course, t0);
    const startMin = Number(course.start_time.slice(0, 2)) * 60 + Number(course.start_time.slice(3, 5)) + (policy.graceMinutes || 0);
    const trainingToday = st.days.includes(t0);
    const notCheckedIn =
      trainingToday && nowMin >= startMin
        ? st.stats.filter((x) => x.t.status === '수강중' && !st.att.get(x.t.id)?.get(t0)?.check_in && !['공가', '결석'].includes(st.att.get(x.t.id)?.get(t0)?.status ?? '')).map((x) => x.t.name)
        : [];
    courses.push({ name: `${course.name} ${course.cohort}`, trainingToday, notCheckedIn, risks: st.risks.slice(0, 10).map((r) => ({ name: r.t.name, reason: r.risk ?? '' })) });
  }
  const evidence = hasTable('evidence_files')
    ? ((await db.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE tenant_id = ? AND status = '제출' AND storage != 'pending'").bind(tid(c)).first<{ n: number }>())?.n ?? 0)
    : 0;
  const soon = new Date(Date.parse(t0 + 'T00:00:00Z') + 3 * 864e5).toISOString().slice(0, 10);
  const casesDue = hasTable('case_steps')
    ? (
        await db
          .prepare(
            `SELECT t.name, s.due FROM case_steps s JOIN cases k ON k.id = s.case_id JOIN trainees t ON t.id = k.trainee_id
              WHERE k.tenant_id = ? AND k.state = '진행' AND s.step = 'warning' AND s.due IS NOT NULL AND s.due <= ?
                AND NOT EXISTS (SELECT 1 FROM case_steps r WHERE r.case_id = k.id AND r.step = 'review')`,
          )
          .bind(tid(c), soon)
          .all<{ name: string; due: string }>()
      ).results.map((r) => ({ name: r.name, step: '개선 여부 판단', due: r.due }))
    : [];
  const privacyDue = hasTable('privacy_requests')
    ? (await db.prepare("SELECT kind, due_at AS due FROM privacy_requests WHERE tenant_id = ? AND status IN ('접수', '처리중') AND due_at <= ?").bind(tid(c), soon).all<{ kind: string; due: string }>()).results
    : [];
  return staffDigest({ org: c.get('tenant').brand.orgName, date: t0, courses, evidenceWaiting: evidence, casesDue, privacyDue, mask: s ? !!s.mask_names : true });
}

/** Cron for the staff digest: 00:40 UTC (09:40 KST), Monday to Friday. Also in wrangler.jsonc */
export const DIGEST_CRON = '40 0 * * 1-5';

/** Weekday morning job (cron 40 0 * * 1-5, 09:40 KST): send the digest for every institution that turned it on */
export async function sendDigests(env: Env): Promise<number> {
  if (env.DEMO_MODE === 'true' || !hasTable('discord_settings')) return 0;
  const { results } = await env.DB.prepare('SELECT * FROM discord_settings WHERE digest = 1').all<Settings>();
  let sent = 0;
  for (const s of results) {
    const tenant = await tenantById(env.DB, s.tenant_id);
    if (!tenant || tenant.modules.discord === false || !readiness(env, s).staff) continue;
    try {
      await sendText(env, s, { channelId: s.staff_channel_id, webhook: s.staff_webhook }, await buildDigest(jobCtx(env, tenant), s));
      await log(env, s.tenant_id, 'digest', 'staff', true);
      sent++;
    } catch (e) {
      await log(env, s.tenant_id, 'digest', 'staff', false, (e as Error).message);
    }
  }
  return sent;
}

/* ---------- Admin ---------- */

admin.get('/discord', need('settings.admin', 'discord'), async (c) => {
  const db = c.env.DB;
  const demo = isDemo(c);
  const s = await settingsOf(c.env, tid(c));
  const r = readiness(c.env, s);
  const courses = (await listCourses(c)).filter((x) => x.status !== '종료');
  const [{ results: maps }, { results: links }, { results: logs }] = await Promise.all([
    db.prepare('SELECT * FROM discord_courses WHERE tenant_id = ?').bind(tid(c)).all<CourseMap>(),
    db
      .prepare('SELECT l.*, t.name, t.status, c.name AS course_name, c.cohort FROM discord_links l JOIN trainees t ON t.id = l.trainee_id JOIN courses c ON c.id = t.course_id WHERE l.tenant_id = ? ORDER BY c.id, t.name')
      .bind(tid(c))
      .all<Link & { name: string; status: string; course_name: string; cohort: string }>(),
    db.prepare('SELECT * FROM discord_log WHERE tenant_id = ? ORDER BY id DESC LIMIT 15').bind(tid(c)).all<{ kind: string; target: string; ok: number; detail: string | null; created_at: string }>(),
  ]);
  const map = new Map(maps.map((m) => [m.course_id, m]));
  const digest = await buildDigest(c, s);
  const env = c.env;
  const Check = ({ ok, label }: { ok: boolean; label: string }) => (
    <li>
      <Badge s={ok ? '준비됨' : '미설정'} tone={ok ? 'g' : 'n'} /> {label}
    </li>
  );
  const masked = (u: string | null) => (u ? `${u.slice(0, 45)}…` : '');
  return c.html(
    <Shell c={c} title="디스코드 커뮤니티" sub="과정별 역할, 공지 게시, 운영진 아침 알림, 교육생 명령어(/출석, /공지)">
      {demo ? <p class="flash warn">데모 환경: 실제 디스코드로 보내지 않음. 아래 미리보기로 내용 확인 가능</p> : null}
      <div class="grid-side">
        <div>
          <Card title="연결 상태">
            <ul class="plain">
              <Check ok={!!env.DISCORD_BOT_TOKEN} label="봇 토큰 (DISCORD_BOT_TOKEN)" />
              <Check ok={!!env.DISCORD_APP_ID} label="애플리케이션 ID (DISCORD_APP_ID)" />
              <Check ok={!!env.DISCORD_PUBLIC_KEY} label="공개 키 (DISCORD_PUBLIC_KEY), 명령어용" />
              <Check ok={!!env.DISCORD_CLIENT_SECRET} label="클라이언트 시크릿 (DISCORD_CLIENT_SECRET), 계정 연결용" />
              <Check ok={!!s?.guild_id} label="서버 ID" />
            </ul>
            <ul class="dash small">
              <li>웹후크만 쓰는 경우: 서버 키 없이 아래에 웹후크 주소만 넣으면 공지와 운영 알림 게시 가능</li>
              <li>계정 연결과 역할: {r.oauth ? '사용 가능' : '봇 토큰, 앱 ID, 클라이언트 시크릿, 서버 ID 필요'}</li>
              <li>명령어: {r.commands ? '사용 가능 (아래에서 등록)' : '앱 ID, 공개 키, 봇 토큰, 서버 ID 필요'}</li>
              <li>
                명령어 수신 주소 (Interactions Endpoint URL): <code>{origin(c)}/discord/interactions</code>
              </li>
              <li>
                계정 연결 리디렉션 주소 (OAuth2 Redirect): <code>{origin(c)}/discord/oauth</code>
              </li>
              {env.DISCORD_APP_ID ? (
                <li>
                  <a href={inviteUrl(env.DISCORD_APP_ID)} target="_blank" rel="noopener">
                    봇을 서버에 초대
                  </a>{' '}
                  (채널 보기, 메시지 보내기, 링크 미리보기, 역할 관리, 초대 만들기 권한)
                </li>
              ) : null}
            </ul>
            <div class="row-actions">
              <form method="post" action="/admin/discord/check" class="inline">
                <button class="btn ghost sm" disabled={demo || !r.bot || !s?.guild_id}>
                  서버 연결 확인
                </button>
              </form>
              <form method="post" action="/admin/discord/commands" class="inline">
                <button class="btn ghost sm" disabled={demo || !r.commands}>
                  명령어 등록
                </button>
              </form>
              <form method="post" action="/admin/discord/digest" class="inline">
                <button class="btn ghost sm" disabled={demo || !r.staff}>
                  운영 알림 지금 보내기
                </button>
              </form>
            </div>
          </Card>

          <Card title="과정별 역할과 채널">
            {courses.length === 0 ? (
              <Empty>모집 중이거나 운영 중인 과정 없음</Empty>
            ) : (
              <form method="post" action="/admin/discord/courses">
                <div class="table-wrap">
                  <table class="dense">
                    <thead>
                      <tr>
                        <th>과정</th>
                        <th>역할 ID</th>
                        <th>공지 채널 ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {courses.map((x) => (
                        <tr>
                          <td class="small">
                            {x.name} {x.cohort}
                          </td>
                          <td>
                            <input name={`role_${x.id}`} value={map.get(x.id)?.role_id ?? ''} inputMode="numeric" maxlength={22} aria-label={`${x.name} 역할 ID`} />
                          </td>
                          <td>
                            <input name={`channel_${x.id}`} value={map.get(x.id)?.channel_id ?? ''} inputMode="numeric" maxlength={22} aria-label={`${x.name} 채널 ID`} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div class="row-actions">
                  <button class="btn sm">저장</button>
                </div>
              </form>
            )}
            <p class="hint">디스코드 개발자 모드에서 역할이나 채널을 오른쪽 클릭해 ID 복사. 봇의 역할이 과정 역할보다 위에 있어야 역할을 줄 수 있음</p>
          </Card>

          <Card title={`연결한 ${'교육생'} ${links.length}명`} right={<form method="post" action="/admin/discord/sync" class="inline"><button class="btn ghost sm" disabled={demo || !r.bot}>역할 일괄 동기화</button></form>}>
            {links.length === 0 ? (
              <Empty>아직 연결한 교육생 없음. 교육생 포털의 디스코드 연결 메뉴에서 연결</Empty>
            ) : (
              <table class="dense">
                <tbody>
                  {links.map((l) => (
                    <tr>
                      <td class="nowrap">
                        <a href={`/admin/trainees/${l.trainee_id}`}>{l.name}</a> <span class="muted small">{l.status}</span>
                      </td>
                      <td class="small">{l.discord_name}</td>
                      <td class="small nowrap">{l.sync_error ? <span class="tag r" title={l.sync_error}>동기화 실패</span> : l.synced_at ? `동기화 ${dateLabel(l.synced_at)}` : '미동기화'}</td>
                      <td>
                        <form method="post" action={`/admin/discord/links/${l.trainee_id}/delete`} class="inline" data-confirm="연결을 해제함. 디스코드 역할은 그대로 남음">
                          <button class="btn ghost sm">해제</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div>
          <Card title="설정">
            <form method="post" action="/admin/discord/settings" class="stack">
              <Field label="서버 ID">
                <input name="guild_id" value={s?.guild_id ?? ''} inputMode="numeric" maxlength={22} />
              </Field>
              <Field label="운영진 채널 ID" hint="아침 알림을 받을 비공개 채널">
                <input name="staff_channel_id" value={s?.staff_channel_id ?? ''} inputMode="numeric" maxlength={22} />
              </Field>
              <Field label="기본 공지 채널 ID" hint="과정 채널이 없을 때 공지를 올릴 채널">
                <input name="notice_channel_id" value={s?.notice_channel_id ?? ''} inputMode="numeric" maxlength={22} />
              </Field>
              <Field label="수료생 역할 ID (선택)">
                <input name="alumni_role_id" value={s?.alumni_role_id ?? ''} inputMode="numeric" maxlength={22} />
              </Field>
              <Field label="운영진 웹후크 (봇 없이 사용할 때)" hint={s?.staff_webhook ? `저장됨: ${masked(s.staff_webhook)} (비우면 유지, 지우려면 delete 입력)` : '채널 설정, 연동, 웹후크에서 만든 주소'}>
                <input name="staff_webhook" type="password" autocomplete="off" maxlength={200} />
              </Field>
              <Field label="공지 웹후크 (봇 없이 사용할 때)" hint={s?.notice_webhook ? `저장됨: ${masked(s.notice_webhook)}` : undefined}>
                <input name="notice_webhook" type="password" autocomplete="off" maxlength={200} />
              </Field>
              <Field label="서버 초대 링크 (선택)" hint="계정 연결 없이 들어오는 교육생에게 포털에서 보여 줄 링크">
                <input name="invite_url" value={s?.invite_url ?? ''} maxlength={100} placeholder="https://discord.gg/..." />
              </Field>
              <label class="check">
                <input type="checkbox" name="mask_names" value="1" checked={s ? !!s.mask_names : true} /> 운영진 알림에서 이름 가리기 (홍*동)
              </label>
              <label class="check">
                <input type="checkbox" name="digest" value="1" checked={!!s?.digest} /> 평일 09시 40분 운영 알림 보내기
              </label>
              <button class="btn">저장</button>
            </form>
          </Card>
          <Card title="운영 알림 미리보기">
            <pre class="discord-preview">{digest}</pre>
          </Card>
          <Card title="최근 전송 기록">
            {logs.length === 0 ? (
              <Empty>기록 없음</Empty>
            ) : (
              <ul class="dash small">
                {logs.map((l) => (
                  <li>
                    {dateLabel(l.created_at)} {l.kind} {l.target} <Badge s={l.ok ? '성공' : '실패'} tone={l.ok ? 'g' : 'r'} /> {l.detail ?? ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </Shell>,
  );
});

admin.post('/discord/settings', need('settings.admin', 'discord'), async (c) => {
  const f = await c.req.parseBody();
  const old = await settingsOf(c.env, tid(c));
  const hook = (v: unknown, prev: string | null | undefined) => {
    const s = str(v, 200).trim();
    if (s === 'delete') return null;
    if (!s) return prev ?? null;
    return /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(s) ? s : undefined;
  };
  const staffHook = hook(f.staff_webhook, old?.staff_webhook);
  const noticeHook = hook(f.notice_webhook, old?.notice_webhook);
  const invite = str(f.invite_url, 100).trim();
  if (staffHook === undefined || noticeHook === undefined || (invite && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]+$/.test(invite))) return go(c, '/admin/discord', 'e:invalid');
  await c.env.DB.prepare(
    `INSERT INTO discord_settings (tenant_id, guild_id, staff_channel_id, notice_channel_id, alumni_role_id, staff_webhook, notice_webhook, invite_url, mask_names, digest)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET guild_id = excluded.guild_id, staff_channel_id = excluded.staff_channel_id, notice_channel_id = excluded.notice_channel_id,
       alumni_role_id = excluded.alumni_role_id, staff_webhook = excluded.staff_webhook, notice_webhook = excluded.notice_webhook, invite_url = excluded.invite_url,
       mask_names = excluded.mask_names, digest = excluded.digest`,
  )
    .bind(tid(c), snowflake(f.guild_id), snowflake(f.staff_channel_id), snowflake(f.notice_channel_id), snowflake(f.alumni_role_id), staffHook, noticeHook, invite || null, f.mask_names === '1' ? 1 : 0, f.digest === '1' ? 1 : 0)
    .run();
  await audit(c, 'discord.settings', '디스코드 설정');
  return go(c, '/admin/discord', 'saved');
});

admin.post('/discord/courses', need('settings.admin', 'discord'), async (c) => {
  const f = await c.req.parseBody();
  const courses = await listCourses(c);
  const stmts = courses
    .filter((x) => f[`role_${x.id}`] !== undefined)
    .map((x) =>
      c.env.DB.prepare('INSERT INTO discord_courses (course_id, tenant_id, role_id, channel_id) VALUES (?, ?, ?, ?) ON CONFLICT(course_id) DO UPDATE SET role_id = excluded.role_id, channel_id = excluded.channel_id').bind(
        x.id,
        tid(c),
        snowflake(f[`role_${x.id}`]),
        snowflake(f[`channel_${x.id}`]),
      ),
    );
  if (stmts.length) await c.env.DB.batch(stmts);
  await audit(c, 'discord.courses', `${stmts.length}개 과정`);
  return go(c, '/admin/discord', 'saved');
});

admin.post('/discord/check', need('settings.admin', 'discord'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/discord', 'e:demo');
  const s = await settingsOf(c.env, tid(c));
  try {
    const g = await botRequest<{ name: string }>(c.env, 'GET', `/guilds/${s?.guild_id}`);
    await log(c.env, tid(c), 'check', g?.name ?? '', true, `서버 ${g?.name} 연결 확인`);
    return go(c, '/admin/discord', 'saved');
  } catch (e) {
    await log(c.env, tid(c), 'check', s?.guild_id ?? '', false, (e as Error).message);
    return go(c, '/admin/discord', 'e:discord');
  }
});

admin.post('/discord/commands', need('settings.admin', 'discord'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/discord', 'e:demo');
  const s = await settingsOf(c.env, tid(c));
  try {
    // Guild commands appear at once (global ones can take up to an hour)
    await botRequest(c.env, 'PUT', `/applications/${c.env.DISCORD_APP_ID}/guilds/${s?.guild_id}/commands`, COMMANDS);
    await log(c.env, tid(c), 'commands', s?.guild_id ?? '', true, '/출석, /공지, /계정연결 등록');
    await audit(c, 'discord.commands', s?.guild_id ?? '');
    return go(c, '/admin/discord', 'saved');
  } catch (e) {
    await log(c.env, tid(c), 'commands', s?.guild_id ?? '', false, (e as Error).message);
    return go(c, '/admin/discord', 'e:discord');
  }
});

admin.post('/discord/digest', need('settings.admin', 'discord'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/discord', 'e:demo');
  const s = await settingsOf(c.env, tid(c));
  if (!s || !readiness(c.env, s).staff) return go(c, '/admin/discord', 'e:invalid');
  try {
    await sendText(c.env, s, { channelId: s.staff_channel_id, webhook: s.staff_webhook }, await buildDigest(c, s));
    await log(c.env, tid(c), 'digest', 'staff', true, '수동 전송');
    return go(c, '/admin/discord', 'saved');
  } catch (e) {
    await log(c.env, tid(c), 'digest', 'staff', false, (e as Error).message);
    return go(c, '/admin/discord', 'e:discord');
  }
});

/** Syncs up to 15 linked trainees per click (keeps each request within the platform's call budget) */
admin.post('/discord/sync', need('settings.admin', 'discord'), async (c) => {
  if (isDemo(c)) return go(c, '/admin/discord', 'e:demo');
  const { results } = await c.env.DB.prepare('SELECT trainee_id FROM discord_links WHERE tenant_id = ? ORDER BY COALESCE(synced_at, \'\') LIMIT 15').bind(tid(c)).all<{ trainee_id: number }>();
  let ok = 0;
  for (const l of results) if ((await syncTrainee(c.env, tid(c), l.trainee_id)).ok) ok++;
  await log(c.env, tid(c), 'sync', `${results.length}명`, ok === results.length, `${ok}/${results.length} 성공`);
  return go(c, '/admin/discord', ok === results.length ? 'saved' : 'e:discord');
});

admin.post('/discord/links/:id/delete', need('settings.admin', 'discord'), async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM discord_links WHERE trainee_id = ? AND tenant_id = ?').bind(id, tid(c)).run();
  await audit(c, 'discord.unlink', `trainee:${id}`);
  return go(c, '/admin/discord', 'deleted');
});

/* ---------- Trainee portal: account link ---------- */

portal.get('/discord', async (c) => {
  if (!mod(c, 'discord')) return go(c, '/me', 'e:perm');
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const s = await settingsOf(c.env, tid(c));
  const link = await c.env.DB.prepare('SELECT * FROM discord_links WHERE trainee_id = ?').bind(t.id).first<Link>();
  const ready = readiness(c.env, s).oauth && !isDemo(c);
  return c.html(
    <Public c={c} title="디스코드 연결" wide>
      <p>
        <a href="/me">포털로 돌아가기</a>
      </p>
      <Card title="디스코드 커뮤니티">
        {link ? (
          <>
            <p>
              <strong>{link.discord_name}</strong> 계정과 연결됨 ({dateLabel(link.linked_at)})
            </p>
            <ul class="dash small">
              <li>과정 채널에 들어갈 수 있는 역할이 자동으로 부여됨</li>
              <li>서버에서 /출석 을 입력하면 내 출석률과 기준까지 남은 결석 일수를 나만 볼 수 있게 알려 줌</li>
            </ul>
            <form method="post" action="/me/discord/unlink" data-confirm="연결을 해제함. 과정 역할이 회수될 수 있음">
              <button class="btn ghost">연결 해제</button>
            </form>
          </>
        ) : (
          <form method="post" action="/me/discord/connect" class="stack">
            <p>디스코드 계정을 연결하면 과정 서버에 자동으로 들어가고 과정 역할을 받음.</p>
            <div class="consent-box small">
              <strong>디스코드 연결을 위한 개인정보 국외 이전 동의</strong>
              <ul class="dash">
                <li>이전받는 자: Discord Inc. (미국), 디스코드 서비스 서버</li>
                <li>이전 항목: 디스코드 사용자 ID, 소속 과정(역할), 본인 요청 시 출석률 응답</li>
                <li>목적: 과정 커뮤니티 운영, 공지 전달, 출결 조회 편의</li>
                <li>보유 기간: 연결 해제 또는 과정 기록 파기 시까지 (디스코드 측 기록은 디스코드 정책에 따름)</li>
                <li>동의하지 않아도 훈련 수강에 불이익 없음. 포털에서 같은 정보 확인 가능</li>
              </ul>
              <label class="check">
                <input type="checkbox" name="consent" value="1" required /> 위 내용을 확인하고 국외 이전에 동의함
              </label>
            </div>
            <button class="btn" disabled={!ready}>
              디스코드 계정 연결
            </button>
            {!ready ? <p class="hint">{isDemo(c) ? '데모 환경에서는 연결 불가' : '기관에서 디스코드 연결을 아직 설정하지 않았음'}</p> : null}
          </form>
        )}
        {s?.invite_url && !link ? (
          <p class="small">
            연결 없이 서버만 들어가려면{' '}
            <a href={s.invite_url} target="_blank" rel="noopener">
              초대 링크
            </a>{' '}
            이용 (과정 역할은 운영진이 직접 부여)
          </p>
        ) : null}
      </Card>
    </Public>,
  );
});

const STATE_COOKIE = 'dc_state';

portal.post('/discord/connect', async (c) => {
  if (!mod(c, 'discord') || isDemo(c)) return go(c, '/me/discord', 'e:demo');
  const f = await c.req.parseBody();
  if (f.consent !== '1') return go(c, '/me/discord', 'e:consent');
  const s = await settingsOf(c.env, tid(c));
  if (!readiness(c.env, s).oauth) return go(c, '/me/discord', 'e:invalid');
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  setCookie(c, STATE_COOKIE, state, { httpOnly: true, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', path: '/discord', maxAge: 600 });
  await audit(c, 'discord.consent', c.get('user')!.name, '국외 이전 동의');
  return c.redirect(authorizeUrl(c.env.DISCORD_APP_ID!, `${origin(c)}/discord/oauth`, state), 302);
});

portal.post('/discord/unlink', async (c) => {
  const t = await me(c);
  if (!t) return go(c, '/me', 'e:perm');
  const link = await c.env.DB.prepare('SELECT * FROM discord_links WHERE trainee_id = ?').bind(t.id).first<Link>();
  if (link && c.env.DISCORD_BOT_TOKEN && !isDemo(c)) {
    // Take the cohort role back; leaving the server stays the trainee's own choice
    const s = await settingsOf(c.env, tid(c));
    const map = await c.env.DB.prepare('SELECT * FROM discord_courses WHERE course_id = ?').bind(t.course_id).first<CourseMap>();
    if (s?.guild_id && map?.role_id) await botRequest(c.env, 'DELETE', `/guilds/${s.guild_id}/members/${link.discord_user_id}/roles/${map.role_id}`).catch(() => null);
  }
  await c.env.DB.prepare('DELETE FROM discord_links WHERE trainee_id = ?').bind(t.id).run();
  await audit(c, 'discord.unlink', t.name);
  return go(c, '/me/discord', 'deleted');
});

/** OAuth2 redirect: link the account, add the trainee to the server with the cohort role. The access token is not stored */
web.get('/discord/oauth', async (c) => {
  const u = c.get('user');
  if (!u || u.role !== 'trainee') return c.redirect('/login');
  const state = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: '/discord' });
  const code = c.req.query('code');
  if (!state || state !== c.req.query('state') || !code) return go(c, '/me/discord', 'e:invalid');
  const t = await me(c);
  const s = await settingsOf(c.env, tid(c));
  if (!t || !s?.guild_id) return go(c, '/me/discord', 'e:invalid');
  try {
    const { accessToken, user } = await exchangeCode(c.env, code, `${origin(c)}/discord/oauth`);
    const other = await c.env.DB.prepare('SELECT trainee_id FROM discord_links WHERE discord_user_id = ? AND trainee_id != ?').bind(user.id, t.id).first();
    if (other) return go(c, '/me/discord', 'e:dup');
    const name = (user.global_name || user.username || '').slice(0, 60);
    await c.env.DB.prepare(
      `INSERT INTO discord_links (trainee_id, tenant_id, discord_user_id, discord_name, consent_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(trainee_id) DO UPDATE SET discord_user_id = excluded.discord_user_id, discord_name = excluded.discord_name, consent_at = excluded.consent_at, linked_at = datetime('now')`,
    )
      .bind(t.id, tid(c), user.id, name)
      .run();
    const map = await c.env.DB.prepare('SELECT * FROM discord_courses WHERE course_id = ?').bind(t.course_id).first<CourseMap>();
    const roles = map?.role_id && KEEP_ROLE.includes(t.status) ? [map.role_id] : [];
    // 201 when added with the roles, 204 when already a member (then the role is added separately)
    const joined = await botRequest(c.env, 'PUT', `/guilds/${s.guild_id}/members/${user.id}`, { access_token: accessToken, roles });
    if (joined === null) await syncTrainee(c.env, tid(c), t.id);
    else await c.env.DB.prepare("UPDATE discord_links SET synced_at = datetime('now'), sync_error = NULL WHERE trainee_id = ?").bind(t.id).run();
    await audit(c, 'discord.link', t.name, name);
    await log(c.env, tid(c), 'link', name, true, joined === null ? '기존 서버 회원, 역할 부여' : '서버 참여, 역할 부여');
    return go(c, '/me/discord', 'saved');
  } catch (e) {
    await log(c.env, tid(c), 'link', t.name, false, (e as Error).message);
    return go(c, '/me/discord', 'e:discord');
  }
});

/* ---------- Slash commands (HTTP interactions) ---------- */

const reply = (content: string) => ({ type: 4, data: { content: content.slice(0, 1990), flags: 64, allowed_mentions: { parse: [] } } });

web.post('/discord/interactions', async (c) => {
  const key = c.env.DISCORD_PUBLIC_KEY;
  if (!key) return c.text('not configured', 503);
  const body = await c.req.text();
  const ok = await verifyInteraction(key, c.req.header('x-signature-ed25519'), c.req.header('x-signature-timestamp'), body);
  if (!ok) return c.text('invalid request signature', 401);
  let i: { type: number; data?: { name?: string }; member?: { user?: { id: string } }; user?: { id: string } };
  try {
    i = JSON.parse(body);
  } catch {
    return c.text('bad request', 400);
  }
  if (i.type === 1) return c.json({ type: 1 });
  if (i.type !== 2) return c.json(reply('지원하지 않는 요청임'));
  const userId = i.member?.user?.id ?? i.user?.id ?? '';
  const name = i.data?.name ?? '';
  const link = userId ? await c.env.DB.prepare('SELECT * FROM discord_links WHERE discord_user_id = ?').bind(userId).first<Link>() : null;
  if (!link) return c.json(reply(name === 'link' ? '포털 로그인 후 디스코드 연결 메뉴에서 계정을 연결하면 /출석 사용 가능' : '연결된 교육생 계정이 없음. 포털의 디스코드 연결 메뉴에서 먼저 연결 바람'));
  const tenant = await tenantById(c.env.DB, link.tenant_id);
  if (!tenant || tenant.modules.discord === false) return c.json(reply('사용할 수 없는 기능임'));
  c.set('tenant', tenant);
  const t = await c.env.DB.prepare('SELECT * FROM trainees WHERE id = ?').bind(link.trainee_id).first<{ id: number; name: string; course_id: number; status: string; dropped_at: string | null }>();
  if (!t) return c.json(reply('교육생 정보를 찾을 수 없음'));
  if (name === 'link') return c.json(reply(`이미 ${t.name} 님 계정과 연결되어 있음`));
  if (name === 'notices') {
    if (!hasTable('notices')) return c.json(reply('공지 기능을 쓰지 않는 기관임'));
    const { results } = await c.env.DB.prepare('SELECT title, created_at FROM notices WHERE tenant_id = ? AND (course_id IS NULL OR course_id = ?) ORDER BY pinned DESC, created_at DESC LIMIT 5')
      .bind(tenant.id, t.course_id)
      .all<{ title: string; created_at: string }>();
    return c.json(reply(results.length ? ['**최근 공지**', ...results.map((n) => `- ${n.title} (${dateLabel(n.created_at)})`), '', '본문은 포털에서 확인'].join('\n') : '공지 없음'));
  }
  if (name === 'attendance') return c.json(reply(await attendanceReply(c, t)));
  return c.json(reply('알 수 없는 명령어임'));
});

async function attendanceReply(c: Ctx, t: { id: number; name: string; course_id: number; dropped_at: string | null }): Promise<string> {
  const course = await getCourse(c, t.course_id);
  if (!course) return '과정 정보를 찾을 수 없음';
  const policy = c.get('tenant').policy;
  const t0 = today();
  const days = daysFor(await scheduleOf(c, course), t);
  const { results } = await c.env.DB.prepare('SELECT * FROM attendance WHERE trainee_id = ?').bind(t.id).all<import('../../types').AttRow>();
  const rec = statusMap(new Map(results.map((r) => [r.date, r])));
  const total = summarize(days, rec, t0, policy.lateToAbsent);
  const per = unitPeriods(course.start_date, course.end_date).find((p) => p.from <= t0 && t0 <= p.to);
  const pdays = per ? days.filter((d) => d >= per.from && d <= per.to) : [];
  const ps = per ? summarize(pdays, rec, t0, policy.lateToAbsent) : null;
  const o = outlook(
    { days: days.length, scheduled: total.scheduled, attended: total.attended, events: total.late + total.early + total.out, rate: total.rate },
    ps && pdays.length ? { days: pdays.length, scheduled: ps.scheduled, attended: ps.attended, rate: ps.rate } : null,
    { minRate: policy.minRate, completionRate: policy.completionRate, lateToAbsent: policy.lateToAbsent },
  );
  return outlookText(t.name, o, policy);
}

/* ---------- Demo preview of a command reply ---------- */

admin.get('/discord/preview/attendance', need('settings.admin', 'discord'), async (c) => {
  const t = await c.env.DB.prepare("SELECT id, name, course_id, dropped_at FROM trainees WHERE tenant_id = ? AND status = '수강중' ORDER BY id LIMIT 1").bind(tid(c)).first<{
    id: number;
    name: string;
    course_id: number;
    dropped_at: string | null;
  }>();
  return c.text(t ? await attendanceReply(c, t) : '수강 중인 교육생 없음');
});


export default defineModule({
  key: 'discord',
  label: '디스코드 커뮤니티',
  desc: '과정별 역할 자동 부여, 공지 게시, 운영진 아침 알림, /출석 명령어',
  requires: ['trainees'],
  tableNames: ['discord_settings', 'discord_courses', 'discord_links', 'discord_log'],
  tables: [
    `CREATE TABLE IF NOT EXISTS discord_settings (
    tenant_id INTEGER PRIMARY KEY,
    guild_id TEXT,
    staff_channel_id TEXT,
    notice_channel_id TEXT,
    alumni_role_id TEXT,
    staff_webhook TEXT,
    notice_webhook TEXT,
    invite_url TEXT,
    mask_names INTEGER NOT NULL DEFAULT 1,
    digest INTEGER NOT NULL DEFAULT 0
  )`,
    `CREATE TABLE IF NOT EXISTS discord_courses (
    course_id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL,
    role_id TEXT,
    channel_id TEXT
  )`,
    `CREATE TABLE IF NOT EXISTS discord_links (
    trainee_id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL,
    discord_user_id TEXT NOT NULL UNIQUE,
    discord_name TEXT,
    consent_at TEXT,
    linked_at TEXT NOT NULL DEFAULT (datetime('now')),
    synced_at TEXT,
    sync_error TEXT
  )`,
    `CREATE TABLE IF NOT EXISTS discord_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    target TEXT,
    ok INTEGER NOT NULL DEFAULT 1,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
    `CREATE INDEX IF NOT EXISTS idx_discord_log ON discord_log (tenant_id, id)`,
  ],
  menu: [{ section: '연동', href: '/admin/discord', label: '디스코드 커뮤니티', perm: 'settings.admin', order: 30 }],
  admin,
  portal,
  web,
});

