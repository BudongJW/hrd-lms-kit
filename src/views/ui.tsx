/** Shared UI: layouts, navigation, tables, form fields */
import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT, ROLE_LABEL, type ModuleKey, type Perm } from '../config';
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
};

const ERR: Record<string, string> = {
  invalid: '입력값을 확인 바람',
  perm: '권한이 없음',
  notfound: '대상을 찾을 수 없음',
  dup: '이미 등록된 자료임',
  login: '아이디 또는 비밀번호가 올바르지 않음',
  locked: '로그인 실패 횟수 초과. 15분 후 다시 시도 바람',
  token: '설치 토큰이 올바르지 않음',
  notoken: '서버에 SETUP_TOKEN 이 설정되지 않았음',
  ip: '허용된 장소(IP)에서만 입퇴실 가능',
  demo: '데모 환경에서는 사용할 수 없는 기능임',
  noday: '훈련일이 아님',
  empty: '반영할 자료가 없음',
  password: '비밀번호는 8자 이상, 영문과 숫자를 포함해야 함',
  closed: '접수 기간이 아님',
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
      <link rel="stylesheet" href="/assets/app.css?v=2" />
      <style dangerouslySetInnerHTML={{ __html: brandCss(c) }} />
      <script src="/assets/app.js?v=2" defer></script>
      {c.get('demo') ? (
        <>
          <link rel="stylesheet" href="/assets/tour.css?v=1" />
          <script src="/assets/tour.js?v=1" defer></script>
        </>
      ) : null}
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
      데모 환경: 가상 자료이며 매일 04시(KST) 초기화됨.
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
                <a href="/me">내 출결</a>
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

interface MenuItem {
  href: string;
  label: string;
  perm?: Perm;
  module?: ModuleKey;
  exact?: boolean;
}

function menu(c: Ctx): { title: string; items: MenuItem[] }[] {
  const t = terms(c);
  return [
    { title: '현황', items: [{ href: '/admin', label: '대시보드', exact: true }] },
    {
      title: '과정 운영',
      items: [
        { href: '/admin/courses', label: `${t.course} 관리` },
        { href: '/admin/applicants', label: '모집 및 선발', perm: 'applicant.write', module: 'applicants' },
        { href: '/admin/trainees', label: `${t.trainee} 명부`, perm: 'trainee.read' },
        { href: '/admin/counseling', label: '상담일지', perm: 'counsel.write', module: 'counseling' },
      ],
    },
    {
      title: '출결 및 수당',
      items: [
        { href: '/admin/attendance', label: '일일 출결', perm: 'attendance.write', exact: true },
        { href: '/admin/attendance/monthly', label: '월별 출석부', perm: 'attendance.write' },
        { href: '/admin/attendance/import', label: '출결 자료 업로드', perm: 'attendance.write' },
        { href: '/admin/leaves', label: '공가 신청', perm: 'attendance.write', module: 'leaves' },
        { href: '/admin/allowance', label: '훈련장려금', perm: 'allowance.read', module: 'allowance' },
      ],
    },
    {
      title: '성과 관리',
      items: [
        { href: '/admin/assessments', label: '평가', perm: 'assessment.write', module: 'assessments' },
        { href: '/admin/completion', label: '수료 판정', perm: 'completion.write', module: 'completion' },
        { href: '/admin/employment', label: '취업 관리', perm: 'employment.write', module: 'employment' },
      ],
    },
    {
      title: '기록',
      items: [
        { href: '/admin/logs', label: '훈련일지', perm: 'log.write', module: 'logs' },
        { href: '/admin/notices', label: '공지사항', perm: 'notice.write', module: 'notices' },
      ],
    },
    {
      title: '설정',
      items: [
        { href: '/admin/users', label: '사용자 및 권한', perm: 'user.admin' },
        { href: '/admin/settings/brand', label: '화이트라벨', perm: 'settings.admin' },
        { href: '/admin/settings/policy', label: '운영 기준', perm: 'settings.admin' },
        { href: '/admin/settings/modules', label: '기능 사용 설정', perm: 'settings.admin' },
        { href: '/admin/tenants', label: '기관(테넌트) 관리', perm: 'tenant.admin' },
        { href: '/admin/audit', label: '감사 로그', perm: 'audit.read' },
      ],
    },
  ];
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
  const sections = menu(c)
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => (!i.perm || can(c, i.perm)) && (!i.module || mod(c, i.module))),
    }))
    .filter((s) => s.items.length);
  const active = (i: MenuItem) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + '/'));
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
