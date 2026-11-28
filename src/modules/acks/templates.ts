/**
 * Starting texts for the documents trainees must receive in writing. Institutions edit them before use;
 * square-bracketed parts are for the institution to fill in.
 *
 * - 제35조④: dismissal rules at enrollment
 * - 제57조①4호 and 별지 제20호서식: written consent to collect and use personal data
 * - 제57조②: what to enter in HRD-Net after training (satisfaction survey) and the last-period allowance condition
 * - 제57조①1~3호: safety measures, compensation and insurance
 * - 제35조②2호: the trainee rules the institution published to the regional office
 */
export interface DocTemplate {
  kind: string;
  title: string;
  /** Yes/no consent rather than a read receipt */
  consent: boolean;
  basis: string;
  body: string;
}

export const DOC_KINDS: Record<string, string> = {
  dismissal: '제적 기준',
  privacy: '개인정보 동의',
  survey: '만족도 조사',
  safety: '안전 및 보험',
  rules: '훈련생 관리 기준',
  other: '기타',
};

export function templates(p: { dropTotalRate: number; dropPeriodRate: number; lateToAbsent: number }): DocTemplate[] {
  return [
    {
      kind: 'dismissal',
      title: '훈련생 제적 기준 안내',
      consent: false,
      basis: '운영규정 제35조④',
      body: `국민내일배움카드 운영규정 제35조에 따른 제적 기준을 다음과 같이 안내함.

1. 의무 제적 (제35조제1항)
- 다음에 해당하면 사유가 발생한 날의 다음 날 제적됨
- 결석: 소정훈련일수의 ${p.dropTotalRate}%를 초과하여 결석한 경우
- 결석: 14일 이상인 단위기간에 그 기간 훈련일수의 ${p.dropPeriodRate}% 이상 결석한 경우
- 지각, 조퇴, 외출은 합산 ${p.lateToAbsent}회를 결석 1일로 계산함
- 거짓이나 그 밖의 부정한 방법으로 출결을 관리한 경우
- 그 밖에 운영규정 제35조제1항 각 호에 해당하는 경우

2. 재량 제적 (제35조제2항)
- 훈련일수의 80% 미만을 수강한 상태에서 훈련 태도가 매우 불량하거나, 기관이 지방고용노동관서에 공개한 훈련생 관리 기준을 위반한 경우 제적될 수 있음
- 이 경우 구체적 사유를 적은 서면 경고를 먼저 받으며, 개선되지 않은 경우에만 제적됨

3. 이의심사 (제35조제3항)
- 재량 제적에 이의가 있으면 제적일부터 3일 이내 관할 지방고용노동관서에 이의심사를 신청할 수 있음`,
    },
    {
      kind: 'privacy',
      title: '개인정보 수집 및 이용 동의',
      consent: true,
      basis: '운영규정 제57조①4호, 별지 제20호서식',
      body: `1. 수집 및 이용 목적
- 훈련 출결 관리, 훈련장려금 산정, 수료 및 취업 관리, 고용노동부와 HRD-Net(고용24) 보고, 훈련 관련 안내

2. 수집 항목
- 성명, 생년월일, 휴대전화 번호, 전자우편 주소
- 출결 기록, 평가 결과, 상담 기록, 취업 정보, 제출 증빙
- 주민등록번호 등 고유식별정보는 수집하지 않음

3. 보유 및 이용 기간
- 훈련 종료 후 5년 (국민내일배움카드 운영규정 제58조). 기간이 지나면 지체 없이 파기함

4. 안전성 확보 조치
- 접근 권한 제한, 관리자 2단계 인증, 개인정보 열람 기록 보관, 전송 구간 암호화

5. 동의를 거부할 권리
- 동의를 거부할 수 있으며, 거부하더라도 훈련 수강에 불이익은 없음
- 거부하는 경우 포털을 통한 출결 확인과 증빙 제출 대신 서면으로 처리함`,
    },
    {
      kind: 'survey',
      title: '훈련 만족도 조사 및 마지막 단위기간 훈련장려금 안내',
      consent: false,
      basis: '운영규정 제57조②, 제33조②',
      body: `1. 만족도 조사 입력
- 수료요건을 갖춘 날부터 훈련 종료 다음 날 이후 30일 이내에 HRD-Net(고용24)에서 훈련 만족도 조사를 입력해야 함
- 훈련을 중도에 그만두는 경우 그만둔 날부터 30일 이내 입력

2. 마지막 단위기간 훈련장려금
- 만족도 조사를 입력하지 않으면 마지막 단위기간의 훈련장려금이 지급되지 않음

3. 문의
- 운영팀 [연락처]`,
    },
    {
      kind: 'safety',
      title: '안전대책 및 보험 가입 안내',
      consent: false,
      basis: '운영규정 제57조①1~3호',
      body: `1. 안전대책
- 기관은 훈련생을 재해로부터 보호하기 위한 안전대책을 수립하여 시행함
- 비상 대피 경로: [층별 대피 경로]
- 소화기와 구급함 위치: [위치]

2. 손해 배상
- 훈련 시설과 장비 이용 또는 훈련 중 재해를 입은 경우 관계 법령에 따라 생명과 신체상의 손해를 배상함

3. 보험 가입
- 보험(공제) 명칭: [보험사와 상품명]
- 보장 내용과 기간: [보장 내용, 보험 기간]

4. 사고 발생 시
- 즉시 강사 또는 운영팀([연락처])에 알려야 함`,
    },
    {
      kind: 'rules',
      title: '훈련생 관리 기준',
      consent: false,
      basis: '운영규정 제35조②2호',
      body: `[기관이 지방고용노동관서에 공개한 훈련생 관리 기준을 그대로 입력]

예시
- 훈련 시간 중 무단 이석 금지
- 다른 훈련생의 학습을 방해하는 행위 금지
- 훈련 시설과 장비의 목적 외 사용 금지
- 위반하는 경우 서면 경고 후 개선되지 않으면 운영규정 제35조제2항에 따라 제적될 수 있음`,
    },
  ];
}

export async function docHash(title: string, body: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${title}\n${body}`));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
