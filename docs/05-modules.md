# Modules: pick the features you need

Every feature is a folder under `src/modules/<key>/` with one `index.tsx` that exports a module definition. The registry in `src/modules/index.ts` decides what goes into your build.

## 1. How it works

```ts
// src/modules/leaves/index.tsx (simplified)
export default defineModule({
  key: 'leaves',                       // also the per-tenant on/off key
  label: '공가 신청',                    // shown on the Features screen
  desc: '예비군, 면접, 병가 등 출석 인정 신청 및 승인',
  requires: ['attendance'],            // checked at startup
  tableNames: ['leave_requests'],
  tables: ['CREATE TABLE IF NOT EXISTS leave_requests (...)'],
  menu: [{ section: '출결 및 수당', href: '/admin/leaves', label: '공가 신청', perm: 'attendance.write' }],
  admin,                               // Hono routes mounted at /admin
  portal,                              // Hono routes mounted at /me
});
```

The registry then:

- mounts `web`, `portal` and `admin` routes at `/`, `/me` and `/admin`
- builds the sidebar from each module's `menu`
- creates each module's tables on the next request (`CREATE ... IF NOT EXISTS`)
- refuses to start if a module's `requires` are missing
- lets the demo seed skip tables of modules you removed

## 2. Catalog

| Key | Type | What it does | Requires | Tables |
|---|---|---|---|---|
| `site` | core | Landing page, guided tours, login, first-run setup, account | | (platform tables) |
| `dashboard` | core | Running courses, check-ins, dropout risk, pending work | | |
| `courses` | core | Course master, detail page, daily schedule, holidays | | `courses`, `course_days` |
| `trainees` | core | Roster, CSV import, status changes, portal accounts | `courses` | `trainees` |
| `attendance` | core | Daily entry, monthly sheet, manual entry ledger, HRD-Net CSV import | `trainees` | `attendance` |
| `portal` | core | Trainee home: today, attendance rate, expected allowance | `attendance` | |
| `settings` | core | Users, white-label, policy, feature toggles, tenants, audit log | | |
| `seo` | core | `robots.txt`, sitemap, `security.txt`, TDM reservation (AI crawler refusal) | | |
| `applicants` | optional | Public course listing, online application, selection, enrollment | `trainees` | `applicants` |
| `counseling` | optional | Counseling log | `trainees` | `counseling` |
| `leaves` | optional | Leave requests (trainee) and approval as excused attendance | `attendance` | `leave_requests` |
| `cases` | optional | Dropout and dismissal cases: causes found in attendance, written warning, notice, appeal, status change, HRD-Net entry (see section 10) | `attendance` | `cases`, `case_steps` |
| `acks` | optional | Versioned written notices (dismissal rules, personal-data consent, survey and last-period allowance, safety and insurance, trainee rules) and who confirmed which version (see section 11) | `trainees` | `ack_docs`, `ack_records` |
| `privacy` | optional | Retention periods, due list, approved destruction with a register, legal holds, data-subject requests with the 10-day deadline, per-person export (see section 12) | `trainees` | `privacy_settings`, `legal_holds`, `purge_log`, `privacy_requests` |
| `discord` | optional | Discord community: cohort roles that follow status, notices to course channels, weekday staff alert, `/출석` and `/공지` commands, account linking with consent ([12-discord.md](12-discord.md)) | `trainees` | `discord_settings`, `discord_courses`, `discord_links`, `discord_log` |
| `evidence` | optional | Evidence files for leave, attendance corrections, employment and dismissal cases; review inbox, audited viewing (see section 9) | `trainees` | `evidence_files`, `evidence_chunks` |
| `allowance` | optional | Unit-period rates, training allowance, special allowance, payment list | `attendance` | |
| `assessments` | optional | Assessment items, weights, scores | `trainees` | `assessments`, `scores` |
| `completion` | optional | Completion judgement, bulk update, certificates (works without `assessments`) | `attendance` | |
| `employment` | optional | Employers, insurance, regulation-based employment rate | `trainees` | `employment` |
| `logs` | optional | Daily training log and missing-day check | `courses` | `training_logs` |
| `notices` | optional | Notices for the institution or a course | | `notices` |
| `selfCheckin` | optional | Check-in and check-out buttons in the trainee portal | `attendance` | |
| `lectures` | optional | Video lectures in the trainee portal; viewing progress checked on the server and credited as internal attendance (see section 8) | `attendance` | `lectures`, `lecture_progress`, `lecture_logs` |
| `deadlines` | optional | Administrative deadline board: start report, roster, attendance input requests, status changes, completion report, survey, employment entry | | `deadline_done` |
| `integrations` | optional | Public-sector APIs: holidays, Work24 courses and jobs, business status, Q-Net exams, HRD-Net attendance check | `courses`, `attendance` | `api_cache`, `biz_checks` |
| `intro` | optional | Service intro deck at `/intro` and the PDF download | | |
| `protect` | optional | Blocks right-click, drag and developer-tool shortcuts on every page (deterrent) | | |

Platform tables (`meta`, `tenants`, `users`, `sessions`, `audit_logs`) live in `src/db/schema.ts`.

## 3. Remove features from your build

Delete or comment out lines in `src/modules/index.ts`:

```ts
export const MODULE_LIST: ModuleDef[] = [
  site, dashboard, courses, trainees, attendance, portal, settings,
  // applicants,
  // counseling,
  leaves,
  allowance,
  completion,
  // employment,
  ...
];
```

- Routes of removed modules return 404, their menu items disappear, and other screens hide the widgets that depend on them (for example the leave form in the trainee portal)
- Existing tables are left untouched, so you can add the module back later without data loss
- A core-only build was tested: it compiles to about 377 KB (462 KB with everything) and all core screens work

## 4. Switch features per institution (no rebuild)

Admin, 기능 사용 설정 lists the optional modules of your build. Turning one off for a tenant hides its menu and blocks its routes for that tenant only.

## 5. Add your own module

1. Create `src/modules/mentoring/index.tsx`

```tsx
import { Hono } from 'hono';
import { defineModule } from '../types';
import type { AppEnv } from '../../types';
import { need, tid } from '../../lib/ctx';
import { Shell, Card } from '../../views/ui';

const admin = new Hono<AppEnv>();

admin.get('/mentoring', need('counsel.write', 'mentoring'), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM mentoring WHERE tenant_id = ?').bind(tid(c)).all();
  return c.html(<Shell c={c} title="멘토링 기록"><Card>{results.length}건</Card></Shell>);
});

export default defineModule({
  key: 'mentoring',
  label: '멘토링 기록',
  desc: '현직자 멘토 투입 일시, 대상, 주제',
  requires: ['trainees'],
  tableNames: ['mentoring'],
  tables: [`CREATE TABLE IF NOT EXISTS mentoring (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    trainee_id INTEGER,
    date TEXT NOT NULL,
    mentor TEXT,
    topic TEXT
  )`],
  menu: [{ section: '기록', href: '/admin/mentoring', label: '멘토링 기록', perm: 'counsel.write' }],
  admin,
});
```

2. Add `mentoring` to `MODULE_LIST` in `src/modules/index.ts`
3. Deploy. The table is created on the next request

## 6. Reuse pieces in another project

| Piece | File | Dependencies | Use |
|---|---|---|---|
| Attendance and allowance rules | `src/lib/rules.ts` | none | Unit periods, daily judgement, rates, allowances, dismissal checks, completion |
| CSV helpers | `src/lib/util.ts` (`parseCsv`, `toCsv`, `normDate`, `normTime`) | none | Excel-safe CSV in and out |
| Guided tour engine | `public/assets/tour.js`, `tour.css` | none (plain JS) | Spotlight tours that survive page loads |
| Public API clients | `src/modules/integrations/clients.ts` | `fetch` | Work24, holidays, business status, Q-Net |

Example: the rules work in Node, Deno, Bun or a browser.

```ts
import { unitPeriods, summarize, allowance } from './rules';
import { DEFAULT_POLICY } from './config';

const periods = unitPeriods('2026-09-01', '2027-02-26');
const s = summarize(days, records, '2026-11-27', DEFAULT_POLICY.lateToAbsent);
const pay = allowance(s, DEFAULT_POLICY, { dailyHours: 8, totalHours: 960 });
```

## 7. Service intro deck

- `/intro` shows the deck in the browser (16:9 slides that scale with the window)
- `/intro?print=1` is the print layout used to export the PDF
- Export after editing `src/modules/intro/index.tsx`:

```bash
npm run dev:demo      # in one terminal
npm run intro:pdf     # in another: rebuilds the PDF, the share image and the touch icon
```

The script finds Chrome or Edge automatically (set `CHROME` otherwise) and sends a normal browser User-Agent, because the app refuses headless clients.

## 8. Video lecture attendance (`lectures`)

Internal attendance for the institution's own online lectures. It does not report to HRD-Net or EMON and is not remote-training certification.

| Rule | Default | Where |
|---|---|---|
| Lesson complete | Unique watched seconds reach the required percentage (90%) | per lecture |
| Recognition window | 출석 from the open date to the close date; 지각 until the late date; afterwards no credit | per lecture |
| Day status | 출석 when every lecture of that training day is complete inside the window (지각 if any was late). Records entered by staff are never overwritten | automatic |
| Playback rate | 1x earns credit; up to 1.25x, 1.5x or 2x if set | per lecture |
| Hidden tab | Earns nothing and pauses playback (can be allowed) | per lecture |
| Real time | Credit per heartbeat is limited to elapsed wall time times the allowed rate, plus 3 s | server |
| Daily cap | 8 hours of credited viewing per trainee per day | server |
| Sessions | One active playback per trainee across all lectures; starting any lecture stops the others, so two lectures playing side by side cannot both earn credit | server |
| Evidence | Every 15-second heartbeat: range, credited seconds, rate, hidden flag, IP; browser at start. CSV export per lecture | admin |

- Video sources: MP4 or WebM URLs (R2, Cloudflare Stream downloads, an institution web server, or files under `public/assets`) or YouTube. YouTube's terms do not allow blocking player functions, so seeking and speed are not blocked there; only seconds actually played count
- Host full-length lectures on R2, Cloudflare Stream or a web server that answers byte-range requests. Workers static assets return whole files, which is fine only for short clips such as the demo videos
- After the window closes, staff can record 결석 for trainees who did not finish ("인정 기간 종료 미이수자 결석 처리")
- Rules come from 국민내일배움카드 운영규정 제19조③, 사업주 직업능력개발훈련 지원규정 제11조 (1일 8시간) and common university e-class practice (90%, one-week late window). Institutions set their own values per lecture
- Demo videos: `tools/video/make_demo_lectures.py` renders the three sample lectures in `public/assets/media`

## 9. Evidence files (`evidence`)

Proof documents that the regulations require institutions to check and keep: leave reasons (국민내일배움카드 운영규정 별표3), manual attendance corrections (제34조④), employment (제40조③) and dismissal cases.

| Item | Behavior |
|---|---|
| Who uploads | Trainees from the portal (with a leave request or on the 제출 서류 page); staff from the trainee page |
| Formats | PDF, JPG, PNG, HEIC, up to 3 MB. The type is read from the file's first bytes; renamed files of other types are refused |
| Review | 증빙 서류 inbox with 승인, 보완 요청 and 반려 (a reason is required for the last two). A trainee answers a 보완 요청 by uploading a new version; the old one stays as 대체 |
| Health data | Medical certificates need a separate consent tick (개인정보 보호법 제23조). Each view is logged as `evidence.view.health` |
| Access | Staff with personal-data permission (instructors cannot open files). Trainees see only their own. Every staff view writes the audit log |
| Serving | Only through `/admin/evidence/:id/file` and `/me/evidence/:id/file`, `no-store`, `nosniff`, a file-only content security policy; HEIC downloads because browsers cannot show it |
| Retention | `purge_after` is set to 5 years after upload (제58조). Deleting a trainee or an employment record deletes its files |
| Storage | In the database in 512 KB chunks by default (D1, or the SQLite file in the data folder when self-hosted). Bind an R2 bucket as `FILES` to store files there instead |
| Demo | Uploads are switched off on the public demo; sample documents are seeded so review can be tried |

### Storing files in R2

The database is fine for a small institution, but D1's free plan caps a database at 500 MB. For larger volumes:

```bash
npx wrangler r2 bucket create hrd-lms-evidence
```

```jsonc
// wrangler.jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "hrd-lms-evidence" }]
```

New uploads go to R2; files already in the database keep working. Keep the bucket private (no public access, no custom domain).

### Platform limits and how files fit them

| Limit | Value | Source | How the module stays inside it |
|---|---|---|---|
| D1 row or BLOB size | 2,000,000 bytes | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | Files are split into 512 KB chunks |
| D1 database size | 500 MB (Free), 10 GB (Paid) | same | Use R2 for larger volumes |
| D1 queries per Worker request | 50 (Free), 1,000 (Paid) | same | An upload makes about 10 calls; chunk deletes and purges run as one batch; the demo reseed was batched down to about 20 calls |
| D1 BLOB type when read | plain `Array` of numbers | [D1 Worker API, type conversion](https://developers.cloudflare.com/d1/worker-api/) | `getBytes` accepts `Array`, `ArrayBuffer` and `Uint8Array` (the self-hosted SQLite returns the last) |
| R2 `delete()` | up to 1,000 keys per call | [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) | Purges delete in groups well under that |
| Request body | 4 MB in the app | `src/index.tsx` | 3 MB per file, checked in the browser first; the self-hosted server reads and discards larger bodies before answering 413 so the browser shows the message instead of a connection error; Caddy caps bodies at 10 MB |

### Browser display of PDF files

Evidence files are served with their own policy, `default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'none'`, instead of the site-wide one.

- Chrome 158 shows the PDF under every policy tried, including `sandbox` (checked with `tools/e2e/pdf-viewer.mjs`). Older Chrome builds failed under `sandbox` ([Chromium issue 413851](https://groups.google.com/a/chromium.org/g/chromium-bugs/c/z5hA0H6LFws))
- Safari 14 refused PDFs under `default-src 'none'` unless `object-src 'self'` was allowed; fixed in later Safari ([WebKit bug 223576](https://bugs.webkit.org/show_bug.cgi?id=223576)). The file policy allows `object-src 'self'`
- Firefox's PDF.js was blocked by the page's `script-src` until Firefox 77 ([Mozilla bug 1582115](https://bugzilla.mozilla.org/show_bug.cgi?id=1582115)); a `base-uri` directive still caused trouble afterwards (bug 1638826). The file policy has no `base-uri`
- HEIC files download instead of opening, because browsers other than Safari cannot show them

### Checked end to end

`tools/e2e/run.mjs` drives a real (non-demo) instance through setup, staff and trainee uploads (3 MB multi-chunk PNG, PDF, HEIC, disguised HTML, oversize), health-data consent, review and resubmission, notices, a privacy request and export, legal holds, an open case blocking destruction, destruction itself and trainee deletion. It passed (39 checks) on `wrangler dev` with D1, on the self-hosted Node server with SQLite, and with a local R2 bucket bound (files stored and read from R2, deleted from R2 when the trainee is deleted).

## 10. Dropout and dismissal cases (`cases`)

Each case follows fixed steps in order. Nothing changes a trainee's status on its own: the 학적 변경 step does it when staff record it.

| Kind | Basis | Steps |
|---|---|---|
| 의무 제적 (absence limits, fraudulent attendance, harm to others) | 운영규정 제35조① | 사유 확인, 훈련생 통보, 학적 변경 (dismissal date defaults to the day after the cause), HRD-Net 입력 |
| 재량 제적 (poor attitude, breach of the published trainee rules) | 제35조②③ | 사유 기록, 서면 경고 with an improvement deadline, 개선 여부 판단 (improved closes the case), 제적 통보, 학적 변경, 이의심사 (upheld restores the earlier status), HRD-Net 입력 |
| 중도 포기 | 제38조 | 사유 확인 (the specific reason is required), 학적 변경, HRD-Net 입력. Inside the registration period it is 수강철회, after it 미수료 (중도포기) |

- The case list scans running courses and lists trainees whose attendance crossed the policy limits (total absences over 20%, or 50% in a unit period of 14 or more training days), with the first day the limit was crossed. Correcting attendance makes the entry disappear
- Discretionary dismissal is refused once the trainee has taken 80% of the training days (제35조②)
- The written warning and the dismissal notice print on A4 with the institution's seal block and a receipt line. The dismissal notice for discretionary cases states the 3-day appeal deadline (제35조③)
- A case can be cancelled until the status step; afterwards only an upheld appeal reverses it
- Files for a case (signed receipts, statements) are stored with the `evidence` module
- Pure rules are in `src/modules/cases/rules.ts` with tests in `test/cases.test.ts`

## 11. Written notices and acknowledgements (`acks`)

Documents the institution must give trainees in writing, and proof of who received which version.

| Starting document | Basis | Type |
|---|---|---|
| 훈련생 제적 기준 안내 (limits filled in from the institution's policy) | 운영규정 제35조④ (at enrollment) | Read receipt |
| 개인정보 수집 및 이용 동의 (purpose, items, retention, safeguards, right to refuse without disadvantage) | 제57조①4호, 별지 제20호서식 | Consent, yes or no |
| 훈련 만족도 조사 및 마지막 단위기간 훈련장려금 안내 | 제57조②, 제33조② | Read receipt |
| 안전대책 및 보험 가입 안내 | 제57조①1~3호 | Read receipt |
| 훈련생 관리 기준 (the rules published to the regional office) | 제35조②2호 | Read receipt |

- Create the five with one button, then replace the bracketed parts with the institution's own details. Documents can apply to every course or to one
- Editing publishes a new version. Every trainee confirms it again; earlier confirmations stay linked to the version they saw
- In the portal a trainee reads the text and confirms or answers the consent. The record holds the time, IP, browser and a SHA-256 hash of the exact text. A page left open while the text was edited is refused
- For paper copies staff record the date and answer and can attach the signed scan (stored with `evidence`). The print pack prints every current document per trainee with signature lines
- Course grid with per-document counts, CSV export, and a banner in the portal while anything is unconfirmed

## 12. Retention, destruction and privacy requests (`privacy`)

Nothing is deleted automatically. The screen lists what is due; an institution admin acting as privacy officer approves each destruction by typing 파기, and it runs at once.

| Record class | Default | Minimum | Basis |
|---|---|---|---|
| Training records (roster, attendance, leave, counseling, scores, employment, evidence, acknowledgements, cases, lecture logs, applications, trainee accounts) | 5 years after the course ends | 5 years | 운영규정 제58조 |
| Applicants who never enrolled | 12 months after the course starts | 1 month | 개인정보 보호법 제21조 |
| Access and activity logs | 2 years | 1 year (2 when health data is processed) | 개인정보의 안전성 확보조치 기준 제8조 |
| Account and permission change logs | 3 years | 3 years | 같은 기준 제5조③ |

- Before a course is destroyed its head counts (trainees by status, employed, employed with insurance, files) are written to the destruction register, which keeps no personal data. The course row and training logs stay
- Legal holds on a course or a trainee, and open dropout cases, block destruction
- Backups made earlier still contain the data; rotate them on the same schedule
- Data-subject requests (열람, 정정, 삭제, 처리정지) come from the trainee portal or are entered by staff. Each gets a due date 10 days after receipt (시행령 제41조④, 제43조, 제44조), shows on the dashboard, and closes with a result or a refusal with its legal basis. Deletion of records still inside the retention period can be refused (개인정보 보호법 제36조① 단서)
- For an access request, "개인정보 내려받기" produces a JSON file with everything held about the trainee, including who viewed their record
- Destruction is switched off on the public demo

