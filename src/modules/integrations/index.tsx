/**
 * Public-sector API integrations (admin screens under /admin/integrations)
 *
 *   공휴일        KASI special days          policy holidays, training-day calculation
 *   훈련과정      Work24 310L01              import a course with its HRD-Net course id and round
 *   채용정보      Work24 210L01              job postings for employment support (display only)
 *   사업자 확인   NTS business status        check employers before recording employment
 *   자격시험      Q-Net exam schedule        exam calendar for certificate-linked courses
 *   HRD-Net 출결  HRDPOA60_4 (read-only)     compare LMS attendance with the official record
 *
 * Keys are Worker secrets (docs/06-integrations.md). Without a key each screen shows labelled
 * sample data so the flow can be tried. Responses are cached in api_cache.
 */
import { Hono } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { audit, attendanceOf, getCourse, go, listCourses, need, terms, tid, traineesOf } from '../../lib/ctx';
import { dateLabel, str, todayKST, won } from '../../lib/util';
import type { AppEnv, Course, Ctx } from '../../types';
import { Card, Empty, Field, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { ATT_STATUS } from '../../config';
import { CACHE_TABLE, cached } from './cache';
import {
  ApiError,
  fetchBizStatus,
  fetchExamSchedule,
  fetchHolidaysForYear,
  fetchHrdAttendance,
  fetchWork24Courses,
  fetchWork24Jobs,
  statusParts,
  type BizStatus,
  type HrdRecord,
} from './clients';
import { SAMPLE_BIZ, SAMPLE_COURSES, SAMPLE_EXAMS, SAMPLE_HOLIDAYS, SAMPLE_JOBS } from './samples';

const admin = new Hono<AppEnv>();
const BASE = '/admin/integrations';

const BIZ_TABLE = `CREATE TABLE IF NOT EXISTS biz_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    bno TEXT NOT NULL,
    label TEXT,
    status TEXT,
    status_code TEXT,
    tax_type TEXT,
    closed_at TEXT,
    sample INTEGER NOT NULL DEFAULT 0,
    checked_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`;

type KeyName = 'DATA_GO_KR_KEY' | 'WORK24_COURSE_KEY' | 'WORK24_JOB_KEY' | 'HRDNET_KEY';
const key = (c: Ctx, k: KeyName) => (c.env[k] ?? '').trim();

const TABS: [string, string, KeyName][] = [
  ['holidays', '공휴일', 'DATA_GO_KR_KEY'],
  ['courses', '훈련과정', 'WORK24_COURSE_KEY'],
  ['jobs', '채용정보', 'WORK24_JOB_KEY'],
  ['biz', '사업자 확인', 'DATA_GO_KR_KEY'],
  ['exams', '자격시험', 'DATA_GO_KR_KEY'],
  ['hrdnet', 'HRD-Net 출결', 'HRDNET_KEY'],
];

const Tabs: FC<{ on: string }> = ({ on }) => (
  <div class="tabs">
    <a href={BASE} class={on === '' ? 'on' : ''}>
      개요
    </a>
    {TABS.map(([k, label]) => (
      <a href={`${BASE}/${k}`} class={on === k ? 'on' : ''}>
        {label}
      </a>
    ))}
  </div>
);

const SampleNote: FC<{ k: KeyName }> = ({ k }) => (
  <div class="flash warn">
    예시 자료임. 서버에 <code>{k}</code> 값을 등록하면 실제 자료로 바뀜 (설정 방법: docs/06-integrations.md)
  </div>
);

const ErrorNote: FC<{ e: unknown }> = ({ e }) => (
  <div class="flash err" role="alert">
    {e instanceof ApiError ? e.message : '외부 기관 응답을 처리하지 못함'}. 잠시 후 다시 시도하거나 키와 신청 범위를 확인 바람.
  </div>
);

const Page: FC<{ c: Ctx; title: string; on: string; sub?: string; children?: Child }> = ({ c, title, on, sub, children }) => (
  <Shell c={c} title={title} sub={sub}>
    <Tabs on={on} />
    {children}
  </Shell>
);

/** Run an API call through the cache; returns data or the error to show */
async function load<T>(c: Ctx, cacheKey: string, ttl: number, fn: () => Promise<T>): Promise<{ data: T | null; error: unknown; cached: boolean }> {
  try {
    const r = await cached(c.env.DB, cacheKey, ttl, fn);
    return { data: r.data, error: null, cached: r.cached };
  } catch (e) {
    return { data: null, error: e, cached: false };
  }
}

/* ---------- Overview ---------- */

const ABOUT: Record<string, [string, string, string]> = {
  holidays: ['한국천문연구원 특일 정보', '공공데이터포털, 자동 승인', '연간 공휴일을 기관 휴일에 반영, 훈련일수와 단위기간 계산에 사용'],
  courses: ['고용24 국민내일배움카드 훈련과정', '고용24 기업회원 신청, 담당자 승인', '훈련과정ID와 회차를 포함해 과정을 가져와 등록'],
  jobs: ['고용24 채용정보', '고용24 기업회원 신청, 담당자 승인', '취업 지원용 채용 공고 조회. 출처 표시 의무, 상업적 이용 제한'],
  biz: ['국세청 사업자등록 상태조회', '공공데이터포털, 자동 승인', '취업처의 계속, 휴업, 폐업 여부 확인'],
  exams: ['한국산업인력공단 국가자격 시험일정', '공공데이터포털, 운영 단계 심의', '자격 연계 과정의 필기, 실기 접수와 시험 일정'],
  hrdnet: ['HRD-Net 훈련생 출결정보', 'HRD-Net 훈련기관 회원 신청, 담당자 승인', 'LMS 출결과 HRD-Net 공식 출결을 일자별로 대조 (조회 전용)'],
};

admin.get('/integrations', need('course.write', 'integrations'), (c) =>
  c.html(
    <Page c={c} title="공공데이터 연동" on="" sub="상위 기관 Open API 조회 및 반영">
      <div class="stats">
        <Stat label="연동 항목" value={`${TABS.length}종`} />
        <Stat label="실제 키 등록" value={`${new Set(TABS.filter(([, , k]) => key(c, k)).map(([, , k]) => k)).size} / 4`} note="키 미등록 항목은 예시 자료로 동작" />
      </div>
      <Card title="연동 현황">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>항목</th>
                <th>제공 기관 API</th>
                <th>키 발급</th>
                <th>활용</th>
                <th>서버 설정값</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {TABS.map(([k, label, env]) => (
                <tr>
                  <td class="nowrap">
                    <a href={`${BASE}/${k}`}>{label}</a>
                  </td>
                  <td>{ABOUT[k][0]}</td>
                  <td>{ABOUT[k][1]}</td>
                  <td>{ABOUT[k][2]}</td>
                  <td>
                    <code>{env}</code>
                  </td>
                  <td>{key(c, env) ? <span class="tag g">연결</span> : <span class="tag n">예시</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="hint">
          HRD-Net, 고용24 쪽으로 출결, 수료, 취업 결과를 전송하는 공개 API는 없음. 공식 보고는 HRD-Net 화면과 출결관리 앱으로 처리하고, 이 화면은 조회와 대조 용도로 사용.
          키는 기관별로 발급받아야 하며 다른 기관에 양도 불가.
        </p>
      </Card>
    </Page>,
  ),
);

/* ---------- Holidays ---------- */

admin.get('/integrations/holidays', need('course.write', 'integrations'), async (c) => {
  const year = Math.min(Math.max(Number(c.req.query('year')) || Number(todayKST().slice(0, 4)), 2020), 2035);
  const k = key(c, 'DATA_GO_KR_KEY');
  const r = k ? await load(c, `holidays:${year}`, 7 * 86400, () => fetchHolidaysForYear(k, year)) : { data: SAMPLE_HOLIDAYS[year] ?? [], error: null, cached: false };
  const list = r.data ?? [];
  const registered = new Set(c.get('tenant').policy.holidays);
  const fresh = list.filter((h) => !registered.has(h.date));
  const y0 = Number(todayKST().slice(0, 4));
  return c.html(
    <Page c={c} title="공휴일" on="holidays" sub="한국천문연구원 특일 정보">
      {k ? null : <SampleNote k="DATA_GO_KR_KEY" />}
      {r.error ? <ErrorNote e={r.error} /> : null}
      <div class="tabs">
        {[y0, y0 + 1].map((y) => (
          <a href={`${BASE}/holidays?year=${y}`} class={y === year ? 'on' : ''}>
            {y}년
          </a>
        ))}
      </div>
      <div class="stats">
        <Stat label="공휴일" value={`${list.length}일`} note={`${year}년`} />
        <Stat label="기관 휴일에 등록됨" value={`${list.length - fresh.length}일`} />
        <Stat label="새로 반영할 날" value={`${fresh.length}일`} tone={fresh.length ? 'warn' : undefined} />
      </div>
      <Card
        title={`${year}년 공휴일`}
        right={
          fresh.length ? (
            <form method="post" action={`${BASE}/holidays`}>
              <input type="hidden" name="year" value={String(year)} />
              <button class="btn">기관 휴일에 {fresh.length}일 반영</button>
            </form>
          ) : null
        }
      >
        {list.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>날짜</th>
                  <th>명칭</th>
                  <th>기관 휴일</th>
                </tr>
              </thead>
              <tbody>
                {list.map((h) => (
                  <tr>
                    <td class="nowrap">{dateLabel(h.date)}</td>
                    <td>{h.name}</td>
                    <td>{registered.has(h.date) ? <span class="tag g">등록됨</span> : <span class="tag y">미반영</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">대체공휴일과 임시공휴일은 관보 게재 후에 조회됨. 반영 후 과정별 훈련일정은 자동으로 다시 계산됨.</p>
      </Card>
    </Page>,
  );
});

admin.post('/integrations/holidays', need('settings.admin', 'integrations'), async (c) => {
  const f = await c.req.parseBody();
  const year = Number(f.year);
  if (!(year >= 2020 && year <= 2035)) return go(c, `${BASE}/holidays`, 'e:invalid');
  const k = key(c, 'DATA_GO_KR_KEY');
  const r = k ? await load(c, `holidays:${year}`, 7 * 86400, () => fetchHolidaysForYear(k, year)) : { data: SAMPLE_HOLIDAYS[year] ?? [], error: null, cached: false };
  if (!r.data?.length) return go(c, `${BASE}/holidays?year=${year}`, 'e:empty');
  const policy = c.get('tenant').policy;
  const merged = [...new Set([...policy.holidays, ...r.data.map((h) => h.date)])].sort().slice(-400);
  const added = merged.length - policy.holidays.length;
  await c.env.DB.prepare('UPDATE tenants SET policy = ? WHERE id = ?').bind(JSON.stringify({ ...policy, holidays: merged }), tid(c)).run();
  await audit(c, 'integrations.holidays', `${year}`, `${added}일 추가${k ? '' : ' (예시 자료)'}`);
  return go(c, `${BASE}/holidays?year=${year}`, 'applied', { n: added });
});

/* ---------- Work24 courses ---------- */

const COURSE_TYPES: [string, string][] = [
  ['C0104', 'K-디지털 트레이닝'],
  ['C0105', 'K-디지털 기초역량'],
  ['C0061', '국민내일배움카드 일반'],
  ['C0055C', '과정평가형'],
  ['', '전체'],
];

admin.get('/integrations/courses', need('course.write', 'integrations'), async (c) => {
  const today = todayKST();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('from') ?? '') ? c.req.query('from')! : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('to') ?? '') ? c.req.query('to')! : `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  const type = COURSE_TYPES.some(([v]) => v === c.req.query('type')) ? c.req.query('type')! : 'C0104';
  const keyword = str(c.req.query('q'), 50);
  const org = str(c.req.query('org'), 50);
  const k = key(c, 'WORK24_COURSE_KEY');
  const searched = c.req.query('go') === '1' || !k;
  let r: { data: { total: number; items: typeof SAMPLE_COURSES } | null; error: unknown; cached: boolean } = { data: null, error: null, cached: false };
  if (searched) {
    r = k
      ? await load(c, `courses:${from}:${to}:${type}:${keyword}:${org}`, 6 * 3600, () => fetchWork24Courses(k, { from, to, type, keyword, org }))
      : {
          data: { total: SAMPLE_COURSES.length, items: SAMPLE_COURSES.filter((x) => (!keyword || x.title.includes(keyword)) && (!org || x.org.includes(org))) },
          error: null,
          cached: false,
        };
  }
  // C0104 also returns 국가기간전략, 과정평가형 and other courses; keep only those whose type name says K-디지털
  let dropped = 0;
  if (r.data && type === 'C0104') {
    const keep = r.data.items.filter((x) => !x.target || x.target.includes('K-디지털'));
    dropped = r.data.items.length - keep.length;
    r = { ...r, data: { ...r.data, items: keep } };
  }
  const mine = new Set((await listCourses(c)).map((x) => `${x.hrd_course_id}:${x.hrd_round}`));
  return c.html(
    <Page c={c} title="훈련과정 조회" on="courses" sub="고용24 국민내일배움카드 훈련과정">
      {k ? null : <SampleNote k="WORK24_COURSE_KEY" />}
      {r.error ? <ErrorNote e={r.error} /> : null}
      <Card>
        <form method="get" action={`${BASE}/courses`} class="form-grid compact">
          <input type="hidden" name="go" value="1" />
          <Field label="훈련 시작일 부터">
            <input type="date" name="from" value={from} required />
          </Field>
          <Field label="까지">
            <input type="date" name="to" value={to} required />
          </Field>
          <Field label="훈련 유형">
            <Select name="type" options={COURSE_TYPES} value={type} />
          </Field>
          <Field label="과정명">
            <input name="q" value={keyword} maxlength={50} placeholder="예: 백엔드" />
          </Field>
          <Field label="훈련기관명">
            <input name="org" value={org} maxlength={50} placeholder="우리 기관 과정만 보려면 입력" />
          </Field>
          <div class="form-actions">
            <button class="btn">조회</button>
          </div>
        </form>
      </Card>
      {r.data ? (
        <Card
          title={`조회 결과 ${r.data.total.toLocaleString('ko-KR')}건`}
          right={
            <span class="muted small">
              {dropped ? `이 페이지에서 K-디지털 트레이닝이 아닌 과정 ${dropped}건 제외. ` : ''}
              {r.cached ? '저장된 결과 (6시간)' : ''}
            </span>
          }
        >
          {r.data.items.length === 0 ? (
            <Empty />
          ) : (
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>과정명</th>
                    <th>훈련기관</th>
                    <th>훈련기간</th>
                    <th class="r">정원</th>
                    <th class="r">신청</th>
                    <th class="r" title="정부 지원금을 포함한 총 훈련비. 훈련생 본인부담금이 아님">총 훈련비</th>
                    <th>6개월 취업률</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.items.map((x) => (
                    <tr>
                      <td>
                        <strong>{x.title}</strong>
                        <div class="muted small">
                          {x.id} {x.round}회차 {x.ncs ? `NCS ${x.ncs}` : ''}
                        </div>
                      </td>
                      <td>{x.org}</td>
                      <td class="nowrap">
                        {dateLabel(x.start)} ~ {dateLabel(x.end)}
                      </td>
                      <td class="r">{x.capacity}</td>
                      <td class="r">{x.applied}</td>
                      <td class="r nowrap">{x.fee ? won(x.fee) : '-'}</td>
                      <td>{/^\d/.test(x.emplRate6) ? `${x.emplRate6}%` : ({ A: '개설예정', B: '진행중', C: '미실시', D: '수료자 없음' } as Record<string, string>)[x.emplRate6] ?? '-'}</td>
                      <td class="nowrap">
                        {mine.has(`${x.id}:${x.round}`) ? (
                          <span class="tag g">등록됨</span>
                        ) : (
                          <form method="post" action={`${BASE}/courses/import`}>
                            <input type="hidden" name="payload" value={JSON.stringify(x)} />
                            <input type="hidden" name="type" value={type} />
                            <button class="btn sm ghost">과정으로 등록</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p class="hint">등록하면 HRD-Net 훈련과정ID와 회차가 함께 저장되어 HRD-Net 출결 대조에 사용됨. 시간표와 요일은 등록 후 과정 수정 화면에서 확인.</p>
        </Card>
      ) : (
        <Card>
          <Empty>조건을 정해 조회 바람</Empty>
        </Card>
      )}
    </Page>,
  );
});

admin.post('/integrations/courses/import', need('course.write', 'integrations'), async (c) => {
  const f = await c.req.parseBody();
  let x: (typeof SAMPLE_COURSES)[number];
  try {
    x = JSON.parse(str(f.payload, 4000));
  } catch {
    return go(c, `${BASE}/courses`, 'e:invalid');
  }
  const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!x || typeof x.title !== 'string' || !isDate(x.start) || !isDate(x.end) || x.start > x.end) return go(c, `${BASE}/courses`, 'e:invalid');
  const program = (typeof x.target === 'string' && x.target ? x.target.includes('K-디지털') : f.type === 'C0104' || f.type === 'C0105') ? 'KDT' : '국민내일배움카드';
  const status = x.start > todayKST() ? '모집' : x.end < todayKST() ? '종료' : '운영';
  const row = await c.env.DB.prepare(
    `INSERT INTO courses (tenant_id, program, status, name, cohort, capacity, hrd_course_id, hrd_round, ncs_code, location, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(
      tid(c),
      program,
      status,
      x.title.slice(0, 100),
      `${String(x.round ?? '1').slice(0, 5)}회차`,
      Math.min(Math.max(Number(x.capacity) || 30, 1), 500),
      String(x.id ?? '').slice(0, 40) || null,
      String(x.round ?? '').slice(0, 10) || null,
      String(x.ncs ?? '').slice(0, 40) || null,
      String(x.address ?? '').slice(0, 200) || null,
      x.start,
      x.end,
    )
    .first<{ id: number }>();
  await audit(c, 'integrations.course', `${x.title} ${x.round}회차`, x.id);
  return go(c, `/admin/courses/${row!.id}/edit`, 'created');
});

/* ---------- Work24 jobs ---------- */

admin.get('/integrations/jobs', need('course.write', 'integrations'), async (c) => {
  const keyword = str(c.req.query('q'), 50);
  const k = key(c, 'WORK24_JOB_KEY');
  const r = k
    ? keyword
      ? await load(c, `jobs:${keyword}`, 3600, () => fetchWork24Jobs(k, { keyword }))
      : { data: null, error: null, cached: false }
    : { data: { total: SAMPLE_JOBS.length, items: SAMPLE_JOBS.filter((x) => !keyword || x.title.includes(keyword) || x.company.includes(keyword)) }, error: null, cached: false };
  return c.html(
    <Page c={c} title="채용정보" on="jobs" sub={`${terms(c).trainee} 취업 지원용 고용24 채용 공고`}>
      {k ? null : <SampleNote k="WORK24_JOB_KEY" />}
      {r.error ? <ErrorNote e={r.error} /> : null}
      <Card>
        <form method="get" action={`${BASE}/jobs`} class="inline-form">
          <input name="q" value={keyword} maxlength={50} placeholder="직무, 기술, 회사명 (예: 백엔드)" />
          <button class="btn">조회</button>
        </form>
      </Card>
      {r.data ? (
        <Card title={`채용 공고 ${r.data.total.toLocaleString('ko-KR')}건`}>
          {r.data.items.length === 0 ? (
            <Empty />
          ) : (
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>공고</th>
                    <th>근무지</th>
                    <th>경력</th>
                    <th>학력</th>
                    <th>급여</th>
                    <th>마감</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.items.map((x) => (
                    <tr>
                      <td>
                        <strong>{x.title}</strong>
                        <div class="muted small">{x.company}</div>
                      </td>
                      <td>{x.region}</td>
                      <td>{x.career}</td>
                      <td>{x.education}</td>
                      <td>{x.pay}</td>
                      <td class="nowrap">{x.closes}</td>
                      <td class="nowrap">
                        {x.url && x.url !== '#' ? (
                          <a class="btn sm ghost" href={x.url} target="_blank" rel="noopener noreferrer">
                            채용정보 제공사이트로 이동
                          </a>
                        ) : (
                          <span class="muted small">예시</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p class="hint">본 자료는 고용노동부 고용24(www.work24.go.kr)에서 제공된 정보이며, 무단복제 및 배포를 금지합니다.</p>
        </Card>
      ) : null}
    </Page>,
  );
});

/* ---------- NTS business status ---------- */

admin.get('/integrations/biz', need('course.write', 'integrations'), async (c) => {
  const k = key(c, 'DATA_GO_KR_KEY');
  const { results } = await c.env.DB.prepare("SELECT *, datetime(checked_at, '+9 hours') AS checked_at FROM biz_checks WHERE tenant_id = ? ORDER BY id DESC LIMIT 100")
    .bind(tid(c))
    .all<{ id: number; bno: string; label: string | null; status: string; status_code: string; tax_type: string; closed_at: string | null; sample: number; checked_at: string }>();
  const tone = (code: string) => (code === '01' ? 'g' : code === '02' ? 'y' : code === '03' ? 'r' : 'n');
  return c.html(
    <Page c={c} title="사업자 상태 확인" on="biz" sub="국세청 사업자등록 상태조회">
      {k ? null : <SampleNote k="DATA_GO_KR_KEY" />}
      <Card title="조회">
        <form method="post" action={`${BASE}/biz`} class="stack">
          <Field label="사업자등록번호" hint="한 줄에 하나. 쉼표 뒤에 회사명을 적으면 함께 기록. 최대 100건">
            <textarea name="list" rows={5} required maxlength={4000} placeholder={'123-45-67890, 주식회사 다온소프트\n2148800002'}></textarea>
          </Field>
          <button class="btn">상태 조회</button>
        </form>
        <p class="hint">취업 처리 전 취업처가 휴업 또는 폐업 상태인지 확인하는 용도. 국세청 자료는 30분 주기로 갱신되며 신규 사업자는 1~2일 지연될 수 있음.</p>
      </Card>
      <Card title="조회 기록">
        {results.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>사업자등록번호</th>
                  <th>회사명</th>
                  <th>상태</th>
                  <th>과세 유형</th>
                  <th>폐업일</th>
                  <th>조회 시각</th>
                </tr>
              </thead>
              <tbody>
                {results.map((x) => (
                  <tr>
                    <td class="nowrap">
                      {x.bno.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3')} {x.sample ? <span class="tag n">예시</span> : null}
                    </td>
                    <td>{x.label ?? ''}</td>
                    <td>
                      <span class={`tag ${tone(x.status_code)}`}>{x.status}</span>
                    </td>
                    <td>{x.tax_type}</td>
                    <td class="nowrap">{x.closed_at ? dateLabel(x.closed_at.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')) : ''}</td>
                    <td class="nowrap muted small">{x.checked_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Page>,
  );
});

admin.post('/integrations/biz', need('course.write', 'integrations'), async (c) => {
  const f = await c.req.parseBody();
  const lines = str(f.list, 4000)
    .split(/\r?\n/)
    .map((l) => {
      const [b, ...rest] = l.split(',');
      return { bno: (b ?? '').replace(/\D/g, ''), label: rest.join(',').trim().slice(0, 60) };
    })
    .filter((x) => x.bno.length === 10)
    .slice(0, 100);
  if (!lines.length) return go(c, `${BASE}/biz`, 'e:invalid');
  const k = key(c, 'DATA_GO_KR_KEY');
  let found: BizStatus[];
  try {
    found = k
      ? await fetchBizStatus(k, lines.map((x) => x.bno))
      : lines.map((x, i) => ({ ...SAMPLE_BIZ[i % SAMPLE_BIZ.length], bno: x.bno }));
  } catch (e) {
    await audit(c, 'integrations.biz.fail', '', e instanceof Error ? e.message : '');
    return go(c, `${BASE}/biz`, 'e:api');
  }
  const byNo = new Map(found.map((x) => [x.bno, x]));
  await c.env.DB.batch(
    lines.map((x) => {
      const s = byNo.get(x.bno);
      return c.env.DB.prepare('INSERT INTO biz_checks (tenant_id, bno, label, status, status_code, tax_type, closed_at, sample) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(
        tid(c),
        x.bno,
        x.label || null,
        s?.status ?? '조회 결과 없음',
        s?.statusCode ?? '',
        s?.taxType ?? '',
        s?.closedAt || null,
        k ? 0 : 1,
      );
    }),
  );
  await audit(c, 'integrations.biz', `${lines.length}건`);
  return go(c, `${BASE}/biz`, 'saved', { n: lines.length });
});

/* ---------- Q-Net exam schedule ---------- */

admin.get('/integrations/exams', need('course.write', 'integrations'), async (c) => {
  const y0 = Number(todayKST().slice(0, 4));
  const year = [y0, y0 + 1].includes(Number(c.req.query('year'))) ? Number(c.req.query('year')) : y0 + 1;
  const k = key(c, 'DATA_GO_KR_KEY');
  const r = k ? await load(c, `exams:${year}:T`, 86400, () => fetchExamSchedule(k, year, 'T')) : { data: SAMPLE_EXAMS, error: null, cached: false };
  return c.html(
    <Page c={c} title="국가자격 시험일정" on="exams" sub="한국산업인력공단 Q-Net 국가기술자격">
      {k ? null : <SampleNote k="DATA_GO_KR_KEY" />}
      {r.error ? <ErrorNote e={r.error} /> : null}
      <div class="tabs">
        {[y0, y0 + 1].map((y) => (
          <a href={`${BASE}/exams?year=${y}`} class={y === year ? 'on' : ''}>
            {y}년
          </a>
        ))}
      </div>
      <Card title={`${year}년 국가기술자격 시행 일정`}>
        {!r.data?.length ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>회차</th>
                  <th>필기 접수</th>
                  <th>필기 시험</th>
                  <th>필기 발표</th>
                  <th>실기 접수</th>
                  <th>실기 시험</th>
                  <th>최종 발표</th>
                </tr>
              </thead>
              <tbody>
                {r.data.map((x) => (
                  <tr>
                    <td>{x.name}</td>
                    <td class="nowrap">{x.writtenReg}</td>
                    <td class="nowrap">{x.writtenExam}</td>
                    <td class="nowrap">{x.writtenPass}</td>
                    <td class="nowrap">{x.practicalReg}</td>
                    <td class="nowrap">{x.practicalExam}</td>
                    <td class="nowrap">{x.practicalPass}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">정보처리기사 등 자격 취득을 목표로 하는 과정은 훈련 종료 시점과 필기 접수 기간을 맞춰 일정 수립.</p>
      </Card>
    </Page>,
  );
});

/* ---------- HRD-Net attendance reconciliation ---------- */

type Row = { date: string; name: string; hrd: string; hrdRaw: string; lms: string; inOut: string; kind: 'ok' | 'diff' | 'lms-missing' | 'hrd-missing' | 'check' };

/** Demo stand-in for HRD-Net: the LMS records of the month with two deliberate differences */
function sampleHrd(trainees: { id: number; name: string; birth: string | null }[], att: Map<number, Map<string, { status: string; check_in: string | null; check_out: string | null }>>, month: string) {
  const records: HrdRecord[] = [];
  let n = 0;
  for (const t of trainees) {
    for (const [date, r] of att.get(t.id) ?? []) {
      if (!date.startsWith(month)) continue;
      n++;
      if (n === 7) continue; // missing on HRD-Net (e.g. a manual entry not reported)
      const status = n === 3 && r.status === '출석' ? '지각' : r.status;
      records.push({ traineeId: String(t.id), name: t.name, date, code: '', status, in: r.check_in ?? '', out: r.check_out ?? '' });
    }
  }
  return records;
}

admin.get('/integrations/hrdnet', need('attendance.write', 'integrations'), async (c) => {
  const courses = (await listCourses(c)).filter((x) => x.status !== '모집');
  const course: Course | null = (await getCourse(c, c.req.query('course'))) ?? courses[0] ?? null;
  const today = todayKST();
  const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : today.slice(0, 7);
  const k = key(c, 'HRDNET_KEY');
  const head = (
    <Card>
      <form method="get" action={`${BASE}/hrdnet`} class="form-grid compact">
        <Field label={terms(c).course}>
          <Select name="course" options={courses.map((x) => [x.id, `${x.name} ${x.cohort}`] as [number, string])} value={course?.id} />
        </Field>
        <Field label="대상 월">
          <input type="month" name="month" value={month} max={today.slice(0, 7)} />
        </Field>
        <div class="form-actions">
          <button class="btn">대조</button>
        </div>
      </form>
    </Card>
  );
  if (!course)
    return c.html(
      <Page c={c} title="HRD-Net 출결 대조" on="hrdnet">
        <Empty />
      </Page>,
    );
  const trainees = await traineesOf(c, course.id);
  const att = await attendanceOf(c, course.id, `${month}-01`, `${month}-31`);
  let records: HrdRecord[] = [];
  let error: unknown = null;
  if (k) {
    if (!course.hrd_course_id || !course.hrd_round) error = new ApiError('HRD-Net 출결', '과정 정보에 HRD-Net 훈련과정ID와 회차가 없음');
    else {
      const r = await load(c, `hrdnet:${course.hrd_course_id}:${course.hrd_round}:${month}`, 600, () => fetchHrdAttendance(k, course.hrd_course_id!, course.hrd_round!, month));
      records = r.data?.records ?? [];
      error = r.error;
    }
  } else records = sampleHrd(trainees, att, month);

  // Match HRD-Net trainees to LMS trainees by name. Two LMS trainees with the same name are not guessed:
  // the row is shown for a person to check. Dropped-out rows (중도탈락미출석) are not attendance and are skipped.
  const byName = new Map<string, typeof trainees>();
  for (const t of trainees) byName.set(t.name, [...(byName.get(t.name) ?? []), t]);
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    const parts = statusParts(r.status, r.code);
    if (parts[0] === '제외') continue;
    const same = byName.get(r.name) ?? [];
    const t = same.length === 1 ? same[0] : undefined;
    const lmsRow = t ? att.get(t.id)?.get(r.date) : undefined;
    const hrd = parts.join('+');
    if (t) seen.add(`${t.id}:${r.date}`);
    const known = parts.every((p) => (ATT_STATUS as readonly string[]).includes(p));
    const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
    const kind: Row['kind'] = same.length > 1 || !known ? 'check' : !lmsRow ? 'lms-missing' : sameSet(parts, lmsRow.status.split('&')) ? 'ok' : 'diff';
    rows.push({ date: r.date, name: same.length > 1 ? `${r.name} (동명이인 ${same.length}명)` : r.name, hrd, hrdRaw: r.status, lms: lmsRow?.status ?? '', inOut: [r.in, r.out].filter(Boolean).join(' ~ '), kind });
  }
  for (const t of trainees)
    for (const [date, a] of att.get(t.id) ?? [])
      if (date.startsWith(month) && !seen.has(`${t.id}:${date}`)) rows.push({ date, name: t.name, hrd: '', hrdRaw: '', lms: a.status, inOut: '', kind: 'hrd-missing' });
  rows.sort((a, b) => (a.kind === 'ok' ? 1 : 0) - (b.kind === 'ok' ? 1 : 0) || a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const count = (kd: Row['kind']) => rows.filter((x) => x.kind === kd).length;
  const issues = rows.filter((x) => x.kind !== 'ok');
  const LABEL: Record<Row['kind'], [string, string]> = { ok: ['일치', 'g'], diff: ['상태 다름', 'r'], 'lms-missing': ['LMS 미입력', 'y'], 'hrd-missing': ['HRD-Net 미기록', 'y'], check: ['직접 확인', 'y'] };
  return c.html(
    <Page c={c} title="HRD-Net 출결 대조" on="hrdnet" sub="HRD-Net 공식 출결과 LMS 기록 비교 (조회 전용)">
      {k ? null : (
        <div class="flash warn">
          예시 대조 결과임. <code>HRDNET_KEY</code> 미등록 상태라 LMS 기록에 차이 2건을 넣은 예시 자료로 표시. 키는 HRD-Net 훈련기관 회원만 신청 가능.
        </div>
      )}
      {error ? <ErrorNote e={error} /> : null}
      {head}
      <div class="stats">
        <Stat label="대조 건수" value={`${rows.length}건`} note={`${course.name} ${course.cohort}`} />
        <Stat label="일치" value={`${count('ok')}건`} />
        <Stat label="상태 다름" value={`${count('diff')}건`} tone={count('diff') ? 'warn' : undefined} />
        <Stat label="한쪽에만 있음" value={`${count('lms-missing') + count('hrd-missing')}건`} tone={count('lms-missing') + count('hrd-missing') ? 'warn' : undefined} />
        {count('check') ? <Stat label="직접 확인" value={`${count('check')}건`} tone="warn" note="동명이인, 휴가 등 LMS 상태로 옮길 수 없는 기록" /> : null}
      </div>
      <Card title={issues.length ? `확인 필요 ${issues.length}건` : '차이 없음'}>
        {issues.length === 0 ? (
          <Empty>LMS와 HRD-Net 출결이 모두 일치함</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>일자</th>
                  <th>성명</th>
                  <th>HRD-Net</th>
                  <th>LMS</th>
                  <th>입퇴실 (HRD-Net)</th>
                  <th>구분</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {issues.map((x) => (
                  <tr>
                    <td class="nowrap">{dateLabel(x.date)}</td>
                    <td>{x.name}</td>
                    <td title={x.hrdRaw}>{x.hrd || '-'}</td>
                    <td>{x.lms || '-'}</td>
                    <td class="nowrap">{x.inOut}</td>
                    <td>
                      <span class={`tag ${LABEL[x.kind][1]}`}>{LABEL[x.kind][0]}</span>
                    </td>
                    <td>
                      <a href={`/admin/attendance?course=${course.id}&date=${x.date}`}>출결 입력</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ul class="dash hint">
          <li>HRD-Net 기록이 공식 기준임. 차이가 있으면 LMS 출결을 고치거나, HRD-Net 쪽 정정이 필요하면 출석입력 요청으로 처리</li>
          <li>
            출석입력 요청은 사유가 발생한 날의 다음 날까지 가능 (운영규정 제34조④). LMS에 정정 입력한 기록은{' '}
            <a href={`/admin/attendance/requests?course=${course.id}&month=${month}`}>출석입력요청대장</a>(별지 제18호서식)으로 인쇄됨
          </li>
          <li>이 화면은 HRD-Net에 아무것도 전송하지 않음</li>
        </ul>
      </Card>
    </Page>,
  );
});

export default defineModule({
  key: 'integrations',
  label: '외부 연동',
  desc: '공휴일, 고용24 과정과 채용, 사업자 상태, 자격시험, HRD-Net 출결 대조',
  requires: ['courses', 'attendance'],
  tables: [CACHE_TABLE, BIZ_TABLE, 'CREATE INDEX IF NOT EXISTS idx_biz_tenant ON biz_checks (tenant_id, checked_at)'],
  tableNames: ['api_cache', 'biz_checks'],
  menu: [
    { section: '연동', href: BASE, label: '공공데이터 연동', perm: 'course.write', exact: true, order: 10 },
    { section: '연동', href: `${BASE}/hrdnet`, label: 'HRD-Net 출결 대조', perm: 'attendance.write', order: 20 },
  ],
  admin,
});
