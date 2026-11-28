# Server requirements and self-hosting

How to size a server for each training program, which rules decide where the data may live, and how to install the kit on your own machine.

## 1. Choose where to run it

| Option | Best for | Data location | You manage |
|---|---|---|---|
| Linux server with Docker (`install/install.sh`) | Most institutions, public bodies, national universities | Your server, in Korea | OS updates, backups off the server |
| Windows server (`install/install.ps1`) | Institutions that only run Windows servers | Your server | Same, plus Windows updates |
| Cloudflare Workers and D1 | Small private institutions without a server | Cloudflare (no Korean region) | Privacy-policy disclosure, exports for long-term retention |

The custom package builder at `/download` on the product site produces a ready-to-run folder for any of the three, with the program preset, features and domain filled in.

## 2. Sizing (self-hosted)

| Tier | Trainees enrolled at the same time | Example | CPU | RAM | Disk |
|---|---|---|---|---|---|
| Small | up to 150 | 5 KDT classes at once | 1 vCPU | 1 GB | 20 GB SSD |
| Medium | 150 to 600 | 10 to 20 KDT and AI Campus classes | 2 vCPU | 2 GB | 40 GB SSD |
| Large | 600 to 2,000 | Several programs, a university project group | 4 vCPU | 4 GB | 80 GB SSD |
| Multi-institution | over 2,000 | Several institutions on one server | 4 to 8 vCPU | 8 GB | 160 GB SSD |

How the numbers were reached:

- The heaviest moment is the morning check-in, when a class logs in within a few minutes. One login costs about 40 to 80 ms of CPU (PBKDF2-SHA256, 100,000 rounds). Node runs four hashes in parallel by default
- A page view costs a few milliseconds. Allowance and completion screens read one course at a time
- Data is small. 30 trainees over 125 training days with two punches a day is about 7,500 attendance rows. Including access logs, one trainee adds roughly 50 KB a year
- Records must be kept 5 years for most programs (section 4), so a yearly intake of 2,000 trainees grows to about 0.5 GB. Disk is mostly the OS, the Docker image and 14 nightly backups
- Operating systems: Ubuntu 22.04 or 24.04 LTS, Rocky Linux 9, Windows Server 2019 or later. Node.js 22.13 or later when not using Docker

On Cloudflare, sizing does not apply. The free plan's 10 ms CPU limit can be exceeded by password hashing; with many trainees use the paid plan (from USD 5 a month) or lower `PBKDF2_ITERATIONS`.

## 3. Program profiles

| Program | Usual class size | Usual length | Record retention | Runs on the kit |
|---|---|---|---|---|
| K-Digital Training (KDT) | 20 to 30 | Long courses about 6 months (950 to 1,000 h); short courses around 340 h | 5 years | Yes |
| KDT AI Campus (capital area, non-capital, depopulation area) | 20 to 30 | About 6 months, 30% or more project-based | 5 years | Yes |
| KDT corporate, university and innovation tracks | 20 to 40 | 3 to 7 months | 5 years | Yes |
| National learning card, general courses | 10 to 25 | 10 days and 40 h up to 12 months | 5 years | Yes |
| Employer-sponsored and in-service classroom courses | up to 60 per class | 2 days and 16 h or more | 3 years (5 if run under the learning card) | Yes |
| Remote training and the online part of blended or smart-blended courses | | | 3 years or more | **No** |

Notes:

- KDT AI Campus started in 2026. The Ministry of Employment and Labor targets about 10,000 trainees a year, and 44 institutions were selected in the first round. Its monthly support is 400,000, 600,000 or 800,000 won by region, which the `ai-metro`, `ai-nonmetro` and `ai-depop` presets reproduce (training allowance plus special allowance)
- Class sizes and hours for KDT and AI Campus are set in each year's call and course approval, not in the operating rules. Check them every year
- Remote and blended training need identity verification at enrolment, OTP, concurrent-login blocking, per-lesson progress, randomized timed tests, copied-answer detection, automatic EMON reporting, separate web, database and video servers, daily backups with recovery within 3 hours, and more. The kit has none of these. Use STEP or a certified remote-training LMS for those courses

## 4. Rules that affect hosting

### Record retention

| Source | Period |
|---|---|
| 국민내일배움카드 운영규정 제58조 (covers KDT and AI Campus) | 5 years |
| 국민 평생 직업능력 개발법 제23조의2, 시행규칙 제7조의2 | 3 years |
| 사업주 직업능력개발훈련 지원규정 | 3 years |
| 보조금 관리에 관한 법률 제25조 (subsidy-funded university projects) | 5 years |

Plan for 5 years of history plus the current year, then delete (개인정보 보호법 제21조). None of the rules states exactly when the period starts.

### Personal data safety measures (개인정보의 안전성 확보조치 기준)

| Article | Requirement | In the kit |
|---|---|---|
| 제5조 | One account per person; lock after repeated login failures; keep permission-change records 3 years | One account per person; lockout after 5 failures per account and 30 per IP |
| 제6조 | Restrict access by IP; staff connecting from outside need a certificate, token or OTP; idle sessions time out | Admin IP allow list (exact, prefix, CIDR), staff TOTP with recovery codes (can be required per institution), idle logout after 30 minutes by default (12-hour maximum) |
| 제7조 | Passwords stored as one-way hashes; encryption in transit | PBKDF2-SHA256; HTTPS through Caddy or Cloudflare |
| 제8조 | Access logs kept 1 year, or 2 years with 50,000+ people or sensitive data | Audit log in the database. Keep 2 years: medical certificates used as leave evidence are health data |
| 제11조 | Backup and disaster recovery for large organisations | Nightly backups (self-hosted), Time Travel (Cloudflare) |

Resident registration numbers are never collected. Training institutions have no legal basis to process them.

Attendance itself must be captured with fingerprint terminals or the 고용24 attendance app and sent to HRD-Net (국민내일배움카드 운영규정 제34조). The kit is a secondary ledger: it reconciles against HRD-Net and prepares the request log for missed punches. Do not store fingerprints in it.

### Data location

- Private institutions may use cloud services abroad, but storing trainee data on Cloudflare is an overseas transfer under 개인정보 보호법 제28조의8. Disclose the items, country, purpose, recipient and retention in the privacy policy, or obtain consent
- Cloudflare D1 offers location hints (best effort) and EU, US and FedRAMP jurisdictions. There is no Korean option
- Public bodies and national universities should assume domestic, CSAP-certified cloud or their own servers (행정안전부 고시 제2025-79호; the CSAP rules require systems, backups and data to be in Korea). Use the Docker or Windows install
- All schools count as public institutions under the privacy act and must register their personal data files

## 5. Install on your own server

### Linux (Docker)

```bash
curl -fsSL https://<product site>/install.sh | sudo bash
# or, from a custom package folder
sudo bash install.sh
```

The installer:

1. installs Docker if you allow it
2. asks for a domain (optional) and writes `/opt/hrd-lms/.env`, `docker-compose.yml` and `Caddyfile`
3. generates the setup token
4. starts the app, plus Caddy with automatic HTTPS when a domain is given
5. prints the setup address and token

Run it again to update; `.env` and `data/` are kept.

Manual alternative:

```bash
mkdir -p /opt/hrd-lms && cd /opt/hrd-lms
curl -fsSLO https://raw.githubusercontent.com/BudongJW/hrd-lms-kit/main/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/BudongJW/hrd-lms-kit/main/Caddyfile
curl -fsSL https://raw.githubusercontent.com/BudongJW/hrd-lms-kit/main/.env.example -o .env
mkdir -p data && sudo chown 1000:1000 data
# set SETUP_TOKEN (and DOMAIN) in .env, then
docker compose up -d                    # plain HTTP on port 8080
docker compose --profile https up -d    # with DOMAIN set: HTTPS through Caddy
```

### Windows

Run PowerShell as Administrator:

```powershell
irm https://<product site>/install.ps1 | iex
```

The installer uses Docker Desktop when it is present. Otherwise it downloads the Node.js build from the latest GitHub release into `C:\hrd-lms` and registers a scheduled task that starts it with Windows. Put it behind an HTTPS reverse proxy (IIS, nginx or Caddy) before exposing it, and set `TRUST_PROXY=1`.

### Build it yourself

```bash
npm ci
npm run build:node        # writes dist/server.mjs (one file)
DB_PATH=./data/hrd-lms.sqlite SETUP_TOKEN=change-me npm start
docker build -t hrd-lms-kit .
```

## 6. Settings

All settings are environment variables (`.env` for Docker and Windows, `wrangler.jsonc` vars and secrets for Cloudflare). `.env.example` documents each one.

| Variable | Purpose |
|---|---|
| `SETUP_TOKEN` | One-time token for the first-run setup screen |
| `POLICY_PRESET` | Allowance rules for the first institution: `kdt`, `ai-metro`, `ai-nonmetro`, `ai-depop`, `partner-metro`, `partner-nonmetro`, `partner-depop`, `card` |
| `MODULES` | Comma list of optional features to include; empty means all. Core features and dependencies are added automatically |
| `DOMAIN`, `ACME_EMAIL`, `SITE_URL` | Public address and certificate notices |
| `TRUST_PROXY` | `1` behind Caddy, nginx or a load balancer, so client addresses and HTTPS are read from `X-Forwarded-*` |
| `DB_PATH`, `BACKUP_DIR`, `BACKUP_KEEP` | Database file, nightly backup folder (03:30 KST) and how many backups to keep |
| `RATE_LIMIT_AUTH`, `RATE_LIMIT_WRITE` | Posts per IP per minute (default 60 and 300) |
| API keys, Turnstile, `BOT_POLICY` | See the integrations and security guides |

Backups are consistent copies made with SQLite `VACUUM INTO`, so they are safe while the server runs. Take one now with `docker compose exec app node server.mjs backup`. Copy `data/backups` to another machine or storage; a backup on the same disk does not survive a disk failure.

## 7. Sources

- 국민내일배움카드 운영규정: https://www.law.go.kr/행정규칙/국민내일배움카드운영규정
- 사업주 직업능력개발훈련 지원규정: https://www.law.go.kr/행정규칙/사업주직업능력개발훈련지원규정
- 국민 평생 직업능력 개발법: https://www.law.go.kr/법령/국민평생직업능력개발법
- 개인정보의 안전성 확보조치 기준: https://www.law.go.kr/행정규칙/개인정보의안전성확보조치기준
- 행정기관 및 공공기관의 클라우드컴퓨팅서비스 이용 기준: https://www.law.go.kr/행정규칙/행정기관및공공기관의클라우드컴퓨팅서비스이용기준및안전성확보등에관한고시
- KDT AI Campus announcements (Ministry of Employment and Labor): https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=18833 and news_seq=19240
- Cloudflare D1 data location: https://developers.cloudflare.com/d1/configuration/data-location/
