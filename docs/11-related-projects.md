# Related projects on GitHub

Public GitHub projects that touch HRD-Net, 고용24 or training-institution administration, what they show, and what this kit changed because of them.

Research date: 28 November 2026. Searched repository names and descriptions (HRD-Net, hrdnet, 고용24, work24, 내일배움카드, 훈련장려금, K-디지털 트레이닝, 일학습병행 and others) and code (API ids `HRDPOA60`, `callOpenApiSvcInfo310L01`, `callOpenApiSvcInfo210L01`, field names `srchTrprId`, `trprDegr`, `trneeCstmrId`, `atendSttusNm`, the host `hrd.work24.go.kr`, and terms such as 출석입력요청). About 30 candidates were found and 25 were read through the GitHub API. No code was run or copied.

## 1. Licences

Only `soulhn/kr-public-apis` carries a plain MIT licence. `azazqa/hrd-work24`'s MIT file is the licence of the template it was built from. Every other project has no licence, which means all rights are reserved: their code cannot be reused. This kit takes only facts from them (endpoint names, field names, observed behaviour, file layouts), each cited below, and re-implements what it needs.

Regulation texts are public works (저작권법 제7조), so the `legalize-kr/admrule-kr` copy of the 고시 can be quoted freely.

## 2. What exists

| Kind | Projects | What they do |
|---|---|---|
| Institution systems using the HRD-Net attendance API | `Best-engineer/springboot-docker` (an IT institution's in-house system, three branches, 2023 to 2024), `lsiwh37249/discord_bot` (staff bot, 2025) | Pull `HRDPOA60_4` into local tables, show daily and monthly 출석부, alert staff about trainees who have not checked in or out |
| 고용24 course and job data | `soulhn/2026data`, `soulhn/kr-public-apis`, `Let-s-intern/ogonggo-BE`, `hkjang/nextRole`, `azazqa/hrd-work24`, `marksenee/FetchCourseData`, `Cuesera/OpenAPI-Work24`, `Jude0124/GUKBIT`, many job-search apps | Course search, market analysis, bootcamp listings |
| Institution operations tools | `ghost3804/timetable` (전자시간표 upload file), `2ichu/training-operations-control` (official 출석부 reconciliation), `chanhong-park94/hrd-onboarding` (staff training content), `comalab/hrdnet-dashboard` (recruitment ranking) | Timetables, reconciliation, staff onboarding |
| Desktop or browser automation of HRD-Net | `mju3356/Diary_Automatic_Input_Machine_V2` (훈련일지 input, Selenium), `leedonwoo2827-ship-it/Order-Cost-Manager-aside` (비용신청 with pywinauto), `kimjh2807/hrdnet`, `kaevowen/HRDNET_SCRAPER` | Fill HRD-Net screens or scrape them |
| Trainee calculators | `20260921-saltlux-llm-agent-service-2nd/3WHY_java-latecatcher` | "How many more lates before the allowance is lost" |
| Regulation datasets | `legalize-kr/admrule-kr`, `genonai/ADMRUL` | 고시 text as Markdown, versioned |
| Abuse or bypass | `sorawithanumas/r-hrd-training-bypass` (fakes video progress on a Thai training site), `daeun900/hrde-app` (a remote-training app that runs EMON identity checks on the phone and reports "passed" to its own server) | Security lessons only |

Nothing found writes attendance, completion or employment results into HRD-Net through an API, which matches [06-integrations.md](06-integrations.md) section 2.

## 3. HRD-Net attendance API (`HRDPOA60_4`): confirmed in production use

Two independent callers, an institution's in-house system and a staff bot, agree on these points (file and line references are in the research notes kept with the project history):

- `srchTorgId=student_detail` is sent as a literal; the key identifies the institution, which has one key per branch
- `returnType=JSON` returns `{"returnJSON": "<JSON string>"}` that must be parsed twice; inside are `atab_cnt` and `atabList`; an empty month comes back as an array
- Fields: `trneeCstmrId`, `cstmrNm`, `atendDe`, `korDayNm`, `atendSttusCd`, `atendSttusNm`, `lpsilTime`, `levromTime`; `0000` means no time recorded
- Codes `01` 출석, `02` 결석, `10` 100분의50미만출석, `99` 중도탈락미출석; combined names 지각&조퇴, 지각&외출, 외출&조퇴; 휴가; 공가 reported by its reason (예비군.민방위훈련, 질병/입원 and others)
- Duplicate rows for one trainee and date happen; both callers rely on `trneeCstmrId` for 동명이인
- Only courses run by the key's institution are returned; others give `{"errorMsg":"요청하신 훈련기관에서 운영하는 과정만 조회가 가능합니다."}` (`soulhn/2026data`)
- The same path answered on `www.hrd.go.kr` until 2024 and on `hrd.work24.go.kr` since

Still unverified: the XML variant's tag names (`atab_list`, `trne_list`) and the per-trainee fields, which nobody parses.

## 4. Changes made in this kit

| Finding | Source | Change |
|---|---|---|
| JSON envelope, `0000`, duplicates, codes | §3 | `parseHrdAttendance` reads JSON (XML kept as a fallback), treats `0000` as empty, keeps one row per trainee and date (`src/modules/integrations/clients.ts`) |
| 100분의50미만출석 and 중도탈락미출석 were read as 출석 | §3 | `statusParts` maps by code first, then by name; 50% rows are 결석, dropout rows are skipped, 공가 reasons are 공가, 휴가 and unknown names are shown for a person to check |
| Matching by name picked the first 동명이인 | §3 | Same-name trainees are listed as "직접 확인" instead of guessed |
| HRD-Net errors come as `errorMsg` and were missed | `soulhn/2026data` | `work24Check` raises them, so a refused call is no longer shown as "no records" |
| `courseMan` is the total training cost including the subsidy | `ogonggo-BE`, `nextRole` | Column renamed 총 훈련비 with a note that it is not the trainee's share |
| `crseTracseSe=C0104` also returns non-KDT courses (373 of 717) | `ogonggo-BE` | Results filtered on `trainTarget`; imported courses take their program from it |
| Titles carry HTML entities on top of XML escaping | `ogonggo-BE` | Titles decoded twice |
| `hrd.work24.go.kr` hangs on connect at times | `soulhn/2026data` | 20-second timeout on every public-API call |
| A day with 지각 and 조퇴 counted as one occurrence | 고용24 trainee screen text quoted in `latecatcher`; 운영규정 제34조②4호 counts "3회" | New statuses 지각&조퇴, 지각&외출, 외출&조퇴 (HRD-Net's names); each part counts toward the 3-to-1 conversion while the day counts once as attended; check-in and check-out times now give 지각&조퇴 |
| A day checked in but never checked out stayed 출석 | HRD-Net sample (결석 with check-in 0851, check-out 0000); 제34조② requires a check at start and end | Past days with only a self check-in count as 결석 in every rate; the daily screen marks them |
| Running two lectures at once earned credit for both | `r-hrd-training-bypass` analysis | Starting a lecture ends the trainee's sessions on all other lectures |
| (found while testing) Columns added to a table in a later version never reached existing databases | | Schema setup now adds missing columns automatically (`src/db/columns.ts`), which also fixes updates of self-hosted installs |
| No 인구감소지역 preset for the corporate, university and innovation tracks | 제49조의2③1호; our own [02-admin-requirements.md](02-admin-requirements.md) §3.4 | Preset `partner-depop`: KRW 15,000 per day, cap 300,000 |

## 5. Open questions

| Question | Evidence so far | How to settle |
|---|---|---|
| Does general-track KDT get 특별훈련수당? | 제49조의2① covers KDT courses "중 고용노동부장관이 정하는 훈련" (those the Minister designates). Our earlier secondary source says general KDT has none; `hrd-onboarding` says all KDT 350h+ courses get the regional amounts. The `kdt` preset keeps 0 | The current year's KDT operating notice, or the regional office |
| 전자시간표 upload layout | `ghost3804/timetable` (9 columns A to I, every cell text, A to D repeated on each 교시 row, 훈련종료시간 = last 교시 start + 60 minutes, lunch rows `2` starting at 1200 or 1300 since 2026-11-26). The tool's own to-do still lists a test upload; column D codes other than N are unknown | One test upload by a pilot institution |
| Symbols in the HRD-Net monthly 출석부 download | `2ichu/training-operations-control` saw ○ × ◎ ▲ ▦ (▦ followed by a reason code), `-` for dates not reached and blank for no class, checked against the sheet's own totals. ▶ for 외출 was never seen | One real download with an 외출 day |
| Can 공통코드 (`319L01`) use the course key? | `ogonggo-BE` models it as a separate service with its own key | Try with the course key |
| Does 공결 (고3 students) count for allowance rates? | 제34조②3호: not counted as attendance for cost payments | Not modelled; add if a program needs it |

## 6. Patterns to follow and to avoid

Follow:

- Reconcile against the official record rather than trying to replace it; list differences for staff (both reconciliation projects)
- Match imported official data by name and birth date derived from the masked 주민등록번호, and never store the number (`2ichu`)
- Keep imports append-only so a re-upload can be compared and undone (`2ichu`)
- Show trainees how many more late arrivals or absences they can afford before the 80% line (`latecatcher`)
- Leave sign-in, certificates and the final submit on HRD-Net to a person (`Order-Cost-Manager-aside`)

Avoid:

- Scraping HRD-Net or 고용24 screens, or driving them with Selenium or pywinauto: fragile, against the spirit of the terms, and it needs institution credentials
- Logging in with a password in a GET query string or reading an API key from the user's account page (`kaevowen/HRDNET_SCRAPER`)
- Hard-coding API keys in source (three of the projects read)
- Taking a client's word for progress or identity checks: progress must be measured on the server, and EMON or similar identity results confirmed server to server (`hrde-app`, `r-hrd-training-bypass`). The `lectures` module measures progress on the server, caps credit by real elapsed time, keeps a per-second record and limits viewing to 8 hours a day; it does not detect unattended playback at normal speed

## 7. Regulation datasets

`legalize-kr/admrule-kr` holds 국민내일배움카드 운영규정 as Markdown at its current version (고시 제2026-39호, 2026-05-11) and 사업주 직업능력개발훈련 지원규정 (제2026-69호). It updates daily at 21:00 KST with one commit per amendment, and its front matter carries 발령번호 and 시행일자. Useful as a machine-readable source for docs and for a test that fails when the 고시 number changes. Limits: 별표, 별지 and 부칙 are links only; the repository may be force-pushed, so pin by rule serial number, not by commit. `genonai/ADMRUL` includes 별표 text but has no licence file.

## 8. Sources

- legalize-kr, 국민내일배움카드 운영규정: https://github.com/legalize-kr/admrule-kr/blob/main/%EA%B3%A0%EC%9A%A9%EB%85%B8%EB%8F%99%EB%B6%80/_%EB%B3%B8%EB%B6%80/%EA%B3%A0%EC%8B%9C/%EA%B5%AD%EB%AF%BC%EB%82%B4%EC%9D%BC%EB%B0%B0%EC%9B%80%EC%B9%B4%EB%93%9C%20%EC%9A%B4%EC%98%81%EA%B7%9C%EC%A0%95/%EB%B3%B8%EB%AC%B8.md
- soulhn/2026data: https://github.com/soulhn/2026data
- soulhn/kr-public-apis: https://github.com/soulhn/kr-public-apis
- Let-s-intern/ogonggo-BE: https://github.com/Let-s-intern/ogonggo-BE
- hkjang/nextRole: https://github.com/hkjang/nextRole
- azazqa/hrd-work24: https://github.com/azazqa/hrd-work24
- Best-engineer/springboot-docker: https://github.com/Best-engineer/springboot-docker
- lsiwh37249/discord_bot: https://github.com/lsiwh37249/discord_bot
- ghost3804/timetable: https://github.com/ghost3804/timetable
- 2ichu/training-operations-control: https://github.com/2ichu/training-operations-control
- chanhong-park94/hrd-onboarding: https://github.com/chanhong-park94/hrd-onboarding
- 20260921-saltlux-llm-agent-service-2nd/3WHY_java-latecatcher: https://github.com/20260921-saltlux-llm-agent-service-2nd/3WHY_java-latecatcher
- leedonwoo2827-ship-it/Order-Cost-Manager-aside: https://github.com/leedonwoo2827-ship-it/Order-Cost-Manager-aside
- mju3356/Diary_Automatic_Input_Machine_V2: https://github.com/mju3356/Diary_Automatic_Input_Machine_V2
- kaevowen/HRDNET_SCRAPER: https://github.com/kaevowen/HRDNET_SCRAPER
- daeun900/hrde-app: https://github.com/daeun900/hrde-app
- sorawithanumas/r-hrd-training-bypass: https://github.com/sorawithanumas/r-hrd-training-bypass
