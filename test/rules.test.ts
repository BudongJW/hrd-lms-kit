// Unit tests for attendance, unit periods and allowances (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POLICY } from '../src/config.ts';
import { allowance, dropCheck, judgeTimes, judgeCompletion, monthAnchor, summarize, trainingDays, unitPeriods, weightedScore } from '../src/lib/rules.ts';

const P = DEFAULT_POLICY;

test('unit periods: one month from start, last one ends with the course', () => {
  const ps = unitPeriods('2026-09-01', '2026-11-20');
  assert.deepEqual(ps, [
    { no: 1, from: '2026-09-01', to: '2026-09-30' },
    { no: 2, from: '2026-10-01', to: '2026-10-31' },
    { no: 3, from: '2026-11-01', to: '2026-11-20' },
  ]);
  const mid = unitPeriods('2026-09-15', '2026-11-14');
  assert.equal(mid[0].to, '2026-10-14');
  assert.equal(mid[1].from, '2026-10-15');
  assert.equal(mid[1].to, '2026-11-14');
});

test('unit periods: missing day of month ends at month end (Civil Act Art. 160)', () => {
  assert.equal(monthAnchor('2026-01-31', 1), '2026-03-01');
  const ps = unitPeriods('2026-01-31', '2026-04-10');
  assert.equal(ps[0].to, '2026-02-28');
  assert.equal(ps[1].from, '2026-03-01');
});

test('training days: skip weekends and holidays, include make-up days', () => {
  const days = trainingDays('2026-11-02', '2026-11-15', [1, 2, 3, 4, 5], ['2026-11-05'], [{ date: '2026-11-14', is_holiday: 0 }]);
  assert.equal(days.length, 10); // 10 weekdays - 1 holiday + 1 Saturday make-up
  assert.ok(!days.includes('2026-11-05'));
  assert.ok(days.includes('2026-11-14'));
});

test('judge check-in and check-out times', () => {
  assert.equal(judgeTimes('08:50', '18:05', '09:00', '18:00', P), '출석');
  assert.equal(judgeTimes('09:10', '18:05', '09:00', '18:00', P), '지각');
  assert.equal(judgeTimes('08:50', '16:00', '09:00', '18:00', P), '조퇴');
  assert.equal(judgeTimes('08:50', '12:30', '09:00', '18:00', P), '결석'); // 3 h / 8 h = 37.5%
  assert.equal(judgeTimes(null, null, '09:00', '18:00', P), '결석');
  assert.equal(judgeTimes('09:20', null, '09:00', '18:00', P), '지각'); // day in progress
});

test('rate: three late/early/out events = one absence', () => {
  const days = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'];
  const rec = new Map<string, string>(days.map((d) => [d, '출석']));
  rec.set('2026-11-03', '지각');
  rec.set('2026-11-04', '조퇴');
  rec.set('2026-11-05', '외출');
  rec.set('2026-11-06', '결석');
  rec.set('2026-11-09', '공가');
  const s = summarize(days, rec, '2026-11-30', 3);
  assert.equal(s.converted, 1);
  assert.equal(s.attended, 8); // 10 - 1 absent - 1 converted
  assert.equal(s.rate, 80);
});

test('rate: future days excluded, past days without records are absences', () => {
  const days = ['2026-11-02', '2026-11-03', '2026-11-04'];
  const rec = new Map<string, string>([['2026-11-02', '출석']]);
  const s = summarize(days, rec, '2026-11-04', 3);
  assert.equal(s.scheduled, 2); // 11-04 (today) without a record is not counted yet
  assert.equal(s.missing, 1);
  assert.equal(s.rate, 50);
});

test('allowance: 2026 KDT KRW 10,000 per day, cap 200,000 for 5+ hour days', () => {
  const hours = { dailyHours: 8, totalHours: 960 };
  const full = { scheduled: 21, total: 21, present: 21, late: 0, early: 0, out: 0, absent: 0, leave: 0, missing: 0, converted: 0, attended: 21, rate: 100 };
  assert.deepEqual(allowance(full, P, hours), { eligible: true, reason: '', base: 200000, extra: 0, total: 200000 });
  const part = { ...full, attended: 17, rate: 81 };
  assert.equal(allowance(part, P, hours).base, 170000);
  const low = { ...full, attended: 16, rate: 76.2 };
  assert.equal(allowance(low, P, hours).eligible, false);
  assert.equal(allowance(full, P, hours, true).eligible, false);
});

test('allowance: short days, courses under 140 hours, special allowance', () => {
  const s = { scheduled: 20, total: 20, present: 20, late: 0, early: 0, out: 0, absent: 0, leave: 0, missing: 0, converted: 0, attended: 20, rate: 100 };
  assert.equal(allowance(s, P, { dailyHours: 4, totalHours: 400 }).base, 86000);
  assert.equal(allowance(s, P, { dailyHours: 8, totalHours: 120 }).eligible, false);
  const ai = { ...P, extraDaily: 10000, extraCap: 200000 };
  assert.equal(allowance(s, ai, { dailyHours: 8, totalHours: 960 }).total, 400000);
  assert.equal(allowance(s, ai, { dailyHours: 8, totalHours: 300 }).extra, 0); // under 350 hours
});

test('dismissal: total absences over 20%', () => {
  const total = { scheduled: 50, total: 100, present: 28, late: 0, early: 0, out: 0, absent: 22, leave: 0, missing: 0, converted: 0, attended: 28, rate: 56 };
  assert.match(dropCheck(total, [], P) ?? '', /총 결석 22일/);
  const ok = { ...total, absent: 2, present: 48, attended: 48 };
  assert.equal(dropCheck(ok, [], P), null);
});

test('completion and weighted average', () => {
  assert.equal(judgeCompletion(80, null, P).pass, true);
  assert.equal(judgeCompletion(79.9, null, P).pass, false);
  assert.equal(judgeCompletion(90, 55, { ...P, completionScore: 60 }).pass, false);
  assert.equal(weightedScore([{ weight: 30, max: 100, score: 80 }, { weight: 70, max: 50, score: 40 }]), 80);
  assert.equal(weightedScore([{ weight: 1, max: 100, score: null }]), null);
});

test('a day with two of 지각, 조퇴, 외출 is two occurrences but one attended day (운영규정 제34조②4호)', async () => {
  const { combineStatus, noCheckout } = await import('../src/lib/rules.ts');
  const days = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'];
  const rec = new Map<string, string>([
    ['2026-09-01', '지각&조퇴'],
    ['2026-09-02', '외출'],
    ['2026-09-03', '출석'],
    ['2026-09-04', '출석'],
  ]);
  const s = summarize(days, rec, '2026-09-04', 3);
  assert.equal(s.late + s.early + s.out, 3); // 지각 + 조퇴 + 외출
  assert.equal(s.partial, 2);
  assert.equal(s.converted, 1); // three occurrences make one absence
  assert.equal(s.attended, 3); // 4 days - 1 converted
  assert.equal(s.rate, 75);
  // Before this rule the same day counted once: two occurrences, no conversion
  assert.equal(summarize(days, new Map([...rec, ['2026-09-01', '지각']]), '2026-09-04', 3).converted, 0);

  assert.equal(judgeTimes('09:20', '16:00', '09:00', '18:00', P), '지각&조퇴');
  assert.equal(judgeTimes('09:20', '18:00', '09:00', '18:00', P), '지각');
  assert.equal(combineStatus(['조퇴', '지각']), '지각&조퇴');
  assert.equal(combineStatus(['조퇴', '외출']), '외출&조퇴');
  assert.equal(combineStatus(['공가']), '공가');
  assert.equal(combineStatus(['휴가']), null);

  assert.equal(noCheckout({ source: 'self', check_in: '09:00', check_out: null }, '2026-09-01', '2026-09-02'), true);
  assert.equal(noCheckout({ source: 'self', check_in: '09:00', check_out: null }, '2026-09-02', '2026-09-02'), false); // today: still in progress
  assert.equal(noCheckout({ source: 'manual', check_in: '09:00', check_out: null }, '2026-09-01', '2026-09-02'), false);
});
