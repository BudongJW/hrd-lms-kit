/**
 * Public-sector API clients
 *
 * Plain fetch functions with no framework dependency, so they can be reused elsewhere.
 * Each returns normalized objects; the raw field names are kept next to each mapping.
 * XML is requested wherever JSON support is not documented by the provider.
 * Sources, keys and field definitions: docs/06-integrations.md
 */

export class ApiError extends Error {
  api: string;
  constructor(api: string, message: string) {
    super(`${api}: ${message}`);
    this.api = api;
  }
}

const UA = { 'User-Agent': 'hrd-lms-kit (+https://github.com/BudongJW/hrd-lms-kit)' };

async function getText(api: string, url: string, init?: RequestInit): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'manual', ...init, headers: { ...UA, ...(init?.headers ?? {}) } });
  } catch (e) {
    throw new ApiError(api, `연결 실패 (${(e as Error).message})`);
  }
  // HRD-Net and Work24 redirect to an HTML error page on bad parameters
  if (res.status >= 300 && res.status < 400) throw new ApiError(api, `요청 거부 (${res.headers.get('location')?.split('errorMsg=')[1] ?? res.status})`);
  const text = await res.text();
  if (!res.ok) throw new ApiError(api, `HTTP ${res.status} ${text.slice(0, 120)}`);
  return text;
}

/* ---------- Minimal XML reader (flat records only; enough for these APIs) ---------- */

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export function xmlDecode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
    )
    .trim();
}

/** All <tag>...</tag> blocks as records of their direct leaf children */
export function xmlItems(xml: string, tag: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const m of xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))) {
    const rec: Record<string, string> = {};
    for (const f of m[1].matchAll(/<([A-Za-z_][\w.-]*)>([^<]*(?:<!\[CDATA\[[\s\S]*?\]\]>[^<]*)*)<\/\1>/g)) rec[f[1]] = xmlDecode(f[2]);
    out.push(rec);
  }
  return out;
}

export function xmlText(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? xmlDecode(m[1]) : '';
}

/** data.go.kr: resultCode 00 (or 0000) is success; errors may come as an XML envelope */
function dataGoKrCheck(api: string, xml: string) {
  const auth = xmlText(xml, 'returnAuthMsg') || xmlText(xml, 'errMsg');
  if (auth) throw new ApiError(api, auth);
  const code = xmlText(xml, 'resultCode');
  if (code && !/^0+$/.test(code)) throw new ApiError(api, xmlText(xml, 'resultMsg') || code);
}

/** Work24 and HRD-Net: <error>message</error> inside the root, or {"error": "..."} */
function work24Check(api: string, body: string) {
  const e = xmlText(body, 'error') || /"error"\s*:\s*"([^"]+)"/.exec(body)?.[1];
  if (e) throw new ApiError(api, e);
}

const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s);
const num = (s: string | undefined) => {
  const n = Number(String(s ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/* ---------- 1. Public holidays (KASI special day info, data.go.kr 15012690) ---------- */

export interface Holiday {
  date: string; // YYYY-MM-DD   (locdate 20260925)
  name: string; // dateName     (e.g. 추석)
}

/** One call per month. Returns only isHoliday = 'Y' days */
export async function fetchHolidays(serviceKey: string, year: number, month: number): Promise<Holiday[]> {
  const q = new URLSearchParams({ solYear: String(year), solMonth: String(month).padStart(2, '0'), numOfRows: '50', pageNo: '1' });
  // The key from data.go.kr ("Decoding" key) is appended encoded once; do not pass the pre-encoded key
  const url = `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?${q}&serviceKey=${encodeURIComponent(serviceKey)}`;
  const xml = await getText('공휴일', url);
  dataGoKrCheck('공휴일', xml);
  return xmlItems(xml, 'item')
    .filter((x) => x.isHoliday === 'Y')
    .map((x) => ({ date: ymd(x.locdate), name: x.dateName }));
}

export async function fetchHolidaysForYear(serviceKey: string, year: number): Promise<Holiday[]> {
  const months = await Promise.all(Array.from({ length: 12 }, (_, i) => fetchHolidays(serviceKey, year, i + 1)));
  return months.flat();
}

/* ---------- 2. Business registration status (NTS via odcloud, data.go.kr 15081808) ---------- */

export interface BizStatus {
  bno: string; // b_no        business registration number (10 digits)
  status: string; // b_stt    계속사업자, 휴업자, 폐업자, or the NTS "not registered" message
  statusCode: string; // b_stt_cd 01 active, 02 suspended, 03 closed
  taxType: string; // tax_type
  closedAt: string; // end_dt  YYYYMMDD when closed
}

/** Up to 100 numbers per call (POST, JSON) */
export async function fetchBizStatus(serviceKey: string, bnos: string[]): Promise<BizStatus[]> {
  const list = bnos.map((b) => b.replace(/\D/g, '')).filter((b) => b.length === 10).slice(0, 100);
  if (!list.length) return [];
  const url = `https://api.odcloud.kr/api/nts-businessman/v1/status?serviceKey=${encodeURIComponent(serviceKey)}&returnType=JSON`;
  const text = await getText('사업자 상태', url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ b_no: list }) });
  let j: { status_code?: string; msg?: string; data?: { b_no: string; b_stt: string; b_stt_cd: string; tax_type: string; end_dt: string }[] };
  try {
    j = JSON.parse(text);
  } catch {
    throw new ApiError('사업자 상태', text.slice(0, 120));
  }
  if (j.status_code && j.status_code !== 'OK') throw new ApiError('사업자 상태', j.msg ?? j.status_code);
  return (j.data ?? []).map((d) => ({ bno: d.b_no, status: d.b_stt || d.tax_type, statusCode: d.b_stt_cd, taxType: d.tax_type, closedAt: d.end_dt }));
}

/* ---------- 3. Work24 training courses (국민내일배움카드 훈련과정 310L01) ---------- */

export interface Work24Course {
  id: string; // trprId        훈련과정ID
  round: string; // trprDegr   회차
  title: string; // title
  org: string; // subTitle     training institution (displayed as 부제목)
  start: string; // traStartDate
  end: string; // traEndDate
  ncs: string; // ncsCd
  address: string; // address
  capacity: number; // yardMan 정원
  applied: number; // regCourseMan 수강신청 인원
  fee: number; // courseMan 수강비
  emplRate6: string; // eiEmplRate6 6-month employment rate (may be a letter code)
  link: string; // titleLink
}

export interface CourseSearch {
  from: string; // YYYY-MM-DD training start from
  to: string; // YYYY-MM-DD training start to
  type?: string; // crseTracseSe, e.g. C0104 K-디지털 트레이닝, C0061 내일배움카드(일반)
  keyword?: string; // srchTraProcessNm
  org?: string; // srchTraOrganNm
  page?: number;
}

export async function fetchWork24Courses(authKey: string, s: CourseSearch): Promise<{ total: number; items: Work24Course[] }> {
  const q = new URLSearchParams({
    returnType: 'XML',
    outType: '1',
    pageNum: String(s.page ?? 1),
    pageSize: '50',
    srchTraStDt: s.from.replace(/-/g, ''),
    srchTraEndDt: s.to.replace(/-/g, ''),
    sort: 'ASC',
    sortCol: '2',
  });
  if (s.type) q.set('crseTracseSe', s.type);
  if (s.keyword) q.set('srchTraProcessNm', s.keyword);
  if (s.org) q.set('srchTraOrganNm', s.org);
  const url = `https://www.work24.go.kr/cm/openApi/call/hr/callOpenApiSvcInfo310L01.do?authKey=${encodeURIComponent(authKey)}&${q}`;
  const xml = await getText('훈련과정', url);
  work24Check('훈련과정', xml);
  const items = xmlItems(xml, 'scn_list').map((x) => ({
    id: x.trprId,
    round: x.trprDegr,
    title: x.title,
    org: x.subTitle,
    start: ymd(x.traStartDate),
    end: ymd(x.traEndDate),
    ncs: x.ncsCd ?? '',
    address: x.address ?? '',
    capacity: num(x.yardMan),
    applied: num(x.regCourseMan),
    fee: num(x.courseMan),
    emplRate6: x.eiEmplRate6 ?? '',
    link: x.titleLink ?? '',
  }));
  return { total: num(xmlText(xml, 'scn_cnt')), items };
}

/* ---------- 4. Work24 job postings (채용정보 210L01) ---------- */

export interface Job {
  id: string; // wantedAuthNo
  company: string; // company
  title: string; // title
  pay: string; // salTpNm + sal
  region: string; // region
  career: string; // career
  education: string; // minEdubg
  closes: string; // closeDt
  url: string; // wantedInfoUrl
}

export async function fetchWork24Jobs(authKey: string, s: { keyword?: string; region?: string; page?: number }): Promise<{ total: number; items: Job[] }> {
  const q = new URLSearchParams({ callTp: 'L', returnType: 'XML', startPage: String(s.page ?? 1), display: '30' });
  if (s.keyword) q.set('keyword', s.keyword);
  if (s.region) q.set('region', s.region);
  const url = `https://www.work24.go.kr/cm/openApi/call/wk/callOpenApiSvcInfo210L01.do?authKey=${encodeURIComponent(authKey)}&${q}`;
  const xml = await getText('채용정보', url);
  work24Check('채용정보', xml);
  const items = xmlItems(xml, 'wanted').map((x) => ({
    id: x.wantedAuthNo,
    company: x.company,
    title: x.title,
    pay: [x.salTpNm, x.sal].filter(Boolean).join(' '),
    region: x.region,
    career: x.career,
    education: x.minEdubg,
    closes: x.closeDt,
    url: x.wantedInfoUrl || `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(x.wantedAuthNo)}&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet`,
  }));
  return { total: num(xmlText(xml, 'total')), items };
}

/* ---------- 5. Q-Net national qualification exam schedule (data.go.kr 15074408) ---------- */

export interface ExamRound {
  name: string; // description   e.g. 국가기술자격 기사 (2027년도 제1회)
  kind: string; // qualgbNm
  writtenReg: string; // docRegStartDt ~ docRegEndDt
  writtenExam: string; // docExamStartDt ~ docExamEndDt
  writtenPass: string; // docPassDt
  practicalReg: string; // pracRegStartDt ~ pracRegEndDt
  practicalExam: string; // pracExamStartDt ~ pracExamEndDt
  practicalPass: string; // pracPassDt
}

const range = (a?: string, b?: string) => [a, b].filter(Boolean).map((x) => ymd(x!)).join(' ~ ');

export async function fetchExamSchedule(serviceKey: string, year: number, qualgbCd = 'T'): Promise<ExamRound[]> {
  const q = new URLSearchParams({ numOfRows: '100', pageNo: '1', dataFormat: 'xml', implYy: String(year), qualgbCd });
  const url = `https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList?${q}&serviceKey=${encodeURIComponent(serviceKey)}`;
  const xml = await getText('자격시험', url);
  dataGoKrCheck('자격시험', xml);
  return xmlItems(xml, 'item').map((x) => ({
    name: x.description,
    kind: x.qualgbNm,
    writtenReg: range(x.docRegStartDt, x.docRegEndDt),
    writtenExam: range(x.docExamStartDt, x.docExamEndDt),
    writtenPass: ymd(x.docPassDt ?? ''),
    practicalReg: range(x.pracRegStartDt, x.pracRegEndDt),
    practicalExam: range(x.pracExamStartDt, x.pracExamEndDt),
    practicalPass: ymd(x.pracPassDt ?? ''),
  }));
}

/* ---------- 6. HRD-Net trainee attendance (HRDPOA60_4, training institutions only, read-only) ---------- */

export interface HrdTrainee {
  id: string; // trneeCstmrId
  name: string; // trneeCstmrNm
  birth: string; // lifyeaMd (YYYY-MM-DD)
  status: string; // trneeSttusNm
}
export interface HrdRecord {
  traineeId: string; // trneeCstmrId
  name: string; // cstmrNm
  date: string; // atendDe (YYYY-MM-DD)
  status: string; // atendSttusNm as reported
  in: string; // lpsilTime
  out: string; // levromTime
}

export async function fetchHrdAttendance(authKey: string, courseId: string, round: string, month: string): Promise<{ trainees: HrdTrainee[]; records: HrdRecord[] }> {
  const q = new URLSearchParams({
    returnType: 'XML',
    outType: '2',
    srchTrprId: courseId,
    srchTrprDegr: round,
    srchTorgId: 'student_detail',
    atendMo: month.replace('-', ''),
  });
  const url = `https://hrd.work24.go.kr/jsp/HRDP/HRDPO00/HRDPOA60/HRDPOA60_4.jsp?authKey=${encodeURIComponent(authKey)}&${q}`;
  const xml = await getText('HRD-Net 출결', url);
  work24Check('HRD-Net 출결', xml);
  const hhmm = (s: string | undefined) => (s && /^\d{4}$/.test(s) ? `${s.slice(0, 2)}:${s.slice(2)}` : (s ?? ''));
  return {
    trainees: xmlItems(xml, 'trne_list').map((x) => ({ id: x.trneeCstmrId, name: x.trneeCstmrNm, birth: ymd(x.lifyeaMd ?? ''), status: x.trneeSttusNm ?? '' })),
    records: xmlItems(xml, 'atab_list').map((x) => ({
      traineeId: x.trneeCstmrId,
      name: x.cstmrNm,
      date: ymd(x.atendDe),
      status: x.atendSttusNm,
      in: hhmm(x.lpsilTime),
      out: hhmm(x.levromTime),
    })),
  };
}

/** HRD-Net status names vary ("출석(QR)", "지각 및 조퇴" ...); reduce them to the LMS codes */
export function normalizeStatus(s: string): string {
  if (!s) return '';
  if (/결석/.test(s)) return '결석';
  if (/공가|공결|휴가/.test(s)) return '공가';
  if (/지각/.test(s)) return '지각';
  if (/조퇴/.test(s)) return '조퇴';
  if (/외출/.test(s)) return '외출';
  if (/출석|정상/.test(s)) return '출석';
  return s;
}
