import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32Decode, base32Encode, hotp, verifyTotp } from '../src/lib/totp.ts';
import { ipMatches, validEntry } from '../src/lib/net.ts';

// RFC 6238 appendix B, SHA-1 key "12345678901234567890" (last 6 of the 8-digit values)
const SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));

test('TOTP matches the RFC 6238 reference values', async () => {
  assert.equal(SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(await hotp(SECRET, Math.floor(59 / 30)), '287082');
  assert.equal(await hotp(SECRET, Math.floor(1111111109 / 30)), '081804');
  assert.equal(await hotp(SECRET, Math.floor(1234567890 / 30)), '005924');
  assert.deepEqual(Array.from(base32Decode(SECRET)), Array.from(new TextEncoder().encode('12345678901234567890')));
});

test('TOTP accepts one step of drift and rejects reuse', async () => {
  const now = 1111111109 * 1000;
  const step = await verifyTotp(SECRET, '081804', 0, now);
  assert.equal(step, Math.floor(1111111109 / 30));
  assert.equal(await verifyTotp(SECRET, '081804', step, now), -1); // same code again
  assert.equal(await verifyTotp(SECRET, '12345', 0, now), -1);
  assert.ok((await verifyTotp(SECRET, await hotp(SECRET, step - 1), 0, now)) > 0); // previous window
  assert.equal(await verifyTotp(SECRET, await hotp(SECRET, step - 3), 0, now), -1);
});

test('IP allow lists: exact, prefix and CIDR', () => {
  assert.equal(ipMatches('203.0.113.7', ''), true);
  assert.equal(ipMatches('203.0.113.7', '203.0.113.7'), true);
  assert.equal(ipMatches('203.0.113.7', '203.0.113.'), true);
  assert.equal(ipMatches('203.0.114.7', '203.0.113.'), false);
  assert.equal(ipMatches('203.0.113.200', '203.0.113.0/24'), true);
  assert.equal(ipMatches('203.0.112.200', '203.0.113.0/24'), false);
  assert.equal(ipMatches('10.1.2.3', '198.51.100.7, 10.0.0.0/8'), true);
  assert.equal(ipMatches('::ffff:10.1.2.3', '10.0.0.0/8'), true);
  assert.equal(validEntry('10.0.0.0/33'), false);
  assert.equal(validEntry('rm -rf'), false);
});
