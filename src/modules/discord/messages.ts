/**
 * Message text for Discord (pure functions, tests in test/discord.test.ts)
 *
 * Every message is sent with allowed_mentions { parse: [] } so nothing pings @everyone or a role by accident.
 * Discord caps a message at 2000 characters; longer text is split on line breaks.
 */

/** 홍길동 -> 홍*동, 김수 -> 김*, 남궁민수 -> 남**수 */
export function maskName(name: string): string {
  const n = [...name.trim()];
  if (n.length <= 1) return n.join('');
  if (n.length === 2) return `${n[0]}*`;
  return `${n[0]}${'*'.repeat(n.length - 2)}${n[n.length - 1]}`;
}

export function splitMessage(text: string, max = 1900): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    const l = line.length > max ? `${line.slice(0, max - 1)}…` : line;
    if (cur && cur.length + 1 + l.length > max) {
      out.push(cur);
      cur = l;
    } else cur = cur ? `${cur}\n${l}` : l;
  }
  if (cur) out.push(cur);
  return out;
}

export interface DigestCourse {
  name: string;
  trainingToday: boolean;
  notCheckedIn: string[];
  risks: { name: string; reason: string }[];
}

export interface DigestInput {
  org: string;
  date: string; // YYYY-MM-DD
  courses: DigestCourse[];
  evidenceWaiting: number;
  casesDue: { name: string; step: string; due: string }[];
  privacyDue: { kind: string; due: string }[];
  mask: boolean;
}

const md = (d: string) => `${Number(d.slice(5, 7))}. ${Number(d.slice(8, 10))}.`;

/** Morning summary for the staff channel. Names are masked unless the institution turned masking off */
export function staffDigest(x: DigestInput): string {
  const nm = (s: string) => (x.mask ? maskName(s) : s);
  const lines: string[] = [`**${x.org} 운영 알림** (${md(x.date)})`];
  for (const c of x.courses) {
    lines.push('', `**${c.name}**`);
    if (c.trainingToday) lines.push(c.notCheckedIn.length ? `미입실 ${c.notCheckedIn.length}명: ${c.notCheckedIn.map(nm).join(', ')}` : '미입실 없음');
    else lines.push('오늘은 훈련일이 아님');
    if (c.risks.length) lines.push(`중도탈락 위험 ${c.risks.length}명: ${c.risks.map((r) => `${nm(r.name)} (${r.reason})`).join(', ')}`);
  }
  const todo: string[] = [];
  if (x.evidenceWaiting) todo.push(`증빙 검토 대기 ${x.evidenceWaiting}건`);
  for (const k of x.casesDue) todo.push(`${nm(k.name)} ${k.step} 기한 ${md(k.due)}`);
  for (const p of x.privacyDue) todo.push(`정보주체 ${p.kind} 요구 처리 기한 ${md(p.due)}`);
  if (todo.length) lines.push('', '**처리할 일**', ...todo.map((t) => `- ${t}`));
  lines.push('', '자세한 내용은 LMS 관리 화면에서 확인. 이 알림에는 개인정보를 최소한으로 담음');
  return lines.join('\n');
}

export interface Outlook {
  rate: number; // cumulative attendance rate so far
  periodRate: number | null; // current unit period so far
  periodAbsencesLeft: number | null; // more absences allowed in this unit period before it falls under the allowance rate
  courseAbsencesLeft: number; // more absences allowed before completion falls under the rate
  eventsToNextAbsence: number; // more 지각, 조퇴 or 외출 before one more absence is counted
}

/**
 * How much room is left (what a trainee most wants to know; the idea comes from latecatcher on GitHub).
 * Absent days counted so far include converted 지각/조퇴/외출. Assumes the remaining days are attended.
 */
export function outlook(
  total: { days: number; scheduled: number; attended: number; events: number; rate: number },
  period: { days: number; scheduled: number; attended: number; rate: number } | null,
  p: { minRate: number; completionRate: number; lateToAbsent: number },
): Outlook {
  const allowed = (days: number, rate: number) => Math.floor((days * (100 - rate)) / 100 + 1e-9);
  const absentTotal = total.scheduled - total.attended;
  const absentPeriod = period ? period.scheduled - period.attended : 0;
  const per = p.lateToAbsent > 0 ? p.lateToAbsent : 0;
  return {
    rate: total.rate,
    periodRate: period ? period.rate : null,
    periodAbsencesLeft: period ? Math.max(-1, allowed(period.days, p.minRate) - absentPeriod) : null,
    courseAbsencesLeft: Math.max(-1, allowed(total.days, p.completionRate) - absentTotal),
    eventsToNextAbsence: per ? per - (total.events % per) : 0,
  };
}

export function outlookText(name: string, o: Outlook, p: { minRate: number; completionRate: number }): string {
  const left = (n: number, what: string) => (n < 0 ? `이미 ${what} 기준(${what === '장려금' ? p.minRate : p.completionRate}%) 미달` : `결석 ${n}일까지 ${what} 기준 유지`);
  const lines = [`**${name} 님 출결**`, `누적 출석률 ${o.rate.toFixed(1)}%`];
  if (o.periodRate !== null && o.periodAbsencesLeft !== null) lines.push(`이번 단위기간 ${o.periodRate.toFixed(1)}%, ${left(o.periodAbsencesLeft, '장려금')}`);
  lines.push(`과정 전체: ${left(o.courseAbsencesLeft, '수료')}`);
  if (o.eventsToNextAbsence) lines.push(`지각, 조퇴, 외출 ${o.eventsToNextAbsence}회 더 하면 결석 1일로 계산됨`);
  lines.push('남은 훈련일에 모두 출석한다고 가정한 계산이며 공식 기록은 HRD-Net 기준');
  return lines.join('\n');
}

export function noticeText(x: { org: string; course?: string | null; title: string; body: string; url?: string }): string {
  const head = `**[공지] ${x.title}**${x.course ? ` (${x.course})` : ''}`;
  const tail = x.url ? `\n\n전체 내용: ${x.url}` : '';
  const room = 1900 - head.length - tail.length - 2;
  const body = x.body.length > room ? `${x.body.slice(0, Math.max(0, room - 1))}…` : x.body;
  return `${head}\n${body}${tail}`;
}
