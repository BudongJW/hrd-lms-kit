/**
 * White-label showcase for the landing page: four institutions, four complete LMS screens.
 * Each screen differs in layout, logo, colors, terminology and content, like real deployments.
 * Sizes are in em; the screen font-size follows the frame width (container query units).
 */
import type { FC } from 'hono/jsx';
import { Icon } from './icons';

const Bar: FC<{ w: number }> = ({ w }) => <span class="wb" style={`--w:${w}%`}></span>;

/* A. 한빛디지털훈련원: KDT, dark sidebar, dense admin dashboard */
const Hanbit = () => (
  <div class="ws ws-a">
    <aside class="a-side">
      <div class="a-logo">
        <span>H</span>
        <b>한빛디지털훈련원</b>
      </div>
      {[
        ['chart', '대시보드'],
        ['sheet', '훈련과정'],
        ['users', '훈련생 명부'],
        ['clock', '일일 출결'],
        ['won', '훈련장려금'],
        ['award', '수료 판정'],
        ['briefcase', '취업 관리'],
      ].map(([ic, m], i) => (
        <span class={i === 0 ? 'a-nav on' : 'a-nav'}>
          <Icon name={ic} />
          {m}
        </span>
      ))}
    </aside>
    <div class="a-main">
      <div class="a-top">
        <div>
          <b>대시보드</b>
          <small>2026. 11. 27. 기준</small>
        </div>
        <span class="a-user">기관 관리자 김행정</span>
      </div>
      <div class="a-kpis">
        {[
          ['운영 과정', '3', '개', ''],
          ['재적 훈련생', '62', '명', ''],
          ['평균 출석률', '94.8', '%', ''],
          ['중도탈락 위험', '2', '명', 'warn'],
        ].map(([l, v, u, t]) => (
          <div class={`a-kpi ${t}`}>
            <small>{l}</small>
            <b>
              {v}
              <em>{u}</em>
            </b>
          </div>
        ))}
      </div>
      <div class="a-grid">
        <div class="a-table">
          <div class="a-tr a-th">
            <span>훈련과정</span>
            <span>출석률</span>
            <span>상태</span>
          </div>
          {[
            ['클라우드 백엔드 개발자 3기', '2026. 9. 1. ~ 2027. 2. 26.', 95, '운영'],
            ['UX/UI 디자인 실무 4기', '2026. 10. 13. ~ 2027. 3. 9.', 93, '운영'],
            ['정보보안 관제 1기', '2026. 8. 4. ~ 2027. 1. 22.', 88, '운영'],
            ['데이터 분석 실무 2기', '2026. 6. 15. ~ 2026. 11. 20.', 91, '종료'],
            ['생성형 AI 서비스 1기', '2027. 1. 4. ~ 2027. 5. 28.', 0, '모집'],
          ].map(([n, p, r, s]) => (
            <div class="a-tr">
              <span class="a-name">
                {n}
                <small>{p}</small>
              </span>
              <span class="a-meter">
                {(r as number) > 0 ? (
                  <>
                    <Bar w={r as number} />
                    <em>{r}%</em>
                  </>
                ) : (
                  <em>-</em>
                )}
              </span>
              <span class={`a-chip s-${s}`}>{s}</span>
            </div>
          ))}
        </div>
        <div class="a-card">
          <b>주간 출석률</b>
          <small>클라우드 백엔드 개발자 3기</small>
          <div class="a-bars">
            {(
              [
                ['월', 96],
                ['화', 94],
                ['수', 97],
                ['목', 92],
                ['금', 95],
              ] as [string, number][]
            ).map(([d, h], i) => (
              <span style={`--h:${Math.round(((h - 84) / 14) * 100)}%;--i:${i}`}>
                <small>{h}</small>
                <i></i>
                <em>{d}</em>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

/* B. 누리 AI 캠퍼스: light sidebar, project-centric */
const Nuri = () => (
  <div class="ws ws-b">
    <aside class="b-side">
      <div class="b-logo">
        <span class="b-mark"></span>
        <b>누리 AI 캠퍼스</b>
      </div>
      {['홈', '교육과정', '교육생', '프로젝트', '멘토링', '출결', '공지'].map((m, i) => (
        <span class={i === 3 ? 'b-nav on' : 'b-nav'}>{m}</span>
      ))}
    </aside>
    <div class="b-main">
      <div class="b-hero">
        <small>AI 캠퍼스 4기</small>
        <b>AI 어플리케이션 개발자 과정</b>
        <span>팀 프로젝트 3주차, 기업 과제 발표 D-12</span>
      </div>
      <div class="b-row">
        {[
          ['RAG 상담봇', 'A팀', 78],
          ['수요예측 대시보드', 'B팀', 64],
          ['이상거래 탐지', 'C팀', 52],
        ].map(([t, team, p]) => (
          <div class="b-card">
            <small>{team}</small>
            <b>{t}</b>
            <Bar w={p as number} />
            <span class="b-pct">{p}%</span>
          </div>
        ))}
      </div>
      <div class="b-row b-split">
        <div class="b-card b-ring-card">
          <div class="b-ring" style="--v:96"></div>
          <div>
            <small>교육생 출석률</small>
            <b>96.1%</b>
          </div>
        </div>
        <div class="b-card b-pay">
          <small>이번 달 특별훈련수당</small>
          <b>18명 지급 대상</b>
          <span class="b-tag">수도권 1일 1만 원</span>
        </div>
        <div class="b-card b-feed">
          <small>최근 제출</small>
          {[
            ['김', '김도윤', 'RAG 상담봇 API 명세서', '10분 전'],
            ['이', '이서연', '수요예측 모델 2차', '1시간 전'],
            ['박', '박지호', '탐지 규칙 정의서', '어제'],
            ['최', '최유나', '데이터 수집 계획서', '어제'],
          ].map(([i, n, t, w]) => (
            <span class="b-li">
              <i>{i}</i>
              <b>{n}</b>
              <em>{t}</em>
              <small>{w}</small>
            </span>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/* C. 샘플대학교 사업단: top navigation, weekly timetable */
const Univ = () => (
  <div class="ws ws-c">
    <header class="c-top">
      <div class="c-logo">
        <span class="c-crest">S</span>
        <b>샘플대학교 디지털혁신사업단</b>
      </div>
      <nav>
        {['홈', '과정 운영', '수강생', '성과 관리', '공지'].map((m, i) => (
          <span class={i === 1 ? 'on' : ''}>{m}</span>
        ))}
      </nav>
    </header>
    <div class="c-body">
      <div class="c-head">
        <b>주간 시간표</b>
        <span>빅데이터 분석 전문가 과정 2기</span>
        <em>11월 4주차</em>
      </div>
      <div class="c-week">
        {['월', '화', '수', '목', '금'].map((d, i) => (
          <div class={i === 4 ? 'c-day today' : 'c-day'}>
            <small>
              {d} <b>{23 + i}</b>
            </small>
            <span class={`c-slot k${i % 3}`}>
              <em>09:00~12:00</em>
              {['Python 기초', 'SQL 실습', '통계 분석', '머신러닝', '팀 프로젝트'][i]}
            </span>
            <span class={`c-slot k${(i + 1) % 3}`}>
              <em>13:00~17:00</em>
              {['시각화', '데이터 정제', '산업체 특강', '모델 평가', '발표 준비'][i]}
            </span>
          </div>
        ))}
      </div>
      <div class="c-foot">
        <div class="c-stat">
          <small>수강생</small>
          <b>28명</b>
        </div>
        <div class="c-stat">
          <small>이번 주 출석률</small>
          <b>97.2%</b>
        </div>
        <div class="c-notice">
          <small>공지</small>
          <span>12월 학사 일정 및 휴강일 안내</span>
        </div>
      </div>
    </div>
  </div>
);

/* D. 미래기술아카데미: icon rail, rounded cards, classroom seat map */
const SEATS = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const Mirae = () => (
  <div class="ws ws-d">
    <aside class="d-rail">
      <span class="d-mark">M</span>
      {['chart', 'door', 'users', 'calendar', 'note'].map((ic, i) => (
        <i class={i === 1 ? 'on' : ''}>
          <Icon name={ic} />
        </i>
      ))}
    </aside>
    <div class="d-main">
      <div class="d-top">
        <b>미래기술아카데미</b>
        <span>연수생 출결 현황</span>
      </div>
      <div class="d-grid">
        <div class="d-card d-big">
          <small>오늘 입실</small>
          <b>
            18<em>/20명</em>
          </b>
          <div class="d-seats">
            {SEATS.map((n, i) => (
              <i class={i === 6 || i === 13 ? '' : 'in'} style={`--i:${i}`}>
                {i === 6 || i === 13 ? '결' : n}
              </i>
            ))}
          </div>
          <div class="d-legend">
            <span class="in">입실 18</span>
            <span>미입실 2</span>
          </div>
        </div>
        <div class="d-card d-rate">
          <small>취업률</small>
          <div class="d-donut" style="--v:72">
            <span>72%</span>
          </div>
        </div>
        <div class="d-card d-list">
          <small>공가 승인 대기</small>
          {[
            ['이연수', '취업 면접'],
            ['박현우', '예비군'],
          ].map(([n, k]) => (
            <span>
              <b>{n}</b>
              <em>{k}</em>
              <i>승인</i>
            </span>
          ))}
        </div>
      </div>
    </div>
  </div>
);

const BRANDS = [
  { key: 'a', name: '한빛디지털훈련원', domain: 'lms.hanbit.ac.kr', color: '#1f4fbf', term: 'KDT', screen: Hanbit },
  { key: 'b', name: '누리 AI 캠퍼스', domain: 'campus.nuri-ai.kr', color: '#0f766e', term: 'AI 캠퍼스', screen: Nuri },
  { key: 'c', name: '샘플대학교 사업단', domain: 'hrd.sample.ac.kr', color: '#6d28d9', term: '대학 사업단', screen: Univ },
  { key: 'd', name: '미래기술아카데미', domain: 'academy.mirae-tech.co.kr', color: '#ea580c', term: '기업 아카데미', screen: Mirae },
];

export const WhiteLabelShowcase = () => (
  <div class="wl2 reveal" data-wl>
    <div class="wl-tabs-row">
    <div class="wl-tabs" role="tablist" aria-label="기관 예시">
      {BRANDS.map((b, i) => (
        <button
          type="button"
          class={i === 0 ? 'wl-tab on' : 'wl-tab'}
          role="tab"
          aria-selected={i === 0 ? 'true' : 'false'}
          data-domain={b.domain}
          style={`--c:${b.color}`}
        >
          <span class="wl-dot"></span>
          <b>{b.name}</b>
          <small>{b.term}</small>
        </button>
      ))}
    </div>
    <button type="button" class="wl-pause" aria-pressed="false" data-wl-pause>
      자동 전환 멈춤
    </button>
    </div>
    <div class="browser">
      <div class="br-bar">
        <span class="br-lights">
          <i></i>
          <i></i>
          <i></i>
        </span>
        <span class="br-url">
          <span class="br-lock"></span>
          <span data-wl-domain>{BRANDS[0].domain}</span>
        </span>
      </div>
      <div class="br-body">
        {BRANDS.map((b, i) => (
          <div class={i === 0 ? 'wl-screen on' : 'wl-screen'} style={`--c:${b.color}`} aria-hidden={i === 0 ? 'false' : 'true'}>
            <b.screen />
          </div>
        ))}
      </div>
    </div>
  </div>
);
