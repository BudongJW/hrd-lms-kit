/**
 * Administrative deadlines from 국민내일배움카드 운영규정 (pure functions, no I/O)
 *
 * Dates are computed literally. Where a rule moves a deadline off weekends or holidays, or the
 * counting start is unclear, the earlier date is shown so nothing is missed.
 */

export interface Duty {
  key: string; // stable id: kind and subject, used to record completion
  kind: string;
  title: string;
  due: string; // YYYY-MM-DD
  courseId: number;
  subject: string; // course, trainee or day it applies to
  basis: string; // rule reference
  link?: string; // screen where the work is prepared
}

export function addDaysISO(d: string, n: number): string {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function addMonthsISO(d: string, n: number): string {
  const t = new Date(d + 'T00:00:00Z');
  const day = t.getUTCDate();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() + n);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** Roster deadline by course length (운영규정 제32조① 표) */
export function rosterDue(start: string, end: string): { due: string; rule: string } {
  const len = daysBetween(start, end) + 1;
  if (len < 10) return { due: start, rule: '10일 미만 과정: 개강일까지' };
  if (len < 30) return { due: addDaysISO(start, 1), rule: '10일 이상 30일 미만: 개강 다음 날까지' };
  const sixMonths = end >= addDaysISO(addMonthsISO(start, 6), -1);
  if (len <= 180 && !sixMonths) return { due: addDaysISO(start, 7), rule: '30일 이상 180일 이하: 개강 후 7일 이내' };
  return { due: addDaysISO(start, 14), rule: '180일 초과 또는 6개월 이상: 개강 후 14일 이내' };
}

export interface CourseInput {
  id: number;
  name: string;
  start: string;
  end: string;
  status: string;
}

export function courseDuties(c: CourseInput): Duty[] {
  const label = c.name;
  const r = rosterDue(c.start, c.end);
  return [
    { key: `start:${c.id}`, kind: '실시신고', title: '훈련 실시신고', due: addDaysISO(c.start, -1), courseId: c.id, subject: label, basis: '운영규정 제29조: 개강 전일까지', link: `/admin/courses/${c.id}` },
    { key: `roster:${c.id}`, kind: '명단 신고', title: '훈련생 명단 신고', due: r.due, courseId: c.id, subject: label, basis: `운영규정 제32조①, ${r.rule}`, link: `/admin/trainees?course=${c.id}` },
    { key: `complete:${c.id}`, kind: '수료 보고', title: '수료, 미수료 보고', due: addDaysISO(c.end, 10), courseId: c.id, subject: label, basis: '운영규정 제38조: 훈련 종료일부터 10일 이내', link: `/admin/completion?course=${c.id}` },
    { key: `survey:${c.id}`, kind: '만족도 조사', title: '훈련생 만족도 조사 응답 안내', due: addDaysISO(c.end, 30), courseId: c.id, subject: label, basis: '운영규정 제33조②: 종료 후 30일 이내 응답', link: `/admin/notices` },
    { key: `jobs:${c.id}`, kind: '취업 지원', title: '수료생 취업 지원 기간 종료', due: addMonthsISO(c.end, 6), courseId: c.id, subject: label, basis: '운영규정 제40조①: 수료 후 6개월 취업 지원', link: `/admin/employment?course=${c.id}` },
    { key: `employ:${c.id}`, kind: '취업 입력', title: '취업 현황 입력 마감', due: addMonthsISO(c.end, 7), courseId: c.id, subject: label, basis: '운영규정 제40조: 종료 후 7개월 이내 입력', link: `/admin/employment?course=${c.id}` },
  ];
}

/** HRD-Net attendance input request for each day with manual entries (운영규정 제34조④, 별지 제18호) */
export function attendanceRequestDuty(courseId: number, courseName: string, date: string, count: number): Duty {
  return {
    key: `attreq:${courseId}:${date}`,
    kind: '출석입력 요청',
    title: `출석입력 요청 ${count}건`,
    due: addDaysISO(date, 1),
    courseId,
    subject: `${courseName}, ${date} 훈련일`,
    basis: '운영규정 제34조④: 사유 발생 다음 날까지, 출석입력요청대장(별지 제18호) 기록',
    link: `/admin/attendance/requests?course=${courseId}&month=${date.slice(0, 7)}`,
  };
}

/** Status change of a trainee (중도탈락, 조기취업, 수강철회) entered in HRD-Net */
export function dropDuty(courseId: number, trainee: { id: number; name: string; status: string; droppedAt: string }): Duty {
  return {
    key: `drop:${trainee.id}`,
    kind: '변동 신고',
    title: `${trainee.status} 처리 HRD-Net 입력`,
    due: addDaysISO(trainee.droppedAt, 1),
    courseId,
    subject: trainee.name,
    basis: '운영규정 제35조: 제적 사유 발생 다음 날까지 처리',
    link: `/admin/trainees/${trainee.id}`,
  };
}

export type Bucket = 'overdue' | 'today' | 'week' | 'later' | 'done';

export function bucketOf(due: string, today: string, done: boolean): Bucket {
  if (done) return 'done';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (daysBetween(today, due) <= 7) return 'week';
  return 'later';
}
