/** Per-course attendance statistics (dashboard, roster, allowance, completion) */
import type { AttRow, Course, Ctx, Trainee } from '../types';
import { attendanceOf, daysFor, scheduleOf, statusMap, today, traineesOf } from './ctx';
import { absentStreak, dropCheck, summarize, unitPeriods, type AttSummary } from './rules';

export interface TraineeStat {
  t: Trainee;
  sum: AttSummary;
  streak: number;
  risk: string | null;
}

export interface CourseStats {
  days: string[];
  trainees: Trainee[];
  att: Map<number, Map<string, AttRow>>;
  stats: TraineeStat[];
  active: TraineeStat[];
  avgRate: number;
  risks: TraineeStat[];
}

/**
 * Risk order
 * 1. Mandatory dismissal thresholds (over 20% total, 50%+ in a unit) reached or near
 * 2. Consecutive absences
 * 3. Cumulative attendance rate
 */
export async function courseStats(c: Ctx, course: Course, asOf = today()): Promise<CourseStats> {
  const policy = c.get('tenant').policy;
  const [days, trainees, att] = await Promise.all([scheduleOf(c, course), traineesOf(c, course.id), attendanceOf(c, course.id)]);
  const periods = unitPeriods(course.start_date, course.end_date);
  const stats: TraineeStat[] = trainees.map((t) => {
    const td = daysFor(days, t);
    const rec = statusMap(att.get(t.id));
    const sum = summarize(td, rec, asOf, policy.lateToAbsent);
    const streak = absentStreak(td, rec, asOf);
    let risk: string | null = null;
    if (t.status === '수강중' && sum.scheduled > 0) {
      const ps = periods.filter((p) => p.from <= asOf).map((p) => summarize(td.filter((d) => d >= p.from && d <= p.to), rec, asOf, policy.lateToAbsent));
      risk = dropCheck(sum, ps, policy);
      if (!risk && streak >= policy.riskAbsentStreak) risk = `연속 결석 ${streak}일`;
      if (!risk && sum.rate < policy.riskRate) risk = `출석률 ${sum.rate.toFixed(1)}%`;
    }
    return { t, sum, streak, risk };
  });
  const active = stats.filter((s) => s.t.status === '수강중' || s.t.status === '수료' || s.t.status === '미수료');
  const rated = active.filter((s) => s.sum.scheduled > 0);
  const avgRate = rated.length ? Math.round((rated.reduce((a, s) => a + s.sum.rate, 0) / rated.length) * 10) / 10 : 0;
  return { days, trainees, att, stats, active, avgRate, risks: stats.filter((s) => s.risk) };
}
