# Security, search and crawler policy

What the kit does out of the box, what you can switch on, and what it cannot do.

## 1. Built in

| Area | Measure | Where |
|---|---|---|
| Passwords | PBKDF2-SHA256, 100,000 iterations, per-user salt, constant-time compare | `src/lib/auth.ts` |
| Sessions | Random 256-bit id in D1, HttpOnly, SameSite=Lax, 12 hours. Over HTTPS the cookie is `__Host-lms_sid` (Secure, path `/`, no Domain) | `src/lib/auth.ts` |
| CSRF | Origin check on every POST (Hono `csrf()`) | `src/index.tsx` |
| Brute force | 5 failures per account in 15 minutes, 30 failures per IP in 15 minutes, then locked | `src/modules/site` |
| Two-step login | Staff TOTP (authenticator apps), 8 one-time recovery codes stored hashed, replay blocked, 5 tries per 5-minute challenge. Policy screen can require it for every staff account; admins can reset a user | `src/modules/site/mfa.tsx`, `src/lib/totp.ts` |
| Admin IP allow list | Exact addresses, prefixes or IPv4 CIDR ranges. A list that would lock out the person saving it is refused | `src/lib/net.ts`, policy screen |
| Idle logout | Staff sessions end after 30 idle minutes (5 to 720, policy screen); trainees after 180; never longer than 12 hours | `src/index.tsx` |
| Rate limits | Per IP: 60 login, setup, apply and tour posts per minute; 300 other posts per minute (Workers rate limiting) | `wrangler.jsonc`, `src/index.tsx` |
| Request size | Bodies over 4 MB are rejected; CSV uploads over 2 MB are ignored | `src/index.tsx`, `src/lib/http.ts` |
| Headers | CSP (`script-src 'self'`), HSTS 2 years, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, COOP and CORP same-origin, Permissions-Policy denying camera, microphone, location, payment and USB, `nosniff`, same-origin referrer | `src/index.tsx`, `public/_headers` |
| Output | Server-side JSX escapes all text. Custom CSS cannot close its style tag. CSV exports neutralize spreadsheet formulas | `src/views/ui.tsx`, `src/lib/util.ts` |
| SQL | Every query uses bound parameters | all modules |
| Privacy | No resident registration numbers. Birth dates and phone numbers are masked in lists. Personal-data views and exports are written to the audit log | `src/lib/util.ts`, `src/modules/logs` |
| Public form | Honeypot field, 5 applications per IP per hour, optional Turnstile | `src/modules/applicants` |
| First run | Setup screen requires `SETUP_TOKEN` and locks once a user exists | `src/modules/site` |
| Discord | Interactions accepted only with a valid Ed25519 signature (401 otherwise); OAuth state cookie checked and single-use; access token used once and not stored; consent to overseas transfer recorded; no mentions in posts; masked names in staff alerts; bot token only in server secrets | `src/modules/discord` |
| Evidence files | Type checked from file content (PDF, JPG, PNG, HEIC), 3 MB cap, served only through authorized routes with `no-store` and a file-only CSP, every staff view audited, separate consent for health data, no uploads on the public demo | `src/modules/evidence` |

## 2. Optional

### Cloudflare Turnstile on login and application forms

1. Cloudflare dashboard, Turnstile, Add widget, enter your hostname
2. Put the site key in `wrangler.jsonc` vars as `TURNSTILE_SITE_KEY`
3. `npx wrangler secret put TURNSTILE_SECRET`

The check is skipped in demo mode and whenever either value is missing. A failed or unreachable verification refuses the post.

### Screen protection module (`protect`)

Blocks right-click, text selection and drag outside form fields, and the F12, Ctrl+Shift+I/J/C and Ctrl+U/S shortcuts. On by default; switch it off per institution in Admin, 기능 사용 설정, or remove it from `src/modules/index.ts`.

This is a deterrent only. Browsers always allow reading a page through their own menus, `view-source:` URLs, saved pages or a proxy, and the source code of this kit is public. Never put secrets, keys or other people's data in pages, scripts or comments.

## 3. Search engines

Demo mode (the public product site) is indexable; institution deployments are not.

| Item | Demo mode | Institution deployment |
|---|---|---|
| `/robots.txt` | Search engines may crawl `/` and `/intro`; app paths are disallowed | Whole site disallowed |
| `/sitemap.xml` | `/`, `/intro`, intro PDF | 404 |
| Page tags | Title, description, canonical, Open Graph, Twitter card, JSON-LD (WebSite, SoftwareApplication) | `noindex` on every screen |
| `X-Robots-Tag` | `noai, noimageai` on public pages, `noindex, nofollow` on the rest | `noindex, nofollow, noai, noimageai` |

Set `SITE_URL` (for example `https://hrd-lms.site`) so canonical links and the sitemap use your domain.

### Registering the site

1. Google Search Console: add a URL-prefix property, choose the HTML tag method, and put the token in `GOOGLE_SITE_VERIFICATION`. Or use the Domain property with a DNS TXT record in Cloudflare DNS
2. Naver Search Advisor (searchadvisor.naver.com): add the site, choose the HTML tag method, and put the token in `NAVER_SITE_VERIFICATION`
3. Redeploy, verify in both consoles, then submit `https://<your-domain>/sitemap.xml`
4. Share preview: the image is `public/assets/img/og.png` (1200 x 630). Rebuild it with `npm run og` after editing `tools/og/og.html`

## 4. AI crawlers and scrapers

Four layers, from polite to forceful:

1. `robots.txt` names about 40 AI crawlers (GPTBot, ClaudeBot, Google-Extended, PerplexityBot, CCBot, Bytespider and others) with `Disallow: /`, and adds `Content-Signal: search=yes, ai-input=no, ai-train=no`
2. `X-Robots-Tag: noai, noimageai`, the `tdm-reservation: 1` header and `/.well-known/tdmrep.json` (W3C TDM Reservation Protocol) state that text and data mining rights are reserved
3. The Worker answers 403 to those crawlers, to scraping libraries (python-requests, Scrapy, Go-http-client and similar), headless browsers and requests without a User-Agent. Set `BOT_POLICY` to `off` to disable. List: `src/lib/bots.ts`
4. Cloudflare dashboard, for the zone that serves the site (not set by this kit):
   - Security, Bots: turn on Block AI bots and Bot Fight Mode
   - AI Crawl Control: review which crawlers visit and block or allow each one

A crawler that fakes a browser User-Agent passes layers 1 to 3. Layer 4 uses Cloudflare's bot detection and catches most of those.

## 5. Reporting a vulnerability

See [SECURITY.md](../SECURITY.md). The site also serves `/.well-known/security.txt`.

## 6. Operator checklist

- Remove `SETUP_TOKEN` after setup
- One account per person; disable accounts of people who leave
- With self check-in, restrict allowed IPs to the training site
- Review the audit log (personal-data views and exports) every month
- Keep Wrangler and dependencies current (`npm outdated`, Dependabot pull requests)
- D1 Time Travel keeps restore points for 7 days on the free plan (30 on paid). Export a backup every month as well (install guide, section 6)
- The privacy policy and internal management plan remain the institution's responsibility
