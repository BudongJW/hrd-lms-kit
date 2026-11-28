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

There is no public API that lets a training institution send attendance, completion reports or employment results to HRD-Net or 고용24. Every API found is a lookup. Official records are entered through HRD-Net screens and the 고용24 attendance app (QR or beacon). Remote-training monitoring data reaches HRDK through the mandated EMON collection, which is not a public API.

So the kit is built to:

- record attendance locally for daily operations, allowances and completion forecasts
- leave official reporting to HRD-Net
- pull the HRD-Net record back and flag every difference (HRD-Net 출결 screen)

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
- Response `<scn_list>` fields used: `trprId`, `trprDegr`, `title`, `subTitle`, `traStartDate`, `traEndDate`, `ncsCd`, `address`, `yardMan`, `regCourseMan`, `courseMan`, `eiEmplRate6`, `titleLink`
- Employment-rate fields can hold letters instead of numbers: `A` planned, `B` running, `C` not held, `D` no completers
- Sister APIs on the same key: course and institution detail `310L02`, schedule with completer counts `310L03`, training code tables `319L01`
- No published call limit. Results are cached for 6 hours

### 3.3 고용24 job postings

- `GET https://www.work24.go.kr/cm/openApi/call/wk/callOpenApiSvcInfo210L01.do`
- Required: `authKey`, `callTp=L`, `returnType=XML`, `startPage`, `display` (max 100)
- Filters: `keyword`, `region`, `occupation`, `career`, `education`, `empTp`, `regDate` and more
- Response `<wanted>` fields used: `wantedAuthNo`, `company`, `title`, `salTpNm`, `sal`, `region`, `career`, `minEdubg`, `closeDt`, `wantedInfoUrl`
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

- `GET https://hrd.work24.go.kr/jsp/HRDP/HRDPO00/HRDPOA60/HRDPOA60_4.jsp`
- Parameters: `authKey`, `returnType=XML`, `outType=2`, `srchTrprId` (course id), `srchTrprDegr` (round), `srchTorgId=student_detail`, `atendMo` (YYYYMM)
- Response: `<trne_list>` per trainee (`trneeCstmrId`, `trneeCstmrNm`, `lifyeaMd` birth date, `trneeSttusNm`, attendance counts) and `<atab_list>` per day (`atendDe`, `atendSttusNm`, `lpsilTime`, `levromTime`, `cstmrNm`, `trneeCstmrId`)
- Only training institution members can get this key, and it returns trainee names, birth dates and entry times. Handle it as personal data
- **Unverified**: the spec text says `srchTorgId` is the institution id, while the official test page sends `student_detail`. The client follows the test page. If your key returns nothing, try your institution id
- The course must have its HRD-Net course id and round filled in (the 훈련과정 screen does this when importing)
- Matching is by trainee name. Status names are reduced to the LMS codes (출석, 지각, 조퇴, 외출, 결석, 공가)
- Results are cached for 10 minutes

## 4. Other APIs worth knowing

| API | Use | Note |
|---|---|---|
| NCS 국가직무능력표준 정보 (`apis.data.go.kr/B490007/ncsInfo`) | Map courses to NCS units, elements and training standards | Production use reviewed. The older dataset 3072161 has been retired |
| 고용24 표준직무기술서 `215L01` | Suggest NCS units from a free-text job description | JSON |
| 행정표준코드 법정동코드 | Normalize regions | Automatic approval |
| 도로명주소 검색 (juso.go.kr) | Normalize addresses | Separate key from juso.go.kr |
| 원격훈련모니터링 datasets (`emonService`, `lomsService`) | Aggregate statistics only | No per-institution attendance or completion data |
| 인구감소지역 | Regional allowance eligibility | No API. Maintain the list from the 행정안전부 notice (89 areas designated in 2021; news reports in October 2026 describe a re-designation, so check the current notice) |

## 5. Risks

- **Approval**: 고용24 and HRD-Net keys are reviewed by staff with no published timeline. Keys may not be transferred to another institution, so a hosted multi-institution service should have each institution apply for its own key. This kit currently reads keys from Worker secrets, which fits one institution per deployment
- **Format drift**: HRD-Net moved domains in 2024 and switched to UTF-8; fields have been dropped before. The XML reader ignores unknown tags and the screens show the provider's error message when a call fails
- **Transport**: browsers would block some of these APIs (mixed content, CORS). All calls run on the server so keys and personal data never reach the browser
- **Quotas**: development quotas on 공공데이터포털 are 1,000 to 10,000 calls per day. Responses are cached in `api_cache`

## 6. Reusing the clients

`src/modules/integrations/clients.ts` has no framework dependency. Each function takes a key and returns plain objects:

```ts
import { fetchHolidaysForYear, fetchBizStatus } from './clients';
const holidays = await fetchHolidaysForYear(env.DATA_GO_KR_KEY, 2027);
const status = await fetchBizStatus(env.DATA_GO_KR_KEY, ['1234567890']);
```

## 7. Sources

- 고용24 OPEN-API: https://www.work24.go.kr/cm/e/a/0110/selectOpenApiIntro.do
- HRD-Net Open API: https://hrd.work24.go.kr/hrdp/ap/papao/PAPAO0100D.do
- 한국천문연구원 특일 정보: https://www.data.go.kr/data/15012690/openapi.do
- 국세청 사업자등록정보 진위확인 및 상태조회: https://www.data.go.kr/data/15081808/openapi.do
- 한국산업인력공단 국가자격 시험일정: https://www.data.go.kr/data/15074408/openapi.do
- NCS 국가직무능력표준 정보: https://www.data.go.kr/data/15157547/openapi.do
- 고용24 채용정보 license (data.go.kr 3038225): https://www.data.go.kr/data/3038225/openapi.do
