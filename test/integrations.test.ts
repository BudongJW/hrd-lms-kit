import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStatus, parseHrdAttendance, statusParts, xmlDecode, xmlItems, xmlText } from '../src/modules/integrations/clients.ts';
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

// Shapes seen from production callers of HRDPOA60_4 (an institution's in-house system and a staff bot)

test('HRD-Net attendance: double-encoded JSON, "0000" times, duplicates, empty months', () => {
  const inner = {
    atab_cnt: 4,
    atabList: [
      { trneeCstmrId: 'A1', cstmrNm: '김가', korDayNm: '목', atendSttusCd: '02', atendSttusNm: '결석', lpsilTime: '0851', levromTime: '0000', atendDe: '20230921' },
      { trneeCstmrId: 'A1', cstmrNm: '김가', korDayNm: '금', atendSttusCd: '01', atendSttusNm: '출석', lpsilTime: '0841', levromTime: '0000', atendDe: '20230922' },
      { trneeCstmrId: 'A1', cstmrNm: '김가', korDayNm: '금', atendSttusCd: '01', atendSttusNm: '출석', lpsilTime: '0841', levromTime: '1751', atendDe: '20230922' },
      { trneeCstmrId: 'B2', cstmrNm: '이나', korDayNm: '금', atendSttusCd: '99', atendSttusNm: '중도탈락미출석', lpsilTime: '0000', levromTime: '0000', atendDe: '20230922' },
    ],
  };
  const recs = parseHrdAttendance(JSON.stringify({ returnJSON: JSON.stringify(inner) }));
  assert.equal(recs.length, 3); // the duplicate 9/22 row collapses to the one with both times
  assert.deepEqual(recs[0], { traineeId: 'A1', name: '김가', date: '2023-09-21', code: '02', status: '결석', in: '08:51', out: '' });
  assert.equal(recs.find((r) => r.date === '2023-09-22' && r.traineeId === 'A1')?.out, '17:51');
  assert.deepEqual(parseHrdAttendance(JSON.stringify({ returnJSON: '[]' })), []);
  assert.deepEqual(parseHrdAttendance('{"returnJSON":""}'), []);
  // XML fallback
  const xml = '<HRDNet><atab_list><trneeCstmrId>C3</trneeCstmrId><cstmrNm>박다</cstmrNm><atendDe>20231002</atendDe><atendSttusNm>지각</atendSttusNm><lpsilTime>0912</lpsilTime><levromTime>1800</levromTime></atab_list></HRDNet>';
  assert.deepEqual(parseHrdAttendance(xml)[0], { traineeId: 'C3', name: '박다', date: '2023-10-02', code: '', status: '지각', in: '09:12', out: '18:00' });
});

test('HRD-Net status names and codes map to LMS statuses', () => {
  assert.deepEqual(statusParts('출석'), ['출석']);
  assert.deepEqual(statusParts('출석(QR)'), ['출석']);
  assert.deepEqual(statusParts('100분의50미만출석', '10'), ['결석']);
  assert.deepEqual(statusParts('100분의50미만출석'), ['결석']);
  assert.deepEqual(statusParts('중도탈락미출석', '99'), ['제외']);
  assert.deepEqual(statusParts('중도탈락미출석'), ['제외']);
  assert.deepEqual(statusParts('지각&조퇴'), ['지각', '조퇴']);
  assert.deepEqual(statusParts('외출&조퇴'), ['조퇴', '외출']);
  assert.deepEqual(statusParts('휴가'), ['휴가']);
  for (const r of ['예비군.민방위훈련', '질병/입원', '결혼(본인)', '사망(배우자, 본인 및 배우자의 부모)', '입사시험(면접)', '징병검사', '출산(배우자)', '기능경기대회 출전', '선거권(기타 공인권) 행사', '취업.훈련 관련 시험(자격증,면허증 등)', '공가(코로나19 관련)'])
    assert.deepEqual(statusParts(r), ['공가'], r);
  assert.deepEqual(statusParts('', '02'), ['결석']);
  assert.deepEqual(statusParts(''), []);
});

test('HRD-Net refusals come as errorMsg and are raised', async () => {
  const { work24Check } = await import('../src/modules/integrations/clients.ts');
  assert.throws(() => work24Check('HRD-Net 출결', '{"errorMsg":"요청하신 훈련기관에서 운영하는 과정만 조회가 가능합니다."}'), /운영하는 과정만/);
  assert.throws(() => work24Check('x', '<HRDNet><errorMsg>인증키 오류</errorMsg></HRDNet>'), /인증키 오류/);
  assert.doesNotThrow(() => work24Check('x', '{"returnJSON":"[]"}'));
});
