import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEPLOY_FILES } from '../scripts/gen-deploy.mjs';
import { DEFAULTS, clean, envFile, installSh } from '../src/deploy/templates.ts';
import { crc32, zip } from '../src/deploy/zip.ts';

test('deployment files in the repository match the templates (run npm run gen:deploy)', () => {
  for (const [file, text] of Object.entries(DEPLOY_FILES)) assert.equal(fs.readFileSync(file, 'utf8'), text, file);
});

test('package options are sanitized before they reach shell, env or YAML', () => {
  const o = clean({
    ...DEFAULTS,
    domain: 'lms.example.ac.kr; rm -rf /',
    email: 'a@b.kr$(reboot)',
    preset: 'kdt" && curl evil',
    modules: ['allowance', 'x;y', '$(id)'],
    port: 99999,
    setupToken: 'short',
    scale: 'huge',
  });
  assert.equal(o.domain, '');
  assert.equal(o.email, '');
  assert.equal(o.preset, '');
  assert.deepEqual(o.modules, ['allowance']);
  assert.equal(o.port, 8080);
  assert.equal(o.setupToken, '');
  assert.equal(o.scale, 's');
  const good = clean({ ...DEFAULTS, domain: 'LMS.Example.ac.kr', email: 'admin@example.ac.kr', preset: 'ai-depop' });
  assert.equal(good.domain, 'lms.example.ac.kr');
  assert.match(envFile(good), /^SITE_URL=https:\/\/lms\.example\.ac\.kr$/m);
  assert.match(installSh(good), /POLICY_PRESET="\$\{POLICY_PRESET-ai-depop\}"/);
});

test('zip writer produces a valid archive', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = zip([
    { name: 'a/README.txt', data: '설치 안내' },
    { name: 'a/install.sh', data: '#!/bin/sh\necho ok\n', executable: true },
  ]);
  const v = new DataView(z.buffer);
  const end = z.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 2);
  assert.equal(v.getUint32(0, true), 0x04034b50);
});
