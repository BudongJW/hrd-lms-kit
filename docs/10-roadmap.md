# Roadmap

Gaps found by comparing the kit with open-source LMSs (Moodle, Canvas, Open edX, Chamilo), Korean training-LMS vendors, and the duties in 국민내일배움카드 운영규정 (고용노동부 고시 제2026-39호). Vendor features are their own published claims.

## Done in this release

| Item | Module | Basis |
|---|---|---|
| Video lecture attendance with server-side progress checks | `lectures` | 운영규정 제19조③ and 사업주훈련 지원규정 제11조 (1일 8시간), university e-class practice (90%, late window) |
| Administrative deadline board | `deadlines` | 운영규정 제29조, 제32조①, 제33조②, 제34조④, 제35조, 제38조, 제40조 |
| Staff two-step login (TOTP), admin IP allow list, idle logout | core (`site`, settings) | 개인정보의 안전성 확보조치 기준 제6조 |

## Must (next)

### 1. Evidence attachments
- Upload on leave requests (portal and admin), manual attendance entries, employment records, dismissal cases and schedule-change requests; an evidence inbox with approve, reject and request-more actions
- Storage: R2 on Cloudflare, the data folder on self-hosted servers; files only through an authorized route that writes the audit log
- PDF, JPG, PNG and HEIC only; per-file retention class; purging a record purges its files
- Medical certificates are health data: separate consent, 2-year access logs
- Basis: 운영규정 별표3 (공가 증빙), 제34조④, 제40조③, 제42조④, 제58조 (5-year retention)

### 2. Dropout and dismissal case workflow
- Opens a case from the existing rules (absence 50% or more within a unit period of 14+ days, total over 20%) or manually for conduct
- Steps, in order: warning letter (discretionary cases), improvement deadline, decision, notice, 3-day appeal window, status change, HRD-Net entry checklist with reason code
- Never changes status automatically; a successful appeal reverts it; leaving within the roster window is 수강철회, not dismissal
- Basis: 운영규정 제35조②~④, 제38조②

### 3. Written notices and acknowledgements
- Versioned notice pack per course: dismissal rules, Form 20 consent items, survey and last-month allowance notice, safety and insurance information, institution rules
- Trainees acknowledge in the portal (time, IP, version hash) or staff upload a signed paper copy; every version stays linked to who signed it
- Basis: 운영규정 제35조④, 제57조

### 4. Retention, purge and privacy requests
- One retention period per record class (attendance and evidence 5 years, access logs 1 to 2 years, permission logs 3 years); a nightly list of records due; approval by the privacy officer; destruction log
- Privacy request log (access, correction, deletion, suspension) with the 10-day due date and a per-person export
- Legal hold blocks purging; statistics keep anonymized counts
- Basis: 운영규정 제58조, 개인정보 보호법 제21조, 제35조~제37조, 시행령 제41조

## Should

| Feature | Why | Effort |
|---|---|---|
| Notifications by email, SMS and 알림톡 with a send log | Survey deadline, absence follow-up; offered by Korean vendors | M (email), L (SMS, 알림톡) |
| Internal course surveys and HRD-Net survey completion tracking | Survey within 30 days (제33조②); satisfaction counts in AI Campus reviews | M |
| Instructor registry: 보수교육 hours and change reports | 2 hours of basic training a year; changes reported the day before | S |
| Rate formulas for mid-course entrants and hour-based courses, meal deduction | 제35조①, 제36조②, 제38조① | S |
| Six-month post-course job-support log | 제40조① | S |
| Remedial study linked to assessments | 제37조① | S |
| Projects, teams, roles and mentoring records | Projects 30% or more of AI Campus hours; listed on KDT certificates | M |
| Training-fee claim calculator | 제47조, 제53조 | S |

## Could

- Co-payment (자부담) and exemption tracking
- Merged or split classes (합반, 제32조④)
- Shift-worker class-time changes (제42조)
- Report builder and scheduled exports
- REST API, webhooks, campus SSO (SAML or OIDC), calendar feed

## Deliberately out of scope

- Official attendance capture (fingerprint terminals, 고용24 QR or beacon): approved systems only (제34조①); fingerprints are biometric data (제34조⑦)
- Writing to HRD-Net or 고용24: no public write API exists; scraping with institution credentials is fragile and risky
- Remote-training certification (identity checks, OTP for trainees, per-lesson rules, copied-answer detection, EMON): use STEP or a certified LMS
- Face recognition and seat-leave detection: biometric data with high liability
- Paying allowances or charging co-payment cards: the ministry pays trainees directly (제53조)
- Content authoring, SCORM, xAPI, quiz engines, forums, badges: pair with Moodle or Canvas
- Resident registration numbers and mobile identity verification: no legal basis

## Sources

- 국민내일배움카드 운영규정 (고시 제2026-39호): https://www.law.go.kr/LSW/flDownload.do?flSeq=164650521
- 사업주 직업능력개발훈련 지원규정 (고시 제2026-69호): https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=2100000286850
- Moodle data privacy: https://docs.moodle.org/en/Data_privacy
- Open edX user retirement: https://docs.openedx.org/en/latest/site_ops/concepts/user_retirement.html
- Korean vendors: https://www.malgnsoft.com/cloud/hrd.jsp, https://nowcompany.kr/sub/solution_01.html, https://www.webheads.co.kr/lms/training, https://help.elice.io/help/en/docs/elicelxp/admin/set-lxp/attendance
