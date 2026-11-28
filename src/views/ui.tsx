/** Shared UI: layouts, navigation, tables, form fields */
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT, ROLE_LABEL } from '../config';
import { MODULE_LIST } from '../modules';
import { SECTIONS } from '../modules/types';
import { PROTECT_SCRIPT } from '../modules/protect';
import { can, mod, terms } from '../lib/ctx';
import { inkFor, isHex } from '../lib/util';
import type { Course, Ctx } from '../types';

/* ---------- Flash messages ---------- */

const MSG: Record<string, string> = {
  saved: '저장되었음',
  created: '등록되었음',
  deleted: '삭제되었음',
  applied: '반영되었음',
  imported: '자료를 반영하였음',
  approved: '승인 처리되었음',
  rejected: '반려 처리되었음',
  pw: '비밀번호가 변경되었음',
  switched: '작업 기관이 전환되었음',
  preview: '데모 환경이므로 현재 브라우저에만 미리보기로 적용되었음',
  checkin: '입실 처리되었음',
  checkout: '퇴실 처리되었음',
  applied_form: '지원서가 접수되었음',
  mfa_off: '2단계 인증이 해제되었음',
  mfa_reset: '2단계 인증이 초기화되었음. 다음 로그인 후 다시 설정 필요',
  uploaded: '제출되었음',
  more: '보완 요청 처리되었음',
  purged: '파기되었음. 파기 대장에 기록됨',
};

const ERR: Record<string, string> = {
  invalid: '입력값을 확인 바람',
  perm: '권한이 없음',
  notfound: '대상을 찾을 수 없음',
  dup: '이미 등록된 자료임',
  login: '아이디 또는 비밀번호가 올바르지 않음',
  locked: '로그인 실패 횟수 초과. 15분 후 다시 시도 바람',
  bot: '자동 입력 방지 확인에 실패함. 다시 시도 바람',
  api: '외부 기관 API 호출에 실패함. 키와 신청 범위를 확인 바람',
  otp: '인증 번호가 올바르지 않음',
  otp_expired: '인증 시간이 지났음. 다시 로그인 바람',
  adminip: '허용되지 않은 위치에서 관리 화면 접속 불가. 관리자에게 문의 바람',
  mfa_required: '기관 정책상 2단계 인증(OTP) 설정 후 관리 화면 이용 가능',
  ipself: '현재 접속 IP가 관리 화면 허용 목록에 없어 저장하지 않았음',
  token: '설치 토큰이 올바르지 않음',
  notoken: '서버에 SETUP_TOKEN 이 설정되지 않았음',
  ip: '허용된 장소(IP)에서만 입퇴실 가능',
  demo: '데모 환경에서는 사용할 수 없는 기능임',
  noday: '훈련일이 아님',
  empty: '반영할 자료가 없음',
  password: '비밀번호는 8자 이상, 영문과 숫자를 포함해야 함',
  closed: '접수 기간이 아님',
  note: '반려 또는 보완 요청 사유 입력 필요',
  consent: '건강 정보가 포함된 서류는 별도 동의 후 제출 가능',
  nofile: '첨부 파일이 없음',
  filesize: '파일 용량 초과 (최대 3MB)',
  filetype: 'PDF, JPG, PNG, HEIC 파일만 제출 가능',
  notactive: '수강 중인 훈련생이 아님',
  late80: '훈련일수의 80% 이상을 수강하여 재량 제적 불가 (운영규정 제35조②)',
  order: '처리 순서가 맞지 않음. 화면을 새로 고친 뒤 다시 시도 바람',
  closed_case: '종결된 사건임',
  nochange: '변경된 내용이 없음',
  changed: '문서가 수정되었음. 새 판을 읽고 다시 확인 바람',
  confirm: '확인 문구 칸에 파기를 입력해야 실행됨',
  notdue: '보존 기간이 지나지 않았음',
  hold: '파기 보류 대상이거나 진행 중인 중도탈락 사건이 있어 파기 불가',
  discord: '디스코드 요청이 실패했음. 최근 전송 기록에서 원인 확인',
};

export const Flash: FC<{ c: Ctx }> = ({ c }) => {
  const ok = c.req.query('ok');
  const err = c.req.query('err');
  const n = c.req.query('n');
  const skip = c.req.query('skip');
  if (ok && MSG[ok])
    return (
      <div class="flash ok" role="status">
        {MSG[ok]}
        {n ? ` (${n}건)` : ''}
        {skip && skip !== '0' ? `, 제외 ${skip}건` : ''}
      </div>
    );
  if (err && ERR[err])
    return (
      <div class="flash err" role="alert">
        {ERR[err]}
      </div>
    );
  return null;
};

/* ---------- Brand styles ---------- */

function brandCss(c: Ctx): string {
  const b = c.get('tenant').brand;
  const primary = isHex(b.primary) ? b.primary : '#1f4fbf';
  const accent = isHex(b.accent) ? b.accent : '#e8590c';
  const custom = (b.customCss || '').replace(/<\/?\s*style/gi, '').slice(0, 8000);
  return `:root{--brand:${primary};--brand-ink:${inkFor(primary)};--accent:${accent};--accent-ink:${inkFor(accent)}}\n${custom}`;
}

const Head: FC<{ c: Ctx; title: string }> = ({ c, title }) => {
  const b = c.get('tenant').brand;
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{`${title} | ${b.orgName}`}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      {b.font === 'pretendard' ? (
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      ) : null}
      <link rel="stylesheet" href="/assets/app.css?v=8" />
      <style dangerouslySetInnerHTML={{ __html: brandCss(c) }} />
      <script src="/assets/app.js?v=3" defer></script>
      {c.get('demo') ? (
        <>
          <link rel="stylesheet" href="/assets/tour.css?v=1" />
          <script src="/assets/tour.js?v=2" defer></script>
        </>
      ) : null}
      {mod(c, 'protect') ? <script src={PROTECT_SCRIPT} defer></script> : null}
    </head>
  );
};

export const Logo: FC<{ c: Ctx; large?: boolean }> = ({ c, large }) => {
  const b = c.get('tenant').brand;
  const ok = b.logoUrl && /^(https:\/\/|data:image\/(png|jpeg|gif|webp|svg\+xml);base64,)/.test(b.logoUrl);
  return (
    <span class={large ? 'logo large' : 'logo'}>
      {ok ? <img src={b.logoUrl} alt="" /> : <span class="logo-mark">{b.shortName.slice(0, 2)}</span>}
      <span class="logo-text">{b.orgName}</span>
    </span>
  );
};

const Footer: FC<{ c: Ctx }> = ({ c }) => {
  const b = c.get('tenant').brand;
  return (
    <footer class="foot">
      {b.footerText ? <div>{b.footerText}</div> : null}
      {b.showPoweredBy ? (
        <div class="muted">
          {PRODUCT.name} v{PRODUCT.version} 오픈소스 LMS
        </div>
      ) : null}
    </footer>
  );
};

const DemoBar: FC<{ c: Ctx }> = ({ c }) =>
  c.get('demo') ? (
    <div class="demobar">
      데모 환경입니다.
      {c.get('previewing') ? ' 화이트라벨 미리보기 적용 중.' : ''}
    </div>
  ) : null;

/* ---------- Public layout ---------- */

export const Public: FC<{ c: Ctx; title: string; children?: Child; wide?: boolean }> = ({ c, title, children, wide }) => (
  <>
    {raw('<!doctype html>')}
    <html lang="ko">
      <Head c={c} title={title} />
      <body class="public">
        <DemoBar c={c} />
        <header class="pub-head">
          <a href="/" class="brand-link">
            <Logo c={c} />
          </a>
          <nav>
            {mod(c, 'applicants') ? <a href="/apply">모집 과정</a> : null}
            {c.get('user') ? (
              c.get('user')!.role === 'trainee' ? (
                <>
                  {mod(c, 'lectures') ? <a href="/me/lectures">영상 강의</a> : null}
                  <a href="/me">내 출결</a>
                </>
              ) : (
                <a href="/admin">관리 화면</a>
              )
            ) : (
              <a href="/login">로그인</a>
            )}
          </nav>
        </header>
        <main class={wide ? 'pub-main wide' : 'pub-main'}>
          <Flash c={c} />
          {children}
        </main>
        <Footer c={c} />
      </body>
    </html>
  </>
);

/* ---------- Admin layout ---------- */

interface NavItem {
  href: string;
  label: string;
  exact?: boolean;
  order: number;
}

/** Sidebar built from the installed modules (src/modules/index.ts), filtered by permission and tenant toggles */
function menu(c: Ctx): { title: string; items: NavItem[] }[] {
  const t = terms(c);
  const groups = new Map<string, NavItem[]>(SECTIONS.map((s) => [s, []]));
  for (const m of MODULE_LIST) {
    if (!mod(c, m.key)) continue;
    for (const it of m.menu ?? []) {
      if (it.perm && !can(c, it.perm)) continue;
      groups.get(it.section)!.push({
        href: it.href,
        label: typeof it.label === 'function' ? it.label(t) : it.label,
        exact: it.exact,
        order: it.order ?? 50,
      });
    }
  }
  return [...groups.entries()]
    .map(([title, items]) => ({ title, items: items.sort((a, b) => a.order - b.order) }))
    .filter((g) => g.items.length);
}

export const Shell: FC<{ c: Ctx; title: string; children?: Child; actions?: Child; sub?: string }> = ({
  c,
  title,
  children,
  actions,
  sub,
}) => {
  const u = c.get('user')!;
  const path = c.req.path;
  const sections = menu(c);
  const active = (i: NavItem) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + '/'));
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="ko">
        <Head c={c} title={title} />
        <body class="admin">
          <DemoBar c={c} />
          <div class="layout">
            <aside class="side">
              <div class="side-head">
                <a href="/admin" class="brand-link">
                  <Logo c={c} />
                </a>
                <button type="button" class="menu-toggle" data-toggle="side-nav" aria-label="메뉴 열기">
                  메뉴
                </button>
              </div>
              <nav id="side-nav" class="side-nav">
                {sections.map((s) => (
                  <div class="nav-sec">
                    <div class="nav-title">{s.title}</div>
                    {s.items.map((i) => (
                      <a href={i.href} class={active(i) ? 'on' : ''}>
                        {i.label}
                      </a>
                    ))}
                  </div>
                ))}
              </nav>
            </aside>
            <div class="body">
              <header class="topbar">
                <div>
                  <h1>{title}</h1>
                  {sub ? <p class="sub">{sub}</p> : null}
                </div>
                <div class="who">
                  {u.role === 'super' ? <TenantSwitch c={c} /> : null}
                  <span class="badge">{ROLE_LABEL[u.role]}</span>
                  <span>{u.name}</span>
                  <a href="/account" class="link">
                    내 정보
                  </a>
                  <form method="post" action="/logout" class="inline">
                    <button class="btn ghost sm">로그아웃</button>
                  </form>
                </div>
              </header>
              <main class="content">
                <Flash c={c} />
                {actions ? <div class="page-actions">{actions}</div> : null}
                {children}
              </main>
              <Footer c={c} />
            </div>
          </div>
        </body>
      </html>
    </>
  );
};

const TenantSwitch: FC<{ c: Ctx }> = ({ c }) => {
  const list = c.get('tenantList') ?? [];
  if (list.length < 2) return null;
  return (
    <form method="post" action="/admin/tenants/switch" class="inline">
      <select name="tenant_id" data-autosubmit aria-label="작업 기관">
        {list.map((t) => (
          <option value={t.id} selected={t.id === c.get('tenant').id}>
            {t.name}
          </option>
        ))}
      </select>
    </form>
  );
};

/* ---------- Components ---------- */

export const Card: FC<{ title?: Child; children?: Child; right?: Child; class?: string }> = ({ title, children, right, ...p }) => (
  <section class={`card ${p.class ?? ''}`}>
    {title || right ? (
      <div class="card-head">
        <h2>{title}</h2>
        {right ? <div>{right}</div> : null}
      </div>
    ) : null}
    {children}
  </section>
);

export const Stat: FC<{ label: string; value: Child; note?: Child; tone?: string; href?: string }> = ({ label, value, note, tone, href }) => {
  const inner = (
    <>
      <div class="stat-label">{label}</div>
      <div class="stat-value">{value}</div>
      {note ? <div class="stat-note">{note}</div> : null}
    </>
  );
  return href ? (
    <a href={href} class={`stat ${tone ?? ''}`}>
      {inner}
    </a>
  ) : (
    <div class={`stat ${tone ?? ''}`}>{inner}</div>
  );
};

const TONE: Record<string, string> = {
  출석: 'g',
  지각: 'y',
  '지각&조퇴': 'y',
  '지각&외출': 'y',
  '외출&조퇴': 'y',
  조퇴: 'y',
  외출: 'y',
  결석: 'r',
  공가: 'b',
  수강중: 'b',
  수료: 'g',
  미수료: 'r',
  중도탈락: 'r',
  조기취업: 'g',
  운영: 'g',
  모집: 'b',
  종료: 'n',
  신청: 'y',
  승인: 'g',
  반려: 'r',
  제출: 'b',
  보완요청: 'y',
  대체: 'n',
  진행: 'b',
  제적: 'r',
  개선: 'g',
  원상회복: 'g',
  수강철회: 'b',
  중도포기: 'y',
  취소: 'n',
  확인: 'g',
  동의: 'g',
  미동의: 'r',
  미확인: 'y',
  처리중: 'y',
  완료: 'g',
  거절: 'r',
  접수: 'n',
  서류합격: 'b',
  최종합격: 'g',
  불합격: 'r',
  포기: 'n',
  등록: 'g',
};

export const Badge: FC<{ s: string | null | undefined; tone?: string }> = ({ s, tone }) =>
  s ? <span class={`tag ${tone ?? TONE[s] ?? 'n'}`}>{s}</span> : null;

export const Field: FC<{ label: string; children?: Child; hint?: string; wide?: boolean }> = ({ label, children, hint, wide }) => (
  <label class={wide ? 'field wide' : 'field'}>
    <span class="field-label">{label}</span>
    {children}
    {hint ? <span class="hint">{hint}</span> : null}
  </label>
);

export const Select: FC<{ name: string; options: (string | [string | number, string])[]; value?: string | number | null; required?: boolean; id?: string }> = ({
  name,
  options,
  value,
  required,
  id,
}) => (
  <select name={name} required={required} id={id}>
    {options.map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return (
        <option value={String(v)} selected={String(v) === String(value ?? '')}>
          {l}
        </option>
      );
    })}
  </select>
);

export const Empty: FC<{ children?: Child }> = ({ children }) => <div class="empty">{children ?? '자료 없음'}</div>;

/** Course picker (auto-submitting GET form) */
export const CourseSelect: FC<{ courses: Course[]; course: Course | null; action: string; extra?: Record<string, string> }> = ({
  courses,
  course,
  action,
  extra,
}) => (
  <form method="get" action={action} class="filter">
    <select name="course" data-autosubmit aria-label="과정 선택">
      {courses.map((x) => (
        <option value={x.id} selected={x.id === course?.id}>
          [{x.status}] {x.name} {x.cohort}
        </option>
      ))}
    </select>
    {extra ? Object.entries(extra).map(([k, v]) => <input type="hidden" name={k} value={v} />) : null}
    <noscript>
      <button class="btn sm">조회</button>
    </noscript>
  </form>
);

export const Meter: FC<{ value: number; warn?: number }> = ({ value, warn = 80 }) => (
  <span class="meter-wrap">
    <span class={`meter ${value < warn ? 'low' : ''}`}>
      <span style={`width:${Math.max(0, Math.min(100, value))}%`}></span>
    </span>
    <span class={value < warn ? 'num low' : 'num'}>{value.toFixed(1)}%</span>
  </span>
);

export const Confirm: FC<{ action: string; label: string; message: string; fields?: Record<string, string | number>; tone?: string }> = ({
  action,
  label,
  message,
  fields,
  tone,
}) => (
  <form method="post" action={action} class="inline" data-confirm={message}>
    {fields ? Object.entries(fields).map(([k, v]) => <input type="hidden" name={k} value={String(v)} />) : null}
    <button class={`btn sm ${tone ?? 'ghost'}`}>{label}</button>
  </form>
);
