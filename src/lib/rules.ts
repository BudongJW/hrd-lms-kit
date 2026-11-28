/**
 * Attendance judgement, unit periods, rates, allowances, completion
 *
 * Pure functions with no dependencies (unit tests in test/rules.test.ts).
 * Change institution rules here and screens, lists and CSV exports follow.
 */

export type AttStatus = '출석' | '지각' | '조퇴' | '외출' | '결석' | '공가' | '지각&조퇴' | '지각&외출' | '외출&조퇴';

/**
 * 운영규정 제34조②4호 counts 지각, 조퇴 and 외출 as occurrences ("3회"), so a day with two of them is two
 * occurrences. HRD-Net reports such days as 지각&조퇴, 지각&외출 or 외출&조퇴; the LMS uses the same names.
 */
const EVENT_ORDER = ['지각', '외출', '조퇴'] as const;

/** Joins event parts into one status in HRD-Net's order (지각, 외출, 조퇴); null if nothing usable */
export function combineStatus(parts: string[]): AttStatus | null {
  const base = ['출석', '결석', '공가'];
  if (parts.length === 1 && base.includes(parts[0])) return parts[0] as AttStatus;
  const ev = EVENT_ORDER.filter((e) => parts.includes(e));
  if (!ev.length || ev.length !== parts.length) return null;
  if (ev.length === 3) return '지각&조퇴'; // three events in one day is not an HRD-Net status; keep the two that end the day early
  return ev.join('&') as AttStatus;
}

export interface RulePolicy {
  minRate: number;
  lateToAbsent: number;
  graceMinutes: number;
  halfDayRule: number;
  lunchStart: string;
  lunchMinutes: number;
  allowanceMinHours: number;
  shortDayHours: number;
  dailyAllowance: number;
  monthlyCap: number;
  dailyAllowanceShort: number;
  monthlyCapShort: number;
  extraMinHours: number;
  extraDaily: number;
  extraCap: number;
  completionRate: number;
  completionScore: number;
  dropTotalRate: number;
  dropPeriodRate: number;
}

/* ---------- Dates ---------- */

const DAY = 86400000;

export function toDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(s: string, n: number): string {
  return fmt(new Date(toDate(s).getTime() + n * DAY));
}

export function diffDays(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY);
}

export function weekday(s: string): number {
  return toDate(s).getUTCDay();
}

function daysInMonth(y: number, m0: number): number {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
}

/**
 * Same day k months after start. If that day does not exist, the 1st of the next month.
 * (Civil Act Art. 160: a month-based period ends the day before; if no such day, at month end)
 */
export function monthAnchor(start: string, k: number): string {
  const d = toDate(start);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + k;
  const day = d.getUTCDate();
  const ty = y + Math.floor(m / 12);
  const tm = ((m % 12) + 12) % 12;
  if (day <= daysInMonth(ty, tm)) return fmt(new Date(Date.UTC(ty, tm, day)));
  return fmt(new Date(Date.UTC(ty, tm + 1, 1)));
}

export interface UnitPeriod {
  no: number;
  from: string;
  to: string;
}

/** Unit periods of one month from the start date. The last one ends on the course end date. */
export function unitPeriods(start: string, end: string): UnitPeriod[] {
  const out: UnitPeriod[] = [];
  if (!start || !end || start > end) return out;
  let k = 0;
  let from = start;
  while (from <= end && k < 60) {
    const next = monthAnchor(start, k + 1);
    const to = addDays(next, -1) < end ? addDays(next, -1) : end;
    out.push({ no: k + 1, from, to });
    from = next;
    k++;
  }
  return out;
}

/* ---------- Training days ---------- */

export interface DayOverride {
  date: string;
  is_holiday: number;
}

/**
 * Scheduled training days
 * - Course weekdays minus holidays (tenant-wide and per course)
 * - Plus make-up days (is_holiday=0 on a non-training weekday)
 */
export function trainingDays(
  start: string,
  end: string,
  weekdays: number[],
  holidays: string[],
  overrides: DayOverride[] = [],
): string[] {
  const off = new Set(holidays);
  const forceOff = new Set(overrides.filter((o) => o.is_holiday).map((o) => o.date));
  const forceOn = new Set(overrides.filter((o) => !o.is_holiday).map((o) => o.date));
  const wd = new Set(weekdays);
  const days: string[] = [];
  if (!start || !end) return days;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (forceOff.has(d)) continue;
    if (forceOn.has(d) || (wd.has(weekday(d)) && !off.has(d))) days.push(d);
  }
  return days;
}

/* ---------- Check-in and check-out judgement ---------- */

export function toMin(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Judge a day from check-in and check-out times
 * - no check-in: absent
 * - attended under halfDayRule% of daily hours: absent
 * - check-in after start + grace: late
 * - check-out before end: early leave; both late and early: 지각&조퇴 (two occurrences)
 * - no check-out yet (day in progress): judged on check-in only
 */
export function judgeTimes(
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
  startTime: string,
  endTime: string,
  p: Pick<RulePolicy, 'graceMinutes' | 'halfDayRule' | 'lunchStart' | 'lunchMinutes'>,
): AttStatus {
  const s = toMin(startTime) ?? 540;
  const e = toMin(endTime) ?? 1080;
  const i = toMin(checkIn);
  const o = toMin(checkOut);
  if (i === null) return '결석';
  const late = i > s + (p.graceMinutes || 0);
  if (o === null) return late ? '지각' : '출석';

  const ls = toMin(p.lunchStart) ?? 720;
  const le = ls + (p.lunchMinutes || 0);
  const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
  const total = e - s - overlap(s, e, ls, le);
  const from = Math.max(i, s);
  const to = Math.min(o, e);
  const attended = to > from ? to - from - overlap(from, to, ls, le) : 0;
  if (total > 0 && (attended / total) * 100 < (p.halfDayRule || 0)) return '결석';
  if (late && o < e) return '지각&조퇴';
  if (late) return '지각';
  if (o < e) return '조퇴';
  return '출석';
}

/** A past day checked in with the trainee's own button but never checked out (counted as 결석, 운영규정 제34조②) */
export function noCheckout(r: { source: string | null; check_in: string | null; check_out: string | null }, date: string, today: string): boolean {
  return r.source === 'self' && !!r.check_in && !r.check_out && date < today;
}

/* ---------- Attendance rate ---------- */

export interface AttSummary {
  scheduled: number; // scheduled days up to asOf
  total: number; // all scheduled days
  present: number;
  late: number; // occurrences, including those inside combined statuses
  early: number;
  out: number;
  partial: number; // days with at least one of 지각, 조퇴, 외출 (each counts once as attended)
  absent: number;
  leave: number;
  missing: number; // no record (counted as absent)
  converted: number; // absences converted from late/early/out
  attended: number; // days counted as attended
  rate: number; // rate (%) with one decimal
}

/**
 * rate = attended days / scheduled days x 100
 * attended = present + days with 지각/조퇴/외출 + excused - converted
 * converted = floor((occurrences of 지각, 조퇴, 외출) / lateToAbsent); a 지각&조퇴 day is two occurrences
 * Days after asOf have not happened yet and are left out of the denominator.
 */
export function summarize(
  days: string[],
  records: Map<string, AttStatus | string>,
  asOf: string,
  lateToAbsent: number,
): AttSummary {
  const s: AttSummary = {
    scheduled: 0,
    total: days.length,
    present: 0,
    late: 0,
    early: 0,
    out: 0,
    partial: 0,
    absent: 0,
    leave: 0,
    missing: 0,
    converted: 0,
    attended: 0,
    rate: 0,
  };
  for (const d of days) {
    if (d > asOf) continue;
    s.scheduled++;
    const st = records.get(d);
    if (st === '출석') s.present++;
    else if (st === '공가') s.leave++;
    else if (st === '결석') s.absent++;
    else if (st && /지각|조퇴|외출/.test(st)) {
      s.partial++;
      if (st.includes('지각')) s.late++;
      if (st.includes('조퇴')) s.early++;
      if (st.includes('외출')) s.out++;
    }
    else if (d < asOf) s.missing++;
    else s.scheduled--; // today without a record is not counted yet
  }
  const lateSum = s.late + s.early + s.out;
  s.converted = lateToAbsent > 0 ? Math.floor(lateSum / lateToAbsent) : 0;
  s.attended = s.present + s.partial + s.leave - s.converted;
  s.rate = s.scheduled > 0 ? Math.round((s.attended / s.scheduled) * 1000) / 10 : 0;
  return s;
}

/* ---------- Training allowance ---------- */

export interface Allowance {
  eligible: boolean;
  reason: string;
  base: number;
  extra: number;
  total: number;
}

export interface CourseHours {
  dailyHours: number; // scheduled hours per day
  totalHours: number; // total course hours
}

/** Truncate amounts under KRW 10 (Learning Card Rules Art. 54) */
export function floor10(n: number): number {
  return Math.floor(n / 10) * 10;
}

/**
 * Training allowance and extra allowance (special allowance) for a unit period
 * - Eligible: course hours >= allowanceMinHours, rate >= minRate, not excluded
 * - Allowance = attended days x daily rate (short-day rate below shortDayHours), capped per unit period
 * - Extra = attended days x extra daily rate, capped
 *   only when course hours >= extraMinHours and daily hours >= shortDayHours
 * - Amounts under KRW 10 truncated
 */
export function allowance(s: AttSummary, p: RulePolicy, h: CourseHours, excluded = false): Allowance {
  const none = (reason: string): Allowance => ({ eligible: false, reason, base: 0, extra: 0, total: 0 });
  if (excluded) return none('지급 제외 대상');
  if (h.totalHours < p.allowanceMinHours) return none(`총 ${p.allowanceMinHours}시간 미만 과정`);
  if (s.scheduled === 0) return none('훈련일 없음');
  if (s.rate < p.minRate) return none(`출석률 ${p.minRate}% 미만`);
  const short = h.dailyHours < p.shortDayHours;
  const daily = short ? p.dailyAllowanceShort : p.dailyAllowance;
  const cap = short ? p.monthlyCapShort : p.monthlyCap;
  const base = floor10(Math.min(s.attended * daily, cap));
  let extra = 0;
  if (p.extraDaily > 0 && !short && h.totalHours >= p.extraMinHours) {
    extra = s.attended * p.extraDaily;
    if (p.extraCap > 0) extra = Math.min(extra, p.extraCap);
    extra = floor10(extra);
  }
  return { eligible: true, reason: '', base, extra, total: base + extra };
}

/**
 * Mandatory dismissal check
 * - total absences (incl. converted) over dropTotalRate% of all scheduled days
 * - absences of dropPeriodRate% or more within a unit period (units of 14+ days)
 */
export function dropCheck(total: AttSummary, periods: AttSummary[], p: Pick<RulePolicy, 'dropTotalRate' | 'dropPeriodRate'>): string | null {
  const absent = (x: AttSummary) => x.scheduled - x.attended;
  const limit = (total.total * p.dropTotalRate) / 100;
  if (total.total > 0 && absent(total) > limit) return `총 결석 ${absent(total)}일 (기준 ${Math.floor(limit)}일 초과)`;
  for (const ps of periods) {
    if (ps.total >= 14 && absent(ps) >= Math.round((ps.total * p.dropPeriodRate) / 100)) return `단위기간 결석 ${absent(ps)}일 (${p.dropPeriodRate}% 이상)`;
  }
  if (total.total > 0 && absent(total) >= Math.floor(limit * 0.75) && absent(total) > 0) return `제적 기준 근접 (총 결석 ${absent(total)}일, 기준 ${Math.floor(limit)}일)`;
  return null;
}

/* ---------- Assessment and completion ---------- */

export interface ScoreItem {
  weight: number;
  max: number;
  score: number | null;
}

/** Weighted average on a 100-point scale. null when no scores */
export function weightedScore(items: ScoreItem[]): number | null {
  let w = 0;
  let sum = 0;
  for (const it of items) {
    if (it.score === null || it.score === undefined || !it.max) continue;
    w += it.weight;
    sum += (it.score / it.max) * 100 * it.weight;
  }
  if (w === 0) return null;
  return Math.round((sum / w) * 10) / 10;
}

export interface Completion {
  pass: boolean;
  reasons: string[];
}

export function judgeCompletion(rate: number, score: number | null, p: RulePolicy): Completion {
  const reasons: string[] = [];
  if (rate < p.completionRate) reasons.push(`출석률 ${p.completionRate}% 미만`);
  if (p.completionScore > 0) {
    if (score === null) reasons.push('평가 점수 없음');
    else if (score < p.completionScore) reasons.push(`평가 ${p.completionScore}점 미만`);
  }
  return { pass: reasons.length === 0, reasons };
}

/** Current streak of absences before asOf (missing records included) */
export function absentStreak(days: string[], records: Map<string, AttStatus | string>, asOf: string): number {
  let n = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d >= asOf) continue;
    const st = records.get(d);
    if (!st || st === '결석') n++;
    else break;
  }
  return n;
}
