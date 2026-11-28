# Customization

## 1. Levels of change

| Level | What | How | Skills |
|---|---|---|---|
| 1 | Name, logo, colors, terms, footer | Admin, White-label | None |
| 1 | Allowance rates, attendance rules, completion and dismissal thresholds, holidays | Admin, Policy | None |
| 1 | Feature toggles | Admin, Features | None |
| 2 | Visual details | White-label, custom CSS | Basic CSS |
| 3 | Defaults, permissions, code tables | `src/config.ts` | Editing a config file |
| 4 | Calculation rules | `src/lib/rules.ts` | TypeScript |
| 5 | New screens, fields, features | `src/routes/`, `src/db/schema.ts` | TypeScript, SQL |

## 2. Configuration (src/config.ts)

### White-label defaults

- `DEFAULT_BRAND`: name, colors, terms and font for new tenants
- For a single institution, changing these values and deploying is enough

### Policy defaults

- `DEFAULT_POLICY`: attendance, allowance, completion and dismissal thresholds
- `POLICY_PRESETS`: allowance presets by program type. Add an entry for a new program

```ts
{
  key: 'my-program',
  label: 'City youth academy (2027)',
  values: { dailyAllowance: 0, monthlyCap: 0, extraDaily: 0, extraCap: 0 },
},
```

### Feature modules

- `MODULES`: list of toggleable features. New entries appear on the Features screen automatically
- Link a menu item with `module: 'key'` in `menu()` in `src/views/ui.tsx`

### Roles and permissions

- `PERMS`: permissions per role
- Example: let instructors view allowances

```ts
instructor: ['trainee.read', 'attendance.write', 'log.write', 'assessment.write', 'counsel.write', 'allowance.read'],
```

### Code tables

- `PROGRAMS`, `TRAINEE_STATUS`, `LEAVE_KINDS`, `COUNSEL_KINDS`, `EMPLOY_KINDS`, `APPLICANT_STATUS`

## 3. Calculation rules (src/lib/rules.ts)

| Function | Role | Example change |
|---|---|---|
| `unitPeriods` | Split into unit periods | Use calendar months |
| `trainingDays` | Scheduled training days | Alternate Saturdays |
| `judgeTimes` | Judge check-in and check-out | Half-day attendance |
| `summarize` | Attendance rate | Exclude excused days from the denominator |
| `allowance` | Allowances | Meal deduction (KRW 3,300 per day) |
| `dropCheck` | Dismissal thresholds | Different warning ratio |
| `judgeCompletion` | Completion | Add an assignment submission threshold |

- Run `npm test` after changes (`test/rules.test.ts`)
- Screens, lists and CSV exports all use these functions

## 4. Example: add a trainee field

1. Schema (`src/db/schema.ts`)

```ts
export const SCHEMA_VERSION = 2;
export const MIGRATIONS: Record<number, string[]> = {
  2: ['ALTER TABLE trainees ADD COLUMN education TEXT'],
};
```

2. Type (`Trainee` in `src/types.ts`): `education: string | null;`
3. Form and SQL (`TraineeForm`, `readTrainee`, insert and update in `src/routes/people.tsx`)
4. CSV column (`/trainees.csv` handler)
5. Deploy. The column is added on the next request

## 5. Example: add a mentoring log screen

1. Add a `mentoring` table in `src/db/schema.ts` (bump the version)
2. Add list and create handlers in `src/routes/records.tsx` (copy the training log handlers)
3. Add `mentoring` to `MODULES` in `src/config.ts`
4. Add a menu item in `menu()` in `src/views/ui.tsx`

## 6. Design

- Color tokens: `:root` in `public/assets/app.css` (primary and accent are overridden by white-label values)
- Example custom CSS for one tenant (entered in the White-label screen)

```css
.side { background: #0b2545; }
.logo-text { font-size: 17px; }
.card { border-radius: 2px; }
```

- Print layouts: `@media print` in `app.css` (monthly sheet, certificate, manual entry ledger)
- Landing page: `src/views/landing.tsx` and `public/assets/landing.css`
- Guided tours: steps are defined in `public/assets/tour.js` (`TOURS`), one array per role

## 7. Integration ideas

| Integration | Use | Notes |
|---|---|---|
| SMS and KakaoTalk | Absence notices, deadline reminders | Messaging provider API with a Workers cron trigger |
| Email | Application receipts, selection results | Cloudflare Email Routing or an external provider |
| Evidence files | Leave and employment evidence | Cloudflare R2 binding |
| Single sign-on | University or company accounts | Cloudflare Access or OIDC |
| HRD-Net (Work24) | Attendance and completion reconciliation | No public integration spec found. CSV export and import for now |

## 8. License and contributions

- MIT: commercial use, modification, redistribution and private sale allowed, keep the copyright notice
- Issues and pull requests are welcome
- Guideline changes (rates, thresholds) are welcome with a link to the source document
