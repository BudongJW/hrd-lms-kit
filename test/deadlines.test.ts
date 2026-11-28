import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsISO, bucketOf, courseDuties, rosterDue } from '../src/modules/deadlines/rules.ts';

test('roster deadline follows course length (운영규정 제32조①)', () => {
  assert.equal(rosterDue('2026-12-01', '2026-12-05').due, '2026-12-01'); // 5 days
  assert.equal(rosterDue('2026-12-01', '2026-12-20').due, '2026-12-02'); // 20 days
  assert.equal(rosterDue('2026-12-01', '2027-03-31').due, '2026-12-08'); // 121 days
  assert.equal(rosterDue('2026-09-01', '2027-02-26').due, '2026-09-08'); // 179 days, under 6 months
  assert.equal(rosterDue('2026-09-01', '2027-02-28').due, '2026-09-15'); // 6 months
  assert.equal(rosterDue('2026-06-01', '2027-02-26').due, '2026-06-15'); // over 180 days
});

test('course duties: start report, completion report, survey, employment entry', () => {
  const d = Object.fromEntries(courseDuties({ id: 1, name: 'x', start: '2026-09-01', end: '2027-02-26', status: '운영' }).map((x) => [x.kind, x.due]));
  assert.equal(d['실시신고'], '2026-08-31');
  assert.equal(d['수료 보고'], '2027-03-08');
  assert.equal(d['만족도 조사'], '2027-03-28');
  assert.equal(d['취업 입력'], '2027-09-26');
});

test('month arithmetic clamps to month end', () => {
  assert.equal(addMonthsISO('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonthsISO('2027-01-31', 1), '2027-02-28');
});

test('buckets', () => {
  assert.equal(bucketOf('2026-11-27', '2026-11-28', false), 'overdue');
  assert.equal(bucketOf('2026-11-28', '2026-11-28', false), 'today');
  assert.equal(bucketOf('2026-12-05', '2026-11-28', false), 'week');
  assert.equal(bucketOf('2026-12-06', '2026-11-28', false), 'later');
  assert.equal(bucketOf('2026-11-01', '2026-11-28', true), 'done');
});
