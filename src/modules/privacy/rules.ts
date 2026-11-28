/**
 * Retention periods, purge due dates and privacy-request deadlines (pure, tests in test/privacy.test.ts)
 *
 * - 국민내일배움카드 운영규정 제58조: training records kept 5 years
 * - 개인정보의 안전성 확보조치 기준 제5조③: records of granting, changing and removing access rights kept 3 years
 * - 같은 기준 제8조①: access logs kept 1 year, 2 years when sensitive data (health data in evidence files) is processed
 * - 개인정보 보호법 제21조: destroy without delay once the period ends; 제35조~제37조 and 시행령 제41조, 제43조, 제44조:
 *   answer requests for access, correction or deletion, and suspension within 10 days
 */

export interface Retention {
  /** Training records, counted from the course end date (years) */
  courseYears: number;
  /** Applicants who never enrolled, counted from the course start date (months) */
  applicantMonths: number;
  /** Access and activity logs (years) */
  accessYears: number;
  /** Logs of account and permission changes (years) */
  permYears: number;
}

export const DEFAULT_RETENTION: Retention = { courseYears: 5, applicantMonths: 12, accessYears: 2, permYears: 3 };

/** Lower bounds the screen will not go below */
export const MIN_RETENTION: Retention = { courseYears: 5, applicantMonths: 1, accessYears: 1, permYears: 3 };

export function clampRetention(r: Partial<Retention>): Retention {
  const n = (v: unknown, d: number, min: number, max: number) => {
    const x = Math.round(Number(v));
    return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d;
  };
  return {
    courseYears: n(r.courseYears, DEFAULT_RETENTION.courseYears, MIN_RETENTION.courseYears, 20),
    applicantMonths: n(r.applicantMonths, DEFAULT_RETENTION.applicantMonths, MIN_RETENTION.applicantMonths, 120),
    accessYears: n(r.accessYears, DEFAULT_RETENTION.accessYears, MIN_RETENTION.accessYears, 10),
    permYears: n(r.permYears, DEFAULT_RETENTION.permYears, MIN_RETENTION.permYears, 10),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Adds whole months, clamping to the month end (2026-08-31 + 6 months = 2027-02-28) */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

/** First day the course records may be destroyed (the day after the period ends) */
export const courseDue = (endDate: string, r: Retention) => addMonths(endDate, r.courseYears * 12);
export const applicantDue = (startDate: string, r: Retention) => addMonths(startDate, r.applicantMonths);

/** Audit actions that record access-right changes (kept longer) */
export const PERM_ACTIONS = ['user.%', 'tenant.%', 'settings.modules', 'account.mfa.%'];
export const isPermAction = (a: string) => PERM_ACTIONS.some((p) => (p.endsWith('%') ? a.startsWith(p.slice(0, -1)) : a === p));

/** Cut-off timestamp (UTC, SQLite format) for logs older than the period */
export function logCutoff(todayKst: string, years: number): string {
  return `${addMonths(todayKst, -years * 12)} 00:00:00`;
}

export const REQUEST_KINDS = ['열람', '정정', '삭제', '처리정지'] as const;
export const REQUEST_BASIS: Record<string, string> = {
  열람: '개인정보 보호법 제35조, 시행령 제41조④',
  정정: '개인정보 보호법 제36조, 시행령 제43조',
  삭제: '개인정보 보호법 제36조, 시행령 제43조',
  처리정지: '개인정보 보호법 제37조, 시행령 제44조',
};

/** Answer due 10 days after receipt */
export function requestDue(received: string): string {
  const t = Date.parse(received.slice(0, 10) + 'T00:00:00Z') + 10 * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}
