/** Service introduction page (shown on "/" in demo mode) */
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT } from '../config';

/* ---------- Device mockups ---------- */

const Phone: FC<{ children?: Child; cls?: string; delay?: number }> = ({ children, cls, delay }) => (
  <div class={`phone ${cls ?? ''}`} style={delay ? `--d:${delay}s` : undefined}>
    <div class="phone-notch"></div>
    <div class="phone-screen">{children}</div>
  </div>
);

const Bar: FC<{ w: number; tone?: string }> = ({ w, tone }) => <span class={`bar ${tone ?? ''}`} style={`--w:${w}%`}></span>;

const Chip: FC<{ t: string; tone: string }> = ({ t, tone }) => <span class={`chip ${tone}`}>{t}</span>;

const Ring: FC<{ v: number; label?: string }> = ({ v, label }) => (
  <div class="ring" style={`--v:${v}`}>
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15.9" class="ring-bg" />
      <circle cx="18" cy="18" r="15.9" class="ring-fg" />
    </svg>
    <span>{label ?? `${v}%`}</span>
  </div>
);

const ScreenDashboard = () => (
  <div class="scr">
    <div class="scr-top">
      <img src="/assets/img/logo.svg" alt="" />
      <b>운영 현황</b>
    </div>
    <div class="tiles">
      <div class="tile">
        <small>재적</small>
        <strong>20</strong>
      </div>
      <div class="tile">
        <small>출석률</small>
        <strong>95%</strong>
      </div>
      <div class="tile warn">
        <small>위험</small>
        <strong>2</strong>
      </div>
    </div>
    <div class="spark">
      {[42, 66, 58, 80, 72, 90, 84, 96].map((h, i) => (
        <i style={`--h:${h}%;--i:${i}`}></i>
      ))}
    </div>
    <div class="rows">
      <Bar w={92} />
      <Bar w={78} />
      <Bar w={64} tone="r" />
    </div>
  </div>
);

const ScreenAttendance = () => (
  <div class="scr">
    <div class="scr-top">
      <b>일일 출결</b>
      <span class="pill">11. 27.</span>
    </div>
    {[
      ['홍서윤', '출석', 'g'],
      ['박건우', '지각', 'y'],
      ['최서윤', '출석', 'g'],
      ['강도윤', '결석', 'r'],
      ['정하은', '공가', 'b'],
      ['윤지호', '출석', 'g'],
    ].map(([n, s, t]) => (
      <div class="person">
        <span class="avatar">{n.slice(0, 1)}</span>
        <span class="pname">{n}</span>
        <Chip t={s} tone={t} />
      </div>
    ))}
    <div class="fab">저장</div>
  </div>
);

const ScreenAllowance = () => (
  <div class="scr">
    <div class="scr-top">
      <b>훈련장려금</b>
      <span class="pill">2차</span>
    </div>
    <div class="money">
      <small>1인 최대</small>
      <strong>200,000원</strong>
    </div>
    <Ring v={86} />
    <div class="rows">
      <div class="row-line">
        <span>지급 대상</span>
        <b>21명</b>
      </div>
      <div class="row-line">
        <span>미달</span>
        <b class="r">3명</b>
      </div>
    </div>
  </div>
);

const ScreenPortal = () => (
  <div class="scr portal">
    <div class="scr-top">
      <b>홍서윤 님</b>
    </div>
    <div class="checkin">
      <span class="pulse"></span>
      입실
    </div>
    <Ring v={93} label="93.4%" />
    <div class="rows">
      <Bar w={100} />
      <Bar w={90} />
      <Bar w={90} />
    </div>
  </div>
);

/* ---------- Icons ---------- */

const Icon: FC<{ name: string }> = ({ name }) => {
  const p: Record<string, string> = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path d="M9 9.5c0-1 1.3-1.8 3-1.8s3 .8 3 1.8-1.3 1.6-3 2-3 1-3 2 1.3 1.8 3 1.8 3-.8 3-1.8M12 6v12"/>',
    award: '<circle cx="12" cy="9" r="5"/><path d="M8.5 13.5L7 21l5-2.5 5 2.5-1.5-7.5"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.7-4-8.5-9-8.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4zM14 6l3 3"/>',
    door: '<path d="M5 21V4a1 1 0 011-1h9l4 2v16M5 21h14M14 12h.01"/>',
    note: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    git: '<path d="M9 19c-4 1.5-4-2-6-2.5M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 00-6 0C6.8 2.8 5.8 3.1 5.8 3.1a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004.4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
    cloud: '<path d="M7 18h10a4 4 0 000-8 6 6 0 00-11.5 1.5A3.5 3.5 0 007 18z"/>',
  };
  // Hono JSX does not accept dangerouslySetInnerHTML on <svg>, so emit the markup directly (static strings only)
  return raw(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${p[name] ?? ''}</svg>`);
};

/* ---------- Page ---------- */

const ROLES = [
  { role: 'admin', name: '관리자', img: 'role-admin', steps: [['chart', '운영 현황'], ['coin', '장려금'], ['palette', '브랜드'], ['award', '수료']], tone: 'blue' },
  { role: 'instructor', name: '강사', img: 'role-teacher', steps: [['check', '출결 입력'], ['note', '훈련일지'], ['pen', '평가']], tone: 'mint' },
  { role: 'trainee', name: '교육생', img: 'role-trainee', steps: [['door', '입실'], ['chart', '출석률'], ['note', '공가 신청']], tone: 'violet' },
];

export const Landing: FC<{ demo: boolean }> = ({ demo }) => (
  <>
    {raw('<!doctype html>')}
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>HRD 키트 | 훈련행정 LMS</title>
        <meta name="description" content="출결, 훈련장려금, 수료, 취업 행정을 처리하는 오픈소스 LMS" />
        <link rel="icon" href="/assets/img/logo.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        <link rel="stylesheet" href="/assets/landing.css?v=1" />
        <script src="/assets/landing.js?v=1" defer></script>
      </head>
      <body class="lp">
        <header class="lp-head">
          <a href="/" class="lp-brand">
            <img src="/assets/img/logo.svg" alt="" width="32" height="32" />
            <span>HRD 키트</span>
          </a>
          <nav>
            <a href="#features">기능</a>
            <a href="#tour">체험</a>
            <a href="#brand">화이트라벨</a>
            <a href={PRODUCT.repo} rel="noopener">
              GitHub
            </a>
          </nav>
          <a href="#tour" class="lp-btn sm">
            체험하기
          </a>
        </header>

        {/* Hero */}
        <section class="hero">
          <div class="blob b1" aria-hidden="true"></div>
          <div class="blob b2" aria-hidden="true"></div>
          <div class="hero-text reveal">
            <span class="eyebrow">오픈소스 훈련행정 LMS</span>
            <h1>
              훈련행정의 기준이 되는
              <br />
              <em>HRD 키트</em>
            </h1>
            <p>출결부터 장려금, 수료, 취업까지 한 곳에서</p>
            <div class="cta">
              <a href="#tour" class="lp-btn">
                역할별 체험 시작
              </a>
              <a href={PRODUCT.repo} class="lp-btn ghost" rel="noopener">
                <Icon name="git" /> 소스코드
              </a>
            </div>
          </div>
          <div class="devices">
            <Phone cls="float reveal" delay={0}>
              <ScreenDashboard />
            </Phone>
            <Phone cls="float reveal" delay={0.15}>
              <ScreenAttendance />
            </Phone>
            <Phone cls="float reveal" delay={0.3}>
              <ScreenAllowance />
            </Phone>
            <Phone cls="float reveal" delay={0.45}>
              <ScreenPortal />
            </Phone>
            <span class="float-tag t1">
              <Icon name="check" /> 80% 자동 판정
            </span>
            <span class="float-tag t2">
              <Icon name="coin" /> 장려금 자동 산정
            </span>
          </div>
        </section>

        {/* Features */}
        <section class="features" id="features">
          <p class="kicker reveal">Service Features</p>
          <h2 class="reveal">HRD 키트의 주요 기능을 확인해 보세요!</h2>
          <div class="feat-stage">
            <div class="feat-phones">
              <Phone cls="tilt-l reveal">
                <ScreenAttendance />
              </Phone>
              <Phone cls="tilt-r reveal" delay={0.2}>
                <ScreenAllowance />
              </Phone>
            </div>
            {[
              ['f1', 'clock', '출결 자동 판정', '입퇴실 시각만 올리면\n지각, 조퇴, 결석을 판정해요.'],
              ['f2', 'coin', '장려금 자동 산정', '단위기간 출석률과\n지급 대상을 바로 계산해요.'],
              ['f3', 'award', '수료와 취업 관리', '수료 판정, 수료증, 취업률을\n한 번에 정리해요.'],
              ['f4', 'palette', '우리 기관 브랜드로', '로고, 색상, 용어를\n기관에 맞게 바꿔요.'],
            ].map(([k, ic, t, d]) => (
              <div class={`callout ${k} reveal`}>
                <span class="dot-line" aria-hidden="true"></span>
                <span class="callout-ico">
                  <Icon name={ic} />
                </span>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Numbers */}
        <section class="numbers">
          {[
            ['49', '', '행정 요건 분석'],
            ['3', '개', '역할별 튜토리얼'],
            ['0', '원', '기본 운영비'],
            ['1', '번', '버튼으로 배포'],
          ].map(([n, u, l]) => (
            <div class="num reveal">
              <strong>
                <span class="count" data-to={n}>
                  0
                </span>
                {u}
              </strong>
              <span>{l}</span>
            </div>
          ))}
        </section>

        {/* Tutorials */}
        <section class="tour" id="tour">
          <p class="kicker reveal">Try it</p>
          <h2 class="reveal">직접 따라 해 보세요</h2>
          <p class="sub reveal">역할을 고르면 화면 위에서 하나씩 안내해 드려요</p>
          <div class="role-grid">
            {ROLES.map((r, i) => (
              <form method="post" action="/tour/start" class={`role-card ${r.tone} reveal`} style={`--d:${i * 0.12}s`}>
                <input type="hidden" name="role" value={r.role} />
                <div class="role-art">
                  <img src={`/assets/img/${r.img}.webp?v=1`} alt="" loading="lazy" />
                </div>
                <h3>{r.name}</h3>
                <ol class="steps">
                  {r.steps.map(([ic, t], j) => (
                    <li style={`--j:${j}`}>
                      <Icon name={ic} />
                      <span>{t}</span>
                    </li>
                  ))}
                </ol>
                <button class="lp-btn block" disabled={!demo}>
                  체험 시작 <span class="arrow" aria-hidden="true"></span>
                </button>
              </form>
            ))}
          </div>
          <div class="more-acct reveal">
            <form method="post" action="/login/demo">
              <input type="hidden" name="login_id" value="nuri-admin" />
              <button class="link">다른 기관(누리 AI 캠퍼스)으로 보기</button>
            </form>
            <form method="post" action="/login/demo">
              <input type="hidden" name="login_id" value="demo-super" />
              <button class="link">플랫폼 관리자로 보기</button>
            </form>
          </div>
        </section>

        {/* White-label */}
        <section class="brand" id="brand">
          <p class="kicker reveal">White-label</p>
          <h2 class="reveal">기관마다 다른 모습으로</h2>
          <div class="wl reveal" data-wl>
            <div class="wl-swatches" role="tablist" aria-label="브랜드 예시">
              <button class="sw on" data-c="#1f4fbf" data-n="한빛디지털훈련원" data-t="훈련생" style="--c:#1f4fbf" aria-label="한빛"></button>
              <button class="sw" data-c="#0f766e" data-n="누리 AI 캠퍼스" data-t="교육생" style="--c:#0f766e" aria-label="누리"></button>
              <button class="sw" data-c="#9333ea" data-n="샘플대학교 사업단" data-t="수강생" style="--c:#9333ea" aria-label="샘플대학교"></button>
              <button class="sw" data-c="#ea580c" data-n="미래기술아카데미" data-t="연수생" style="--c:#ea580c" aria-label="미래기술"></button>
            </div>
            <div class="laptop">
              <div class="lt-screen">
                <aside class="lt-side">
                  <span class="lt-logo"></span>
                  <i></i>
                  <i class="on"></i>
                  <i></i>
                  <i></i>
                  <i></i>
                </aside>
                <div class="lt-main">
                  <div class="lt-top">
                    <b data-wl-name>한빛디지털훈련원</b>
                    <span class="lt-pill">
                      <span data-wl-term>훈련생</span> 명부
                    </span>
                  </div>
                  <div class="lt-tiles">
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                  <div class="lt-grid">
                    <div class="lt-rows">
                      <Bar w={88} />
                      <Bar w={72} />
                      <Bar w={95} />
                      <Bar w={60} />
                    </div>
                    <div class="lt-chart">
                      {[55, 80, 65, 92, 74, 88].map((h, i) => (
                        <i style={`--h:${h}%;--i:${i}`}></i>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div class="lt-base"></div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section class="cta-band">
          <div class="reveal">
            <h2>우리 기관에 바로 배포해 보세요</h2>
            <p>소스 공개, 무료 요금제로 시작</p>
            <div class="cta">
              <a href={`https://deploy.workers.cloudflare.com/?url=${PRODUCT.repo}`} class="lp-btn light" rel="noopener">
                <Icon name="cloud" /> Cloudflare에 배포
              </a>
              <a href={PRODUCT.repo} class="lp-btn ghost-light" rel="noopener">
                <Icon name="git" /> GitHub
              </a>
            </div>
          </div>
        </section>

        <footer class="lp-foot">
          <span>
            {PRODUCT.name} v{PRODUCT.version}, MIT License
          </span>
          <span>데모 자료는 모두 가상이며 매일 04시 초기화</span>
        </footer>
      </body>
    </html>
  </>
);
