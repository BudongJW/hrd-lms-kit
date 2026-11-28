# Public-sector API integrations

Module `integrations` (Admin, 연동). Each screen works without keys by showing labelled sample data, so you can try the flow before applying for keys.

Research date: November 2026. Endpoints, parameters and field names come from the providers' own spec pages (고용24, HRD-Net, 공공데이터포털 detail pages and Swagger). Items marked **unverified** were not confirmed against a live key.

## 1. Summary

| Screen | Provider and API | Key (Worker secret) | How to get it | Format used | What the LMS does with it |
|---|---|---|---|---|---|
| 공휴일 | 한국천문연구원 특일 정보 `getRestDeInfo` | `DATA_GO_KR_KEY` | 공공데이터포털, automatic approval | XML | Adds public holidays to the institution holiday list, which drives training days, unit periods and allowances |
| 훈련과정 | 고용24 국민내일배움카드 훈련과정 목록 `310L01` | `WORK24_COURSE_KEY` | 고용24 corporate member, reviewed by staff | XML | Searches courses and registers one with its HRD-Net course id, round, NCS code and capacity |
| 채용정보 | 고용24 채용정보 목록 `210L01` | `WORK24_JOB_KEY` | 고용24 corporate member, reviewed by staff | XML | Lists job postings for employment support. Display only, with the mandatory link-out and source notice |
| 사업자 확인 | 국세청 사업자등록 상태조회 `/status` | `DATA_GO_KR_KEY` | 공공데이터포털, automatic approval | JSON (POST) | Checks whether an employer is active, suspended or closed; results are kept in `biz_checks` |
| 자격시험 | 한국산업인력공단 국가자격 시험일정 `getQualExamSchdList` | `DATA_GO_KR_KEY` | 공공데이터포털; development automatic, production reviewed | XML | Shows the national technical qualification schedule for certificate-linked courses |
| HRD-Net 출결 | HRD-Net 훈련생 출결정보 `HRDPOA60_4` | `HRDNET_KEY` | HRD-Net **training institution** member, approved by staff | XML | Compares LMS attendance with the official HRD-Net record by trainee and day. Read-only |

One 공공데이터포털 key covers every 공공데이터포털 API you have been approved for, so `DATA_GO_KR_KEY` serves three screens. Apply for each API separately on the portal.

### Registering keys

```
npx wrangler secret put DATA_GO_KR_KEY
npx wrangler secret put WORK24_COURSE_KEY
npx wrangler secret put WORK24_JOB_KEY
npx wrangler secret put HRDNET_KEY
```

For local development put them in `.dev.vars` (never commit that file). For 공공데이터포털 use the **decoding** key (the one without `%` signs); the client encodes it once.

## 2. Write access does not exist

There is no public API that lets a training institution send attendance, completion reports or employment results to HRD-Net or 고용24. Both Open API portals list lookup services only. Official records reach HRD-Net through these routes, none of which an LMS can join through a public process:

| Route | Who runs it | Note |
|---|---|---|
| Attendance capture: card-tap terminals, fingerprint readers, the HRD 출결관리 app (QR, beacon, 신호전송), 지정맥 at 일학습병행 공동훈련센터 | 제휴카드사 (terminals, 운영규정 제2조), 한국고용정보원 (app) | 운영규정 제34조① requires "지문인식 등 별도로 인정하는 출결관리시스템". No vendor registration or 연계 규격 is published |
| 출석입력 요청 when capture failed | Institution on HRD-Net, checked by the 지방고용노동관서 | Due the day after the event (제34조④); the 출석입력요청대장 (별지 제18호서식) is kept on paper with handwritten names |
| EMON (원격훈련 자동모니터링시스템) | HRDK | Mandatory system-to-system link for internet remote courses and the remote part of 혼합훈련 (운영규정 별표 6). Certified per institution through the 고용센터 and the 공단 훈련품질향상센터, with strict server rules (no sharing between institutions). Not used for classroom or 비대면실시간 KDT courses |
| HRD-Net institution screens | Institution staff | 수료보고, 취업상황, 훈련생 변동 and timetables are keyed on screen; some screens take Excel uploads (section 5) |

So the kit is built to:

- record attendance locally for daily operations, allowances and completion forecasts
- leave official reporting to HRD-Net
- pull the HRD-Net record back and flag every difference (HRD-Net 출결 screen), then print the 출석입력요청대장 for the corrections
- leave remote-training certification to STEP or a certified LMS (the `lectures` module is internal attendance only)

## 3. Details per API

### 3.1 Public holidays

- `GET https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo`
- Parameters: `serviceKey`, `solYear`, `solMonth` (two digits), `numOfRows`, `pageNo`
- Response items: `locdate` (YYYYMMDD), `dateName`, `isHoliday` (Y/N), `dateKind`, `seq`
- One call per month; the screen makes 12 and caches the year for 7 days
- Substitute and temporary holidays appear only after they are published in the official gazette. Re-check each month
- JSON output (`_type=json`) is used widely but not documented; the client uses XML

### 3.2 고용24 training courses

- `GET https://www.work24.go.kr/cm/openApi/call/hr/callOpenApiSvcInfo310L01.do`
- Required: `authKey`, `returnType` (XML), `outType` (1), `pageNum` (max 1000), `pageSize` (max 100), `srchTraStDt`, `srchTraEndDt` (training start date range, YYYYMMDD), `sort`, `sortCol`
- Useful filters: `crseTracseSe` (`C0104` K-디지털 트레이닝, `C0105` K-디지털 기초역량, `C0061` 내일배움카드 일반, `C0055C` 과정평가형), `srchTraProcessNm`, `srchTraOrganNm`, `srchTraArea1`, `srchNcs1`
- Response `<scn_list>` fields used: `trprId`, `trprDegr`, `title`, `subTitle`, `traStartDate`, `traEndDate`, `ncsCd`, `address`, `yardMan`, `regCourseMan`, `courseMan`, `eiEmplRate6`, `titleLink`, `trainTarget`
- `courseMan` is the **total training cost including the government subsidy**, not what the trainee pays; the trainee's share is in `310L02` (`tgcrGnrlTrneOwepAllt`). The screen labels it 총 훈련비
- `crseTracseSe=C0104` also returns non-KDT courses (on 2026-09-30, 373 of 717 were KDT; the rest 국가기간전략 and 과정평가형). The screen keeps only rows whose `trainTarget` names K-디지털 트레이닝, and imported courses take their program from it
- Titles carry HTML entities on top of the XML escaping; they are decoded twice
- Course identity is `trprId` plus `trprDegr`
- Employment-rate fields can hold letters instead of numbers: `A` planned, `B` running, `C` not held, `D` no completers. `eiEmplCnt3Gt10` is discontinued and returns null; `stdgScor` (satisfaction) moved from a 100-point to a 10,000-point scale
- Sister APIs: course and institution detail `310L02`, schedule with completer counts `310L03`, 사업주훈련 list `311L01`, 일학습병행 `313L01` (list), `313D01`, `313D02`. Training code tables `319L01` may need a separate 공통코드 key (one project models it that way; not checked)
- More filters: `sortCol` 1 기관명, 2 시작일, 3 취업률, 5 만족도; `wkendSe` 1 주말, 2 혼합, 3 주중; `srchTraGbn` M1001 일반, M1005 인터넷, M1010 혼합, M1014 스마트혼합
- No published call limit. `hrd.work24.go.kr` and `www.work24.go.kr` sometimes hang on connect; every call has a 20-second timeout. Results are cached for 6 hours

### 3.3 고용24 job postings

- `GET https://www.work24.go.kr/cm/openApi/call/wk/callOpenApiSvcInfo210L01.do`
- Required: `authKey`, `callTp=L`, `returnType=XML`, `startPage`, `display` (max 100)
- Filters: `keyword`, `region`, `occupation`, `career`, `education`, `empTp`, `regDate` and more
- Response `<wanted>` fields used: `wantedAuthNo`, `company`, `title`, `salTpNm`, `sal`, `region`, `career`, `minEdubg`, `closeDt`, `wantedInfoUrl`
- `startPage` stops at 1000; narrow full listings with `regDate` (for example `D-3`). `empTp` takes several codes joined by `|`. The `salTp` filter is ignored by 고용24, and 일용직 postings do not come through this API
- **License: 공공누리 type 4** (attribution, no commercial use, no derivatives). The terms also require a "채용정보 제공사이트로 이동" link to 고용24 and the source notice: 본 자료는 고용노동부 고용24(www.work24.go.kr)에서 제공된 정보이며, 무단복제 및 배포를 금지합니다. The screen shows both and stores nothing. Get legal advice before showing this data inside a paid service

### 3.4 Business registration status (NTS)

- `POST https://api.odcloud.kr/api/nts-businessman/v1/status?serviceKey=...&returnType=JSON`
- Body: `{"b_no": ["1234567890"]}`, up to 100 numbers, digits only
- Response `data[]`: `b_no`, `b_stt` (계속사업자, 휴업자, 폐업자), `b_stt_cd` (01, 02, 03), `tax_type`, `end_dt`
- Unregistered numbers return a message in `tax_type`
- Limits: 100 numbers per call, 1,000,000 per day. Data syncs every 30 minutes; new businesses can take 1 to 2 days

### 3.5 Q-Net exam schedule

- `GET https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList`
- Parameters: `serviceKey`, `numOfRows`, `pageNo`, `dataFormat` (xml or json), `implYy`, `qualgbCd` (`T` 국가기술, `C` 과정평가형, `W` 일학습병행, `S` 국가전문), optional `jmCd`
- Response items: `description`, `qualgbNm`, `docRegStartDt`, `docRegEndDt`, `docExamStartDt`, `docExamEndDt`, `docPassDt`, `pracRegStartDt`, `pracRegEndDt`, `pracExamStartDt`, `pracExamEndDt`, `pracPassDt`
- Production use needs portal review (development quota 1,000 calls per day)

### 3.6 HRD-Net trainee attendance

- `GET https://hrd.work24.go.kr/jsp/HRDP/HRDPO00/HRDPOA60/HRDPOA60_4.jsp` (the same path answered on `www.hrd.go.kr` until 2024)
- Parameters: `authKey`, `returnType=JSON`, `outType=2`, `srchTrprId` (course id, for example `AIG2022000038xxxx`), `srchTrprDegr` (round), `srchTorgId=student_detail`, `atendMo` (YYYYMM)
- Response with `returnType=JSON`: `{"returnJSON": "<JSON string>"}`. The string has to be parsed a second time and holds `atab_cnt` and `atabList`; a month with no data comes back as an empty array instead of an object
- Per-day fields: `trneeCstmrId` (HRD-Net's trainee id), `cstmrNm`, `atendDe` (YYYYMMDD), `korDayNm` (weekday), `atendSttusCd`, `atendSttusNm`, `lpsilTime` and `levromTime` (HHMM; `0000` means not recorded yet, for example checked in but not out). Data for the current day is included as it happens
- Status codes seen: `01` 출석, `02` 결석, `10` 100분의50미만출석 (counted as an absence), `99` 중도탈락미출석 (rows keep coming for trainees who left)
- Status names seen besides 출석, 결석, 지각, 조퇴, 외출: the combined 지각&외출, 지각&조퇴, 외출&조퇴; 휴가; and 공가 given by its reason without the word 공가 (예비군.민방위훈련, 질병/입원, 결혼(본인), 사망(...), 입사시험(면접), 징병검사, 출산(배우자), 기능경기대회 출전, 선거권(기타 공인권) 행사, 취업.훈련 관련 시험(자격증,면허증 등), 공가(코로나19 관련))
- HRD-Net sometimes returns the same trainee and date twice; the client keeps the row with more times recorded
- How the LMS reads it: codes first, then names. 100분의50미만출석 counts as 결석; 중도탈락미출석 rows are skipped; a combined status matches if the LMS has either part; 휴가, unknown names and 동명이인 are listed as "직접 확인" instead of being guessed
- Only training institution members can get this key, and it returns trainee names and entry times. Handle it as personal data
- Only courses run by the institution that owns the key are returned; any other course gives `{"errorMsg":"요청하신 훈련기관에서 운영하는 과정만 조회가 가능합니다."}`, and putting the institution number in `srchTorgId` does not change that. The client raises `errorMsg` as an error instead of showing "no records"
- `srchTorgId`: the spec text calls it the institution id, but the official test page and both production callers found on GitHub (an institution's in-house system with one key per branch, 2023 to 2024, and a staff bot, 2025) send the literal `student_detail`; the key identifies the institution
- The XML variant (`atab_list`, and the per-trainee `trne_list` with `lifyeaMd`) is accepted as a fallback but was not seen in use; its tag names remain **unverified**
- The course must have its HRD-Net course id and round filled in (the 훈련과정 screen does this when importing)
- Results are cached for 10 minutes
- Evidence: see [11-related-projects.md](11-related-projects.md)

## 4. Other APIs worth knowing

| API | Use | Note |
|---|---|---|
| NCS 국가직무능력표준 정보 (`apis.data.go.kr/B490007/ncsInfo`) | Map courses to NCS units, elements and training standards | Production use reviewed. The older dataset 3072161 has been retired |
| 고용24 표준직무기술서 `215L01` | Suggest NCS units from a free-text job description | JSON |
| 행정표준코드 법정동코드 | Normalize regions | Automatic approval |
| 도로명주소 검색 (juso.go.kr) | Normalize addresses | Separate key from juso.go.kr |
| 원격훈련모니터링 datasets (`emonService`, `lomsService`) | Aggregate statistics only | No per-institution attendance or completion data |
| 인구감소지역 | Regional allowance eligibility | No API. Maintain the list from the 행정안전부 notice (89 areas designated in 2021; news reports in October 2026 describe a re-designation, so check the current notice) |

## 5. File exchange with HRD-Net screens

HRD-Net institution screens follow a [양식다운], fill, [엑셀업로드], [데이터검증], [저장] pattern. The template always comes from the screen, so the layout that counts is whatever [양식다운] returns on the day.

| Feature | Screen | Source | Layout known | In the kit |
|---|---|---|---|---|
| 전자시간표 엑셀업로드 (including 변경신고) | 통합심사과정 전자시간표 | 한국고용정보원 notice, 2019-07-31 | From a third-party copy of the sample (below), not test-uploaded | Not yet |
| 코드정보 다운로드 (강사, 시설, 교과목 codes) | same | same | Partly | Not yet |
| 훈련생 엑셀일괄업로드 | 사업주훈련 > 훈련실시관리 > 훈련생등록 | HRDK 2018 manual | No | No |
| 출석입력요청 (one request at a time, ledger attached) | 출결관리 > 출석입력요청 | HRDK 2018 manual; 별지 제18호서식 | Form columns official | Ledger printout |
| 월별 출석부 download | not confirmed | third-party code only | Symbol legend unconfirmed | No |
| 취업정보, 수료, 중도탈락, 만족도 bulk upload | none found | | | |

### 5.1 출석입력요청대장 (별지 제18호서식)

Header: 훈련과정명, 훈련기간, 훈련시간, 대장관리자, institution name. Columns: 일련번호, 발생일, 신청일, 훈련생 성명, 사유, 입실시간(외출시간), 퇴실시간(귀원시간), 훈련생 서명, 관리자 서명. The trainee writes their name by hand after training that day; the LMS prints the form pre-filled from manual corrections (출결 > 출석입력요청대장).

### 5.2 전자시간표 upload (unverified)

From a sample workbook reproduced in an open-source tool. Confirm with one test upload before relying on it.

| Col | Header | Format |
|---|---|---|
| A | 훈련일자 | YYYYMMDD |
| B | 훈련시작시간 | HHMM |
| C | 훈련종료시간 | HHMM |
| D | 방학/원격여부 | N for a normal day; other codes not confirmed |
| E | 시작시간 | HHMM, one row per 교시 |
| F | 시간구분 | 1 class, 2 lunch (lunch rows leave G to I blank) |
| G | 훈련강사코드 | HRD-Net code |
| H | 교육장소(강의실)코드 | HRD-Net code |
| I | 교과목(및 능력단위)코드 | HRD-Net code |

Row 1 holds two merged captions, row 2 the headers, every cell is text.

## 6. Employment verification

- 취업 (운영규정 제40조②): within 6 months of training end, a contract of 60+ hours a month (15+ a week, including workplaces outside 고용보험), or fewer hours while insured, or 10+ days a month as an insured day worker, or a new 사업자등록 that shows a business started
- Entry (제40조③): within 7 months, the institution enters 취업상황 on HRD-Net and gives evidence (재직증명서, 근로계약서, 사업자등록증) to the 지방고용노동관서. Trainees insured under 고용보험 need no entry or evidence; HRD-Net takes them from insurance data
- So manual entry and evidence are needed for uninsured workplaces, 창업 and day work not in insurance data. 프리랜서 and 해외취업 must fit a labour contract or a 사업자등록; no official evidence list was found
- 고용24 통합경력증명 (since 2026-07-29) lists 고용보험 history, 사업자등록 and training completions and can be checked by QR code or issuance number. Asking a trainee for this PDF and checking it is a practical evidence step. A consent-based API opened to private job platforms in November 2026; whether training institutions may use it is not confirmed
- 공공 마이데이터 can deliver 고용보험 자격이력내역서 and 건강보험 자격득실확인서, but a private institution would need approval through an 이용지원기관, an on-site inspection and up to 3 months, and its eligibility is unclear. Not pursued
- The `evidence` module stores employment evidence; the employment screen keeps the insured flag

## 7. What to build next from this research

| Rank | Item | Effort | Risk |
|---|---|---|---|
| 1 | 전자시간표 export in the layout above, with import of the HRD-Net 코드정보 file and checks (dates, HHMM, lunch row, codes present) | 1 to 3 weeks | Medium until a pilot institution test-uploads one file |
| 2 | Mismatch worklist from the HRD-Net 출결 check with next-day deadlines (ledger printout done) | days | Low |
| 3 | 수료보고 and 취업상황 assistants mirroring the HRD-Net fields, with evidence packs | 1 to 3 weeks | Low |
| 4 | Template-driven exporter: the institution uploads its own [양식다운] file and maps fields onto it | days | Low to medium |
| Not pursued | EMON-ready remote module, third-party attendance capture, 공공 마이데이터 이용기관, scraping or automating HRD-Net screens | | No public path, certification per institution, or terms and security concerns |

Open questions for a pilot institution or the HRD-Net help desk: current [양식다운] templates for 전자시간표 and 훈련생 일괄업로드; codes for 전자시간표 column D; whether 취업정보 has a bulk upload on 통합심사과정 screens; the 월별 출석부 symbol legend; whether a private institution can receive documents in a 법인 전자문서지갑 or use the 고용24 career API.

## 8. Risks

- **Approval**: 고용24 and HRD-Net keys are reviewed by staff with no published timeline. Keys may not be transferred to another institution, so a hosted multi-institution service should have each institution apply for its own key. This kit currently reads keys from Worker secrets, which fits one institution per deployment
- **Format drift**: HRD-Net moved domains in 2024 and switched to UTF-8; fields have been dropped before. The XML reader ignores unknown tags and the screens show the provider's error message when a call fails
- **Transport**: browsers would block some of these APIs (mixed content, CORS). All calls run on the server so keys and personal data never reach the browser
- **Quotas**: development quotas on 공공데이터포털 are 1,000 to 10,000 calls per day. Responses are cached in `api_cache`

## 9. Reusing the clients

`src/modules/integrations/clients.ts` has no framework dependency. Each function takes a key and returns plain objects:

```ts
import { fetchHolidaysForYear, fetchBizStatus } from './clients';
const holidays = await fetchHolidaysForYear(env.DATA_GO_KR_KEY, 2027);
const status = await fetchBizStatus(env.DATA_GO_KR_KEY, ['1234567890']);
```

## 10. Sources

- 고용24 OPEN-API: https://www.work24.go.kr/cm/e/a/0110/selectOpenApiIntro.do
- HRD-Net Open API: https://hrd.work24.go.kr/hrdp/ap/papao/PAPAO0100D.do
- 한국천문연구원 특일 정보: https://www.data.go.kr/data/15012690/openapi.do
- 국세청 사업자등록정보 진위확인 및 상태조회: https://www.data.go.kr/data/15081808/openapi.do
- 한국산업인력공단 국가자격 시험일정: https://www.data.go.kr/data/15074408/openapi.do
- NCS 국가직무능력표준 정보: https://www.data.go.kr/data/15157547/openapi.do
- 고용24 채용정보 license (data.go.kr 3038225): https://www.data.go.kr/data/3038225/openapi.do
- 국민내일배움카드 운영규정 (고시 제2026-39호): https://www.law.go.kr/LSW/flDownload.do?flSeq=164650521
- 사업주 직업능력개발훈련 지원규정 (고시 제2026-69호): https://www.law.go.kr/LSW/flDownload.do?flSeq=170515273
- HRDK 2018 사업주 직업능력개발훈련 업무매뉴얼 (출석입력요청, 훈련생 엑셀일괄업로드, 수료보고)
- 고용24 FAQ on the HRD 출결관리 app after 고용24 launch: https://m.work24.go.kr/cm/c/a/0130/selectBbttInfo.do?bbsClCd=VJQMx%2Fa2p6AfqLQqwR8sSQ%3D%3D&ntceStno=305
- EMON open datasets: https://www.data.go.kr/data/15087087/openapi.do, https://www.data.go.kr/data/15090190/openapi.do
- 고용24 통합경력증명 (MOEL press release, 2026-09-10): https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=19925
- 공공 마이데이터 서비스 수행 가이드 Ver.1.6 (draft, 2026-10): https://adm.mydata.go.kr/images/guide.pdf
- 전자시간표 sample layout (third-party reproduction): https://github.com/ghost3804/timetable
