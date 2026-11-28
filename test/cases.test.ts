import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trainingDays, unitPeriods } from '../src/lib/rules.ts';
import {
  appealDeadline, closesCase, discretionaryAllowed, finalOutcome, leaveType, mandatoryCause, mandatoryDismissalDate, nextStep,
} from '../src/modules/cases/rules.ts';

const P = { lateToAbsent: 3, dropTotalRate: 20, dropPeriodRate: 50 };
// Mon to Fri, 2026-09-01 to 2026-11-30, no holidays
const DAYS = trainingDays('2026-09-01', '2026-11-30', [1, 2, 3, 4, 5], [], []);
const PERIODS = unitPeriods('2026-09-01', '2026-11-30');
const present = () => new Map(DAYS.map((d) => [d, '출석']));

test('no cause while attendance is fine', () => {
  assert.equal(mandatoryCause(DAYS, present(), PERIODS, '2026-11-30', P), null);
});

test('total absences: the cause is the first day the 20% limit is exceeded', () => {
  const rec = present();
  const limit = Math.floor(DAYS.length * 0.2); // 13 of 65 days
  // Absent from 2026-10-01 on (later than any unit-period trigger would be? keep under 50% per period)
  const absentDays = DAYS.filter((d) => d >= '2026-09-14').filter((_, i) => i % 3 === 0).slice(0, limit + 1);
  for (const d of absentDays) rec.set(d, '결석');
  const c = mandatoryCause(DAYS, rec, PERIODS, '2026-11-30', P);
  assert.equal(c?.ground, 'absence_total');
  assert.equal(c?.date, absentDays[limit]); // the 14th absence
  assert.match(c!.text, /총 결석 14일/);
});

test('three late arrivals count as one absence toward the limit', () => {
  const rec = present();
  const late = DAYS.filter((d) => d >= '2026-10-01').slice(0, 42); // 42 lates = 14 absences
  for (const d of late) rec.set(d, '지각');
  const c = mandatoryCause(DAYS, rec, PERIODS, '2026-11-30', P);
  assert.equal(c?.ground, 'absence_total');
  assert.equal(c?.date, late[41]);
});

test('unit period: half the days absent in a 14+ day period', () => {
  const rec = present();
  const first = DAYS.filter((d) => d >= PERIODS[0].from && d <= PERIODS[0].to); // 22 training days in September
  const need = Math.round(first.length / 2);
  const abs = first.slice(0, need);
  for (const d of abs) rec.set(d, '결석');
  const c = mandatoryCause(DAYS, rec, PERIODS, '2026-11-30', P);
  assert.equal(c?.ground, 'absence_period');
  assert.equal(c?.date, abs[need - 1]);
  assert.match(c!.text, /^1단위기간 결석 11일/);
});

test('a cause after the as-of date is not reported', () => {
  const rec = present();
  for (const d of DAYS.slice(30, 45)) rec.set(d, '결석');
  assert.equal(mandatoryCause(DAYS, rec, PERIODS, DAYS[35], P), null);
});

test('dates: dismissal the next day, appeal within 3 days', () => {
  assert.equal(mandatoryDismissalDate('2026-11-30'), '2026-12-01');
  assert.equal(appealDeadline('2026-12-01'), '2026-12-04');
});

test('discretionary dismissal only before 80% of training days', () => {
  const edge = Math.ceil(DAYS.length * 0.8); // taking this many days reaches 80%
  assert.equal(discretionaryAllowed(DAYS, DAYS[edge - 2]).allowed, true);
  assert.equal(discretionaryAllowed(DAYS, DAYS[edge - 2]).taken, edge - 1);
  assert.equal(discretionaryAllowed(DAYS, DAYS[edge - 1]).allowed, false);
  assert.equal(discretionaryAllowed(DAYS, '2026-08-31').allowed, true);
});

test('leaving within the registration period is 수강철회', () => {
  assert.equal(leaveType('2026-09-08', '2026-09-08'), '수강철회');
  assert.equal(leaveType('2026-09-09', '2026-09-08'), '중도포기');
});

test('steps run in order; improvement and upheld appeals close the case', () => {
  assert.equal(nextStep('discretionary', [])?.key, 'record');
  assert.equal(nextStep('discretionary', [{ step: 'record' }, { step: 'warning' }])?.key, 'review');
  assert.equal(nextStep('withdrawal', [{ step: 'confirm' }, { step: 'status' }, { step: 'hrd' }]), null);
  assert.equal(closesCase('review', '개선됨'), '개선');
  assert.equal(closesCase('review', '미개선'), null);
  assert.equal(closesCase('appeal', '인용(부당 판정)'), '원상회복');
  assert.equal(closesCase('appeal', '기각'), null);
  assert.equal(finalOutcome('mandatory', ''), '제적');
  assert.equal(finalOutcome('withdrawal', '수강철회'), '수강철회');
});
