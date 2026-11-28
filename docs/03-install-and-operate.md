# Install and operate

## 1. Requirements

| Item | Purpose | Notes |
|---|---|---|
| Cloudflare account | Workers and D1 | Free plan works |
| GitHub account | Source and automatic deploys | Needed for the deploy button |
| Node.js | 20 or later | Command-line deploy and local development |

### Free plan limits (Cloudflare docs, November 2026)

- D1 database size: 500 MB (10 GB on paid)
- D1 point-in-time recovery (Time Travel): last 7 days (30 days on paid)
- Workers CPU time per request: 10 ms (30 s default on paid)
- Enough for a few thousand trainees and hundreds of thousands of attendance rows, depending on traffic

## 2. Deploy

### Option A: Deploy button (recommended)

1. Click **Deploy to Cloudflare** in the README
2. Sign in to Cloudflare and connect GitHub
3. Name the repository (a copy is created in your GitHub account)
4. Set variables
   - `SETUP_TOKEN`: random string for the one-time setup screen (32+ characters recommended)
   - `DEMO_MODE`: keep `false` for production
5. Open the issued URL (`https://<worker>.<account>.workers.dev`)
6. On the setup screen enter the token, institution name, admin ID and password

- Pushing to the GitHub repository redeploys automatically (Workers Builds)
- The D1 database is provisioned during deploy

### Option B: Command line

```bash
git clone https://github.com/BudongJW/hrd-lms-kit.git
cd hrd-lms-kit
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put SETUP_TOKEN
```

- First `wrangler deploy` creates the D1 database (wrangler 4.45+)
- Tables are created on first request, so there is no migration command
- For a demo deployment with synthetic data: `npm run deploy:demo`

## 3. First run

### Setup screen

- Opens only while there are no users, then locks itself
- The account created there is a platform admin

### Recommended order

1. White-label: name, logo, colors, terminology, footer
2. Policy: apply a program preset (KDT general, AI Campus, ...), grace minutes, institution holidays
3. Feature toggles: turn off what your program does not use
4. Users: staff and instructor accounts
5. Courses: period, hours, weekdays, HRD-Net course ID
6. Schedule: course holidays, make-up days, subjects
7. Trainees: single entry or CSV import, portal accounts if needed

## 4. Custom domains

### Single institution

1. Cloudflare dashboard, Workers and Pages, select the Worker
2. Settings, Domains and Routes, Add, Custom Domain
3. Enter the domain (for example `lms.example.ac.kr`)
4. The zone must be on Cloudflare DNS

### From the command line

Attach domains at deploy time without putting them in `wrangler.jsonc` (handy for forks of this template):

```bash
npx wrangler deploy --domain lms.example.ac.kr --domain www.lms.example.ac.kr
```

- The zone must be in the same Cloudflare account (a domain bought through Cloudflare Registrar already is)
- Cloudflare creates the DNS records and the certificate. A newly registered domain can take a few minutes to resolve
- The public demo of this repository runs this way: `npx wrangler deploy --var DEMO_MODE:true --domain hrd-lms.site --domain www.hrd-lms.site`
- Adding a custom domain turns off the `workers.dev` address unless `"workers_dev": true` is set in `wrangler.jsonc`

### Several institutions (white-label resale)

1. Add each institution's domain as a Custom Domain as above
2. In the admin screen, Tenants, enter the domain for each institution
3. Visitors on that domain see the institution's branding from the login screen on
4. For many customer-owned domains, consider Cloudflare for SaaS (Custom Hostnames)

## 5. Demo mode

- Enable with `DEMO_MODE=true`
- Behavior
  - Creates two synthetic institutions, four courses, about 60 trainees and attendance history on first request
  - Resets every day at 04:00 KST (cron trigger)
  - Shows role cards and guided tours on the landing page (no passwords)
  - White-label changes apply only to the visitor's browser as a preview
  - User creation, password changes and portal accounts are blocked
- Warning: turning demo mode on for a production database deletes all data

## 6. Backup and restore

### Point-in-time recovery

```bash
npx wrangler d1 time-travel info hrd-lms-kit
npx wrangler d1 time-travel restore hrd-lms-kit --timestamp=2026-11-27T09:00:00+09:00
```

- Window: last 30 days (paid) or 7 days (free)
- Restore overwrites current data. Export first

### Export

```bash
npx wrangler d1 export hrd-lms-kit --remote --output=backup-20261128.sql
```

- Attendance records and evidence must be kept for 5 years. Export at least monthly to internal storage
- Evidence files stored in the database are part of the export. Files in an R2 bucket are not: copy the bucket separately (for example with `rclone` and an R2 API token)
- Exports contain personal data. Encrypt and restrict access

## 7. Updating

```bash
git remote add upstream https://github.com/BudongJW/hrd-lms-kit.git
git fetch upstream
git merge upstream/main
npx wrangler deploy
```

- Keep local changes in `src/config.ts`, the white-label screen and custom CSS to reduce conflicts
- Schema changes are applied automatically through `SCHEMA_VERSION` and `MIGRATIONS` in `src/db/schema.ts`

## 8. Security checklist

Full notes on built-in protections, Turnstile, search registration and AI crawler blocking: [Security](07-security.md).

- `SETUP_TOKEN` can be removed after setup (the setup screen locks once users exist)
- One account per person, no shared admin accounts
- Disable accounts of people who leave (Users screen)
- With self check-in, restrict allowed IPs to the training site in the policy screen
- Review the audit log regularly (personal-data views and exports)
- Privacy policy and internal management plan are the institution's responsibility

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Error 1102 on login or setup | Password hashing exceeds the free plan CPU limit | Lower `PBKDF2_ITERATIONS` in `wrangler.jsonc` to about `20000` and redeploy. Keep the default on paid plans |
| D1 internal error in local development | Non-ASCII characters in the path (for example a Korean Windows user name) | Run `npx wrangler dev --persist-to C:/Temp/lms-state` |
| Setup token rejected | `SETUP_TOKEN` missing or different | `npx wrangler secret put SETUP_TOKEN` |
| Broken Korean text after CSV import | File encoding | Save as UTF-8 or Excel's default CSV (EUC-KR), or paste the copied range |
| Some attendance rows skipped | Name mismatch, duplicate names, dates outside the course | Check roster names, add a birth date column |
| Scheduled days look wrong | Holidays missing | Check institution holidays in the policy screen and the course schedule |

## 10. Local image generation (optional)

Images in `public/assets/img/` were generated on a CPU-only laptop with a small open model. To create your own:

```bash
python -m venv .venv
.venv/Scripts/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/Scripts/pip install diffusers transformers accelerate safetensors pillow
.venv/Scripts/python tools/imagegen/generate.py --list
.venv/Scripts/python tools/imagegen/generate.py hero-blob --seed 7
```

- Model: `IDKiro/sdxs-512-0.9` (one-step SDXS, OpenRAIL++ license), about 2.7 GB on first run
- Runs on CPU in bfloat16 by default (about 1.4 GB of memory, roughly 20 to 40 seconds per image on a laptop). Add `--dtype float32` on machines with plenty of RAM
- Prompts live in `tools/imagegen/prompts.json`. Text inside images is not reliable, so logos and labels are SVG
- On Windows, keep `HF_HOME` on an ASCII-only path (for example `C:/Temp/hf`)

Candidates generated for this repository (seeds 11 to 13). The picks are in `public/assets/img/`:

![Generated candidates](img/imagegen-candidates.webp)
