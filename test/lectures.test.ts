import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capRanges,
  checkBeat,
  countSeconds,
  decodeBitmap,
  earnedStatus,
  emptyBitmap,
  encodeBitmap,
  furthest,
  markRange,
  parseDuration,
  percent,
  youtubeId,
} from '../src/modules/lectures/progress.ts';

const rules = { duration: 600, maxRate: 1, countHidden: false };

test('credits only what real elapsed time allows', () => {
  const ok = checkBeat(rules, { ranges: [[0, 15]], rate: 1, hidden: false }, 15);
  assert.deepEqual(ok.credit, [[0, 15]]);
  // claiming 5 minutes after 15 seconds of wall time: only 15 + 3 s tolerance counts
  const fake = checkBeat(rules, { ranges: [[0, 300]], rate: 1, hidden: false }, 15);
  assert.equal(fake.seconds, 18);
  assert.equal(fake.reason, 'clipped');
  // long gaps do not bank credit
  const idle = checkBeat(rules, { ranges: [[0, 600]], rate: 1, hidden: false }, 3600);
  assert.equal(idle.seconds, 48);
});

test('several ranges after seeks share one budget', () => {
  const r = checkBeat(rules, { ranges: [[0, 6], [100, 108]], rate: 1, hidden: false }, 15);
  assert.deepEqual(r.credit, [[0, 6], [100, 108]]);
  assert.equal(r.seconds, 14);
});

test('playback faster than allowed and hidden tabs earn nothing', () => {
  assert.equal(checkBeat(rules, { ranges: [[0, 15]], rate: 1.5, hidden: false }, 15).seconds, 0);
  assert.equal(checkBeat(rules, { ranges: [[0, 15]], rate: 1, hidden: true }, 15).seconds, 0);
  const fast = { ...rules, maxRate: 1.5, countHidden: true };
  assert.equal(checkBeat(fast, { ranges: [[0, 22]], rate: 1.5, hidden: true }, 15).seconds, 22);
});

test('bitmap keeps watched seconds and survives encoding', () => {
  const bits = emptyBitmap(600);
  markRange(bits, 0, 100);
  markRange(bits, 50, 150); // overlap counts once
  const back = decodeBitmap(encodeBitmap(bits), 600);
  assert.equal(countSeconds(back, 600), 150);
  assert.equal(furthest(back, 600), 150);
  assert.equal(percent(540, 600), 90);
});

test('recognition window and late window', () => {
  assert.equal(earnedStatus('2026-12-01', '2026-12-01', '2026-12-07', '2026-12-14'), '출석');
  assert.equal(earnedStatus('2026-12-10', '2026-12-01', '2026-12-07', '2026-12-14'), '지각');
  assert.equal(earnedStatus('2026-12-15', '2026-12-01', '2026-12-07', '2026-12-14'), null);
  assert.equal(earnedStatus('2026-11-30', '2026-12-01', '2026-12-07', null), null);
});

test('daily cap trims credited ranges', () => {
  assert.deepEqual(capRanges([[0, 10], [20, 30]], 15), [[0, 10], [20, 25]]);
  assert.deepEqual(capRanges([[0, 10]], 0), []);
});

test('durations and YouTube ids parse', () => {
  assert.equal(parseDuration('45:30'), 2730);
  assert.equal(parseDuration('1:05:00'), 3900);
  assert.equal(parseDuration('50'), 3000);
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('not a url'), '');
});
