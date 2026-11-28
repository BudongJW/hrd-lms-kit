import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStatus, xmlDecode, xmlItems, xmlText } from '../src/modules/integrations/clients.ts';
import { isBlockedAgent } from '../src/lib/bots.ts';

test('xmlItems reads flat records, CDATA and entities', () => {
  const xml = `<HRDNet><scn_cnt>2</scn_cnt><srchList>
    <scn_list><trprId>AIG1</trprId><title><![CDATA[백엔드 & 클라우드]]></title><yardMan>30</yardMan></scn_list>
    <scn_list><trprId>AIG2</trprId><title>A &amp; B &lt;심화&gt;</title><empty></empty></scn_list>
  </srchList></HRDNet>`;
  const items = xmlItems(xml, 'scn_list');
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { trprId: 'AIG1', title: '백엔드 & 클라우드', yardMan: '30' });
  assert.equal(items[1].title, 'A & B <심화>');
  assert.equal(items[1].empty, '');
  assert.equal(xmlText(xml, 'scn_cnt'), '2');
  assert.equal(xmlDecode('&#54620;&#xAE00;'), '한글');
});

test('HRD-Net status names map to LMS codes', () => {
  assert.equal(normalizeStatus('출석(QR)'), '출석');
  assert.equal(normalizeStatus('지각'), '지각');
  assert.equal(normalizeStatus('결석'), '결석');
  assert.equal(normalizeStatus('공가'), '공가');
  assert.equal(normalizeStatus(''), '');
});

test('crawler policy blocks AI crawlers and scrapers, allows search engines and browsers', () => {
  for (const ua of ['Mozilla/5.0 (compatible; GPTBot/1.2)', 'ClaudeBot/1.0', 'CCBot/2.0', 'python-requests/2.31', 'Scrapy/2.11', 'Mozilla/5.0 HeadlessChrome/131', ''])
    assert.equal(isBlockedAgent(ua), true, ua);
  for (const ua of [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)',
    'Mozilla/5.0 (compatible; bingbot/2.0)',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  ])
    assert.equal(isBlockedAgent(ua), false, ua);
});

test('brand ink color follows WCAG contrast', async () => {
  const { inkFor, contrast } = await import('../src/lib/util.ts');
  assert.equal(inkFor('#e8590c'), '#111827'); // orange: dark text reaches 4.5:1, white does not
  assert.equal(inkFor('#1f4fbf'), '#ffffff');
  assert.ok(contrast('#1f4fbf', '#ffffff') > 7);
});
