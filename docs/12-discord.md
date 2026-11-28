# Discord community (`discord`)

Run a cohort's Discord server from the LMS: roles follow enrolment, notices reach the course channel, staff get a morning summary, and trainees can ask the bot for their own attendance.

## 1. What it does

| Feature | Needs | Behaviour |
|---|---|---|
| Notices to Discord | Webhook URL, or bot plus channel id | "디스코드에도 게시" on the notice form posts the title and body to the course channel (or the default notice channel) with a link to the portal. Mentions are switched off, so `@everyone` in a notice does not ping anyone |
| Staff morning alert | Webhook URL, or bot plus staff channel id | Weekdays at 09:40 KST: per running course, who has not checked in, dropout risks, evidence waiting for review, warning deadlines due within 3 days, data-subject requests due within 3 days. Names are masked (홍*동) unless switched off. Also "운영 알림 지금 보내기" |
| Account linking | Bot, app id, client secret, server id | From the trainee portal, after consent: Discord sign-in (scopes `identify` and `guilds.join`), the trainee is added to the server with the cohort role. The OAuth access token is used once and not stored |
| Roles that follow status | Bot, course role ids | 수강중: cohort role. 수료 or 조기취업: cohort role and the alumni role. 중도탈락 or 미수료: both removed. Runs after each status change (staff screen, dropout cases) and with "역할 일괄 동기화" (15 trainees per click) |
| Commands | Bot, app id, public key, server id | `/출석` (`/attendance`): the trainee's rate, current unit period, and how many absences are left before the allowance and completion lines; `/공지` (`/notices`): latest notices; `/계정연결` (`/link`). Replies are visible only to the person who asked |

Not offered on purpose: check-in or check-out through Discord. The request reaches the LMS from Discord's servers, so neither the place (IP rules) nor the person can be confirmed.

## 2. Set up

### Webhooks only (five minutes)

1. In Discord: channel settings, 연동, 웹후크, 새 웹후크, copy the URL (one for the staff channel, one for notices)
2. LMS: 연동, 디스코드 커뮤니티, paste them into 운영진 웹후크 and 공지 웹후크, tick 평일 09시 40분 운영 알림, save

### Bot (roles, linking and commands)

1. Discord Developer Portal, New Application. Note the **Application ID** and **Public Key** (General Information) and the **Client Secret** (OAuth2)
2. Bot tab: reset and copy the **token**. No privileged intents are needed (the module never connects to the Gateway)
3. OAuth2 tab, Redirects: add `https://<your LMS address>/discord/oauth`
4. General Information, Interactions Endpoint URL: `https://<your LMS address>/discord/interactions` (Discord checks it with a signed PING and with deliberately bad signatures; the LMS must already be deployed with the public key)
5. Secrets on the server:

```bash
npx wrangler secret put DISCORD_APP_ID
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
```

   Self-hosted: put the same names in `.env`.
6. LMS, 디스코드 커뮤니티: use "봇을 서버에 초대" (asks for view channels, send messages, embed links, manage roles and create invite; create invite is required to add members through `guilds.join`)
7. In Discord server settings, 역할: drag the bot's role **above** the cohort and alumni roles (a bot can only manage roles below its own)
8. Turn on Developer Mode (user settings, 고급), copy the server, channel and role ids, enter them in the LMS, then "서버 연결 확인" and "명령어 등록" (server commands appear at once)

## 3. Personal data

- Linking sends the trainee's Discord user id and cohort membership to Discord Inc. (United States). The portal asks for consent to the overseas transfer first (개인정보 보호법 제28조의8) and records it; refusing has no effect on training
- Attendance is only ever sent as a reply that only the asking trainee can see. It is never posted to a shared channel
- Staff alerts carry masked names by default and go only to the channel you choose; keep that channel private
- Webhook URLs are secrets (anyone with one can post). They are stored in the database and shown masked
- Deleting a trainee or destroying a course's records deletes the link. Roles already in Discord stay until the next sync or until staff remove them
- Every link, consent, role change and post is written to the audit log or the module's send log

## 4. Limits

| Limit | Value | Handling |
|---|---|---|
| Message length | 2,000 characters | Long alerts are split at line breaks (at most 3 messages) |
| Interaction reply | within 3 seconds | Replies are computed directly from the database |
| Rate limits | per route; 429 with `retry_after` | One retry after the advised wait (up to 2 s) |
| Invalid requests | 10,000 per 10 minutes leads to a temporary ban | Errors are logged and not retried in a loop |
| Worker calls per request | 50 on the Workers Free plan | Bulk sync works in groups of 15 |

## 5. Testing without Discord

`tools/e2e/discord.mjs` runs the whole module against a local mock of the Discord API: settings, server check, command registration, OAuth linking (consent, forged state), signed and unsigned interactions, the notice post with a 429 retry, the staff alert with masked names, role changes on dropout and completion, bulk sync, unlinking, and a check that no secret appears in pages. Usage is in the file header. It passed 25 of 25. The weekday cron was checked with `wrangler dev --test-scheduled`.

## 6. References

- Interactions and signature checks: https://docs.discord.com/developers/interactions/overview
- Responding to interactions (3-second deadline, ephemeral flag 64): https://docs.discord.com/developers/interactions/receiving-and-responding
- OAuth2 authorization code grant, `identify`, `guilds.join`: https://docs.discord.com/developers/topics/oauth2
- Add guild member, add and remove member roles: https://docs.discord.com/developers/resources/guild
- Create message (2,000 characters, `allowed_mentions`): https://docs.discord.com/developers/resources/message
- Rate limits: https://docs.discord.com/developers/topics/rate-limits
- Ed25519 in Workers Web Crypto: https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
