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
| `allowance` | optional | Unit-period rates, training allowance, special allowance, payment list | `attendance` | |
| `assessments` | optional | Assessment items, weights, scores | `trainees` | `assessments`, `scores` |
| `completion` | optional | Completion judgement, bulk update, certificates (works without `assessments`) | `attendance` | |
| `employment` | optional | Employers, insurance, regulation-based employment rate | `trainees` | `employment` |
| `logs` | optional | Daily training log and missing-day check | `courses` | `training_logs` |
| `notices` | optional | Notices for the institution or a course | | `notices` |
| `selfCheckin` | optional | Check-in and check-out buttons in the trainee portal | `attendance` | |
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
