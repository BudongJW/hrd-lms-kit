/**
 * Demo data
 *
 * Runs on the first request and daily at 04:00 KST when DEMO_MODE=true.
 * Dates are relative to the run date so courses always look "in progress".
 * All names, institutions, companies and phone numbers are synthetic.
 */
import { DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY, type Brand, type Policy, type Modules } from '../config';
import { addDays, trainingDays, weekday } from '../lib/rules';
import { todayKST } from '../lib/util';
import { hasTable, INSTALLED_TABLES } from '../modules';
import { emptyBitmap, encodeBitmap, markRange, percent } from '../modules/lectures/progress';
import { seedEvidence } from '../modules/evidence/seed';
import { seedCases } from '../modules/cases/seed';
import { seedAcks } from '../modules/acks/seed';
import { seedPrivacy } from '../modules/privacy/seed';
import { seedDiscord } from '../modules/discord/seed';

export const DEMO_ACCOUNTS = [
  { login_id: 'demo-admin', label: '기관 관리자', org: '한빛디지털훈련원', desc: '전체 메뉴, 화이트라벨, 권한 설정' },
  { login_id: 'demo-staff', label: '운영 담당자', org: '한빛디지털훈련원', desc: '출결, 장려금, 수료, 취업 행정' },
  { login_id: 'demo-teacher', label: '강사', org: '한빛디지털훈련원', desc: '출결 입력, 훈련일지, 평가' },
  { login_id: 'demo-trainee', label: '훈련생', org: '한빛디지털훈련원', desc: '입퇴실, 출석률, 공가 신청' },
  { login_id: 'nuri-admin', label: '기관 관리자', org: '누리 AI 캠퍼스', desc: '다른 브랜드와 용어가 적용된 기관' },
  { login_id: 'demo-super', label: '플랫폼 관리자', org: '전체 기관', desc: '기관(테넌트) 생성 및 전환' },
];

/* ---------- Helpers ---------- */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function inserts(db: D1Database, table: string, cols: string[], rows: unknown[][], size = 200): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  if (!hasTable(table)) return out; // module not installed in this build
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const values = chunk.map((r) => `(${r.map(lit).join(',')})`).join(',');
    out.push(db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values}`));
  }
  return out;
}

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function monday(d: string): string {
  return addDays(d, -((weekday(d) + 6) % 7));
}

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = [
  '민준', '서연', '도윤', '지우', '하준', '서윤', '시우', '하은', '지호', '지민', '현우', '수빈', '준서', '예린', '건우',
  '채원', '우진', '다은', '선우', '유진', '연우', '소율', '민재', '지안', '은우', '윤서', '정우', '가은', '승현', '나연',
];
const COMPANIES = ['한결데이터', '새솔정보기술', '온누리시스템', '다온소프트', '라온클라우드', '미르테크', '가람솔루션', '나래정보통신', '윤슬랩', '하늬소프트'];

/** Demo holidays (weekday public holidays 2026-2027) */
const DEMO_HOLIDAYS = ['2026-09-24', '2026-09-25', '2026-10-05', '2026-10-09', '2026-12-25', '2027-01-01', '2027-02-05', '2027-02-08', '2027-03-01'];

/* ---------- Generate ---------- */

export async function seedDemo(db: D1Database): Promise<void> {
  const R = rng(20261128);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(R() * arr.length)];
  const today = todayKST();
  // Clear every installed table except meta, then insert rows only for installed modules
  const stmts: D1PreparedStatement[] = [...INSTALLED_TABLES].filter((t) => t !== 'meta').map((t) => db.prepare(`DELETE FROM ${t}`));

  /* Tenants */
  const hanbitBrand: Brand = {
    ...DEFAULT_BRAND,
    orgName: '한빛디지털훈련원',
    shortName: '한빛',
    primary: '#1f4fbf',
    accent: '#e8590c',
    loginNotice: '데모 환경입니다.',
    footerText: '서울특별시 가상구 예시로 123 | 사업자등록번호 000-00-00000 | 개인정보 보호책임자 김행정 | 데모용 가상 정보',
    certIssuer: '한빛디지털훈련원장',
  };
  const nuriBrand: Brand = {
    ...DEFAULT_BRAND,
    orgName: '누리 AI 캠퍼스',
    shortName: '누리',
    primary: '#0f766e',
    accent: '#7c3aed',
    termTrainee: '교육생',
    termCourse: '교육과정',
    termInstructor: '멘토',
    loginNotice: '데모 환경입니다.',
    footerText: '경기도 가상시 예시대로 45 | 데모용 가상 정보',
    certIssuer: '누리 AI 캠퍼스 운영위원장',
  };
  const hanbitPolicy: Policy = { ...DEFAULT_POLICY, holidays: DEMO_HOLIDAYS };
  // AI Campus, capital area: special allowance KRW 10,000 per day, cap 200,000 (400,000 with the allowance)
  const nuriPolicy: Policy = { ...DEFAULT_POLICY, holidays: DEMO_HOLIDAYS, completionScore: 60, extraDaily: 10000, extraCap: 200000 };
  // Assumes attendance via the Work24 app (no self check-in in the LMS)
  const nuriModules: Modules = { ...DEFAULT_MODULES, selfCheckin: false };
  stmts.push(
    ...inserts(db, 'tenants', ['id', 'slug', 'name', 'domains', 'brand', 'policy', 'modules'], [
      [1, 'hanbit', hanbitBrand.orgName, '', JSON.stringify(hanbitBrand), JSON.stringify(hanbitPolicy), JSON.stringify(DEFAULT_MODULES)],
      [2, 'nuri', nuriBrand.orgName, '', JSON.stringify(nuriBrand), JSON.stringify(nuriPolicy), JSON.stringify(nuriModules)],
    ]),
  );

  /* Courses */
  const aStart = monday(addDays(today, -84));
  const bStart = monday(addDays(today, -7 * 24));
  const cStart = monday(addDays(today, 7 * 5));
  const dStart = monday(addDays(today, -7 * 7));
  const courses = [
    { id: 1, tenant: 1, program: 'KDT', name: '클라우드 기반 백엔드 개발자 양성과정', cohort: '3기', start: aStart, end: addDays(aStart, 7 * 26 - 3), st: '09:00', et: '18:00', hours: 8, status: '운영', cap: 25, loc: '본관 501호' },
    { id: 2, tenant: 1, program: 'KDT', name: '데이터 분석 실무 과정', cohort: '2기', start: bStart, end: addDays(monday(today), -3), st: '09:00', et: '18:00', hours: 8, status: '종료', cap: 22, loc: '본관 502호' },
    { id: 3, tenant: 1, program: 'KDT', name: '생성형 AI 서비스 개발 과정', cohort: '1기', start: cStart, end: addDays(cStart, 7 * 20 - 3), st: '09:00', et: '18:00', hours: 8, status: '모집', cap: 24, loc: '본관 503호' },
    { id: 4, tenant: 2, program: 'AI캠퍼스', name: 'AI 어플리케이션 개발자 과정', cohort: '4기', start: dStart, end: addDays(dStart, 7 * 16 - 3), st: '10:00', et: '17:00', hours: 6, status: '운영', cap: 20, loc: '캠퍼스 2층 랩실' },
  ];
  stmts.push(
    ...inserts(
      db,
      'courses',
      ['id', 'tenant_id', 'program', 'name', 'cohort', 'hrd_course_id', 'hrd_round', 'ncs_code', 'start_date', 'end_date', 'start_time', 'end_time', 'daily_hours', 'weekdays', 'capacity', 'location', 'manager_id', 'status', 'recruit_start', 'recruit_end', 'description'],
      courses.map((c) => [
        c.id, c.tenant, c.program, c.name, c.cohort,
        c.program === 'KDT' ? `DEMO2026${String(c.id).padStart(6, '0')}` : null,
        c.program === 'KDT' ? c.cohort.replace('기', '') : null,
        c.program === 'KDT' ? '20010202' : null,
        c.start, c.end, c.st, c.et, c.hours, '1,2,3,4,5', c.cap, c.loc, c.tenant === 1 ? 3 : 6, c.status,
        c.id === 3 ? addDays(today, -14) : null,
        c.id === 3 ? addDays(cStart, -10) : null,
        c.id === 3
          ? '생성형 AI API를 활용한 웹 서비스 기획, 개발, 배포 실습 과정. 국민내일배움카드 소지자 대상. 훈련비 전액 국비 지원.'
          : null,
      ]),
    ),
  );

  /* Users */
  const users: unknown[][] = [
    [1, 1, 'demo-super', '최플랫폼', 'super'],
    [2, 1, 'demo-admin', '김행정', 'admin'],
    [3, 1, 'demo-staff', '박운영', 'staff'],
    [4, 1, 'demo-teacher', '이강사', 'instructor'],
    [5, 1, 'demo-trainee', '', 'trainee'],
    [6, 2, 'nuri-admin', '정캠퍼스', 'admin'],
    [7, 2, 'nuri-trainee', '', 'trainee'],
  ];

  /* Trainees and attendance */
  const traineeRows: unknown[][] = [];
  const attRows: unknown[][] = [];
  const dayRows: unknown[][] = [];
  const scoreRows: unknown[][] = [];
  const assessRows: unknown[][] = [];
  const counselRows: unknown[][] = [];
  const employRows: unknown[][] = [];
  const logRows: unknown[][] = [];
  const leaveRows: unknown[][] = [];
  let tid = 1;
  let aid = 1;
  const used = new Set<string>();
  const newName = () => {
    for (let i = 0; i < 50; i++) {
      const n = pick(SURNAMES) + pick(GIVEN);
      if (!used.has(n)) {
        used.add(n);
        return n;
      }
    }
    return pick(SURNAMES) + pick(GIVEN);
  };

  const curriculum: Record<number, string[]> = {
    1: ['Java 기초 문법', '객체지향 프로그래밍', '자료구조와 알고리즘', 'SQL 기초', '데이터베이스 설계', 'Spring 기초', 'Spring MVC', 'JPA 활용', 'REST API 설계', 'Git 협업', 'Docker 기초', 'AWS 배포 실습', 'CI/CD 구성', '1차 미니 프로젝트', '테스트 코드 작성', '보안 기초', '메시지 큐', '캐시 설계', '성능 점검', '2차 프로젝트 기획', '2차 프로젝트 개발', '2차 프로젝트 개발', '최종 프로젝트 기획', '최종 프로젝트 개발', '최종 프로젝트 개발', '최종 발표'],
    2: ['Python 기초', 'Pandas 데이터 처리', '시각화', '통계 기초', 'SQL 분석', '머신러닝 기초', '회귀 분석', '분류 모델', '군집 분석', '대시보드 구성', '1차 프로젝트', '텍스트 분석', '시계열 분석', 'A/B 테스트', '데이터 파이프라인', '2차 프로젝트', '2차 프로젝트', '취업 특강', '최종 프로젝트', '최종 프로젝트', '최종 프로젝트', '포트폴리오 정리', '모의 면접', '최종 발표'],
    4: ['AI 서비스 기획', '데이터 수집 및 정제', '모델 선택과 평가', 'LLM API 활용', 'RAG 구성', '에이전트 설계', '기업 과제 분석', '팀 프로젝트 1주차', '팀 프로젝트 2주차', '중간 발표', '팀 프로젝트 3주차', '팀 프로젝트 4주차', '성능 개선', '배포와 운영', '포트폴리오 정리', '최종 발표'],
  };

  for (const c of courses) {
    if (c.id === 3) continue;
    const policy = c.tenant === 1 ? hanbitPolicy : nuriPolicy;
    const days = trainingDays(c.start, c.end, [1, 2, 3, 4, 5], policy.holidays);
    const n = c.id === 1 ? 22 : c.id === 2 ? 20 : 18;
    const sMin = c.st === '10:00' ? 600 : 540;
    const eMin = c.et === '17:00' ? 1020 : 1080;
    const curr = curriculum[c.id];
    days.forEach((d, i) => {
      const week = Math.floor(i / 5);
      dayRows.push([c.id, d, 0, curr[Math.min(week, curr.length - 1)], c.tenant === 1 ? '이강사' : '정멘토', null]);
    });

    const ids: number[] = [];
    for (let k = 0; k < n; k++) {
      const id = tid++;
      ids.push(id);
      const name = newName();
      const by = 1990 + Math.floor(R() * 14);
      const birth = `${by}-${String(1 + Math.floor(R() * 12)).padStart(2, '0')}-${String(1 + Math.floor(R() * 28)).padStart(2, '0')}`;
      const phone = `010-0000-${String(1000 + Math.floor(R() * 9000))}`;
      const email = `trainee${id}@example.com`;
      let status = '수강중';
      let droppedAt: string | null = null;
      let reason: string | null = null;
      const risky = (c.id === 1 && (k === 3 || k === 9)) || (c.id === 4 && k === 4) || (c.id === 2 && k === 6);
      if ((c.id === 1 && k === 5) || (c.id === 2 && (k === 4 || k === 11)) || (c.id === 4 && k === 8)) {
        status = '중도탈락';
        droppedAt = days[Math.min(days.length - 1, 15 + Math.floor(R() * 25))];
        reason = pick(['개인 사정', '건강 문제', '타 훈련과정 이동', '연락 두절']);
      }
      if ((c.id === 1 && k === 12) || (c.id === 2 && k === 15)) {
        status = '조기취업';
        droppedAt = days[Math.min(days.length - 1, 40 + Math.floor(R() * 20))];
        reason = '조기취업';
        employRows.push([c.tenant, id, pick(COMPANIES), droppedAt, '정규직', 1, 1, '수료 전 취업']);
      }
      const userId = c.id === 1 && k === 0 ? 5 : c.id === 4 && k === 0 ? 7 : null;
      if (userId) users[userId - 1][3] = name;
      traineeRows.push([
        id, c.tenant, c.id, userId, name, birth, phone, email, status, c.start, droppedAt, reason,
        c.id === 1 && k === 7 ? 1 : 0,
        c.id === 1 && k === 7 ? '구직급여 수급 기간 중 (장려금 지급 제외)' : null,
        c.id === 2 && k === 9 ? 1 : 0,
        c.id === 2 ? '데이터 전처리, 통계 분석, 머신러닝 모델링, 시각화 대시보드 구성' : null,
        c.id === 2 ? `수요 예측 대시보드 / ${pick(['데이터 전처리 담당', '모델링 담당', '시각화 담당', '팀장'])} / Python, Pandas, scikit-learn, Tableau` : null,
      ]);

      for (const d of days) {
        if (d > today) break;
        if (droppedAt && d > droppedAt) break;
        if (d === today) {
          if (userId) continue; // the demo trainee checks in by hand
          if (R() < 0.85) {
            const late = R() < 0.08;
            const inn = late ? sMin + 5 + Math.floor(R() * 40) : sMin - 20 + Math.floor(R() * 19);
            attRows.push([c.id, id, d, late ? '지각' : '출석', hm(inn), null, null, 'self']);
          }
          continue;
        }
        const r = R();
        const pAbs = risky ? 0.16 : 0.012;
        const pLate = risky ? 0.1 : 0.03;
        const pEarly = risky ? 0.05 : 0.012;
        const pOut = 0.008;
        const pLeave = 0.006;
        const normalIn = sMin - 20 + Math.floor(R() * 19);
        const normalOut = eMin + Math.floor(R() * 20);
        if (r < pAbs) attRows.push([c.id, id, d, '결석', null, null, null, 'import']);
        else if (r < pAbs + pLate)
          attRows.push([c.id, id, d, '지각', hm(sMin + 5 + Math.floor(R() * 80)), hm(normalOut), null, 'import']);
        else if (r < pAbs + pLate + pEarly)
          attRows.push([c.id, id, d, '조퇴', hm(normalIn), hm(sMin + 300 + Math.floor(R() * 150)), null, 'import']);
        else if (r < pAbs + pLate + pEarly + pOut)
          attRows.push([c.id, id, d, '외출', hm(normalIn), hm(normalOut), '외출 14:00~15:20 (병원)', 'import']);
        else if (r < pAbs + pLate + pEarly + pOut + pLeave) {
          const kind = pick(['예비군', '취업 면접', '병가']);
          attRows.push([c.id, id, d, '공가', null, null, `${kind} (증빙 제출)`, 'manual']);
          leaveRows.push([c.tenant, c.id, id, d, kind, '증빙서류 제출 완료', '승인', 2]);
        } else attRows.push([c.id, id, d, '출석', hm(normalIn), hm(normalOut), null, 'import']);
      }
    }

    /* Assessments */
    const plan: [string, number, number][] =
      c.id === 1 ? [['1차 미니 프로젝트', 30, 28], ['중간 평가', 30, 56]]
      : c.id === 2 ? [['1차 프로젝트', 30, 40], ['중간 평가', 30, 80], ['최종 프로젝트', 40, 110]]
      : [['팀 프로젝트 중간 발표', 50, 35]];
    for (const [name, weight, offset] of plan) {
      const id = aid++;
      assessRows.push([id, c.tenant, c.id, name, weight, 100, addDays(c.start, offset)]);
      ids.forEach((t, idx) => {
        const row = traineeRows.find((r) => r[0] === t)!;
        const dropped = row[10] as string | null;
        if (dropped && dropped < addDays(c.start, offset)) return;
        const base = idx === 6 && c.id === 2 ? 48 : 62;
        scoreRows.push([id, t, Math.min(100, base + Math.floor(R() * 38))]);
      });
    }

    /* Counseling */
    const cnt = c.id === 1 ? 9 : c.id === 2 ? 5 : 4;
    for (let k = 0; k < cnt; k++) {
      const t = ids[(k * 3) % ids.length];
      const isRisk = (c.id === 1 && (t === ids[3] || t === ids[9])) || (c.id === 4 && t === ids[4]);
      const kind = isRisk ? '출결 상담' : pick(['초기 상담', '정기 상담', '진로 및 취업']);
      const date = days[Math.min(days.length - 1, 5 + k * 6)];
      if (date > today) continue;
      counselRows.push([
        c.tenant, c.id, t, date, kind,
        isRisk
          ? '최근 2주간 결석 및 지각 증가. 야간 아르바이트로 인한 수면 부족 호소. 출석률 80% 미만 시 장려금 미지급 및 수료 불가 기준 재안내.'
          : kind === '진로 및 취업'
            ? '희망 직무(백엔드 개발) 및 지역 확인. 포트폴리오 보완 방향 논의, 모의 면접 신청 안내.'
            : '훈련 적응 상태 양호. 학습 진도 및 팀 활동 참여도 확인. 특이사항 없음.',
        isRisk ? '1주 후 재상담, 담임 강사와 출결 공유' : null,
        c.tenant === 1 ? '박운영' : '정캠퍼스',
        c.tenant === 1 ? 3 : 6,
      ]);
    }

    /* Training logs (recent days, a few missing on purpose) */
    const past = days.filter((d) => d < today);
    const recent = past.slice(-25);
    recent.forEach((d, i) => {
      if (c.id === 2) return;
      if (i === 14 || i === 21) return; // missing-log example
      const week = Math.floor(days.indexOf(d) / 5);
      const subject = curr[Math.min(week, curr.length - 1)];
      logRows.push([
        c.tenant, c.id, d, c.tenant === 1 ? '이강사' : '정멘토', subject,
        `${subject} 이론 설명 및 실습 진행. 오전 개념 정리, 오후 실습 과제 수행 후 코드 리뷰.`,
        i % 5 === 0 ? '실습 환경 설정 오류 2건, 당일 해결' : null,
        4,
      ]);
    });

    /* Employment (finished course) */
    if (c.id === 2) {
      ids.forEach((t, idx) => {
        const row = traineeRows.find((r) => r[0] === t)!;
        if (row[8] !== '수강중') return;
        if (idx % 5 === 1 || idx % 7 === 3) return;
        if (R() < 0.62) {
          employRows.push([
            c.tenant, t, pick(COMPANIES), addDays(c.end, -10 + Math.floor(R() * 20)),
            pick(['정규직', '정규직', '계약직']), R() < 0.9 ? 1 : 0, R() < 0.85 ? 1 : 0, null,
          ]);
        }
      });
    }

    /* Pending leave requests */
    if (c.id === 1) {
      const next = days.filter((d) => d > today).slice(0, 6);
      leaveRows.push([1, 1, ids[1], next[1] ?? today, '취업 면접', '기업 1차 면접 참석 예정 (면접 확인서 제출 예정)', '신청', null]);
      leaveRows.push([1, 1, ids[2], next[3] ?? today, '예비군', '예비군 동원훈련 소집 통지서 첨부', '신청', null]);
      leaveRows.push([1, 1, ids[10], past[past.length - 1], '병가', '독감 진단서 제출', '신청', null]);
    }
  }

  stmts.push(...inserts(db, 'users', ['id', 'tenant_id', 'login_id', 'name', 'role', 'password_hash'], users.map((u) => [...u, 'disabled'])));
  stmts.push(
    ...inserts(
      db,
      'trainees',
      ['id', 'tenant_id', 'course_id', 'user_id', 'name', 'birth', 'phone', 'email', 'status', 'enrolled_at', 'dropped_at', 'drop_reason', 'allowance_excluded', 'memo', 'outcome_excluded', 'cert_competency', 'cert_project'],
      traineeRows,
    ),
  );
  /* Video lectures (course 1): the two latest weekdays are online lecture days, the next one opens tomorrow */
  if (hasTable('lectures')) {
    const back = (d: string) => {
      let x = d;
      while (weekday(x) === 0 || weekday(x) === 6) x = addDays(x, -1);
      return x;
    };
    const day0 = back(today);
    const day1 = back(addDays(day0, -1));
    let next = addDays(today, 1);
    while (weekday(next) === 0 || weekday(next) === 6) next = addDays(next, 1);
    const lecs = [
      { id: 1, title: 'HTTP와 REST API 기초', src: '/assets/media/lecture-http.mp4', dur: 120, day: day1, desc: '1교시 온라인 강의. 시청 후 학습 질문은 강사에게 메신저로 제출' },
      { id: 2, title: '데이터베이스 설계와 SQL', src: '/assets/media/lecture-sql.mp4', dur: 150, day: day0, desc: '실습 과제는 강의 마지막 슬라이드 안내에 따라 제출' },
      { id: 3, title: '클라우드 배포 실습 안내', src: '/assets/media/lecture-deploy.mp4', dur: 120, day: next, desc: null },
    ];
    const lecRows = lecs.map((l) => [l.id, 1, 1, l.title, 'file', l.src, l.dur, l.day, l.day, addDays(l.day, 6), addDays(l.day, 13), 90, 1, 0, l.desc, l.id]);
    const active = traineeRows.filter((r) => r[2] === 1 && r[8] === '수강중').map((r) => ({ id: r[0] as number, demo: r[3] === 5 }));
    const progRows: unknown[][] = [];
    const logRows2: unknown[][] = [];
    const videoAtt: unknown[][] = [];
    for (const l of lecs.slice(0, 2)) {
      for (const t of active) {
        const roll = R();
        // demo trainee: lecture 1 finished, lecture 2 untouched so the portal tour can play it
        const share = t.demo ? (l.id === 1 ? 1 : 0) : l.id === 1 ? (roll < 0.85 ? 1 : 0.2 + R() * 0.6) : roll < 0.35 ? 1 : roll < 0.7 ? 0.15 + R() * 0.6 : 0;
        if (!share) continue;
        const watched = Math.floor(l.dur * share);
        const bits = emptyBitmap(l.dur);
        markRange(bits, 0, watched);
        const done = share === 1;
        const startEpoch = Math.floor(Date.parse(`${l.day}T${String(9 + Math.floor(R() * 8)).padStart(2, '0')}:${String(Math.floor(R() * 60)).padStart(2, '0')}:00+09:00`) / 1000);
        progRows.push([l.id, t.id, encodeBitmap(bits), watched, percent(watched, l.dur), watched, startEpoch + watched, `${l.day} 00:00:00`, done ? new Date((startEpoch + watched) * 1000).toISOString() : null, done ? '출석' : null, '10.0.0.' + (10 + (t.id % 200))]);
        logRows2.push([l.id, t.id, startEpoch, 0, 0, 0, null, 0, 'start', '10.0.0.' + (10 + (t.id % 200))]);
        for (let s = 0; s < watched; s += 15) logRows2.push([l.id, t.id, startEpoch + Math.min(s + 15, watched), s, Math.min(s + 15, watched), Math.min(15, watched - s), 1, 0, null, '10.0.0.' + (10 + (t.id % 200))]);
        if (done) videoAtt.push([1, t.id, l.day, '출석', null, null, '영상 강의 이수', 'video']);
      }
    }
    // Online days have no classroom record; attendance comes from the lectures
    const onlineDays = new Set([day0, day1]);
    for (let i = attRows.length - 1; i >= 0; i--) if (attRows[i][0] === 1 && onlineDays.has(attRows[i][2] as string)) attRows.splice(i, 1);
    attRows.push(...videoAtt);
    stmts.push(
      ...inserts(db, 'lectures', ['id', 'tenant_id', 'course_id', 'title', 'source_type', 'source', 'duration_sec', 'train_date', 'open_at', 'close_at', 'late_until', 'required_pct', 'max_rate', 'count_hidden', 'description', 'sort'], lecRows),
      ...inserts(db, 'lecture_progress', ['lecture_id', 'trainee_id', 'bitmap', 'watched_sec', 'pct', 'last_pos', 'last_beat_at', 'started_at', 'completed_at', 'completed_status', 'ip'], progRows),
      ...inserts(db, 'lecture_logs', ['lecture_id', 'trainee_id', 'at', 'from_sec', 'to_sec', 'credited', 'rate', 'hidden', 'note', 'ip'], logRows2),
    );
  }
  // Deadline board: reports already filed for the running and finished courses
  stmts.push(
    ...inserts(db, 'deadline_done', ['tenant_id', 'key', 'done_at', 'done_by'], [
      [1, 'start:1', `${addDays(aStart, -3)} 10:00:00`, '박운영'],
      [1, 'roster:1', `${addDays(aStart, 2)} 15:00:00`, '박운영'],
      [1, 'start:2', `${addDays(bStart, -4)} 11:00:00`, '김행정'],
      [1, 'roster:2', `${addDays(bStart, 3)} 16:00:00`, '김행정'],
      [2, 'start:4', `${addDays(dStart, -2)} 09:30:00`, '정캠퍼스'],
      [2, 'roster:4', `${addDays(dStart, 4)} 14:00:00`, '정캠퍼스'],
    ]),
  );
  stmts.push(...inserts(db, 'attendance', ['course_id', 'trainee_id', 'date', 'status', 'check_in', 'check_out', 'note', 'source'], attRows));
  stmts.push(...inserts(db, 'course_days', ['course_id', 'date', 'is_holiday', 'subject', 'instructor', 'note'], dayRows));
  stmts.push(...inserts(db, 'assessments', ['id', 'tenant_id', 'course_id', 'name', 'weight', 'max_score', 'date'], assessRows));
  stmts.push(...inserts(db, 'scores', ['assessment_id', 'trainee_id', 'score'], scoreRows));
  stmts.push(...inserts(db, 'counseling', ['tenant_id', 'course_id', 'trainee_id', 'date', 'kind', 'content', 'action', 'counselor', 'created_by'], counselRows));
  stmts.push(...inserts(db, 'employment', ['tenant_id', 'trainee_id', 'company', 'employed_at', 'kind', 'insured', 'related', 'note'], employRows));
  stmts.push(...inserts(db, 'training_logs', ['tenant_id', 'course_id', 'date', 'instructor', 'subject', 'content', 'issues', 'created_by'], logRows));
  stmts.push(...inserts(db, 'leave_requests', ['tenant_id', 'course_id', 'trainee_id', 'date', 'kind', 'reason', 'status', 'reviewed_by'], leaveRows));

  /* Applicants (recruiting course) */
  const applicantRows: unknown[][] = [];
  for (let k = 0; k < 28; k++) {
    const st = k < 11 ? '접수' : k < 19 ? '서류합격' : k < 24 ? '최종합격' : '불합격';
    const by = 1992 + Math.floor(R() * 12);
    applicantRows.push([
      1, 3, newName(), `${by}-0${1 + Math.floor(R() * 9)}-1${Math.floor(R() * 9)}`,
      `010-0000-${String(1000 + Math.floor(R() * 9000))}`, `applicant${k + 1}@example.com`,
      pick(['비전공자로 웹 개발 경험을 쌓고 AI 서비스 기업 취업 희망', '데이터 분석 실무 경력을 바탕으로 AI 서비스 개발 역량 확보 희망', '전공 지식을 실무 프로젝트로 연결하고자 지원']),
      st === '접수' ? (R() < 0.6 ? 1 : 0) : 1,
      st === '접수' ? null : 60 + Math.floor(R() * 40),
      st === '최종합격' || st === '불합격' ? 55 + Math.floor(R() * 45) : null,
      st, null, `${addDays(today, -13 + Math.floor(k / 2))} 1${Math.floor(R() * 9)}:2${Math.floor(R() * 9)}:00`,
    ]);
  }
  stmts.push(
    ...inserts(db, 'applicants', ['tenant_id', 'course_id', 'name', 'birth', 'phone', 'email', 'motivation', 'card_checked', 'doc_score', 'interview_score', 'status', 'memo', 'applied_at'], applicantRows),
  );

  /* Notices */
  stmts.push(
    ...inserts(db, 'notices', ['tenant_id', 'course_id', 'title', 'body', 'pinned', 'author', 'created_at'], [
      [1, null, '훈련장려금 지급 일정 안내', '단위기간 종료 후 출결 마감 및 HRD-Net 신청을 거쳐 지급됨.\n단위기간 출석률 80% 미만인 경우 해당 단위기간 장려금은 지급되지 않음.\n출결 정정이 필요한 경우 단위기간 종료 전까지 운영팀에 증빙과 함께 신청 바람.', 1, '박운영', `${addDays(today, -20)} 10:00:00`],
      [1, 1, '모의 면접 신청 안내', '최종 프로젝트 기간 중 현직자 모의 면접을 운영함.\n신청 기간 내 운영팀에 희망 일정을 제출 바람.', 0, '박운영', `${addDays(today, -6)} 14:00:00`],
      [1, null, '연말 휴강일 안내', '12월 25일(성탄절)은 휴강임.\n휴강일은 소정훈련일수에서 제외됨.', 0, '김행정', `${addDays(today, -2)} 09:30:00`],
      [2, null, '최종 발표회 일정 안내', '팀별 최종 발표회는 과정 마지막 주에 진행함.\n발표 자료는 발표 전일 18시까지 제출 바람.', 1, '정캠퍼스', `${addDays(today, -4)} 11:00:00`],
    ]),
  );

  stmts.push(
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_seeded_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(today),
  );
  await db.batch(stmts);
  await seedEvidence(db);
  await seedCases(db);
  await seedAcks(db);
  await seedPrivacy(db);
  await seedDiscord(db);
}
