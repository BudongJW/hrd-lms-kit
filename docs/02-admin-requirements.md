# Administrative requirements for a training LMS (KDT and AI Campus)

- As of: 2026-11-28
- Scope: K-Digital Training (KDT), KDT AI Campus, remote-training LMS requirements, personal-data rules
- Verification labels
  - Confirmed: checked against the original notice, statute or ministry announcement
  - Secondary: press or training-institution posts
  - Unconfirmed: not found in public sources
- Implementation status: Done, Partial, Not done (this kit, v0.1.0)
- Korean names of regulations are kept in parentheses for searchability

## 1. Governing rules

| Short name | Regulation | Number and effective date | Notes |
|---|---|---|---|
| Learning Card Rules | National Learning Card Operating Rules (국민내일배움카드 운영규정) | MOEL Notice 2026-39, 2026-05-11 | Attendance, unit periods, allowances, completion. Annex 3 (excused attendance) revised 2026-01-01 |
| KDT Rules | Rules on Vocational Training for Field-Ready Talent (현장 실무인재 양성을 위한 직업능력개발훈련 운영규정) | MOEL Notice 2026-32, 2026-05-11 | Direct basis for KDT. Falls back to the Learning Card Rules (Art. 29) |
| Employer Rules | Employer Vocational Training Support Rules (사업주 직업능력개발훈련 지원규정) | MOEL Notice 2026-69, 2026-10-07 | Annex 1, remote-training certification |
| Safeguards Standard | Standards for Personal Information Safeguards (개인정보의 안전성 확보조치 기준) | PIPC Notice 2026-9, 2026-07-01 | Some articles effective 2026-10-31 |
| PIPA | Personal Information Protection Act | Version effective 2026-09-11 | Art. 24-2 (resident registration numbers) |
| Lifelong Skills Decree | Enforcement Decree of the National Lifelong Vocational Skills Development Act | Version effective 2026-08-04 | Art. 52-2 (unique identifiers) |

- KDT's formal name is "Advanced-industry and digital core talent training (K-Digital Training)", a type of national key and strategic industry training (Confirmed)
- System name: the notices say HRD-Net, the attendance app says Work24 training attendance (formerly HRD-Net) (Confirmed)
- Not obtained: KDT operational guidelines, HRD-Net (Work24) manual for institutions, 2026 KDT general-track review plan

## 2. Program structure

### 2.1 KDT course requirements (KDT Rules Art. 14, 15, 2026)

- Up to 12 scheduled hours per day (8 for general learning-card courses)
- Duration from 3 months to 1 year, at least 350 scheduled hours
- Agreement with partner companies required. Partner roles: course design and operation, projects, monitoring, job support, mentoring
- Project-based learning at least 30% of total hours
- Course approval valid for three years, capacity reviewed every year
- Training fee based on 130% of the standard rate for the occupation

### 2.2 KDT AI Campus (new in 2026)

- Run by the Ministry of Employment and Labor and the Korea Skills Quality Authority (KOREATECH)
- Selected: 44 institutions in round one (21 companies, 7 universities, 16 training providers, 2026-04-14) and 23 more (2026-11-06) (Confirmed)
- Tracks: AI engineer, AI application developer, AI convergence specialist, AI hardware engineer
- Eligibility: holders of the national learning card
- Cost: full tuition support, no co-payment (co-payment exemption is Secondary)
- Monthly training allowance up to KRW 400k (capital area), 600k (non-capital), 800k (depopulation areas) depending on attendance (Confirmed, press release)
- Companies provide AI solutions and real data, field experts mentor projects, some offer hiring tracks
- Conditions: no marketing before approval, annual and concurrent capacity and remote-live ratio set at selection

### 2.3 Other programs named "AI Campus"

| Program | Run by | Administrative traits | Verification |
|---|---|---|---|
| Seoul Youth Job Academy (SeSAC) AI campuses, Big Tech campuses | Seoul Metropolitan Government | Selection by documents, basic skills test and interview. 4 to 5 month cohorts, free, job fairs | Confirmed (city media) |
| Gyeonggi AI Campus+ (Goyang, Seongnam) | Gyeonggi Province and partners | AI training and networking hub. Attendance and completion rules unconfirmed | Secondary |

- Working assumption: the main users run both the general KDT track and the AI Campus track. Differences: special allowance rates, co-payment exemption, separate performance review, projects on certificates

## 3. Detailed requirements

### 3.1 Attendance (Learning Card Rules Art. 34, Confirmed)

- An approved attendance system (such as fingerprint) is mandatory. Live remote training may use QR codes or signal-based check-in
- Check at start and end of every scheduled day (check-in and check-out)
- Attending less than 50% of the day's scheduled hours because of lateness, early leave or outings counts as an absence
- Three late arrivals, early leaves or outings in total count as one absence
- Excused attendance (Annex 3), for courses of 10 or more scheduled days
  - Reserve forces, civil defense, conscription exams, job tests and interviews, voting, related certification exams: days needed
  - Marriage (own 5 days, child 1 day), death (spouse and parents 5 days, grandparents and others 3 days), spouse giving birth 5 days
  - Illness and hospitalization: up to 10% of scheduled days
  - Leave: 1 day per month for courses of 5+ days a week, 6+ hours a day, 6+ months
  - Saturdays and holidays not counted, counted from the day the reason arose
- Manual attendance requests: lost card, device failure and similar must be requested in HRD-Net by the next day, and a ledger kept (Form 13: date, request date, name, reason, check-in, check-out, trainee and manager signatures)
- Fingerprint attendance requires written consent
- Institutions must prevent proxy attendance and report it immediately
- Unconfirmed: minute-level thresholds for lateness (none in the notices), HRD-Net's internal logic, an attendance API for institutions

### 3.2 Unit periods and attendance rate (Learning Card Rules Art. 2, 36, Confirmed)

- Unit period: each month from the course start date. Remote training uses the whole course as one unit
- Rate = attended (including excused) days in the unit / scheduled days in the unit x 100, rounded at the second decimal
- Courses under 10 days or 40 hours: calculated in hours
- Mid-course entrants: A / (B - C) x 100 (A attended days, B scheduled days, C days counted absent before entry)

### 3.3 Training allowance (Learning Card Rules Art. 49, 50, 54, 2026)

- Conditions: course of 140+ hours, unit-period rate of 80%+, employment and business-owner conditions met
- 2026 KDT rates (Confirmed)

| Scheduled hours per day | Group | Per day | Monthly cap |
|---|---|---|---|
| 5 or more | KDT, short KDT, national key industry, industry transition, etc. | KRW 10,000 | KRW 200,000 |
| Under 5 | Same | KRW 4,300 | KRW 86,000 |
| 5 or more / under 5 | Self-employed insured persons | KRW 18,000 / 9,000 | KRW 360,000 / 180,000 |
| 5 or more / under 5 | General learning card, process-based qualification (reference) | KRW 5,800 / 2,500 | KRW 116,000 / 50,000 |

- Change from 2025: KDT monthly maximum raised from KRW 116,000 to 200,000 (Secondary)
- Not paid for days overlapping with: job-seeker benefits, industrial-accident leave benefits, government job-search allowances, public job programs, dormitory stays, and the last unit period if the satisfaction survey is not submitted
- With a meal plan, KRW 3,300 per day is deducted
- Amounts under KRW 10 are truncated
- Paid by the ministry directly to trainees

### 3.4 Special training allowance (Learning Card Rules Art. 49-2, 2026)

- Conditions: course of 350+ hours (not remote), allowance conditions met, unit-period rate of 80%+
- General formula: attended days with 5+ scheduled hours x regional rate (Confirmed)

| Region | Per day | Monthly cap |
|---|---|---|
| Capital area | KRW 5,000 | KRW 100,000 |
| Non-capital | KRW 10,000 | KRW 200,000 |
| Depopulation areas | KRW 15,000 | KRW 300,000 |

- AI Campus rates: capital KRW 10,000 (cap 200,000), non-capital 20,000 (400,000), depopulation 30,000 (600,000) (Secondary. Matches the press-release monthly maximum when added to the KRW 200,000 allowance)
- 2026 monthly caps by track: AI Campus 200k/400k/600k, corporate, university and innovation tracks 100k/200k/300k, general KDT none (Secondary)
- Region follows the main training site. Live remote training counts as capital area

### 3.5 Completion and dismissal (Learning Card Rules Art. 35, 38, Confirmed)

- Completion: attendance of 80%+ of scheduled days
- Report completion, non-completion, early employment or withdrawal in HRD-Net within 10 days after the course ends
- KDT certificate (Form 16): name, birth date, course, period, new-industry field, core competencies acquired, projects (title, role, technologies)
- Mandatory dismissal
  - Absences of 50%+ of a unit period's scheduled days (units of 14+ days)
  - Total absences over 20% of all scheduled days
  - Fraudulent attendance and whoever helped
- Discretionary dismissal: only after written notice without improvement, trainee may appeal within 3 days
- Impact on institutions: training fees are reduced in proportion when a unit-period rate is under 80%

### 3.6 Employment and performance (Learning Card Rules Art. 39 to 41, Confirmed)

- Completion rate = completers / (participants - early employment - those unable to continue) x 100
- Counts as employed within 6 months after the course if any of
  - 60+ contracted working hours per month (15 per week)
  - Under 60 hours but insured
  - Day labor of 10+ days per month
  - New business registration
- Enter employment within 7 months after the course, with evidence (insured persons exempt)
- Employment rate = (B + C) / (C + A - D - E) x 100
  - A completers excluding early employment, B employed after completion, C early employment, D unavoidable exclusions, E not unemployed at course start
- Institutions must offer at least 6 months of job counseling to unemployed trainees after the course
- AI Campus performance review (additional selection round, Confirmed)
  - Year 1: course opening 80 points (opened 40, enrollment rate 40), qualitative 20
  - Year 2+: enrollment 5, completion 10, satisfaction 5, employment rate 30, retention 10, project review 20, program results 20, bonus up to 10
  - A course with an employment rate under 35% cannot run again and capacity is reduced
  - Plan indicators: recruitment, selection, curriculum, projects, instructors and mentors, facilities and AI practice data, job support and hiring links

### 3.7 Training fee claims (Learning Card Rules Art. 47, 53, Confirmed)

- Unit-period fee: A x B at 80%+ attendance, A x B x C below 80% (A hourly fee, B hours, C rate)
- Closing: units ending on the 1st to 15th close within 3 days from the 16th, units ending on the 16th or later close within 3 days from the 1st of the next month
- Claim within 3 days after closing in HRD-Net, paid within 10 days after the claim deadline

### 3.8 Course registration and changes (Learning Card Rules Art. 32, KDT Rules Art. 18, 20, Confirmed)

- Implementation notice: by the day before the course starts
- Roster deadline: courses of 30 to 180 days within 7 days of start, over 180 days or 6+ months within 14 days
- KDT fields in HRD-Net: schedule, round, meals and dormitory, partner companies, project content, selection criteria and process
- Schedule changes: enter at least 3 days before start and notify applicants individually
- Timetable changes within 12 hours per day: report by the day before the change

### 3.9 Record keeping (Learning Card Rules Art. 58, KDT Rules Art. 22, Confirmed)

- Keep for 5 years: approval documents, operation and fee documents, attendance records and evidence, employment reports
- Assessment: set skill goals, assess regularly, provide remedial study
- Satisfaction survey: entered by trainees in HRD-Net within 30 days after the course. Institutions must inform trainees in writing
- Unconfirmed: a rule requiring daily training logs or counseling logs (not found in the notices, guidelines not obtained)

### 3.10 Remote-training LMS requirements (reference, Employer Rules Annex 1, KDT Rules Annex 2)

- Trainee module: notices, enrollment status (first and last study date), results and feedback, single-session login, mobile identity verification and OTP
- Admin module: progress (study time per lesson), random questions, time limits, reminders, trainee IP lookup, copied-answer detection, monitoring integration
- Progress: a lesson counts after 50% of its study time, max 8 hours per day, 80% progress to complete
- Assessment: question bank of 3x, monthly assessment for learning-card remote courses, final score 60+
- Infrastructure: dedicated servers or multi-tenant cloud, daily backups kept 5 days, restore within 3 hours, secure server, encrypted database, web logs, 3-year retention
- Unconfirmed: official copied-answer threshold (institutions use 80% or 100% match), monitoring integration spec

### 3.11 Personal data (Confirmed)

- Access logs: keep 1+ year, 2+ years for systems with 50,000+ data subjects or unique identifiers or sensitive data (Safeguards Standard Art. 8)
- Access logs and personal-data downloads: review cycle and method set in the internal management plan
- Keep records of granting, changing and revoking access for at least 3 years (Art. 5)
- Individual accounts, lockout after failed logins, automatic session timeout (Art. 5, 6)
- One-way password hashing, encryption in transit (Art. 7)
- Minimize items when displaying or printing (Art. 12), the legal basis for masking
- Resident registration numbers: not processed without a statutory basis. The KDT consent form collects name and birth date for attendance
- Retention in the KDT consent form: required items 5 years after the course, optional contacts 7 months after the course

## 4. Requirements and implementation status

### 4.1 Courses, cohorts, changes

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F01 | Course and cohort master | Course, round, track, daily hours, period, total hours, site | KDT Rules 14, 18 | Partial (project-hour ratio check and partner companies not done) |
| F02 | Schedule change notices | Deadline 3 days before start, notice history | KDT Rules 18 | Not done |
| F03 | Change reports | Timetable, instructor, site changes and deadlines | KDT Rules 20 | Partial (schedule screen, audit log) |
| F04 | Merged or split classes | Temporary merges for projects and talks | KDT Rules 21 | Not done |
| F05 | Capacity and enrollment rate | Annual and concurrent capacity vs participants | AI Campus notice | Partial (capacity vs enrolled per course) |

### 4.2 Recruitment and enrollment

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F06 | Application and selection | Scores and results per stage, selection evidence | KDT Rules 18, AI Campus notice | Done (document and interview scores, no pre-test stage) |
| F07 | Eligibility and co-payment type | Learning card status, exemption type | Secondary | Partial (card status) |
| F08 | Roster deadlines | Deadline by course length | Learning Card Rules 32 | Not done |
| F09 | Enrollment notices and e-consent | Dismissal rules notice, privacy consent | Learning Card Rules 57 | Partial (privacy consent on application) |

### 4.3 Attendance

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F10 | Reconciliation with HRD-Net | Compare HRD-Net data with institution records | Learning Card Rules 34 | Done (CSV import) |
| F11 | Daily judgement | 50% rule, 3-to-1 conversion, configurable grace minutes | Learning Card Rules 34 | Done |
| F12 | Excused attendance | Reason codes, day limits, evidence, approval | Annex 3 | Partial (request and approval, no per-reason limits) |
| F13 | Manual entry ledger | Ledger items, print | KDT Rules Form 13 | Done |
| F14 | Live remote attendance | Video session logs plus check-in | Learning Card Rules 34 | Not done |
| F15 | Fraud detection | Same device or IP | Learning Card Rules 34 | Partial (allowed IPs for self check-in, IP in audit log) |

### 4.4 Unit periods, allowances, fees

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F16 | Unit periods | Monthly split from start date | Learning Card Rules 2 | Done |
| F17 | Attendance rate | Rounding, hour-based courses, mid-course entrants | Learning Card Rules 36 | Partial (hour-based and mid-course formulas not done) |
| F18 | Training allowance | 140 hours, 80%, 5-hour rates, caps, exclusions, truncation | Learning Card Rules 49, 50, 54 | Done (meal deduction not done) |
| F19 | Special allowance | 350 hours, regional and track rates, caps | Learning Card Rules 49-2 | Done (settings and presets) |
| F20 | Fee claim support | Pro-rated fees, closing deadlines | Learning Card Rules 47, 53 | Not done |

### 4.5 Completion, dismissal, outcomes

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F21 | Dismissal alerts | Over 20% total, 50% per unit, near-threshold warnings | Learning Card Rules 35 | Done |
| F22 | Completion and report deadline | 80% judgement, 10-day deadline | Learning Card Rules 38 | Done |
| F23 | Certificates | Competencies, projects, certificate number | KDT Rules Form 16 | Done (issuing in partner company name not done) |
| F24 | Job support records | 6 months of post-course support | Learning Card Rules 40 | Partial (career counseling type) |
| F25 | Employment results | Employer, insurance, 7-month deadline | Learning Card Rules 40 | Done (automatic employment-type check not done) |
| F26 | Outcome indicators | Completion, employment, retention, wages | Learning Card Rules 39, 41, AI Campus notice | Partial (expected completion, employment rate) |
| F27 | Satisfaction survey reminders | Warn about unpaid allowance | Learning Card Rules 33, 50 | Partial (portal notice) |

### 4.6 Learning, projects, AI Campus

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F28 | Assessment and remedial study | Goals, assessments, remedial history | KDT Rules 22 | Partial (items, weights, scores) |
| F29 | Project management | Hour ratio, company tasks, teams and roles, outputs | KDT Rules 15, AI Campus notice | Partial (projects on certificates) |
| F30 | Mentoring records | Mentor sessions, participants, topics | AI Campus release and notice | Not done |
| F31 | Practice infrastructure use | GPU, cloud, AI datasets | AI Campus notice | Not done |
| F32 | Performance report package | Evidence for the 7 plan indicators | AI Campus notice | Not done |

### 4.7 Remote-training LMS (out of scope)

| ID | Feature | Basis | Status |
|---|---|---|---|
| F33 | Trainee guidance page | Employer Rules Annex 1 | Not done |
| F34 | Mobile identity verification and OTP | Employer Rules Annex 1, KDT Rules Annex 2 | Not done |
| F35 | Single-session login | Employer Rules Annex 1 | Not done |
| F36 | Progress engine (50% per lesson, 8 hours per day) | Employer Rules Art. 11 | Not done |
| F37 | Assessment engine (question bank, random, time limit) | Employer Rules Annex 1 | Not done |
| F38 | Copied-answer detection | Employer Rules Annex 1 | Not done |
| F39 | Feedback and instructor module | Employer Rules Annex 1 | Not done |
| F40 | Monitoring integration | Employer Rules Art. 6 | Not done (spec unconfirmed) |
| F41 | Study reminders | Employer Rules Annex 1 | Not done |

### 4.8 Data, security, privacy

| ID | Feature | Description | Basis | Status |
|---|---|---|---|---|
| F42 | Retention policy | Evidence 5 years, access logs 1 or 2 years, permission logs 3 years | Learning Card Rules 58, Safeguards 5, 8 | Partial (audit log, no automatic purge) |
| F43 | Backup and restore | Daily backup, restore | Employer Rules Annex 1 | Partial (D1 Time Travel, export command) |
| F44 | Admin access logs | Identifier, time, origin, subject, action | Safeguards 2, 8 | Done (no download reason field) |
| F45 | Access control | Individual accounts, roles, lockout, session expiry | Safeguards 5, 6 | Partial (admin OTP and admin IP allowlist not done) |
| F46 | Encryption | Password hashing, encryption in transit | Safeguards 7 | Done (PBKDF2-SHA256, HTTPS) |
| F47 | No resident registration numbers | Name and birth date only | PIPA 24-2 | Done |
| F48 | Display minimization | Masked lists, role-based visibility | Safeguards 12 | Done |
| F49 | Purge after retention | Delete when retention ends | KDT Rules Form 15 | Not done |

### 4.9 Totals

| Group | Done | Partial | Not done | Total |
|---|---|---|---|---|
| Courses, recruitment, attendance, allowances, outcomes (F01 to F32) | 11 | 13 | 8 | 32 |
| Remote training (F33 to F41) | 0 | 0 | 9 | 9 |
| Data and security (F42 to F49) | 4 | 3 | 1 | 8 |
| Total | 15 | 16 | 18 | 49 |

## 5. Design principles of this kit

- HRD-Net (Work24) is the system of record. The institution's LMS handles pre-checks, deadlines, evidence, reconciliation and outcome reports
- No public write API for HRD-Net was found, so data moves by CSV export and import
- Lateness thresholds in minutes are not in the notices, so they are an institution setting (grace minutes)
- Rates and thresholds live in the policy screen, with presets by program type
- No field for resident registration numbers

## 6. Roadmap (by priority)

1. Excused-attendance limits per reason and evidence uploads (F12)
2. One screen for roster, completion-report and employment deadlines (F08, F22, F25)
3. Project and mentoring records, AI Campus performance package (F29, F30, F32)
4. Fee claim calculator (F20)
5. Mid-course entrant and hour-based rate formulas (F17)
6. Admin OTP, admin IP allowlist, retention purge (F45, F49)
7. Remote-training certification module (F33 to F41)

## 7. Sources

- National Learning Card Operating Rules (MOEL Notice 2026-39): https://www.law.go.kr/LSW/flDownload.do?flSeq=164650521
- Rules on Vocational Training for Field-Ready Talent (2026-32): https://www.law.go.kr/행정규칙/현장실무인재양성을위한직업능력개발훈련운영규정
  - Annex 2, KDT LMS requirements: https://www.law.go.kr/LSW/flDownload.do?flSeq=164185159
  - Form 7, KDT agreement: https://www.law.go.kr/LSW/flDownload.do?flSeq=164185221
  - Form 13, manual attendance ledger: https://www.law.go.kr/LSW/flDownload.do?flSeq=164185287
  - Form 15, consent form: https://www.law.go.kr/LSW/flDownload.do?flSeq=164185301
  - Form 16, certificate: https://www.law.go.kr/LSW/flDownload.do?flSeq=164185307
- Employer Vocational Training Support Rules (2026-69): https://www.law.go.kr/LSW/flDownload.do?flSeq=170515273
- MOEL press release, KDT AI Campus selection (2026-04-14): https://moel.go.kr/news/enews/report/enewsView.do?news_seq=19240
- MOEL notice, 2026 KDT AI Campus additional selection (2026-11-06): https://www.moel.go.kr/news/notice/noticeView.do?bbs_seq=20261100238
- Korea.kr, K-Digital Training guide (2026-11-16): https://www.korea.kr/multi/visualNewsView.do?newsId=148975767
- 2026 learning card co-payment and allowance changes (training institution copy, Secondary): https://statics.goorm.io/ktb/2026_NTLC_Updates.pdf
- Work24 training attendance app: https://apps.apple.com/kr/app/id588283412
- Public Data Portal, remote-training monitoring IP statistics: https://www.data.go.kr/data/15090199/openapi.do
- Standards for Personal Information Safeguards: https://www.law.go.kr/행정규칙/개인정보의안전성확보조치기준
- Personal Information Protection Act: https://www.law.go.kr/법령/개인정보보호법
- Enforcement Decree of the National Lifelong Vocational Skills Development Act: https://www.law.go.kr/법령/국민평생직업능력개발법시행령
- Seoul Media Hub, Big Tech campus recruitment (2026-04-13): https://mediahub.seoul.go.kr/archives/2017765
- Hankyung, Gyeonggi AI Campus+ (2025-10-23, Secondary): https://www.hankyung.com/article/202510238747h
