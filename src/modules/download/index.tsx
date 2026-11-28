/**
 * Install package builder (public product site only, DEMO_MODE true)
 *
 *   /download              choose program, scale, install method and features
 *   /download/package.zip  the custom package (compose, .env, installer, README, optional Dockerfile)
 *   /install.sh            default Linux installer:   curl -fsSL https://<site>/install.sh | sudo bash
 *   /install.ps1           default Windows installer: irm https://<site>/install.ps1 | iex
 *
 * Templates: src/deploy/templates.ts (also used to write the files in the repository).
 */
import { Hono } from 'hono';
import type { FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { randomToken } from '../../lib/auth';
import { SeoMeta, siteInfo, type SiteInfo } from '../../lib/seo';
import { mod } from '../../lib/ctx';
import type { AppEnv } from '../../types';
import { Icon } from '../../views/icons';
import {
  DEFAULTS,
  IMAGE,
  PROGRAMS,
  REPO,
  TIERS,
  caddyFile,
  clean,
  cloudflareSh,
  composeFile,
  customDockerfile,
  envFile,
  installPs1,
  installSh,
  packageReadme,
  wranglerJsonc,
  type PackageOptions,
  type Target,
} from '../../deploy/templates';
import { zip, type ZipEntry } from '../../deploy/zip';
import { PROTECT_SCRIPT } from '../protect';
import { defineModule } from '../types';
import { AVAILABLE_MODULES } from '../index';

const web = new Hono<AppEnv>();

const optional = () => AVAILABLE_MODULES.filter((m) => !m.core && m.key !== 'download');
const labels = () => Object.fromEntries(AVAILABLE_MODULES.map((m) => [m.key, m.label]));

/** Alphanumeric token (the setup screen and installers accept letters and digits) */
const token = () => randomToken(24).replace(/[^a-z0-9]/gi, '').slice(0, 32);

function optionsFrom(q: Record<string, string | undefined>): PackageOptions {
  const known = new Set(optional().map((m) => m.key));
  const picked = (q.modules ?? '').split(',').filter((m) => known.has(m));
  return clean({
    target: (q.target as Target) || 'docker',
    preset: q.preset ?? '',
    modules: picked.length === known.size ? [] : picked,
    domain: q.domain ?? '',
    email: q.email ?? '',
    port: Number(q.port) || 8080,
    scale: q.scale ?? 's',
    setupToken: token(),
    customImage: q.custom === '1',
  });
}

export function packageFiles(o: PackageOptions): ZipEntry[] {
  const dir = 'hrd-lms-package/';
  // BOM so Notepad on older Windows opens the Korean text correctly
  const readme = '\uFEFF' + packageReadme(o, labels());
  if (o.target === 'windows')
    return [
      { name: `${dir}README.txt`, data: readme.replace(/\n/g, '\r\n') },
      { name: `${dir}.env`, data: envFile(o) },
      { name: `${dir}install.ps1`, data: '\uFEFF' + installPs1(o).replace(/\r?\n/g, '\r\n') },
    ];
  if (o.target === 'cloudflare')
    return [
      { name: `${dir}README.txt`, data: readme },
      { name: `${dir}wrangler.jsonc`, data: wranglerJsonc(o) },
      { name: `${dir}deploy-cloudflare.sh`, data: cloudflareSh(o), executable: true },
    ];
  const files: ZipEntry[] = [
    { name: `${dir}README.txt`, data: readme },
    { name: `${dir}install.sh`, data: installSh(o), executable: true },
    { name: `${dir}.env`, data: envFile(o) },
    { name: `${dir}docker-compose.yml`, data: composeFile(o) },
    { name: `${dir}Caddyfile`, data: caddyFile() },
  ];
  if (o.customImage) files.push({ name: `${dir}Dockerfile`, data: customDockerfile(o) });
  return files;
}

const demoOnly = (c: { get: (k: 'demo') => boolean }) => c.get('demo');

web.get('/download/package.zip', (c) => {
  if (!demoOnly(c)) return c.notFound();
  const o = optionsFrom(c.req.query());
  const body = zip(packageFiles(o));
  return c.body(body, 200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="hrd-lms-${o.target}-package.zip"`,
    'Cache-Control': 'no-store',
  });
});

web.get('/install.sh', (c) =>
  demoOnly(c) ? c.body(installSh(DEFAULTS), 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' }) : c.notFound(),
);
web.get('/install.ps1', (c) =>
  demoOnly(c) ? c.body('\uFEFF' + installPs1(DEFAULTS).replace(/\r?\n/g, '\r\n'), 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' }) : c.notFound(),
);

/* ---------- Builder page ---------- */

const Code: FC<{ text: string }> = ({ text }) => (
  <div class="dl-code" data-allow-copy>
    <code>{text}</code>
    <button type="button" class="dl-copy" data-copy={text} aria-label="복사">
      복사
    </button>
  </div>
);

const Page: FC<{ site: SiteInfo; protect: boolean }> = ({ site, protect }) => {
  const host = new URL(site.url).host;
  const opts = optional();
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="ko">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>설치 패키지 받기 | HRD 키트</title>
          <SeoMeta
            site={site}
            path="/download"
            title="HRD 키트 설치 패키지"
            description="훈련기관 서버에 HRD 키트를 설치하는 Docker, Windows, Cloudflare 설치 파일과 과정별 권장 서버 사양"
          />
          <link rel="icon" href="/assets/img/logo.svg?v=2" type="image/svg+xml" />
          <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
          <link rel="stylesheet" href="/assets/download.css?v=2" />
          <script src="/assets/download.js?v=1" defer></script>
          {protect ? <script src={PROTECT_SCRIPT} defer></script> : null}
        </head>
        <body class="dl">
          <header class="dl-head">
            <a href="/" class="dl-brand">
              <img src="/assets/img/logo.svg?v=2" alt="" width="28" height="28" />
              HRD 키트
            </a>
            <nav>
              <a href="/">서비스 소개</a>
              <a href="/intro">소개 자료</a>
              <a href={REPO} rel="noopener">
                GitHub
              </a>
            </nav>
          </header>

          <main class="dl-main">
            <h1>설치 패키지</h1>
            <p class="dl-lead">운영 과정, 규모, 설치 방식을 고르면 기관에 맞춘 설치 파일을 만들어 드립니다.</p>

            <form class="dl-grid" method="get" action="/download/package.zip" id="dl-form">
              <div class="dl-form">
                <fieldset>
                  <legend>1. 설치 방식</legend>
                  <div class="dl-choices">
                    {(
                      [
                        ['docker', 'Linux 서버 (Docker)', 'Ubuntu, Rocky Linux 등. 가장 권장'],
                        ['windows', 'Windows 서버', 'Docker Desktop 또는 Node.js로 실행'],
                        ['cloudflare', 'Cloudflare', '서버 없이 Workers와 D1로 운영'],
                      ] as [Target, string, string][]
                    ).map(([v, t, d], i) => (
                      <label class="dl-choice">
                        <input type="radio" name="target" value={v} checked={i === 0} />
                        <b>{t}</b>
                        <small>{d}</small>
                      </label>
                    ))}
                  </div>
                  <label class="dl-check" data-for="docker">
                    <input type="checkbox" name="custom" value="1" /> 설정을 담은 맞춤 Docker 이미지로 빌드 (Dockerfile 포함)
                  </label>
                </fieldset>

                <fieldset>
                  <legend>2. 운영 과정</legend>
                  <select name="preset">
                    <option value="">설치 후 선택</option>
                    {PROGRAMS.filter((p) => p.key).map((p) => (
                      <option value={p.key}>{p.label}</option>
                    ))}
                  </select>
                  <p class="dl-hint">훈련장려금, 특별훈련수당 기준이 이 유형으로 설정됨. 설치 후 정책 화면에서 바꿀 수 있음</p>
                </fieldset>

                <fieldset>
                  <legend>3. 규모 (동시에 재적 중인 교육생)</legend>
                  <div class="dl-choices four">
                    {TIERS.map((t, i) => (
                      <label class="dl-choice">
                        <input type="radio" name="scale" value={t.key} checked={i === 0} />
                        <b>{t.trainees}</b>
                        <small>{t.example}</small>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend>4. 기능</legend>
                  <p class="dl-hint">기본 기능(과정, 교육생, 출결, 교육생 화면, 설정)은 항상 포함</p>
                  <div class="dl-mods">
                    {opts.map((m) => (
                      <label class="dl-check">
                        <input type="checkbox" data-mod={m.key} checked data-requires={(m.requires ?? []).join(',')} />
                        <span>
                          <b>{m.label}</b>
                          <small>{m.desc}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                  <input type="hidden" name="modules" value={opts.map((m) => m.key).join(',')} />
                </fieldset>

                <fieldset>
                  <legend>5. 접속 주소 (선택)</legend>
                  <div class="dl-row">
                    <label>
                      <span>도메인</span>
                      <input name="domain" placeholder="lms.example.ac.kr" maxlength={253} autocomplete="off" />
                    </label>
                    <label data-for="docker">
                      <span>인증서 안내 메일</span>
                      <input name="email" type="email" placeholder="admin@example.ac.kr" maxlength={254} autocomplete="off" />
                    </label>
                    <label data-for="docker windows">
                      <span>포트</span>
                      <input name="port" type="number" min={1} max={65535} value="8080" />
                    </label>
                  </div>
                  <p class="dl-hint">도메인을 넣으면 Docker 설치에서 HTTPS 인증서가 자동 발급됨. 비워 두면 서버 IP와 포트로 접속</p>
                </fieldset>
              </div>

              <aside class="dl-side">
                <div class="dl-card">
                  <h2>권장 서버 사양</h2>
                  <dl class="dl-spec">
                    <div>
                      <dt>CPU</dt>
                      <dd data-spec="cpu">{TIERS[0].cpu}</dd>
                    </div>
                    <div>
                      <dt>메모리</dt>
                      <dd data-spec="ram">{TIERS[0].ram}</dd>
                    </div>
                    <div>
                      <dt>디스크</dt>
                      <dd data-spec="disk">{TIERS[0].disk}</dd>
                    </div>
                  </dl>
                  <p class="dl-note" data-spec="note">{TIERS[0].note}</p>
                  <p class="dl-note" data-cloudflare hidden>
                    Cloudflare는 서버 사양을 고를 필요가 없음. 무료 요금제는 로그인 시 CPU 한도(10ms)에 걸릴 수 있어 교육생이 많으면 유료 요금제(월 5달러부터) 권장
                  </p>
                  <h3>포함 파일</h3>
                  <ul class="dl-files" data-files></ul>
                  <button class="dl-btn" type="submit">
                    <Icon name="download" /> 설치 패키지 받기
                  </button>
                  <p class="dl-note">설치 토큰은 내려받을 때마다 새로 만들어짐. 압축을 풀어 README.txt 부터 확인</p>
                </div>
              </aside>
            </form>

            <section class="dl-section">
              <h2>바로 설치</h2>
              <div class="dl-quick">
                <div>
                  <h3>Linux 서버</h3>
                  <Code text={`curl -fsSL https://${host}/install.sh | sudo bash`} />
                </div>
                <div>
                  <h3>Windows 서버 (관리자 PowerShell)</h3>
                  <Code text={`irm https://${host}/install.ps1 | iex`} />
                </div>
                <div>
                  <h3>Docker 한 줄 실행</h3>
                  <Code text={`docker run -d --name hrd-lms -p 8080:8080 -v hrd-data:/data -e SETUP_TOKEN=원하는토큰 ${IMAGE}`} />
                </div>
              </div>
            </section>

            <section class="dl-section">
              <h2>규모별 권장 사양</h2>
              <div class="dl-table">
                <table>
                  <thead>
                    <tr>
                      <th>구분</th>
                      <th>동시 재적 교육생</th>
                      <th>예시</th>
                      <th>CPU</th>
                      <th>메모리</th>
                      <th>디스크</th>
                      <th>비고</th>
                    </tr>
                  </thead>
                  <tbody>
                    {TIERS.map((t) => (
                      <tr>
                        <td>{t.label}</td>
                        <td>{t.trainees}</td>
                        <td>{t.example}</td>
                        <td>{t.cpu}</td>
                        <td>{t.ram}</td>
                        <td>{t.disk}</td>
                        <td>{t.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul class="dl-notes">
                <li>운영체제: Ubuntu 22.04 또는 24.04 LTS, Rocky Linux 9, Windows Server 2019 이상</li>
                <li>부하가 몰리는 때는 오전 입실 시간대의 로그인. 로그인 1건에 CPU 약 40~80ms 사용</li>
                <li>교육생 1명당 연간 데이터는 출결과 접속기록을 합쳐 약 50KB 수준. 디스크는 운영체제, 이미지, 백업 14일분이 대부분 차지</li>
                <li>원격훈련(인터넷원격, 스마트혼합) 과정은 본인인증, 진도 관리, 모니터링 연계 기능이 없어 이 키트만으로 운영 불가</li>
              </ul>
            </section>

            <section class="dl-section">
              <h2>과정별 참고</h2>
              <div class="dl-table programs">
                <table>
                  <thead>
                    <tr>
                      <th>운영 과정</th>
                      <th>통상 반 규모</th>
                      <th>통상 기간</th>
                      <th>기록 보존</th>
                      <th>키트로 운영</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PROGRAMS.map((p) => (
                      <tr>
                        <td>{p.label}</td>
                        <td>{p.cohort}</td>
                        <td>{p.length}</td>
                        <td>{p.retention}</td>
                        <td>{p.supported ? '가능' : '불가 (원격훈련 인정 기능 없음)'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul class="dl-notes">
                <li>반 규모와 기간은 일반적인 범위임. 해당 연도 공모와 과정 승인 내용 확인 필요</li>
                <li>기록 보존: 국민내일배움카드 운영규정 제58조(5년, KDT와 AI 캠퍼스 포함), 국민 평생 직업능력 개발법 시행규칙 제7조의2(3년)</li>
                <li>접속기록: 개인정보의 안전성 확보조치 기준 제8조에 따라 1년 이상, 5만 명 이상이거나 민감정보(진단서 등 공가 증빙)를 다루면 2년 이상</li>
                <li>Cloudflare 배포는 개인정보 국외 이전에 해당하여 처리방침 공개가 필요함. 공공기관과 국립대학은 국내 서버(Docker, Windows) 설치 권장</li>
              </ul>
            </section>
          </main>
          <script type="application/json" id="dl-data">
            {raw(JSON.stringify({ tiers: TIERS }).replace(/</g, '\\u003c'))}
          </script>
        </body>
      </html>
    </>
  );
};

web.get('/download', (c) => (demoOnly(c) ? c.html(<Page site={siteInfo(c)} protect={mod(c, 'protect')} />) : c.notFound()));

export default defineModule({
  key: 'download',
  label: '설치 패키지',
  desc: '맞춤 설치 패키지와 설치 스크립트 (공개 소개 사이트 전용)',
  web,
});
