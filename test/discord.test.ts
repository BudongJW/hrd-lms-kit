import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_PERMISSIONS, authorizeUrl, inviteUrl, verifyInteraction } from '../src/modules/discord/api.ts';
import { maskName, noticeText, outlook, outlookText, splitMessage, staffDigest } from '../src/modules/discord/messages.ts';

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

test('interaction signatures: Ed25519 over timestamp + raw body', async () => {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = hex(await crypto.subtle.exportKey('raw', kp.publicKey));
  const body = '{"type":1}';
  const ts = '1764300000';
  const sig = hex(await crypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(ts + body)));
  assert.equal(await verifyInteraction(pub, sig, ts, body), true);
  assert.equal(await verifyInteraction(pub, sig, ts, '{"type":2}'), false); // body changed
  assert.equal(await verifyInteraction(pub, sig, '1764300001', body), false); // timestamp changed
  assert.equal(await verifyInteraction(pub, sig.replace(/^./, sig[0] === 'a' ? 'b' : 'a'), ts, body), false);
  assert.equal(await verifyInteraction(pub, null, ts, body), false);
  assert.equal(await verifyInteraction('zz', sig, ts, body), false);
});

test('invite and authorize URLs', () => {
  // view channel, send messages, embed links, manage roles, create invite
  assert.equal(BOT_PERMISSIONS, 268454913n);
  assert.match(inviteUrl('123'), /client_id=123&scope=bot%20applications\.commands&permissions=268454913$/);
  const u = new URL(authorizeUrl('123', 'https://lms.example.kr/discord/oauth', 'abc'));
  assert.equal(u.searchParams.get('scope'), 'identify guilds.join');
  assert.equal(u.searchParams.get('state'), 'abc');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://lms.example.kr/discord/oauth');
});

test('names are masked in staff alerts', () => {
  assert.equal(maskName('홍길동'), '홍*동');
  assert.equal(maskName('김수'), '김*');
  assert.equal(maskName('남궁민수'), '남**수');
  assert.equal(maskName('이'), '이');
  const text = staffDigest({
    org: '한빛',
    date: '2026-11-30',
    courses: [{ name: '백엔드 3기', trainingToday: true, notCheckedIn: ['홍길동', '김수'], risks: [{ name: '박보검', reason: '연속 결석 3일' }] }],
    evidenceWaiting: 2,
    casesDue: [{ name: '이선우', step: '개선 여부 판단', due: '2026-12-02' }],
    privacyDue: [{ kind: '열람', due: '2026-12-01' }],
    mask: true,
  });
  assert.match(text, /미입실 2명: 홍\*동, 김\*/);
  assert.match(text, /박\*검 \(연속 결석 3일\)/);
  assert.match(text, /이\*우 개선 여부 판단 기한 12\. 2\./);
  assert.ok(!text.includes('홍길동'));
});

test('long text splits under the 2000-character limit', () => {
  const parts = splitMessage(Array.from({ length: 300 }, (_, i) => `줄 ${i} ${'가'.repeat(20)}`).join('\n'));
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 1900));
  const n = noticeText({ org: 'x', title: '제목', body: '나'.repeat(5000), url: 'https://lms.example.kr/me' });
  assert.ok(n.length <= 1900 && n.endsWith('https://lms.example.kr/me'));
});

test('absences left before the allowance and completion rates', () => {
  // 20 of 22 period days so far, 2 absent: 22 days allow floor(4.4) = 4 absences, 2 left
  const o = outlook(
    { days: 120, scheduled: 40, attended: 37, events: 4, rate: 92.5 },
    { days: 22, scheduled: 20, attended: 18, rate: 90 },
    { minRate: 80, completionRate: 80, lateToAbsent: 3 },
  );
  assert.equal(o.periodAbsencesLeft, 2);
  assert.equal(o.courseAbsencesLeft, 24 - 3);
  assert.equal(o.eventsToNextAbsence, 2); // 4 events, next absence at 6
  const t = outlookText('홍길동', o, { minRate: 80, completionRate: 80 });
  assert.match(t, /결석 2일까지 장려금 기준 유지/);
  assert.match(t, /지각, 조퇴, 외출 2회 더/);
  const over = outlook({ days: 20, scheduled: 10, attended: 4, events: 0, rate: 40 }, null, { minRate: 80, completionRate: 80, lateToAbsent: 3 });
  assert.equal(over.courseAbsencesLeft, -1);
  assert.match(outlookText('a', over, { minRate: 80, completionRate: 80 }), /이미 수료 기준\(80%\) 미달/);
});
