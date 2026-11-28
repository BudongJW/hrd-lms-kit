/**
 * Institution defaults and code tables
 *
 * The first file to edit after forking.
 * - DEFAULT_BRAND: white-label defaults (name, colors, terminology)
 * - DEFAULT_POLICY: attendance and allowance rules
 * - MODULES: feature toggles
 * - PERMS: permissions per role
 * Each tenant can override these in the admin screens. Values here seed new tenants.
 */

export const PRODUCT = {
  name: 'HRD LMS 키트',
  version: '0.1.0',
  repo: 'https://github.com/BudongJW/hrd-lms-kit',
};

/* ---------- White-label ---------- */

export interface Brand {
  orgName: string; // institution name (header, certificates, documents)
  shortName: string; // short name (mobile header, logo fallback)
  logoUrl: string; // logo URL (https or data:image)
  primary: string; // primary color (#RRGGBB)
  accent: string; // accent color (#RRGGBB)
  font: 'pretendard' | 'system';
  termTrainee: string; // word for trainee (훈련생, 수강생, 교육생, ...)
  termCourse: string; // word for course (훈련과정, 교육과정, ...)
  termInstructor: string; // word for instructor (강사, 교강사, 멘토, ...)
  loginNotice: string; // notice on the login screen
  footerText: string; // footer (address, business registration number, privacy officer)
  certIssuer: string; // certificate issuer (e.g. head of the institution)
  customCss: string; // custom CSS
  showPoweredBy: boolean; // show the "powered by" footer
}

export const DEFAULT_BRAND: Brand = {
  orgName: '샘플교육원',
  shortName: '샘플',
  logoUrl: '',
  primary: '#1f4fbf',
  accent: '#e8590c',
  font: 'pretendard',
  termTrainee: '훈련생',
  termCourse: '훈련과정',
  termInstructor: '강사',
  loginNotice: '',
  footerText: '',
  certIssuer: '샘플교육원장',
  customCss: '',
  showPoweredBy: true,
};

/* ---------- Policy ---------- */

export interface Policy {
  minRate: number; // minimum unit-period attendance rate for the allowance (%)
  lateToAbsent: number; // N late/early/out events count as one absence (0 = off)
  graceMinutes: number; // grace minutes before "late". Not defined in the notices, set by the institution
  halfDayRule: number; // below this share of daily hours (%) the day is an absence
  lunchStart: string; // lunch start (HH:MM)
  lunchMinutes: number; // lunch length (minutes)
  allowanceMinHours: number; // minimum total course hours for the allowance
  shortDayHours: number; // daily-hours threshold; below it the short-day rates apply
  dailyAllowance: number; // allowance per day (KRW), at or above the threshold
  monthlyCap: number; // allowance cap per unit period (KRW), at or above the threshold
  dailyAllowanceShort: number; // allowance per day (KRW), below the threshold
  monthlyCapShort: number; // allowance cap per unit period (KRW), below the threshold
  extraLabel: string; // name of the extra allowance (e.g. special training allowance)
  extraMinHours: number; // minimum total course hours for the extra allowance
  extraDaily: number; // extra allowance per day (KRW), 0 = none
  extraCap: number; // extra allowance cap per unit period (KRW)
  completionRate: number; // attendance rate required for completion (%)
  completionScore: number; // weighted score required for completion (0 = off)
  riskRate: number; // dropout-risk alert below this rate (%)
  riskAbsentStreak: number; // alert after this many consecutive absences
  dropTotalRate: number; // mandatory dismissal: total absences over N% of scheduled days
  dropPeriodRate: number; // mandatory dismissal: absences of N% or more within a unit period
  holidays: string[]; // holidays (YYYY-MM-DD)
  checkinIps: string; // allowed IP prefixes for self check-in (comma separated, empty = any)
}

/**
 * Attendance and allowance defaults (2026, general KDT track)
 * - National Learning Card Operating Rules (MOEL Notice 2026-39) Art. 34, 36, 38, 49, 49-2
 * - Training allowance: 5+ hours a day KRW 10,000 (cap 200,000), under 5 hours KRW 4,300 (cap 86,000)
 * - Special allowance: none for the general KDT track. Set track and regional rates for AI Campus etc. in the policy screen
 * Rates change with guideline revisions; check before use. Sources: docs/02-admin-requirements.md
 */
export const DEFAULT_POLICY: Policy = {
  minRate: 80,
  lateToAbsent: 3,
  graceMinutes: 0,
  halfDayRule: 50,
  lunchStart: '12:00',
  lunchMinutes: 60,
  allowanceMinHours: 140,
  shortDayHours: 5,
  dailyAllowance: 10000,
  monthlyCap: 200000,
  dailyAllowanceShort: 4300,
  monthlyCapShort: 86000,
  extraLabel: '특별훈련수당',
  extraMinHours: 350,
  extraDaily: 0,
  extraCap: 0,
  completionRate: 80,
  completionScore: 0,
  riskRate: 85,
  riskAbsentStreak: 3,
  dropTotalRate: 20,
  dropPeriodRate: 50,
  holidays: [],
  checkinIps: '',
};

/**
 * Allowance presets by program type (the "apply preset" button on the policy screen)
 * Sources: Learning Card Rules (2026) Art. 49, 49-2, MOEL AI Campus press release (2026-04-14)
 * AI Campus and corporate/university rates are cross-checked from secondary sources; verify against the guideline
 */
export const POLICY_PRESETS: { key: string; label: string; values: Partial<Policy> }[] = [
  {
    key: 'kdt',
    label: 'KDT 일반 유형 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 0, extraCap: 0, extraLabel: '특별훈련수당' },
  },
  {
    key: 'ai-metro',
    label: 'KDT AI 캠퍼스, 수도권 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 10000, extraCap: 200000, extraLabel: '특별훈련수당' },
  },
  {
    key: 'ai-nonmetro',
    label: 'KDT AI 캠퍼스, 비수도권 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 20000, extraCap: 400000, extraLabel: '특별훈련수당' },
  },
  {
    key: 'ai-depop',
    label: 'KDT AI 캠퍼스, 인구감소지역 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 30000, extraCap: 600000, extraLabel: '특별훈련수당' },
  },
  {
    key: 'partner-metro',
    label: 'KDT 기업, 대학, 혁신 유형 수도권 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 5000, extraCap: 100000, extraLabel: '특별훈련수당' },
  },
  {
    key: 'partner-nonmetro',
    label: 'KDT 기업, 대학, 혁신 유형 비수도권 (2026)',
    values: { dailyAllowance: 10000, monthlyCap: 200000, dailyAllowanceShort: 4300, monthlyCapShort: 86000, extraDaily: 10000, extraCap: 200000, extraLabel: '특별훈련수당' },
  },
  {
    key: 'card',
    label: '국민내일배움카드 일반계좌제 (2026)',
    values: { dailyAllowance: 5800, monthlyCap: 116000, dailyAllowanceShort: 2500, monthlyCapShort: 50000, extraDaily: 0, extraCap: 0, extraLabel: '특별훈련수당' },
  },
];

/* ---------- Feature modules ---------- */

export const MODULES = [
  { key: 'applicants', label: '모집 및 선발', desc: '모집 공고, 온라인 지원서 접수, 서류 및 면접 점수, 합격자 등록' },
  { key: 'leaves', label: '공가 신청', desc: '예비군, 면접, 병가 등 출석 인정 신청 및 승인' },
  { key: 'allowance', label: '훈련장려금', desc: '단위기간 출석률 산정 및 장려금 지급 대상 명단 작성' },
  { key: 'assessments', label: '평가', desc: '평가 항목 및 가중치 설정, 점수 입력' },
  { key: 'completion', label: '수료 판정', desc: '출석률 및 평가 기준 수료 판정, 수료증 출력' },
  { key: 'employment', label: '취업 관리', desc: '취업처, 고용보험 가입 여부, 취업률 집계' },
  { key: 'counseling', label: '상담일지', desc: '훈련생 상담 및 중도탈락 예방 기록' },
  { key: 'logs', label: '훈련일지', desc: '일자별 교과 진행 내용 기록 및 미작성 점검' },
  { key: 'notices', label: '공지사항', desc: '기관 및 과정별 공지' },
  { key: 'selfCheckin', label: '자가 입퇴실', desc: '훈련생 포털 입실 및 퇴실 버튼 (허용 IP 설정 가능)' },
] as const;

export type ModuleKey = (typeof MODULES)[number]['key'];
export type Modules = Record<ModuleKey, boolean>;

export const DEFAULT_MODULES: Modules = MODULES.reduce((acc, m) => {
  acc[m.key] = true;
  return acc;
}, {} as Modules);

/* ---------- Roles and permissions ---------- */

export type Role = 'super' | 'admin' | 'staff' | 'instructor' | 'trainee';

export const ROLE_LABEL: Record<Role, string> = {
  super: '플랫폼 관리자',
  admin: '기관 관리자',
  staff: '운영 담당자',
  instructor: '강사',
  trainee: '훈련생',
};

export type Perm =
  | 'course.write'
  | 'trainee.read'
  | 'trainee.write'
  | 'pii.read'
  | 'attendance.write'
  | 'allowance.read'
  | 'completion.write'
  | 'employment.write'
  | 'counsel.write'
  | 'log.write'
  | 'assessment.write'
  | 'applicant.write'
  | 'notice.write'
  | 'export'
  | 'user.admin'
  | 'settings.admin'
  | 'audit.read'
  | 'tenant.admin';

const STAFF_PERMS: Perm[] = [
  'course.write',
  'trainee.read',
  'trainee.write',
  'pii.read',
  'attendance.write',
  'allowance.read',
  'completion.write',
  'employment.write',
  'counsel.write',
  'log.write',
  'assessment.write',
  'applicant.write',
  'notice.write',
  'export',
];

export const PERMS: Record<Role, Perm[]> = {
  super: [...STAFF_PERMS, 'user.admin', 'settings.admin', 'audit.read', 'tenant.admin'],
  admin: [...STAFF_PERMS, 'user.admin', 'settings.admin', 'audit.read'],
  staff: STAFF_PERMS,
  instructor: ['trainee.read', 'attendance.write', 'log.write', 'assessment.write', 'counsel.write'],
  trainee: [],
};

/* ---------- Code tables ---------- */

export const PROGRAMS = ['KDT', 'AI캠퍼스', '국민내일배움카드', '재직자', '자체과정'];
export const COURSE_STATUS = ['모집', '운영', '종료'];
export const TRAINEE_STATUS = ['수강중', '중도탈락', '조기취업', '수료', '미수료'];
export const ATT_STATUS = ['출석', '지각', '조퇴', '외출', '결석', '공가'] as const;
export const LEAVE_KINDS = ['예비군', '병가', '취업 면접', '경조사', '공적 업무', '기타'];
export const COUNSEL_KINDS = ['초기 상담', '정기 상담', '출결 상담', '중도탈락 예방', '진로 및 취업', '기타'];
export const EMPLOY_KINDS = ['정규직', '계약직', '창업', '프리랜서', '진학', '기타'];
export const APPLICANT_STATUS = ['접수', '서류합격', '최종합격', '불합격', '포기', '등록'];
export const WEEKDAY_LABEL = ['일', '월', '화', '수', '목', '금', '토'];
