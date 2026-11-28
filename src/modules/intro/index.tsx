/**
 * Service intro deck at /intro
 * 16:9 slides that scale with the window and print one slide per page.
 * The downloadable PDF in public/assets/download/ is exported from /intro?print=1 (see docs/05-modules.md).
 */
import { Hono } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT } from '../../config';
import type { AppEnv } from '../../types';
import { Icon } from '../../views/icons';
import { defineModule } from '../types';
import { mod } from '../../lib/ctx';
import { SeoMeta, siteInfo, type SiteInfo } from '../../lib/seo';
import { PROTECT_SCRIPT } from '../protect';

const web = new Hono<AppEnv>();

const SITE = 'hrd-lms.site';
const PDF = '/assets/download/hrd-lms-kit-intro.pdf';

const Slide: FC<{ n: number; cls?: string; children?: Child; kicker?: string; title?: Child }> = ({ n, cls, children, kicker, title }) => (
  <section class={`slide ${cls ?? ''}`} id={`s${n}`}>
    {title ? <h2>{title}</h2> : null}
    {children}
    <footer class="sf">
      <span class="brand">
        <img src="/assets/img/logo.svg?v=2" alt="" /> HRD 키트
      </span>
      <span>{String(n).padStart(2, '0')}</span>
    </footer>
  </section>
);

const Tile: FC<{ icon: string; t: string; d: string; tone?: string }> = ({ icon, t, d, tone }) => (
  <div class={`tile ${tone ?? ''}`}>
    <span class="ti">
      <Icon name={icon} />
    </span>
    <b>{t}</b>
    <span>{d}</span>
  </div>
);

const Deck: FC<{ print: boolean; site: SiteInfo; protect: boolean }> = ({ print, site, protect }) => (
  <>
    {raw('<!doctype html>')}
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>HRD 키트 서비스 소개 자료 | 훈련행정 LMS</title>
        <SeoMeta
          site={site}
          path="/intro"
          title="HRD 키트 서비스 소개 자료"
          description="KDT, AI 캠퍼스 훈련기관용 출결, 훈련장려금, 수료, 취업 관리 LMS 소개 자료 (PDF 제공)"
        />
        {protect && !print ? <script src={PROTECT_SCRIPT} defer></script> : null}
        <link rel="icon" href="/assets/img/logo.svg?v=2" type="image/svg+xml" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        <link rel="stylesheet" href="/assets/intro.css?v=4" />
      </head>
      <body class={print ? 'deck print' : 'deck'}>
        {print ? null : (
          <header class="deck-bar">
            <a href="/" class="db-brand">
              <img src="/assets/img/logo.svg?v=2" alt="" width="28" height="28" /> HRD 키트 소개 자료
            </a>
            <a class="db-btn" href={PDF} download>
              <Icon name="download" /> PDF 받기
            </a>
          </header>
        )}

        {/* 1. Cover */}
        <Slide n={1} cls="cover">
          <div class="cv-blob a"></div>
          <div class="cv-blob b"></div>
          <img class="cv-logo" src="/assets/img/logo.svg?v=2" alt="" />
          <p class="kicker">오픈소스 훈련행정 LMS</p>
          <h1>
            HRD 키트
          </h1>
          <p class="lead">직업훈련 행정 통합 관리 시스템</p>
          <div class="cv-meta">
            <span>{SITE}</span>
            <span>2026. 11.</span>
          </div>
        </Slide>

        {/* 2. Pain points */}
        <Slide n={2} kicker="Why" title="현행 행정 업무의 문제점">
          <div class="grid3">
            <div class="pain">
              <span class="pi">
                <Icon name="sheet" />
              </span>
              <b>수작업 장려금 산정</b>
              <span>매월 출석부 재집계 필요</span>
            </div>
            <div class="pain">
              <span class="pi warn">
                <Icon name="alert" />
              </span>
              <b>제적 기준 초과 인지 지연</b>
              <span>결석률 20% 초과 후 확인</span>
            </div>
            <div class="pain">
              <span class="pi">
                <Icon name="won" />
              </span>
              <b>LMS 임대 비용 부담</b>
              <span>
                월 <strong>350만~500만 원</strong> 공개 사례
              </span>
            </div>
          </div>
        </Slide>

        {/* 3. How it works */}
        <Slide n={3} kicker="How" title="업무 처리 흐름">
          <div class="flow">
            <div class="fs">
              <span class="fi">
                <Icon name="upload" />
              </span>
              <b>출결 자료</b>
              <span>HRD-Net 내려받기 파일 그대로 사용</span>
            </div>
            <span class="fa" aria-hidden="true"></span>
            <div class="fs hl">
              <span class="fi">
                <Icon name="check" />
              </span>
              <b>자동 판정</b>
              <span>지각, 조퇴, 외출 3회를 결석 1일로 환산</span>
            </div>
            <span class="fa" aria-hidden="true"></span>
            <div class="fs">
              <span class="fi">
                <Icon name="coin" />
              </span>
              <b>장려금, 수료, 취업</b>
              <span>단위기간별 산정</span>
            </div>
            <span class="fa" aria-hidden="true"></span>
            <div class="fs">
              <span class="fi">
                <Icon name="download" />
              </span>
              <b>명단, 출력</b>
              <span>CSV, 출석부, 수료증</span>
            </div>
          </div>
        </Slide>

        {/* 4. Features */}
        <Slide n={4} kicker="Features" title="주요 행정 기능">
          <div class="grid3 tiles">
            <Tile icon="clock" t="출결 자동 판정" d="입퇴실 시각 기준 판정" />
            <Tile icon="coin" t="훈련장려금" d="출석률 80% 기준, 단가, 상한 적용" tone="mint" />
            <Tile icon="award" t="수료와 수료증" d="출석률, 평가 점수 기준 판정" />
            <Tile icon="briefcase" t="취업 관리" d="고시 산식 기준 취업률 산출" tone="mint" />
            <Tile icon="users" t="모집과 선발" d="온라인 지원서 접수, 선발 점수 관리" />
            <Tile icon="palette" t="화이트라벨" d="기관 로고, 색상, 용어" tone="mint" />
          </div>
        </Slide>

        {/* 5. Allowance example */}
        <Slide n={5} kicker="Example" title="훈련장려금 산정 예시">
          <div class="calc">
            <div class="calc-card">
              <span class="cl">단위기간 출석률</span>
              <div class="meter">
                <span style="width:85%"></span>
                <i style="left:80%"></i>
              </div>
              <div class="cm">
                <b>85%</b>
                <span>기준 80% 이상, 지급 대상</span>
              </div>
            </div>
            <div class="eq">
              <div class="eq-box">
                <small>출석 인정</small>
                <b>17일</b>
              </div>
              <span class="op">x</span>
              <div class="eq-box">
                <small>1일 단가</small>
                <b>1만 원</b>
              </div>
              <span class="op">=</span>
              <div class="eq-box hl">
                <small>훈련장려금</small>
                <b>17만 원</b>
              </div>
            </div>
            <p class="note">KDT 기준 예시. 단가와 기준은 운영 기준 화면에서 변경 가능</p>
          </div>
        </Slide>

        {/* 6. Roles */}
        <Slide n={6} kicker="Roles" title="역할별 화면 구성">
          <div class="grid3">
            <div class="role">
              <img src="/assets/img/role-admin.webp?v=1" alt="" />
              <b>관리자</b>
              <span class="chips">
                <i>운영 현황</i>
                <i>장려금</i>
                <i>브랜드</i>
              </span>
            </div>
            <div class="role">
              <img src="/assets/img/role-teacher.webp?v=1" alt="" />
              <b>강사</b>
              <span class="chips">
                <i>출결 입력</i>
                <i>훈련일지</i>
                <i>평가</i>
              </span>
            </div>
            <div class="role">
              <img src="/assets/img/role-trainee.webp?v=1" alt="" />
              <b>교육생</b>
              <span class="chips">
                <i>입실</i>
                <i>출석률</i>
                <i>공가 신청</i>
              </span>
            </div>
          </div>
        </Slide>

        {/* 7. Modules */}
        <Slide n={7} kicker="Modules" title="기능 모듈 구성">
          <div class="mods">
            <div class="mod-col">
              <span class="mod-h">기본</span>
              {['과정', '명부', '출결', '포털', '설정'].map((m) => (
                <span class="mod core">{m}</span>
              ))}
            </div>
            <span class="plus" aria-hidden="true">
              +
            </span>
            <div class="mod-col wide">
              <span class="mod-h">선택</span>
              <div class="mod-grid">
                {['모집', '공가', '장려금', '평가', '수료', '취업', '상담', '훈련일지', '공지', '자가 입퇴실', '공공 API'].map((m, i) => (
                  <span class={`mod ${i % 3 === 2 ? 'off' : 'on'}`}>{m}</span>
                ))}
              </div>
            </div>
          </div>
          <p class="note">기관별 사용 여부 설정, 배포 시 기능 제외 가능</p>
        </Slide>

        {/* 8. White-label */}
        <Slide n={8} kicker="White-label" title="기관별 화이트라벨">
          <div class="wl">
            {[
              ['#1f4fbf', '한빛디지털훈련원', '훈련생'],
              ['#0f766e', '누리 AI 캠퍼스', '교육생'],
              ['#9333ea', '샘플대학교 사업단', '수강생'],
            ].map(([c, n, t]) => (
              <div class="wl-card" style={`--c:${c}`}>
                <div class="wl-top">
                  <span class="wl-logo"></span>
                  <b>{n}</b>
                </div>
                <div class="wl-body">
                  <span class="wl-pill">{t} 명부</span>
                  <span class="wl-bar" style="width:86%"></span>
                  <span class="wl-bar" style="width:64%"></span>
                  <span class="wl-bar" style="width:92%"></span>
                  <span class="wl-bar" style="width:72%"></span>
                  <span class="wl-tiles">
                    <i></i>
                    <i></i>
                    <i></i>
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p class="note">기관별 도메인, 로고, 색상, 화면 용어 설정</p>
        </Slide>

        {/* 9. Public APIs */}
        <Slide n={9} kicker="Integrations" title="공공기관 API 연동">
          <div class="apis">
            <div class="hub">
              <img src="/assets/img/logo.svg?v=2" alt="" />
              <b>HRD 키트</b>
            </div>
            {[
              ['door', 'HRD-Net', '공식 출결과 대조'],
              ['search', '고용24', '훈련과정 불러오기'],
              ['briefcase', '고용24', '채용정보 조회'],
              ['calendar', '한국천문연구원', '공휴일 반영'],
              ['building', '국세청', '취업처 사업자 확인'],
              ['award', 'Q-Net', '자격시험 일정'],
            ].map(([ic, who, what], i) => (
              <div class={`api a${i}`}>
                <span class="ai">
                  <Icon name={ic} />
                </span>
                <small>{who}</small>
                <b>{what}</b>
              </div>
            ))}
          </div>
          <p class="note">공식 출결 및 수료 보고는 HRD-Net(고용24)에서 처리, 키트는 사전 점검 및 자료 준비 지원</p>
        </Slide>

        {/* 10. Adoption */}
        <Slide n={10} kicker="Start" title="도입 절차">
          <div class="steps">
            <div class="step">
              <span class="sn">1</span>
              <span class="si">
                <Icon name="cloud" />
              </span>
              <b>설치</b>
              <span>Docker, Windows 서버, Cloudflare 중 선택</span>
            </div>
            <div class="step">
              <span class="sn">2</span>
              <span class="si">
                <Icon name="shield" />
              </span>
              <b>초기 설정</b>
              <span>기관명, 관리자 계정 등록</span>
            </div>
            <div class="step">
              <span class="sn">3</span>
              <span class="si">
                <Icon name="rocket" />
              </span>
              <b>운영 개시</b>
              <span>과정, 명부 등록 후 사용</span>
            </div>
          </div>
          <div class="cost">
            <div>
              <b>0원</b>
              <span>기본 운영비 (Cloudflare 무료 요금제 기준)</span>
            </div>
            <div>
              <b>MIT</b>
              <span>소스코드 공개, 수정 및 재배포 가능</span>
            </div>
          </div>
        </Slide>

        {/* 11. CTA */}
        <Slide n={11} cls="cta">
          <div class="cv-blob a"></div>
          <h2>체험 및 도입 안내</h2>
          <p class="lead">관리자, 강사, 교육생 화면별 단계 안내 제공</p>
          <div class="links">
            <span>
              <Icon name="link" /> {SITE}
            </span>
            <span>
              <Icon name="git" /> {PRODUCT.repo.replace('https://', '')}
            </span>
          </div>
        </Slide>
      </body>
    </html>
  </>
);

web.get('/intro', (c) => c.html(<Deck print={c.req.query('print') === '1'} site={siteInfo(c)} protect={mod(c, 'protect')} />));

export default defineModule({
  key: 'intro',
  label: '서비스 소개 자료',
  desc: '/intro 소개 슬라이드와 PDF 내려받기',
  web,
});
