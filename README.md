# HRD LMS Kit

Open-source LMS template for the administrative side of government-funded vocational training in Korea: attendance, training allowances, completion, and employment outcomes.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/BudongJW/hrd-lms-kit)

- Service intro deck: `/intro` in any deployment, or the [PDF](public/assets/download/hrd-lms-kit-intro.pdf)
- License: MIT

## 1. Overview

- Purpose: run the internal administration of K-Digital Training (KDT), KDT AI Campus, and similar programs funded through the Korean Ministry of Employment and Labor
- Audience: training institutions, university and local-government program offices, corporate academies
- Delivery: full source code, a Docker image, Linux and Windows installers, or a Cloudflare deployment
- Runtime: the same code runs on your own server (Node.js and a SQLite file, in Docker or directly) or on Cloudflare Workers and D1
- Cost: a 1 vCPU, 1 GB server covers about 150 trainees at once; the Cloudflare free plan covers small institutions
- User interface language: Korean

## 2. Background

- Official attendance, completion reports and training-fee claims are filed in HRD-Net (now Work24, 고용24). Pre-checks, deadline tracking and evidence keeping inside institutions still run on spreadsheets
- Korean e-learning LMS products focus on remote-training certification (identity verification, progress tracking, monitoring integration). None of the vendors surveyed advertised training-allowance calculation
- Open-source LMSs (Moodle, Open edX, Canvas) do not cover Korean vocational-training administration
- Published rental price for a remote-training LMS: KRW 3.5M to 5M per month on a two-year contract (one vendor with public pricing)
- Research: [LMS vendor analysis](docs/01-lms-vendor-analysis.md), [administrative requirements for KDT and AI Campus](docs/02-admin-requirements.md)

## 3. Features

| Area | Feature | What it does |
|---|---|---|
| Programs | Course management | Program type, cohort, HRD-Net course ID and round, daily hours, training weekdays, capacity |
|  | Schedule | Daily subjects and instructors, holidays and make-up days, automatic count of scheduled training days and total hours |
|  | Recruitment | Public course listing, online application with privacy consent, document and interview scores, bulk enrollment of accepted applicants |
| Trainees | Roster | Single and CSV import, status changes (dropout, early employment), masked personal data in lists |
|  | Counseling log | Records by counseling type, list of trainees not yet counseled |
|  | Dropout and dismissal | Trainees over the absence limits listed with the date the limit was crossed; written warning, notice, 3-day appeal and HRD-Net entry tracked step by step; printable letters |
| Attendance | Daily attendance | Status entry, automatic judgement from check-in and check-out times, bulk fill |
|  | Monthly sheet | Symbol-based attendance sheet, print, CSV export |
|  | Attendance import | Bulk import of HRD-Net e-attendance CSV, disambiguation by birth date |
|  | Leave requests | Trainee requests, approval marks the day as excused |
|  | Manual entry ledger | Printable ledger of manually corrected attendance |
|  | Evidence files | Trainees attach proof (PDF, photos) to leave requests; staff approve, reject or ask for more; every view logged; 5-year retention |
|  | Video lectures | Lectures in the trainee portal; seconds actually played are checked on the server (no skipping ahead, rate cap, hidden-tab rule, one session, 8-hour daily cap) and a finished training day is recorded as attendance, with a per-heartbeat evidence log |
| Administration | Deadline board | Start report, roster, attendance input requests, status changes, completion report, survey and employment entry deadlines per course, with D-day and completion records |
| Allowances | Training allowance | Attendance rate per unit period, eligibility, training allowance and special allowance, payment list CSV |
| Outcomes | Assessments | Assessment items and weights, score entry, weighted average |
|  | Completion | Judgement by attendance rate and score, bulk status update, printable certificate with competencies and projects |
|  | Employment | Employer, employment insurance, field relevance, regulation-based employment rate, input deadline |
| Records | Training log | Daily log, list of missing days |
|  | Notices | Institution-wide or per-course notices |
|  | Discord community | Cohort roles that follow enrolment status, notices posted to course channels, weekday staff alert with masked names, `/출석` replies only the trainee sees; webhooks-only mode needs no bot |
|  | Written notices and consent | Dismissal rules, personal-data consent, survey notice, safety and insurance; versioned, confirmed in the portal (time, IP, text hash) or on paper; printable signature pack |
| Admin | Dashboard | Running courses, today's check-ins, dropout risk, approvals waiting |
|  | Audit log | Logins, personal-data views, exports, settings changes |
|  | Retention and privacy requests | Due list per record class, destruction approved by the privacy officer with a register, legal holds, access and correction requests with the 10-day deadline, per-person export |
| Trainee portal | My attendance | Check-in and check-out, rate per unit period, expected allowance, leave request |

### Calculation rules (KDT defaults, editable in the admin screen)

- Attendance rate = (present + late + early leave + out + excused - converted absences) / scheduled days, rounded to one decimal
- Three late arrivals, early leaves or outings in total count as one absence. They are counted as occurrences, so a day that is both late and left early (지각&조퇴, as HRD-Net calls it) is two (운영규정 제34조②4호)
- Attending less than 50% of the daily scheduled hours counts as an absence
- A past day with a self check-in but no check-out counts as an absence (제34조② requires a check at the start and the end)
- Unit period = one month from the course start date (Korean Civil Act Article 160 for month ends)
- Training allowance: unit-period rate of 80% or more. KRW 10,000 per day up to KRW 200,000 for courses of 5+ hours per day, KRW 4,300 up to KRW 86,000 below 5 hours. Amounts under KRW 10 are truncated
- Special allowance: rate by program type and region (for example AI Campus in the capital area KRW 10,000 per day up to KRW 200,000)
- Completion: attendance of 80% or more of scheduled days, optional score threshold
- Mandatory dismissal alerts: total absences over 20%, or 50% or more within a unit period
- Employment rate = (employed after completion + early employment) / (early employment + completers - exclusions) x 100

## 4. Admin and white-labeling

### Roles

| Role | Main permissions |
|---|---|
| Platform admin | Everything, plus creating and switching tenants |
| Institution admin | All work in the institution, users, white-label, policy, audit log |
| Program staff | Courses, trainees, attendance, allowances, completion, employment, counseling, recruitment |
| Instructor | Attendance entry, training log, scores, counseling notes |
| Trainee | Own attendance, check-in and check-out, leave requests |

- Change the permission matrix in `src/config.ts` (`PERMS`)

### White-label settings

- Institution name, short name, logo (URL or upload), primary and accent colors, font
- Terminology: trainee, learner or student; course or program; instructor or mentor
- Certificate issuer, login notice, footer (address, business registration number, privacy officer)
- Custom CSS, optional "powered by" footer

### Multi-tenant

- Several institutions in one deployment, with separate data and users
- Tenant resolved from the request hostname (for example `lms.example.ac.kr`)
- Feature toggles per tenant: recruitment, leave, allowance, assessment, completion, employment, counseling, training log, notices, self check-in
- One-click policy presets: KDT general, AI Campus (capital area, non-capital, depopulation area), corporate and university tracks, general learning card

## 5. Install and deploy

| Option | Command | Guide |
|---|---|---|
| Linux server (Docker) | `curl -fsSL https://<product site>/install.sh | sudo bash` or `sudo bash install/install.sh` | [Server requirements and self-hosting](docs/08-server-requirements.md) |
| Windows server | `irm https://<product site>/install.ps1 | iex` (Administrator PowerShell) | same |
| Docker only | `docker compose up -d` with [docker-compose.yml](docker-compose.yml) and [.env.example](.env.example) | same |
| Cloudflare | Deploy button below, or the command line | [Install and operate](docs/03-install-and-operate.md) |

- The product site's `/download` page builds a custom package: pick the program (KDT, AI Campus, learning card), the number of trainees, the install method and the features, and get a folder with `.env`, `docker-compose.yml`, the installer and, if wanted, a custom `Dockerfile`
- Recommended server size per program and the retention, privacy and data-location rules: [docs/08-server-requirements.md](docs/08-server-requirements.md)
- Public bodies and national universities should self-host; storing trainee data on Cloudflare counts as an overseas transfer

### Self-hosted image

```bash
docker run -d --name hrd-lms -p 8080:8080 -v hrd-data:/data -e SETUP_TOKEN=change-me ghcr.io/budongjw/hrd-lms-kit:latest
```

- Image: `ghcr.io/budongjw/hrd-lms-kit` (linux/amd64 and linux/arm64), built by GitHub Actions from `main` and from version tags
- Choose features with `MODULES` and the allowance rules with `POLICY_PRESET`; see [.env.example](.env.example)
- Nightly backups go to `/data/backups`

### Option A: Deploy button (Cloudflare)

1. Click **Deploy to Cloudflare** above
2. Connect your Cloudflare and GitHub accounts and name the repository
3. Enter `SETUP_TOKEN` (any random string, used once on the setup screen)
4. Open the issued URL and complete the setup screen (token, institution name, admin account)

### Option B: Command line (Cloudflare)

```bash
git clone https://github.com/BudongJW/hrd-lms-kit.git
cd hrd-lms-kit
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put SETUP_TOKEN
```

- The D1 database is created automatically on first deploy
- Tables are created automatically on first request. No migration command needed
- Details, custom domains and backups: [Install and operate](docs/03-install-and-operate.md)

### Local development

```bash
npm run dev:demo    # with synthetic demo data
npm run dev         # empty, starts from the setup screen
npm test            # unit tests
npm run build:node && npm start   # the self-hosted server on http://localhost:8080 (SQLite in ./data)
node tools/e2e/run.mjs <url> <e2e-creds.json> setup|run   # end-to-end check of an empty non-demo instance (see the file header)
```

## 6. Project layout

```
src/
  config.ts          defaults, policy, feature modules, roles, code tables
  index.tsx          entry point: schema, session, tenant resolution
  server/            self-hosted server: Node.js entry, SQLite layer with the D1 API, rate limits
  deploy/            templates for .env, compose, Caddy, installers; ZIP writer for /download
  lib/rules.ts       attendance, unit periods, rates, allowances, completion, dismissal (pure functions)
  lib/stats.ts       per-course attendance statistics
  lib/auth.ts        password hashing and sessions
  lib/bots.ts        AI crawler and scraper policy
  lib/seo.tsx        search and share metadata for public pages
  lib/turnstile.tsx  optional Cloudflare Turnstile check
  lib/tenant.ts      tenant lookup and white-label merge
  db/schema.ts       platform tables, schema sync for module tables
  db/seed.ts         demo data
  views/ui.tsx       layout, navigation, shared UI
  views/landing.tsx  service introduction page
  modules/           one folder per feature (routes, menu, tables) + registry in modules/index.ts
public/assets/       stylesheet, scripts, guided tour, images
tools/imagegen/      local image generation script (CPU)
tools/og/            share image, touch icon and intro PDF renderer (headless Chrome)
install/             Linux and Windows installers (generated: npm run gen:deploy)
scripts/             Node build and deploy-file generator
Dockerfile, docker-compose.yml, Caddyfile, .env.example   self-hosting
docs/                research and guides
test/                unit tests
```

- Stack: TypeScript, Hono (server-side JSX), Cloudflare D1. No front-end build step
- Customization guide: [Customization](docs/04-customization.md)
- Pick features: [Modules](docs/05-modules.md)
- Public-sector APIs: [Integrations](docs/06-integrations.md)
- Other HRD-Net and 고용24 projects on GitHub, and what they taught this kit: [Related projects](docs/11-related-projects.md)
- Discord server for cohorts (roles, notices, staff alerts, commands): [Discord](docs/12-discord.md)
- Security, search and crawlers: [Security](docs/07-security.md)
- Next work and out-of-scope items: [Roadmap](docs/10-roadmap.md)
- Server size, retention and hosting rules: [Server requirements](docs/08-server-requirements.md)
- Design rules and review checklist: [Design](docs/09-design.md)

## 7. Notes

- This is not a replacement for HRD-Net (Work24). Official attendance, completion reports, employment input and fee claims still go through HRD-Net
- Remote-training certification features (mobile identity verification, OTP, progress tracking, question banks, monitoring integration) are not implemented
- Rates and thresholds are defaults taken from the current guidelines. Update them in the policy screen when guidelines change
- Resident registration numbers are never collected. Trainees are identified by name and birth date
- On the Workers free plan, password hashing can exceed the 10 ms CPU limit (error 1102). Lower `PBKDF2_ITERATIONS` if that happens (see the install guide)
- All names, institutions, companies and phone numbers in the demo are synthetic
- Illustrations in `public/assets/img/*.webp` were generated on a CPU with `IDKiro/sdxs-512-0.9` (OpenRAIL++). Regenerate or replace them with `tools/imagegen/generate.py`. The logo is a hand-made SVG

## 8. Demo and guided tours

- The landing page (`/`, demo mode only) introduces the service and offers three guided tours
  - Admin: dashboard, training allowance, white-label preview, completion (12 steps)
  - Instructor: daily attendance, training log, assessment scores (11 steps)
  - Trainee: check-in, attendance rate, expected allowance, leave request (6 steps)
- Tours highlight the real screens one step at a time and continue across page loads
- Steps are plain data in `public/assets/tour.js`, so you can add or reorder them without touching the server

## 9. Modules

Each feature is a self-contained module (`src/modules/<key>/`) that brings its own routes, menu items and tables. Keep only what you need:

- Build time: delete lines in `src/modules/index.ts`. Dependencies are checked at startup
- Per institution: switch optional modules on or off in Admin, 기능 사용 설정
- Reuse elsewhere: `src/lib/rules.ts` (attendance and allowance rules) and `public/assets/tour.js` have no dependencies

Core: site, dashboard, courses, trainees, attendance, portal, settings, seo. Optional: deadlines, applicants, counseling, leaves, allowance, assessments, completion, employment, logs, notices, selfCheckin, lectures, integrations, intro, protect, download. Details in [docs/05-modules.md](docs/05-modules.md).

## 10. Security, search and crawlers

- Security headers (CSP, HSTS, frame and permission limits), `__Host-` session cookie, CSRF check, per-account and per-IP login lockout, per-IP rate limits, 4 MB request limit
- Staff two-step login (TOTP with recovery codes, can be required per institution), admin IP allow list, idle logout
- Optional Cloudflare Turnstile on the login and application forms
- Public pages carry title, description, canonical, Open Graph and JSON-LD tags; `/robots.txt` and `/sitemap.xml` are generated. Institution deployments stay out of search
- AI crawlers are refused in `robots.txt`, by `noai` and TDM reservation signals, and with a 403 from the Worker
- Optional screen protection module blocks right-click, drag and developer-tool shortcuts (a deterrent only)
- Details, Search Console and Naver registration, Cloudflare bot settings: [docs/07-security.md](docs/07-security.md). Vulnerability reports: [SECURITY.md](SECURITY.md)
