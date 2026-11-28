/** Service introduction page (shown on "/" in demo mode) */
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT } from '../config';
import { Icon } from './icons';
import { WhiteLabelShowcase } from './whitelabel';
import { SeoMeta, SITE_DESC, type SiteInfo } from '../lib/seo';
import { PROTECT_SCRIPT } from '../modules/protect';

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
      <img src="/assets/img/logo.svg?v=2" alt="" />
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

/* ---------- Page ---------- */

const ROLES = [
  { role: 'admin', name: '관리자', img: 'role-admin', steps: [['chart', '운영 현황'], ['coin', '장려금'], ['palette', '브랜드'], ['award', '수료']], tone: 'blue' },
  { role: 'instructor', name: '강사', img: 'role-teacher', steps: [['check', '출결 입력'], ['note', '훈련일지'], ['pen', '평가']], tone: 'mint' },
  { role: 'trainee', name: '교육생', img: 'role-trainee', steps: [['door', '입실'], ['chart', '출석률'], ['note', '공가 신청']], tone: 'violet' },
];

export const Landing: FC<{ demo: boolean; site: SiteInfo; protect: boolean }> = ({ demo, site, protect }) => (
  <>
    {raw('<!doctype html>')}
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>HRD 키트 | KDT, AI 캠퍼스 훈련행정 LMS</title>
        <SeoMeta site={site} path="/" title="HRD 키트 | KDT, AI 캠퍼스 훈련행정 LMS" description={SITE_DESC} home />
        <link rel="icon" href="/assets/img/logo.svg?v=2" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png?v=2" />
        {protect ? <script src={PROTECT_SCRIPT} defer></script> : null}
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        <link rel="stylesheet" href="/assets/landing.css?v=8" />
        <script src="/assets/js-flag.js"></script>
        <script src="/assets/landing.js?v=3" defer></script>
      </head>
      <body class="lp">
        <header class="lp-head">
          <a href="/" class="lp-brand">
            <img src="/assets/img/logo.svg?v=2" alt="" width="32" height="32" />
            <span>HRD 키트</span>
          </a>
          <nav>
            <a href="#features">기능</a>
            <a href="#tour">체험</a>
            <a href="#brand">화이트라벨</a>
            <a href="/intro">소개 자료</a>
            <a href="/download">설치</a>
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
              직업훈련 행정
              <br />
              통합 관리 시스템
            </h1>
            <p>KDT, AI 캠퍼스, 국민내일배움카드 과정의 출결, 훈련장려금, 수료, 취업 관리 일원화</p>
            <div class="cta">
              <a href="#tour" class="lp-btn">
                체험하기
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
              <Icon name="check" /> 수료 자동 판정
            </span>
            <span class="float-tag t2">
              <Icon name="coin" /> 훈련장려금 자동 산정
            </span>
          </div>
        </section>

        {/* Features */}
        <section class="features" id="features">
          <h2 class="reveal">주요 기능</h2>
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
              ['f1', 'clock', '출결 자동 판정', '입퇴실 시각 기준\n지각, 조퇴, 결석 자동 판정'],
              ['f2', 'coin', '훈련장려금 자동 산정', '단위기간별 출석률,\n지급 대상, 지급액 산정'],
              ['f3', 'award', '수료 및 취업 관리', '수료 판정, 수료증 발급,\n취업률 산출'],
              ['f4', 'palette', '기관별 브랜드 적용', '기관 로고, 색상,\n화면 용어 설정'],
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

        {/* Training lifecycle flow */}
        <section class="flow" aria-label="훈련 행정 흐름">
          <div class="flow-track reveal" role="list">
            <span class="flow-line" aria-hidden="true">
              <i></i>
            </span>
            {[
              ['users', '모집'],
              ['clock', '출결'],
              ['coin', '장려금'],
              ['award', '수료'],
              ['briefcase', '취업'],
            ].map(([ic, t], i) => (
              <div class="flow-step" role="listitem" style={`--i:${i}`}>
                <span class="flow-ico">
                  <Icon name={ic} />
                </span>
                <span>{t}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Tutorials */}
        <section class="tour" id="tour">
          <h2 class="reveal">역할별 기능 체험</h2>
          <p class="sub reveal">관리자, 강사, 교육생 화면별 단계 안내 제공</p>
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
                  체험 시작
                </button>
              </form>
            ))}
          </div>
          <div class="more-acct reveal">
            <form method="post" action="/login/demo">
              <input type="hidden" name="login_id" value="nuri-admin" />
              <button class="link">다른 기관(누리 AI 캠퍼스) 화면 보기</button>
            </form>
            <form method="post" action="/login/demo">
              <input type="hidden" name="login_id" value="demo-super" />
              <button class="link">플랫폼 관리자 화면 보기</button>
            </form>
          </div>
        </section>

        {/* White-label */}
        <section class="brand" id="brand">
          <h2 class="reveal">기관별 화면 구성</h2>
          <p class="sub reveal">기관별 도메인, 로고, 화면 배치, 용어 적용</p>
          <WhiteLabelShowcase />
        </section>

        {/* CTA */}
        <section class="cta-band">
          <div class="reveal">
            <h2>기관 서버 및 클라우드 배포 지원</h2>
            <p>Docker, Windows 서버, Cloudflare 배포 지원. 소스코드 공개(MIT)</p>
            <div class="cta">
              <a href="/download" class="lp-btn light">
                <Icon name="download" /> 설치 패키지
              </a>
              <a href={`https://deploy.workers.cloudflare.com/?url=${PRODUCT.repo}`} class="lp-btn ghost-light" rel="noopener">
                <Icon name="cloud" /> Cloudflare 배포
              </a>
              <a href={PRODUCT.repo} class="lp-btn ghost-light" rel="noopener">
                <Icon name="git" /> GitHub
              </a>
              <a href="/assets/download/hrd-lms-kit-intro.pdf" class="lp-btn ghost-light" download>
                <Icon name="download" /> 소개 자료 PDF
              </a>
            </div>
          </div>
        </section>

        <footer class="lp-foot">
          <span>
            {PRODUCT.name} v{PRODUCT.version}, MIT License
          </span>
          <span>데모 자료는 모두 가상 자료이며 매일 04시(KST) 초기화</span>
        </footer>
      </body>
    </html>
  </>
);
