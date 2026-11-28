import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RETENTION, addMonths, applicantDue, clampRetention, courseDue, isPermAction, logCutoff, requestDue } from '../src/modules/privacy/rules.ts';

test('month arithmetic clamps to the month end', () => {
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2026-11-28', -24), '2024-11-28');
  assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
});

test('course records are due 5 years after the course ends', () => {
  assert.equal(courseDue('2027-02-26', DEFAULT_RETENTION), '2032-02-26');
  assert.equal(applicantDue('2026-08-31', DEFAULT_RETENTION), '2027-08-31');
});

test('retention cannot be set below the legal minimums', () => {
  assert.deepEqual(clampRetention({ courseYears: 1, applicantMonths: 0, accessYears: 0, permYears: 1 }), {
    courseYears: 5, applicantMonths: 1, accessYears: 1, permYears: 3,
  });
  assert.deepEqual(clampRetention({ courseYears: 'x' as never }), DEFAULT_RETENTION);
});

test('permission-change logs are told apart from access logs', () => {
  assert.equal(isPermAction('user.create'), true);
  assert.equal(isPermAction('user.mfa.reset'), true);
  assert.equal(isPermAction('settings.modules'), true);
  assert.equal(isPermAction('account.mfa.on'), true);
  assert.equal(isPermAction('settings.brand'), false);
  assert.equal(isPermAction('trainee.view'), false);
});

test('log cut-off and the 10-day answer deadline', () => {
  assert.equal(logCutoff('2026-11-28', 2), '2024-11-28 00:00:00');
  assert.equal(requestDue('2026-11-28'), '2026-12-08');
  assert.equal(requestDue('2026-12-25 10:00:00'), '2027-01-04');
});
