# LMS vendor analysis

- As of: 2026-11-28
- Scope: 18 Korean vendors (vocational training, corporate learning, universities) and 16 global or open-source products
- Method: official vendor sites, public price pages, statutes and ministry notices, press coverage
- Prices: as shown on official pages on the date above unless noted
- Confidence
  - High: key facts confirmed in primary sources
  - Medium: mix of official sources and press, some items unconfirmed
  - Low: mostly marketing material, many items unconfirmed
- Bracketed IDs refer to the source list at the end

## 1. Summary

- The Korean remote-training LMS market is made up of small solution vendors that rent or build systems. No public market-share data exists
- Only one vendor (Malgnsoft) publishes prices: KRW 5M per month for a remote-training rental (KRW 3.5M on a two-year contract), versus KRW 0.5M to 1M per month for a general LMS [K7]
- Remote-training LMSs cost more because certification rules require a dedicated server (no sharing with other institutions), daily backups, three-year retention and monitoring integration [R1]
- Attendance and allowances for classroom programs such as KDT are processed in HRD-Net (Work24). No vendor surveyed advertised training-allowance calculation
- Open-source LMSs (Moodle, Open edX, Canvas, Chamilo, ILIAS) lack Korean administrative features (HRD-Net integration, identity verification, OTP, monitoring integration)
- Global SaaS splits into creator tools (public prices, white-label on higher tiers) and enterprise products (quote only)

## 2. Baseline: certification rules for remote-training LMSs

| Item | Requirement | Source |
|---|---|---|
| Basis | Employer Vocational Training Support Rules, Annex 1, certification requirements for remote training | [R1] |
| Identity | Mobile phone identity verification (on enrollment and when needed) and one-time passwords, both required. Block concurrent logins with the same ID | [R1] |
| Monitoring | Data collectable by the automated remote-training monitoring system. Trainee IP and per-lesson study time viewable at any time. Copied-answer detection | [R1] |
| Progress | A lesson counts only after 50% or more of its approved study time | [R1] |
| Assessment | Question bank of at least three times the items used, randomized per trainee, time limits | [R1] |
| Servers | Lease or cloud contract attached, no sharing with other institutions (cloud allowed with multi-tenant security and fully separated data) | [R1] |
| Retention and backup | Keep training data at least three years, daily backups kept at least five days, restore within three hours | [R1] |
| Data flow | LMS confirms completion, monitoring system (emon) passes it to HRD-Net, institution files the completion report in HRD-Net | [R2] |
| LMS options | STEP online classroom, private LMS, or the institution's own LMS. Government support for private LMSs was announced to end in December 2022 | [R2] |
| System name | HRD-Net merged into Work24 (pilot from July 2024) | [R3] |

## 3. Korean vendors

### 3.1 Vocational and remote-training specialists

| Vendor | Product | Delivery | Administrative support (as stated by source) | Public price | Confidence |
|---|---|---|---|---|---|
| Malgnsoft | Malgn e-learning, refund-program LMS | SaaS, dedicated, on-premise. Source code available for custom builds [K9] | Meets ministry and agency criteria, identity verification and OTP, monitoring, employer refund and learning-card programs (vendor claim) [K8]. Identity verification is an add-on (KRW 500k or 300k per year) [K7] | General KRW 0.5M to 1M per month. Remote-training rental KRW 5M per month (3.5M on two-year contract). Build: KRW 30M upfront plus 3.5M per month for 36 months. One-time KRW 120M [K7] | High (prices), medium (features) |
| Now Company | Refund-program LMS | Sale, or 12-month installment then ownership | HRD-Net linked operation, monitoring certification checklist, mobile verification add-on [K25] | Not public | Medium |
| Mediopia Tech | Remote-training LMS | Not stated | Learning monitoring, identity verification, mobile OTP (vendor claim) [K26] | Not public | Low |
| Webheads | HRD-Net refund-course LMS | Not stated | HRD-Net API integration, log retention, automatic resend on failure (vendor claim) [K27] | Not public | Low |
| SW Solution | Remote refund-program LMS | Build | Monitoring (emon) integration, certification consulting for new institutions [K28] | Not public | Low |
| KOREATECH (government-funded) | STEP LMS and online classroom | Public platform | One of the LMS options in agency guidance [R2] | Reported as free when launched in 2019 [R6] | Medium |

- STEP usage: about 1,260 institutions and over 1.12 million users in total [R5]. New institutions can join only in the annual intake window (2026-10-02 to 2026-10-23) [R4]

### 3.2 Corporate learning and education platforms

| Vendor | Product | Customers | Delivery | White-label | Public price | Confidence |
|---|---|---|---|---|---|---|
| Elice Group | Elice LXP | Schools, universities, companies, public sector. About 9,500 organizations and 2.75 million users (July 2025) [K11] | Cloud SaaS | Unconfirmed | Not public [K12] | Medium |
| Hunet | In-house LMS, custom learning solutions, LABS (AI LXP) | Large companies, public sector, SMEs [K13] | Unconfirmed | Unconfirmed | Not public | Medium |
| Multicampus | B2B learning platform (corporate portal builds) | Large companies, public institutions [K16] | Unconfirmed | Unconfirmed | Not public | Low |
| Day1 Company | Fastcampus B2B and B2G | About 1,800 companies (2024) [K17] | Mainly training services. No standalone LMS product confirmed | Unconfirmed | Not public | Medium |
| Team Sparta | In-house LMS for its KDT bootcamp | Own KDT trainees [K18] | Internal | Not applicable | Not applicable | Medium |
| Classum | Classum (learning communication), Classum Connect | Companies, universities [K22] | Unconfirmed | Unconfirmed | No public plans [K21] | Medium |
| Inflab | Inflearn LMS for business | Companies with in-house training [K23] | Cloud, no setup fee | Logo on certificates planned | Free for now, pricing to be announced [K23] | High |
| Malgnsoft | Wecandeo (video platform, not an LMS) | Video hosting customers | SaaS | Player logo removal on paid tiers [K10] | Paid tier prices not shown correctly [K10] | Medium |
| Futureschole | Liveklass (knowledge commerce) | Creators [K34b] | SaaS | Unconfirmed | Amounts unconfirmed [K34] | Low |

- Team Sparta has run KDT since 2021 and tracks progress, assignments, feedback and check-in times in its LMS (company statement). No HRD-Net integration mentioned [K18]
- Inflearn LMS lists organization management, required courses, exams and HR integration as upcoming [K23]
- Hunet has been selected five years in a row to run the digital remote-training archive (press) [K15]

### 3.3 University LMS

| Vendor | Product and base | Known deployments | Confidence |
|---|---|---|---|
| Ubion | Coursemos, based on Moodle, certified Moodle partner [K1][K3] | About 90 universities via Naver Cloud (Dec 2021 press) [K2], Yonsei LearnUs [K2], Sejong MOU (Feb 2025) [K4], GIST and Sunchon manuals [K5] | Medium |
| Xinics | LearningX, based on Canvas (2018) [K29] | Chung-Ang, Busan University of Foreign Studies (2018 press) [K29], 500+ per vendor [K30] | Medium |
| Linus | Official Instructure Canvas partner in Korea (June 2025) [K31][K32] | Not disclosed | Medium |
| (In-house) | KAIST KLMS, based on Moodle [K33] | KAIST | High |

## 4. Global and open source

### 4.1 Open source

| Product | Steward | License | Strengths | Limits | Confidence |
|---|---|---|---|---|---|
| Moodle LMS | Moodle Pty Ltd | GPLv3, free to self-host [G1][G2] | Korean certified partner, used by Korean universities | Korean administration must be built | High |
| Moodle Workplace | Moodle Pty Ltd | Annual license through certified partners [G2][G4] | Multi-tenancy for departments or franchises [G4] | Price not public | Medium |
| Open edX | Axim Collaborative | AGPLv3, Tutor (Docker) recommended [G5] | Large-scale MOOC track record | Trademark license needed for the name [G6]. Source disclosure when offered over a network [G25] | Medium |
| Canvas LMS | Instructure | AGPLv3 repository plus hosted product [G8] | Entered Korea June 2025 [K31] | Free-for-Teacher being retired [G9], AGPL obligations | Medium |
| Chamilo | Chamilo Association | GPLv3+ [G10] | Free | No Korean partner or deployment found | High |
| ILIAS | ILIAS | GPL 3.0 [G11] | Free, universities and public sector | No Korean partner or deployment found | High |

### 4.2 Commercial SaaS

| Product | Customers | White-label | Public price (USD per month) | Confidence |
|---|---|---|---|---|
| MoodleCloud | Small organizations | Custom domain as add-on on Medium, included on Standard [G3] | USD 160 (50 users) to 2,010 (750 users) per year [G3] | High |
| TalentLMS | SMEs | Branding hidden and custom domain with SSL from Core [G13] | Free (5 users), Core 119, Grow 229, Pro 449 plus 6 per extra user [G13] | High |
| LearnWorlds | Training businesses, companies | Custom domain on all plans, logo removal from Learning Center [G14] | Starter 49, Pro Trainer 99, Learning Center 299, with mobile apps 598 [G14] | High |
| Thinkific | Training businesses | Branding removal from Grow, branded app add-on 199 [G15] | Start 109, Grow 219, Expand 499 [G15] | High |
| Teachable | Creators | Branding removal as Growth feature [G16] | Starter 39 (7.5% transaction fee), Builder 89, Growth 189 [G16] | Medium |
| Docebo | Enterprises | White-label in base plan, up to 10 domains on Enterprise [G12] | Not public (active-user pricing) | High |
| Absorb LMS | Enterprises | Unconfirmed | Not public (quote by learner band) [G18] | Medium |
| 360Learning | Enterprises | Unconfirmed | Official page unavailable, third party lists 8 per user [G19] | Low |
| D2L Brightspace | Universities, companies | Unconfirmed | Not public [G20] | Low |
| Blackboard | Universities | Unconfirmed | Unconfirmed. Emerged from restructuring in Feb 2026 and renamed from Anthology [G21] | High (corporate status) |
| Cornerstone | Large enterprises | Unconfirmed | Not public [G23] | Medium |

- No global vendor states support for Korean vocational-training administration

## 5. Market structure

### 5.1 How remote-training institutions get an LMS

- Choose between public STEP, a private LMS, or an own LMS reviewed by the agency [R2]
- After the government support for private LMSs ended, institutions pay the fees themselves [R2]

### 5.2 Cost

- Remote-training LMS: five times or more the price of a general LMS from the same vendor [K7]
- Add-ons: identity verification KRW 300k to 500k per year [K7]
- Global creator SaaS: USD 39 to 598 per month, public pricing [G13] to [G16]

### 5.3 Lock-in

- Contracts: 2-year, 36-month and 12-month installment terms [K7][K25]
- Operations: some changes (such as course periods) must be requested from the vendor when using a private LMS [R2]
- Data: original data sent to monitoring must be kept in the institution's own DBMS [R1]
- Global SaaS: example of paid plan cancellation blocked while a custom domain is attached [G17]

### 5.4 Gaps in open source

- Missing: monitoring integration, mobile identity verification and OTP, 50% per-lesson progress rule, randomized question banks, copied-answer detection, HRD-Net (Work24) integration
- All of these are certification requirements [R1]
- AGPL (Canvas, Open edX) requires publishing modified source when offered as a service [G25]

### 5.5 What an LMS does for classroom programs (KDT)

- Attendance is taken in HRD-Net e-attendance (QR, beacon) [R2][R7]
- The institution's LMS handles pre-checks, deadlines, evidence, reconciliation with HRD-Net and outcome reports
- No commercial product in scope targets this administrative layer directly

## 6. Implications and design choices for this kit

| Finding | Design response |
|---|---|
| Gap in classroom-program administration | Core features: attendance judgement, unit-period rates, allowance and special allowance, dismissal alerts, completion, regulation-based employment rate |
| High rental fees and long contracts | MIT-licensed source, runs within the Cloudflare free plan |
| Vendor lock-in | Institutions deploy and own their data, CSV export everywhere |
| Different branding and terminology per institution | White-label (domain, logo, colors, terms) and multi-tenancy |
| Frequent guideline changes | Rates and thresholds live in the policy screen, with presets by program type |
| Heavy remote-training certification | Out of scope for v0.1, listed as future work |

## 7. Limitations

- No official statistics on remote-training LMS market share or vendor lists
- Some price pages were unreachable or showed no amounts: 360Learning, D2L, Classum, Liveklass, Wecandeo
- The certification annex applies to employer-funded training. See the requirements document for learning-card and KDT remote components

## 8. Sources

### Regulations

- [R1] Employer Vocational Training Support Rules, Annex 1: https://www.law.go.kr/LSW/flDownload.do?flSeq=170516803
- [R2] Korea Skills Quality Authority, 2022 smart blended training guide (2022-01-03), copy hosted by Malgnsoft: https://malgnsoft.zendesk.com/hc/ko/article_attachments/4413884852889
- [R3] Korea.kr, Work24 integration (2024-07-23): https://www.korea.kr/news/reporterView.do?newsId=148931296
- [R4] Ministry of Employment and Labor, STEP LMS intake (2026-10-02): https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=20039
- [R5] Dong-A Ilbo, STEP (2026-04-30): https://v.daum.net/v/20260430043303197
- [R6] Metro Seoul, free STEP LMS (2019): https://www.metroseoul.co.kr/article/2019080600016
- [R7] Work24 training attendance app: https://apps.apple.com/kr/app/id588283412

### Korean vendors

- [K1] Naver Cloud Marketplace, Coursemos LMS: https://ncloud.com/marketplace/COURSEMOSLMS
- [K2] Segye Ilbo (2021-12-13): https://www.segye.com/newsView/20211210510929
- [K3] Moodle, Ubion certified partner: https://moodle.com/news/moodle-welcomes-ubion-new-certified-moodle-partner-south-korea/
- [K4] Seoul Shinmun, Ubion and Sejong MOU (2025-02-18): https://m.seoul.co.kr/news/2025/02/18/20250218500032
- [K5] GIST LMS Coursemos manual: https://lms.gist.ac.kr/local/ubion/manual/contents/manual_f_e/mobileAppKo.pdf
- [K7] Malgnsoft pricing: https://www.malgnsoft.com/cloud/price.jsp
- [K8] Malgnsoft remote-training LMS: https://www.malgnsoft.com/cloud/process.jsp
- [K9] Malgnsoft HRD: https://www.malgnsoft.com/cloud/hrd.jsp
- [K10] Wecandeo plans: https://www.wecandeo.com/plan/plan.jsp
- [K11] Elice newsroom (2025-08-07): https://elice.io/en/resources/newsroom/ai-elice-lxp-growth
- [K12] Yozm IT, Elice LXP: https://yozm.wishket.com/magazine/product-valley/products/elice-lxp/
- [K13] Yozm IT, Hunet: https://yozm.wishket.com/magazine/product-valley/products/hunet/
- [K15] Venture Square, Hunet HRD archive: https://www.venturesquare.net/1038486/
- [K16] Yozm IT, Multicampus: https://yozm.wishket.com/magazine/product-valley/products/multicampus
- [K17] Digital Daily, Day1 Company (2025-09-24): https://www.ddaily.co.kr/page/view/2025092408413841133
- [K18] Dong-A Ilbo, Team Sparta (2026-05-29): https://v.daum.net/v/20260529112705289
- [K21] xpay, Classum pricing: https://www.xpay.sh/saas-pricing/classum/
- [K22] Hankyung, Classum (2024-05): https://magazine.hankyung.com/job-joy/article/202405175491d
- [K23] Inflearn LMS: https://www.inflearn.com/pages/lms
- [K25] Now Company: https://nowcompany.kr/sub/solution_01.html
- [K26] Mediopia Tech: https://www.mediopia.co.kr/business_hrd.jsp
- [K27] Webheads: https://www.webheads.co.kr/keywords/hrd-net-lms
- [K28] SW Solution: https://iswsol.com/4_1.php?m=4
- [K29] Newswire, Xinics LearningX (2018-11-06): https://www.newswire.co.kr/newsRead.php?no=878421
- [K30] Xinics: https://home.xinics.com/
- [K31] Asia Education Review, Instructure in Korea (2025-06-12): https://www.asiaeducationreview.com/others/news/instructure-s-canvas-lms-debuts-in-south-korea-to-boost-higher-ed-competitiveness-nwid-4198.html
- [K32] The Teams, Linus and Instructure: https://www.theteams.kr/news/detail/3483
- [K33] KAIST CELT, KLMS: https://celt.kaist.ac.kr/encelt/html/sub04/0401.html
- [K34] Liveklass pricing: https://www.liveklass.com/pricing
- [K34b] Venture Square, Liveklass: https://www.venturesquare.net/966672/

### Global and open source

- [G1] Moodle on GitHub: https://github.com/moodle/moodle
- [G2] Moodle pricing: https://moodle.com/pricing/
- [G3] MoodleCloud pricing: https://www.moodlecloud.com/pricing/
- [G4] Moodle Docs, Workplace: https://docs.moodle.org/en/Workplace
- [G5] openedx-platform on GitHub: https://github.com/openedx/edx-platform
- [G6] Open edX trademark guidelines: https://openedx.org/trademark-guidelines
- [G8] Canvas LMS on GitHub: https://github.com/instructure/canvas-lms
- [G9] UW-Madison KB, Free-for-Teacher: https://kb.wisc.edu/biochem/news.php?id=14229
- [G10] Chamilo on GitHub: https://github.com/chamilo/chamilo-lms
- [G11] ILIAS on GitHub: https://github.com/ILIAS-eLearning/ILIAS
- [G12] Docebo pricing: https://www.docebo.com/pricing/
- [G13] TalentLMS prices: https://www.talentlms.com/prices
- [G14] LearnWorlds pricing: https://www.learnworlds.com/pricing/
- [G15] Thinkific pricing: https://www.thinkific.com/pricing/
- [G16] Teachable pricing: https://www.teachable.com/pricing
- [G17] Teachable custom domains: https://support.teachable.com/en/articles/11682510
- [G18] Absorb pricing: https://www.absorbai.com/get-pricing
- [G19] G2, 360Learning pricing: https://g2.com/products/360learning/pricing
- [G20] D2L pricing: https://www.d2l.com/contact-sales/pricing/
- [G21] Blackboard (2026-03-02): https://blackboard.com/news/blackboard-formerly-anthology-emerges-debt-free-and-focused
- [G23] Cornerstone pricing: https://www.cornerstoneondemand.com/pricing/
- [G25] GNU AGPL v3: https://www.gnu.org/licenses/agpl-3.0.html
