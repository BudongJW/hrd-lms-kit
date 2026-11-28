/**
 * Dropout and dismissal cases: kinds, steps and dates (pure functions, unit tests in test/cases.test.ts)
 *
 * 국민내일배움카드 운영규정 (고시 제2026-39호)
 * - 제35조①: mandatory dismissal on the day after the cause occurs (absence limits, fraud, harm to others)
 * - 제35조②: discretionary dismissal only for trainees who have taken less than 80% of the training days,
 *   and only after a written notice with the specific reasons that was not followed by improvement
 * - 제35조③: the trainee may ask the regional labor office for review within 3 days of the dismissal
 * - 제35조④: these rules are given to trainees in writing at enrollment (see the notices module)
 * - 제38조: leaving within the registration period (제32조①) is 수강철회; after it, 미수료. The institution
 *   confirms the specific reason with the trainee and enters it in HRD-Net
 */
import { addDays, summarize, type AttStatus, type UnitPeriod } from '../../lib/rules.ts';

export type CaseKind = 'mandatory' | 'discretionary' | 'withdrawal';

export interface StepDef {
  key: string;
  label: string;
  /** What the date field means for this step */
  dateLabel: string;
  /** Extra inputs on the step form */
  due?: string;
  result?: { label: string; options: string[] };
  /** Changes the trainee's status when recorded */
  applies?: boolean;
  /** Can be skipped (recorded as not applicable) */
  optional?: boolean;
  hint: string;
}

export const KINDS: Record<CaseKind, { label: string; basis: string; steps: StepDef[] }> = {
  mandatory: {
    label: '의무 제적',
    basis: '운영규정 제35조①',
    steps: [
      { key: 'confirm', label: '사유 확인', dateLabel: '사유 발생일', hint: '출결 기록과 증빙으로 제적 사유 발생 여부 확인. 출결 정정으로 사유가 해소되면 사건 취소' },
      { key: 'notify', label: '훈련생 통보', dateLabel: '통보일', hint: '제적 사유와 제적일을 훈련생에게 통보 (서면, 전자우편 또는 문자)' },
      { key: 'status', label: '학적 변경', dateLabel: '제적일', applies: true, hint: '사유 발생일 다음 날 제적 (제35조①). 학적이 중도탈락으로 바뀌고 이후 출결은 집계에서 제외됨' },
      { key: 'hrd', label: 'HRD-Net 입력', dateLabel: '입력일', hint: '고용24(HRD-Net) 훈련생 변동 처리에 제적 및 구체적 사유 입력 (제38조②)' },
    ],
  },
  discretionary: {
    label: '재량 제적',
    basis: '운영규정 제35조②③',
    steps: [
      { key: 'record', label: '사유 기록', dateLabel: '사유 발생일', hint: '훈련 태도 불량 또는 지방관서에 공개한 훈련생 관리 기준 위반 사실을 구체적으로 기록' },
      { key: 'warning', label: '서면 경고', dateLabel: '통보일', due: '개선 기한', hint: '구체적 제적 사유와 제적될 수 있음을 서면으로 사전 통보 (제35조② 단서). 경고서 인쇄 가능' },
      { key: 'review', label: '개선 여부 판단', dateLabel: '판단일', result: { label: '판단', options: ['미개선', '개선됨'] }, hint: '개선 기한 이후 판단. 개선된 경우 사건 종결' },
      { key: 'notify', label: '제적 통보', dateLabel: '제적일', hint: '제적 사유와 이의심사 신청 방법(제적일부터 3일 이내, 지방고용노동관서) 안내. 통보서 인쇄 가능' },
      { key: 'status', label: '학적 변경', dateLabel: '제적일', applies: true, hint: '학적이 중도탈락으로 바뀜. 이의심사에서 부당 판정 시 원상 회복' },
      { key: 'appeal', label: '이의심사', dateLabel: '결과 통지일', result: { label: '결과', options: ['신청 없음', '기각', '인용(부당 판정)'] }, hint: '제적일부터 3일 이내 신청 가능 (제35조③). 인용 시 학적 원상 회복' },
      { key: 'hrd', label: 'HRD-Net 입력', dateLabel: '입력일', hint: '고용24(HRD-Net) 훈련생 변동 처리에 제적 및 구체적 사유 입력 (제38조②)' },
    ],
  },
  withdrawal: {
    label: '중도 포기',
    basis: '운영규정 제38조',
    steps: [
      { key: 'confirm', label: '사유 확인', dateLabel: '포기 의사 확인일', hint: '훈련생으로부터 구체적 사유를 확인하여 기록 (제38조②). 등록기간 내이면 수강철회, 이후면 미수료(중도포기)' },
      { key: 'status', label: '학적 변경', dateLabel: '최종 수강일', applies: true, hint: '학적이 중도탈락으로 바뀌고 이후 출결은 집계에서 제외됨' },
      { key: 'hrd', label: 'HRD-Net 입력', dateLabel: '입력일', hint: '수강철회 또는 미수료(중도포기) 사유를 고용24(HRD-Net)에 입력. 훈련생 본인이 직접 입력한 경우 확인만 기록' },
    ],
  },
};

export const GROUNDS: Record<string, { kind: CaseKind; label: string }> = {
  absence_total: { kind: 'mandatory', label: '총 결석 기준 초과' },
  absence_period: { kind: 'mandatory', label: '단위기간 결석 기준 이상' },
  fraud: { kind: 'mandatory', label: '부정한 방법의 출결' },
  harm: { kind: 'mandatory', label: '타인에게 피해를 주는 행위' },
  attitude: { kind: 'discretionary', label: '훈련 태도 불량' },
  rules: { kind: 'discretionary', label: '훈련생 관리 기준 위반' },
  voluntary: { kind: 'withdrawal', label: '본인 의사' },
};

export const groundsOf = (kind: CaseKind) => Object.entries(GROUNDS).filter(([, g]) => g.kind === kind);

export interface StepDone {
  step: string;
  result?: string | null;
}

/** Next step to record, or null when the case is finished */
export function nextStep(kind: CaseKind, done: StepDone[]): StepDef | null {
  const keys = new Set(done.map((d) => d.step));
  return KINDS[kind].steps.find((s) => !keys.has(s.key)) ?? null;
}

/** How a recorded step ends the case early (improvement, reinstatement), if it does */
export function closesCase(step: string, result: string | null | undefined): string | null {
  if (step === 'review' && result === '개선됨') return '개선';
  if (step === 'appeal' && result?.startsWith('인용')) return '원상회복';
  return null;
}

/** Outcome when every step is done */
export function finalOutcome(kind: CaseKind, leaveType: string): string {
  return kind === 'withdrawal' ? leaveType : '제적';
}

/** 제35조①: dismissal date is the day after the cause */
export const mandatoryDismissalDate = (causeDate: string) => addDays(causeDate, 1);

/** 제35조③: last day to ask for review (dismissal date plus 3 days) */
export const appealDeadline = (dismissalDate: string) => addDays(dismissalDate, 3);

/** 제35조②: discretionary dismissal only while less than 80% of the training days have been taken */
export function discretionaryAllowed(days: string[], asOf: string): { allowed: boolean; taken: number; total: number } {
  const taken = days.filter((d) => d <= asOf).length;
  return { allowed: days.length > 0 && taken < days.length * 0.8, taken, total: days.length };
}

/** 제38조①: 수강철회 within the registration period, otherwise 미수료(중도포기) */
export const leaveType = (date: string, registrationEnd: string) => (date <= registrationEnd ? '수강철회' : '중도포기');

export interface Cause {
  ground: 'absence_total' | 'absence_period';
  date: string;
  text: string;
}

/**
 * First day a mandatory absence limit was crossed (제35조①1호 as configured in the policy)
 * - total: absences (incl. converted lates) over dropTotalRate% of all training days
 * - unit period of 14+ days: absences of dropPeriodRate% or more of its training days
 */
export function mandatoryCause(
  days: string[],
  records: Map<string, AttStatus | string>,
  periods: UnitPeriod[],
  asOf: string,
  p: { lateToAbsent: number; dropTotalRate: number; dropPeriodRate: number },
): Cause | null {
  const absent = (ds: string[], at: string) => {
    const s = summarize(ds, records, at, p.lateToAbsent);
    return s.scheduled - s.attended;
  };
  const past = days.filter((d) => d <= asOf);
  let best: Cause | null = null;

  const limit = (days.length * p.dropTotalRate) / 100;
  for (const d of past) {
    const n = absent(days, d);
    if (n > limit) {
      best = { ground: 'absence_total', date: d, text: `총 결석 ${n}일 (전체 ${days.length}일의 ${p.dropTotalRate}%인 ${Math.floor(limit)}일 초과)` };
      break;
    }
  }
  for (const per of periods) {
    const pd = days.filter((d) => d >= per.from && d <= per.to);
    if (pd.length < 14) continue;
    const need = Math.round((pd.length * p.dropPeriodRate) / 100);
    for (const d of pd) {
      if (d > asOf || (best && d >= best.date)) break;
      const n = absent(pd, d);
      if (n >= need) {
        best = { ground: 'absence_period', date: d, text: `${per.no}단위기간 결석 ${n}일 (훈련일 ${pd.length}일의 ${p.dropPeriodRate}%인 ${need}일 이상)` };
        break;
      }
    }
  }
  return best;
}
