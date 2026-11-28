/**
 * Sample responses shown when an API key is not configured (demo or first setup).
 * Shapes match the normalized client output. Screens label them as samples.
 * Holidays are worked out from the lunar calendar and substitute-holiday rules; temporary holidays
 * are not included, so always confirm with the live API. Every other value is synthetic.
 */
import type { BizStatus, ExamRound, Holiday, Job, Work24Course } from './clients';

export const SAMPLE_HOLIDAYS: Record<number, Holiday[]> = {
  2026: [
    { date: '2026-01-01', name: '1월1일' },
    { date: '2026-02-16', name: '설날' },
    { date: '2026-02-17', name: '설날' },
    { date: '2026-02-18', name: '설날' },
    { date: '2026-03-01', name: '삼일절' },
    { date: '2026-03-02', name: '대체공휴일' },
    { date: '2026-05-05', name: '어린이날' },
    { date: '2026-05-24', name: '부처님오신날' },
    { date: '2026-05-25', name: '대체공휴일' },
    { date: '2026-06-03', name: '전국동시지방선거' },
    { date: '2026-06-06', name: '현충일' },
    { date: '2026-08-15', name: '광복절' },
    { date: '2026-08-17', name: '대체공휴일' },
    { date: '2026-09-24', name: '추석' },
    { date: '2026-09-25', name: '추석' },
    { date: '2026-09-26', name: '추석' },
    { date: '2026-10-03', name: '개천절' },
    { date: '2026-10-05', name: '대체공휴일' },
    { date: '2026-10-09', name: '한글날' },
    { date: '2026-12-25', name: '기독탄신일' },
  ],
  2027: [
    { date: '2027-01-01', name: '1월1일' },
    { date: '2027-02-05', name: '설날' },
    { date: '2027-02-06', name: '설날' },
    { date: '2027-02-07', name: '설날' },
    { date: '2027-02-08', name: '대체공휴일' },
    { date: '2027-03-01', name: '삼일절' },
    { date: '2027-05-05', name: '어린이날' },
    { date: '2027-05-13', name: '부처님오신날' },
    { date: '2027-06-06', name: '현충일' },
    { date: '2027-08-15', name: '광복절' },
    { date: '2027-08-16', name: '대체공휴일' },
    { date: '2027-09-14', name: '추석' },
    { date: '2027-09-15', name: '추석' },
    { date: '2027-09-16', name: '추석' },
    { date: '2027-10-03', name: '개천절' },
    { date: '2027-10-04', name: '대체공휴일' },
    { date: '2027-10-09', name: '한글날' },
    { date: '2027-10-11', name: '대체공휴일' },
    { date: '2027-12-25', name: '기독탄신일' },
    { date: '2027-12-27', name: '대체공휴일' },
  ],
};

export const SAMPLE_BIZ: BizStatus[] = [
  { bno: '1208800001', status: '계속사업자', statusCode: '01', taxType: '부가가치세 일반과세자', closedAt: '' },
  { bno: '2148800002', status: '휴업자', statusCode: '02', taxType: '부가가치세 일반과세자', closedAt: '' },
  { bno: '1058800003', status: '폐업자', statusCode: '03', taxType: '부가가치세 일반과세자', closedAt: '20260630' },
];

export const SAMPLE_COURSES: Work24Course[] = [
  { id: 'AIG20260000500001', round: '3', title: '클라우드 네이티브 백엔드 개발자 양성과정', org: '한빛디지털훈련원', start: '2027-01-05', end: '2027-06-25', ncs: '20010202', address: '서울특별시 마포구 월드컵북로 1', capacity: 30, applied: 41, fee: 9800000, emplRate6: 'A', link: '', target: 'K-디지털 트레이닝' },
  { id: 'AIG20260000500002', round: '2', title: '생성형 AI 서비스 기획 및 개발', org: '누리 AI 캠퍼스', start: '2027-01-12', end: '2027-07-02', ncs: '20010208', address: '부산광역시 해운대구 센텀중앙로 2', capacity: 25, applied: 28, fee: 11200000, emplRate6: '72.4', link: '', target: 'K-디지털 트레이닝' },
  { id: 'AIG20260000500003', round: '1', title: '데이터 엔지니어링 실무 부트캠프', org: '미래기술아카데미', start: '2027-02-02', end: '2027-07-23', ncs: '20010204', address: '경기도 성남시 분당구 판교역로 3', capacity: 24, applied: 19, fee: 10400000, emplRate6: 'A', link: '', target: 'K-디지털 트레이닝' },
  { id: 'AIG20260000500004', round: '5', title: '정보보안 관제 전문가 과정', org: '샘플대학교 디지털혁신사업단', start: '2027-02-16', end: '2027-08-06', ncs: '20010301', address: '대전광역시 유성구 대학로 4', capacity: 20, applied: 22, fee: 9600000, emplRate6: '68.0', link: '', target: 'K-디지털 트레이닝' },
];

export const SAMPLE_JOBS: Job[] = [
  { id: 'K000000000001', company: '주식회사 다온소프트', title: '백엔드 개발자 신입 채용 (Java, Spring)', pay: '연봉 3,600만원 이상', region: '서울 마포구', career: '신입', education: '학력무관', closes: '채용시까지', url: '#' },
  { id: 'K000000000002', company: '해솔데이터 주식회사', title: '데이터 엔지니어 (Python, SQL) 경력 1년 이상', pay: '연봉 4,200만원 이상', region: '경기 성남시 분당구', career: '경력', education: '대졸(4년)', closes: '2026-12-20', url: '#' },
  { id: 'K000000000003', company: '바른클라우드', title: '클라우드 운영 엔지니어 신입 및 경력', pay: '회사내규에 따름', region: '서울 구로구', career: '관계없음', education: '초대졸', closes: '2026-12-31', url: '#' },
  { id: 'K000000000004', company: '나래AI 주식회사', title: 'AI 서비스 프론트엔드 개발자', pay: '연봉 3,800만원 이상', region: '부산 해운대구', career: '신입', education: '학력무관', closes: '2027-01-10', url: '#' },
];

export const SAMPLE_EXAMS: ExamRound[] = [
  { name: '국가기술자격 기사, 산업기사 제1회', kind: '국가기술자격', writtenReg: '2027-01-12 ~ 2027-01-15', writtenExam: '2027-02-06 ~ 2027-02-27', writtenPass: '2027-03-12', practicalReg: '2027-03-23 ~ 2027-03-26', practicalExam: '2027-04-17 ~ 2027-05-07', practicalPass: '2027-06-11' },
  { name: '국가기술자격 기사, 산업기사 제2회', kind: '국가기술자격', writtenReg: '2027-04-13 ~ 2027-04-16', writtenExam: '2027-05-08 ~ 2027-05-28', writtenPass: '2027-06-11', practicalReg: '2027-06-22 ~ 2027-06-25', practicalExam: '2027-07-17 ~ 2027-08-06', practicalPass: '2027-09-03' },
  { name: '국가기술자격 기사, 산업기사 제3회', kind: '국가기술자격', writtenReg: '2027-06-15 ~ 2027-06-18', writtenExam: '2027-07-10 ~ 2027-07-30', writtenPass: '2027-08-13', practicalReg: '2027-08-24 ~ 2027-08-27', practicalExam: '2027-09-25 ~ 2027-10-15', practicalPass: '2027-11-12' },
];
