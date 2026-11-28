/** Administration: users, white-label, policy, feature toggles, tenants, audit log */
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY, PERMS, POLICY_PRESETS, ROLE_LABEL, type Brand, type Modules, type Policy, type Role } from '../../config';
import { clientIp, hashPassword, iterations, passwordProblem } from '../../lib/auth';
import { ipMatches, parseList, validEntry } from '../../lib/net';
import { audit, go, need, tid } from '../../lib/ctx';
import { PREVIEW_KEYS, previewCookieName } from '../../lib/tenant';
import { float, int, isDate, isHex, str } from '../../lib/util';
import type { AppEnv, Ctx } from '../../types';
import { Badge, Card, Confirm, Empty, Field, Select, Shell } from '../../views/ui';
import { defineModule } from '../types';
import { optionalModules } from '../index';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';

const admin = new Hono<AppEnv>();

/* =====================================================================
 * Users and permissions
 * ===================================================================== */

const PERM_LABEL: Record<string, string> = {
  'course.write': '과정 등록 및 수정',
  'trainee.read': '훈련생 조회',
  'trainee.write': '훈련생 등록 및 학적 변동',
  'pii.read': '개인정보 전체 열람',
  'attendance.write': '출결 입력',
  'allowance.read': '훈련장려금 산정',
  'completion.write': '수료 판정',
  'employment.write': '취업 관리',
  'counsel.write': '상담일지',
  'log.write': '훈련일지',
  'assessment.write': '평가',
  'applicant.write': '모집 및 선발',
  'notice.write': '공지사항',
  export: '자료 내려받기',
  'user.admin': '사용자 관리',
  'settings.admin': '기관 설정',
  'audit.read': '감사 로그',
  'tenant.admin': '기관(테넌트) 관리',
};

admin.get('/users', need('user.admin'), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id, login_id, name, role, active, last_login_at, created_at FROM users WHERE tenant_id = ? ORDER BY role, name')
    .bind(tid(c))
    .all<{ id: number; login_id: string; name: string; role: Role; active: number; last_login_at: string | null; created_at: string }>();
  const me = c.get('user')!;
  const roles: Role[] = me.role === 'super' ? ['admin', 'staff', 'instructor', 'super'] : ['admin', 'staff', 'instructor'];
  const allPerms = Object.keys(PERM_LABEL);
  return c.html(
    <Shell c={c} title="사용자 및 권한">
      <Card title="사용자 등록">
        <form method="post" action="/admin/users" class="form-grid compact">
          <Field label="아이디">
            <input name="login_id" required pattern="[A-Za-z0-9._\-]{4,40}" maxlength={40} />
          </Field>
          <Field label="성명">
            <input name="name" required maxlength={30} />
          </Field>
          <Field label="역할">
            <Select name="role" options={roles.map((x) => [x, ROLE_LABEL[x]] as [string, string])} value="staff" />
          </Field>
          <Field label="임시 비밀번호" hint="8자 이상, 영문과 숫자 포함">
            <input name="password" type="password" required minlength={8} autocomplete="new-password" />
          </Field>
          <div class="form-actions wide">
            <button class="btn">등록</button>
          </div>
        </form>
        <p class="hint">훈련생 포털 계정은 훈련생 상세 화면에서 발급.</p>
      </Card>
      <Card title="사용자 목록">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>아이디</th>
                <th>성명</th>
                <th>역할</th>
                <th>상태</th>
                <th>최근 로그인</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {results.map((u) => (
                <tr class={u.active ? '' : 'muted-row'}>
                  <td>{u.login_id}</td>
                  <td>{u.name}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td>{u.active ? <span class="tag g">사용</span> : <span class="tag n">중지</span>}</td>
                  <td class="small">{u.last_login_at ? u.last_login_at.slice(0, 16) : '-'}</td>
                  <td class="nowrap">
                    {u.id !== me.id ? (
                      <>
                        <Confirm action={`/admin/users/${u.id}/toggle`} label={u.active ? '사용 중지' : '사용 재개'} message={u.active ? '로그인이 차단됨.' : '로그인을 다시 허용함.'} />
                        {u.role !== 'trainee' ? <Confirm action={`/admin/users/${u.id}/mfa-reset`} label="OTP 초기화" message="2단계 인증 설정을 지움. 사용자는 다음 로그인 후 다시 설정해야 함." /> : null}
                        <form method="post" action={`/admin/users/${u.id}/password`} class="inline">
                          <input name="password" type="password" placeholder="새 비밀번호" minlength={8} required class="w-s" autocomplete="new-password" />
                          <button class="btn ghost sm">재설정</button>
                        </form>
                      </>
                    ) : (
                      <span class="muted small">본인 (내 정보에서 변경)</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="역할별 권한표">
        <div class="table-wrap">
          <table class="dense center-cells">
            <thead>
              <tr>
                <th>권한</th>
                {(['super', 'admin', 'staff', 'instructor'] as Role[]).map((x) => (
                  <th>{ROLE_LABEL[x]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allPerms.map((p) => (
                <tr>
                  <td class="left">{PERM_LABEL[p]}</td>
                  {(['super', 'admin', 'staff', 'instructor'] as Role[]).map((x) => (
                    <td>{(PERMS[x] as string[]).includes(p) ? '○' : ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="hint">권한 구성 변경은 소스코드 src/config.ts 의 PERMS 수정.</p>
      </Card>
    </Shell>,
  );
});

admin.post('/users', need('user.admin'), async (c) => {
  if (c.get('demo')) return go(c, '/admin/users', 'e:demo');
  const f = await c.req.parseBody();
  const loginId = str(f.login_id, 40);
  const name = str(f.name, 30);
  const role = str(f.role, 20) as Role;
  const pw = typeof f.password === 'string' ? f.password : '';
  const allowed: Role[] = c.get('user')!.role === 'super' ? ['admin', 'staff', 'instructor', 'super'] : ['admin', 'staff', 'instructor'];
  if (!/^[A-Za-z0-9._-]{4,40}$/.test(loginId) || !name || !allowed.includes(role)) return go(c, '/admin/users', 'e:invalid');
  if (passwordProblem(pw)) return go(c, '/admin/users', 'e:password');
  const dup = await c.env.DB.prepare('SELECT id FROM users WHERE login_id = ?').bind(loginId).first();
  if (dup) return go(c, '/admin/users', 'e:dup');
  await c.env.DB.prepare('INSERT INTO users (tenant_id, login_id, name, role, password_hash) VALUES (?, ?, ?, ?, ?)')
    .bind(tid(c), loginId, name, role, await hashPassword(pw, iterations(c)))
    .run();
  await audit(c, 'user.create', loginId, ROLE_LABEL[role]);
  return go(c, '/admin/users', 'created');
});

async function targetUser(c: Ctx) {
  const id = Number(c.req.param('id'));
  if (id === c.get('user')!.id) return null;
  return c.env.DB.prepare('SELECT id, login_id, role, active FROM users WHERE id = ? AND tenant_id = ?').bind(id, tid(c)).first<{ id: number; login_id: string; role: Role; active: number }>();
}

admin.post('/users/:id/toggle', need('user.admin'), async (c) => {
  if (c.get('demo')) return go(c, '/admin/users', 'e:demo');
  const u = await targetUser(c);
  if (!u || (u.role === 'super' && c.get('user')!.role !== 'super')) return go(c, '/admin/users', 'e:perm');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET active = ? WHERE id = ?').bind(u.active ? 0 : 1, u.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
  ]);
  await audit(c, u.active ? 'user.disable' : 'user.enable', u.login_id);
  return go(c, '/admin/users', 'saved');
});

admin.post('/users/:id/mfa-reset', need('user.admin'), async (c) => {
  const u = await targetUser(c);
  if (!u || (u.role === 'super' && c.get('user')!.role !== 'super')) return go(c, '/admin/users', 'e:perm');
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM user_mfa WHERE user_id = ?').bind(u.id), c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id)]);
  await audit(c, 'user.mfa.reset', u.login_id);
  return go(c, '/admin/users', 'mfa_reset');
});

admin.post('/users/:id/password', need('user.admin'), async (c) => {
  if (c.get('demo')) return go(c, '/admin/users', 'e:demo');
  const u = await targetUser(c);
  if (!u || (u.role === 'super' && c.get('user')!.role !== 'super')) return go(c, '/admin/users', 'e:perm');
  const f = await c.req.parseBody();
  const pw = typeof f.password === 'string' ? f.password : '';
  if (passwordProblem(pw)) return go(c, '/admin/users', 'e:password');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(pw, iterations(c)), u.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
  ]);
  await audit(c, 'user.password.reset', u.login_id);
  return go(c, '/admin/users', 'pw');
});

/* =====================================================================
 * White-label
 * ===================================================================== */

admin.get('/settings/brand', need('settings.admin'), (c) => {
  const b = c.get('tenant').brand;
  const demo = c.get('demo');
  return c.html(
    <Shell c={c} title="화이트라벨" sub="기관명, 로고, 색상, 화면 용어, 하단 기관 정보">
      {demo ? (
        <div class="flash warn">
          데모 환경: 저장 내용은 서버에 반영되지 않고 현재 브라우저에만 미리보기로 적용됨 (기관명, 색상, 용어, 로고 주소).
          {c.get('previewing') ? (
            <form method="post" action="/admin/settings/brand/reset" class="inline">
              <button class="btn ghost sm">미리보기 해제</button>
            </form>
          ) : null}
        </div>
      ) : null}
      <div class="grid-side">
        <Card>
          <form method="post" action="/admin/settings/brand" enctype="multipart/form-data" class="form-grid" id="brand-form">
            <Field label="기관명">
              <input name="orgName" required maxlength={60} value={b.orgName} data-preview="org" />
            </Field>
            <Field label="약칭 (로고 대체 문자, 최대 2자 표시)">
              <input name="shortName" maxlength={10} value={b.shortName} data-preview="short" />
            </Field>
            <Field label="주 색상">
              <input name="primary" type="color" value={b.primary} data-preview="primary" />
            </Field>
            <Field label="보조 색상">
              <input name="accent" type="color" value={b.accent} data-preview="accent" />
            </Field>
            <Field label="로고 이미지 주소 (https)" wide>
              <input name="logoUrl" maxlength={500} value={b.logoUrl.startsWith('data:') ? '' : b.logoUrl} placeholder="https://example.com/logo.png" />
            </Field>
            {!demo ? (
              <Field label="또는 로고 파일 업로드 (PNG, JPG, SVG, WEBP, 200KB 이하)" wide>
                <input name="logoFile" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" />
              </Field>
            ) : null}
            {b.logoUrl.startsWith('data:') ? (
              <label class="check field wide">
                <input type="checkbox" name="removeLogo" value="1" /> 업로드한 로고 삭제
              </label>
            ) : null}
            <Field label="글꼴">
              <Select name="font" options={[['pretendard', 'Pretendard (웹 글꼴)'], ['system', '시스템 기본 글꼴 (외부 요청 없음)']]} value={b.font} />
            </Field>
            <div></div>
            <Field label="훈련생 호칭" hint="예: 훈련생, 교육생, 수강생, 연수생">
              <input name="termTrainee" required maxlength={10} value={b.termTrainee} />
            </Field>
            <Field label="과정 호칭" hint="예: 훈련과정, 교육과정, 프로그램">
              <input name="termCourse" required maxlength={10} value={b.termCourse} />
            </Field>
            <Field label="강사 호칭" hint="예: 강사, 교강사, 멘토, 튜터">
              <input name="termInstructor" required maxlength={10} value={b.termInstructor} />
            </Field>
            <Field label="수료증 발급 명의">
              <input name="certIssuer" maxlength={40} value={b.certIssuer} />
            </Field>
            <Field label="로그인 화면 안내문" wide>
              <input name="loginNotice" maxlength={200} value={b.loginNotice} />
            </Field>
            <Field label="하단 기관 정보" wide hint="주소, 사업자등록번호, 대표자, 개인정보 보호책임자, 연락처 등">
              <textarea name="footerText" rows={2} maxlength={500}>
                {b.footerText}
              </textarea>
            </Field>
            {!demo ? (
              <Field label="추가 CSS" wide hint="세부 디자인 조정용. 최대 8,000자">
                <textarea name="customCss" rows={4} maxlength={8000} class="mono">
                  {b.customCss}
                </textarea>
              </Field>
            ) : null}
            <label class="check field wide">
              <input type="checkbox" name="showPoweredBy" value="1" checked={b.showPoweredBy} /> 하단에 오픈소스 제작 표기 노출
            </label>
            <div class="form-actions wide">
              <button class="btn">{demo ? '미리보기 적용' : '저장'}</button>
            </div>
          </form>
        </Card>
        <Card title="미리보기">
          <div class="preview" id="brand-preview">
            <div class="pv-head">
              <span class="logo-mark" data-pv="short">
                {b.shortName.slice(0, 2)}
              </span>
              <span data-pv="org">{b.orgName}</span>
            </div>
            <div class="pv-body">
              <span class="btn sm">기본 버튼</span> <span class="tag b">상태 표시</span>
              <div class="pv-accent">보조 색상 강조</div>
            </div>
          </div>
          <ul class="dash hint">
            <li>도메인별 기관 연결은 기관(테넌트) 관리 화면에서 설정</li>
            <li>자체 도메인 연결: Cloudflare Workers 설정의 Domains and Routes에서 도메인 추가 후 기관 도메인 항목에 입력</li>
            <li>소스코드 수준 변경: src/config.ts 의 DEFAULT_BRAND, public/assets/app.css</li>
          </ul>
        </Card>
      </div>
    </Shell>,
  );
});

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];

admin.post('/settings/brand', need('settings.admin'), async (c) => {
  const f = await c.req.parseBody();
  const cur = c.get('tenant').brand;
  const color = (v: unknown, d: string) => (typeof v === 'string' && isHex(v) ? v : d);
  const logoUrl = str(f.logoUrl, 500);
  const next: Brand = {
    ...cur,
    orgName: str(f.orgName, 60) || cur.orgName,
    shortName: str(f.shortName, 10) || cur.shortName,
    primary: color(f.primary, cur.primary),
    accent: color(f.accent, cur.accent),
    font: f.font === 'system' ? 'system' : 'pretendard',
    termTrainee: str(f.termTrainee, 10) || DEFAULT_BRAND.termTrainee,
    termCourse: str(f.termCourse, 10) || DEFAULT_BRAND.termCourse,
    termInstructor: str(f.termInstructor, 10) || DEFAULT_BRAND.termInstructor,
    certIssuer: str(f.certIssuer, 40),
    loginNotice: str(f.loginNotice, 200),
    footerText: str(f.footerText, 500),
    showPoweredBy: f.showPoweredBy === '1',
    logoUrl: logoUrl ? (/^https:\/\//.test(logoUrl) ? logoUrl : cur.logoUrl) : cur.logoUrl.startsWith('data:') ? cur.logoUrl : '',
  };

  if (c.get('demo')) {
    const preview: Record<string, string> = {};
    for (const k of PREVIEW_KEYS) preview[k] = String((next as unknown as Record<string, unknown>)[k] ?? '');
    setCookie(c, previewCookieName(tid(c)), encodeURIComponent(JSON.stringify(preview)), { path: '/', httpOnly: true, sameSite: 'Lax', maxAge: 86400 });
    return go(c, '/admin/settings/brand', 'preview');
  }

  next.customCss = typeof f.customCss === 'string' ? f.customCss.slice(0, 8000) : cur.customCss;
  if (f.removeLogo === '1') next.logoUrl = '';
  const file = f.logoFile;
  if (file && typeof file === 'object' && 'size' in file && (file as File).size > 0) {
    const fl = file as File;
    if (fl.size > 200 * 1024 || !LOGO_TYPES.includes(fl.type)) return go(c, '/admin/settings/brand', 'e:invalid');
    const bytes = new Uint8Array(await fl.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    next.logoUrl = `data:${fl.type};base64,${btoa(bin)}`;
  }
  await c.env.DB.prepare('UPDATE tenants SET brand = ?, name = ? WHERE id = ?').bind(JSON.stringify(next), next.orgName, tid(c)).run();
  await audit(c, 'settings.brand', next.orgName);
  return go(c, '/admin/settings/brand', 'saved');
});

admin.post('/settings/brand/reset', need('settings.admin'), (c) => {
  deleteCookie(c, previewCookieName(tid(c)), { path: '/' });
  return go(c, '/admin/settings/brand', 'saved');
});

/* =====================================================================
 * Policy
 * ===================================================================== */

admin.get('/settings/policy', need('settings.admin'), (c) => {
  const p = c.get('tenant').policy;
  const num = (name: keyof Policy, label: string, hint?: string, step = '1') => (
    <Field label={label} hint={hint}>
      <input name={name} type="number" step={step} min={0} value={String(p[name])} />
    </Field>
  );
  return c.html(
    <Shell c={c} title="운영 기준" sub="출결 판정, 훈련장려금, 수료 기준. 사업 지침 개정 시 이 화면에서 변경">
      <Card title="사업 유형별 기준값 적용">
        <form method="post" action="/admin/settings/policy/preset" class="inline-form">
          <Select name="preset" options={POLICY_PRESETS.map((x) => [x.key, x.label] as [string, string])} />
          <button class="btn sm">기준값 적용</button>
        </form>
        <p class="hint">훈련장려금과 특별훈련수당 단가만 바뀌고 출결, 수료 기준과 휴강일은 유지됨. 적용 후 아래 값을 지침 원문과 대조 바람.</p>
      </Card>
      <form method="post" action="/admin/settings/policy">
        <Card title="출결 판정">
          <div class="form-grid">
            {num('lateToAbsent', '지각, 조퇴, 외출 결석 환산 횟수', '예: 3 입력 시 합산 3회를 결석 1일로 계산. 0은 미적용')}
            {num('graceMinutes', '지각 유예 시간(분)', '시작 시각 이후 몇 분까지 출석으로 볼지')}
            {num('halfDayRule', '결석 처리 기준 참여율(%)', '1일 훈련시간 대비 참여 시간이 이 비율 미만이면 결석')}
            <Field label="점심시간 시작">
              <input name="lunchStart" type="time" value={p.lunchStart} />
            </Field>
            {num('lunchMinutes', '점심시간(분)', '훈련시간 계산에서 제외')}
            <Field label="자가 입퇴실 허용 IP" hint="쉼표로 구분한 IP 또는 접두어 (예: 203.0.113., 198.51.100.7). 비우면 제한 없음">
              <input name="checkinIps" maxlength={500} value={p.checkinIps} />
            </Field>
          </div>
        </Card>
        <Card title="접속 보안">
          <div class="form-grid">
            <Field label="관리 화면 허용 IP" hint="IP, 접두어, 범위(예: 203.0.113.0/24) 쉼표 구분. 비우면 제한 없음. 현재 접속 IP가 포함되어야 저장됨">
              <input name="adminIps" maxlength={500} value={p.adminIps} placeholder={clientIp(c)} />
            </Field>
            {num('idleMinutes', '미사용 시 자동 로그아웃(분)', '직원 계정 기준. 5~720분')}
            <label class="check field">
              <input type="checkbox" name="mfaRequired" value="1" checked={p.mfaRequired} /> 직원 계정 2단계 인증(OTP) 필수
            </label>
          </div>
          <p class="hint">개인정보의 안전성 확보조치 기준 제6조: 접속 권한 IP 제한, 외부 접속 시 추가 인증, 일정 시간 미사용 시 접속 차단</p>
        </Card>
        <Card title="훈련장려금">
          <div class="form-grid">
            {num('minRate', '지급 최저 단위기간 출석률(%)', undefined, '0.1')}
            {num('allowanceMinHours', '지급 대상 과정 최소 총 훈련시간', '예: 140')}
            {num('shortDayHours', '1일 훈련시간 구분 기준(시간)', '예: 5. 이 시간 미만 과정은 단시간 단가 적용', '0.5')}
            <div></div>
            {num('dailyAllowance', '1일 단가(원), 기준시간 이상')}
            {num('monthlyCap', '단위기간 상한(원), 기준시간 이상')}
            {num('dailyAllowanceShort', '1일 단가(원), 기준시간 미만')}
            {num('monthlyCapShort', '단위기간 상한(원), 기준시간 미만')}
          </div>
        </Card>
        <Card title="추가 수당 (특별훈련수당 등)">
          <div class="form-grid">
            <Field label="수당 명칭">
              <input name="extraLabel" maxlength={30} value={p.extraLabel} />
            </Field>
            {num('extraMinHours', '대상 과정 최소 총 훈련시간', '예: 350')}
            {num('extraDaily', '1일 단가(원)', '0 입력 시 미지급')}
            {num('extraCap', '단위기간 상한(원)')}
          </div>
          <p class="hint">특별훈련수당은 사업 유형(AI 캠퍼스, 기업 및 대학 유형 등)과 주된 훈련장소 지역(수도권, 비수도권, 인구감소지역)에 따라 단가가 다름. 비대면 실시간 훈련은 수도권 단가 적용.</p>
        </Card>
        <Card title="수료, 제적, 위험 관리">
          <div class="form-grid">
            {num('completionRate', '수료 기준 출석률(%)', undefined, '0.1')}
            {num('completionScore', '수료 기준 평가 점수', '0 입력 시 출석률만 적용', '0.1')}
            {num('dropTotalRate', '당연 제적: 총 결석 비율(%) 초과', '예: 20. 전체 소정훈련일수 대비')}
            {num('dropPeriodRate', '당연 제적: 단위기간 결석 비율(%) 이상', '예: 50. 단위기간 소정훈련일수 14일 이상인 경우')}
            {num('riskRate', '중도탈락 위험 경보 출석률(%)', undefined, '0.1')}
            {num('riskAbsentStreak', '연속 결석 경보 일수')}
          </div>
        </Card>
        <Card title="기관 공통 휴강일">
          <Field label="휴강일 목록" hint="한 줄에 하나씩 YYYY-MM-DD 형식. 공휴일, 기관 행사일 등. 소정훈련일수에서 제외됨" wide>
            <textarea name="holidays" rows={6} class="mono">
              {p.holidays.join('\n')}
            </textarea>
          </Field>
        </Card>
        <div class="form-actions">
          <button class="btn">운영 기준 저장</button>
          <Confirm action="/admin/settings/policy/reset" label="기본값으로 되돌리기" message="운영 기준을 기본값으로 되돌림. 휴강일 목록은 유지됨." />
        </div>
      </form>
    </Shell>,
  );
});

admin.post('/settings/policy', need('settings.admin'), async (c) => {
  const f = await c.req.parseBody();
  const cur = c.get('tenant').policy;
  const n = (k: keyof Policy, max: number) => Math.max(0, Math.min(max, float(f[k], cur[k] as number)));
  const holidays = (typeof f.holidays === 'string' ? f.holidays : '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(isDate)
    .sort();
  const next: Policy = {
    ...cur,
    lateToAbsent: Math.round(n('lateToAbsent', 20)),
    graceMinutes: Math.round(n('graceMinutes', 120)),
    halfDayRule: n('halfDayRule', 100),
    lunchStart: typeof f.lunchStart === 'string' && /^\d{2}:\d{2}$/.test(f.lunchStart) ? f.lunchStart : cur.lunchStart,
    lunchMinutes: Math.round(n('lunchMinutes', 180)),
    minRate: n('minRate', 100),
    allowanceMinHours: Math.round(n('allowanceMinHours', 5000)),
    shortDayHours: n('shortDayHours', 24),
    dailyAllowance: int(f.dailyAllowance, cur.dailyAllowance),
    monthlyCap: int(f.monthlyCap, cur.monthlyCap),
    dailyAllowanceShort: int(f.dailyAllowanceShort, cur.dailyAllowanceShort),
    monthlyCapShort: int(f.monthlyCapShort, cur.monthlyCapShort),
    extraLabel: str(f.extraLabel, 30) || cur.extraLabel,
    extraMinHours: Math.round(n('extraMinHours', 5000)),
    extraDaily: int(f.extraDaily, cur.extraDaily),
    extraCap: int(f.extraCap, cur.extraCap),
    completionRate: n('completionRate', 100),
    completionScore: n('completionScore', 100),
    dropTotalRate: n('dropTotalRate', 100),
    dropPeriodRate: n('dropPeriodRate', 100),
    riskRate: n('riskRate', 100),
    riskAbsentStreak: Math.round(n('riskAbsentStreak', 30)),
    holidays: [...new Set(holidays)].slice(0, 400),
    checkinIps: str(f.checkinIps, 500),
    adminIps: parseList(str(f.adminIps, 500)).filter(validEntry).join(', '),
    idleMinutes: Math.min(Math.max(Math.round(n('idleMinutes', 720)) || 30, 5), 720),
    mfaRequired: f.mfaRequired === '1',
  };
  // Never save a list that would lock out the person saving it
  if (next.adminIps && !ipMatches(clientIp(c), next.adminIps)) return go(c, '/admin/settings/policy', 'e:ipself');
  await c.env.DB.prepare('UPDATE tenants SET policy = ? WHERE id = ?').bind(JSON.stringify(next), tid(c)).run();
  await audit(c, 'settings.policy', '', `장려금 ${next.dailyAllowance}/${next.monthlyCap}, 수당 ${next.extraDaily}/${next.extraCap}, 기준 ${next.minRate}%`);
  return go(c, '/admin/settings/policy', 'saved');
});

admin.post('/settings/policy/preset', need('settings.admin'), async (c) => {
  const f = await c.req.parseBody();
  const preset = POLICY_PRESETS.find((x) => x.key === f.preset);
  if (!preset) return go(c, '/admin/settings/policy', 'e:invalid');
  const next: Policy = { ...c.get('tenant').policy, ...preset.values };
  await c.env.DB.prepare('UPDATE tenants SET policy = ? WHERE id = ?').bind(JSON.stringify(next), tid(c)).run();
  await audit(c, 'settings.policy', preset.label);
  return go(c, '/admin/settings/policy', 'applied');
});

admin.post('/settings/policy/reset', need('settings.admin'), async (c) => {
  const next: Policy = { ...DEFAULT_POLICY, holidays: c.get('tenant').policy.holidays };
  await c.env.DB.prepare('UPDATE tenants SET policy = ? WHERE id = ?').bind(JSON.stringify(next), tid(c)).run();
  await audit(c, 'settings.policy.reset');
  return go(c, '/admin/settings/policy', 'saved');
});

/* =====================================================================
 * Feature toggles
 * ===================================================================== */

admin.get('/settings/modules', need('settings.admin'), (c) => {
  const m = c.get('tenant').modules;
  return c.html(
    <Shell c={c} title="기능 사용 설정" sub="사업 성격에 맞지 않는 기능은 꺼서 메뉴에서 숨김">
      <form method="post" action="/admin/settings/modules">
        <Card>
          <div class="module-list">
            {optionalModules().map((x) => (
              <label class="module">
                <input type="checkbox" name="modules" value={x.key} checked={m[x.key] !== false} />
                <span>
                  <strong>{x.label}</strong>
                  <span class="small muted">{x.desc}</span>
                </span>
              </label>
            ))}
          </div>
          <p class="hint">과정 관리, 훈련생 명부, 일일 출결, 월별 출석부는 기본 기능으로 항상 사용. 끈 기능의 자료는 삭제되지 않음.</p>
          <div class="form-actions">
            <button class="btn">저장</button>
          </div>
        </Card>
      </form>
    </Shell>,
  );
});

admin.post('/settings/modules', need('settings.admin'), async (c) => {
  const f = await c.req.parseBody({ all: true });
  const on = new Set((Array.isArray(f.modules) ? f.modules : f.modules ? [f.modules] : []).map(String));
  const next = { ...DEFAULT_MODULES } as Modules;
  for (const x of optionalModules()) next[x.key] = on.has(x.key);
  await c.env.DB.prepare('UPDATE tenants SET modules = ? WHERE id = ?').bind(JSON.stringify(next), tid(c)).run();
  await audit(c, 'settings.modules', '', [...on].join(','));
  return go(c, '/admin/settings/modules', 'saved');
});

/* =====================================================================
 * Tenants
 * ===================================================================== */

admin.get('/tenants', need('tenant.admin'), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.slug, t.name, t.domains, t.active, t.created_at,
       (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id) AS users,
       (SELECT COUNT(*) FROM courses c WHERE c.tenant_id = t.id) AS courses,
       (SELECT COUNT(*) FROM trainees x WHERE x.tenant_id = t.id) AS trainees
     FROM tenants t ORDER BY t.id`,
  ).all<{ id: number; slug: string; name: string; domains: string; active: number; created_at: string; users: number; courses: number; trainees: number }>();
  const cur = c.get('tenant').id;
  return c.html(
    <Shell c={c} title="기관(테넌트) 관리" sub="하나의 배포에서 여러 기관을 각자의 도메인, 브랜드, 자료로 분리 운영">
      <Card title="기관 목록">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>식별자</th>
                <th>기관명</th>
                <th>연결 도메인</th>
                <th class="r">사용자</th>
                <th class="r">과정</th>
                <th class="r">훈련생</th>
                <th>상태</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {results.map((t) => (
                <tr class={t.id === cur ? 'sel-row' : ''}>
                  <td>{t.id}</td>
                  <td>{t.slug}</td>
                  <td>{t.name}</td>
                  <td>
                    <form method="post" action={`/admin/tenants/${t.id}`} class="inline">
                      <input name="domains" value={t.domains} placeholder="lms.example.ac.kr" maxlength={300} />
                      <button class="btn ghost sm">저장</button>
                    </form>
                  </td>
                  <td class="r">{t.users}</td>
                  <td class="r">{t.courses}</td>
                  <td class="r">{t.trainees}</td>
                  <td>{t.active ? <Badge s="운영" /> : <Badge s="종료" />}</td>
                  <td class="nowrap">
                    {t.id !== cur ? (
                      <form method="post" action="/admin/tenants/switch" class="inline">
                        <input type="hidden" name="tenant_id" value={String(t.id)} />
                        <button class="btn sm">전환</button>
                      </form>
                    ) : (
                      <span class="muted small">현재 작업 기관</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul class="dash hint">
          <li>연결 도메인: 쉼표로 여러 개 입력. 해당 도메인 접속 시 로그인 화면부터 기관 브랜드 적용</li>
          <li>도메인 추가 방법: Cloudflare 대시보드 Workers 설정의 Domains and Routes에서 Custom Domain 등록</li>
          <li>고객사 소유 도메인을 대량 연결하는 경우 Cloudflare for SaaS(Custom Hostnames) 검토</li>
        </ul>
      </Card>
      <Card title="기관 추가">
        <form method="post" action="/admin/tenants" class="form-grid compact">
          <Field label="식별자 (영문 소문자, 숫자, 하이픈)">
            <input name="slug" required pattern="[a-z0-9\-]{2,30}" maxlength={30} />
          </Field>
          <Field label="기관명">
            <input name="name" required maxlength={60} />
          </Field>
          <Field label="연결 도메인 (선택)">
            <input name="domains" maxlength={300} />
          </Field>
          <Field label="주 색상">
            <input name="primary" type="color" value="#1f4fbf" />
          </Field>
          <Field label="기관 관리자 아이디 (선택)">
            <input name="admin_id" pattern="[A-Za-z0-9._\-]{4,40}" maxlength={40} />
          </Field>
          <Field label="기관 관리자 비밀번호">
            <input name="admin_pw" type="password" minlength={8} autocomplete="new-password" />
          </Field>
          <div class="form-actions wide">
            <button class="btn">기관 추가</button>
          </div>
        </form>
      </Card>
    </Shell>,
  );
});

admin.post('/tenants', need('tenant.admin'), async (c) => {
  const f = await c.req.parseBody();
  const slug = str(f.slug, 30);
  const name = str(f.name, 60);
  if (!/^[a-z0-9-]{2,30}$/.test(slug) || !name) return go(c, '/admin/tenants', 'e:invalid');
  const dup = await c.env.DB.prepare('SELECT id FROM tenants WHERE slug = ?').bind(slug).first();
  if (dup) return go(c, '/admin/tenants', 'e:dup');
  const adminId = str(f.admin_id, 40);
  const adminPw = typeof f.admin_pw === 'string' ? f.admin_pw : '';
  if (adminId) {
    if (c.get('demo')) return go(c, '/admin/tenants', 'e:demo');
    if (!/^[A-Za-z0-9._-]{4,40}$/.test(adminId)) return go(c, '/admin/tenants', 'e:invalid');
    if (passwordProblem(adminPw)) return go(c, '/admin/tenants', 'e:password');
    if (await c.env.DB.prepare('SELECT id FROM users WHERE login_id = ?').bind(adminId).first()) return go(c, '/admin/tenants', 'e:dup');
  }
  const brand: Brand = { ...DEFAULT_BRAND, orgName: name, shortName: name.slice(0, 2), certIssuer: `${name}장`, primary: typeof f.primary === 'string' && isHex(f.primary) ? f.primary : DEFAULT_BRAND.primary };
  const t = await c.env.DB.prepare('INSERT INTO tenants (slug, name, domains, brand, policy, modules) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(slug, name, normDomains(f.domains), JSON.stringify(brand), JSON.stringify(DEFAULT_POLICY), JSON.stringify(DEFAULT_MODULES))
    .first<{ id: number }>();
  if (adminId)
    await c.env.DB.prepare("INSERT INTO users (tenant_id, login_id, name, role, password_hash) VALUES (?, ?, ?, 'admin', ?)")
      .bind(t!.id, adminId, `${name} 관리자`, await hashPassword(adminPw, iterations(c)))
      .run();
  await audit(c, 'tenant.create', name, slug);
  return go(c, '/admin/tenants', 'created');
});

function normDomains(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .split(/[\s,]+/)
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
    .filter((d) => /^[a-z0-9.-]+$/.test(d))
    .slice(0, 10)
    .join(',');
}

admin.post('/tenants/switch', need('tenant.admin'), async (c) => {
  const f = await c.req.parseBody();
  const id = int(f.tenant_id);
  const t = await c.env.DB.prepare('SELECT id FROM tenants WHERE id = ? AND active = 1').bind(id).first();
  if (!t) return go(c, '/admin/tenants', 'e:notfound');
  await c.env.DB.prepare('UPDATE sessions SET tenant_id = ? WHERE id = ?').bind(id, c.get('user')!.session_id).run();
  return go(c, '/admin', 'switched');
});

admin.post('/tenants/:id', need('tenant.admin'), async (c) => {
  const f = await c.req.parseBody();
  await c.env.DB.prepare('UPDATE tenants SET domains = ? WHERE id = ?').bind(normDomains(f.domains), Number(c.req.param('id'))).run();
  await audit(c, 'tenant.domains', `id:${c.req.param('id')}`, normDomains(f.domains));
  return go(c, '/admin/tenants', 'saved');
});

/* =====================================================================
 * Audit log
 * ===================================================================== */

const ACTION_LABEL: Record<string, string> = {
  login: '로그인',
  'login.fail': '로그인 실패',
  'trainee.view': '개인정보 열람',
  'export.trainees': '명부 내려받기',
  'export.attendance': '출석부 내려받기',
  'export.allowance': '장려금 명단 내려받기',
  'export.applicants': '지원자 내려받기',
  'export.employment': '취업 현황 내려받기',
  'attendance.save': '출결 저장',
  'attendance.import': '출결 업로드',
  'trainee.status': '학적 변동',
  'settings.brand': '화이트라벨 변경',
  'settings.policy': '운영 기준 변경',
  'user.create': '사용자 등록',
  apply: '온라인 지원',
};

admin.get('/audit', need('audit.read'), async (c) => {
  const q = str(c.req.query('q') ?? '', 30);
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM audit_logs WHERE tenant_id = ? AND (? = '' OR action LIKE ? OR target LIKE ? OR user_name LIKE ?) ORDER BY id DESC LIMIT 300",
  )
    .bind(tid(c), q, `%${q}%`, `%${q}%`, `%${q}%`)
    .all<{ id: number; user_name: string | null; action: string; target: string | null; detail: string | null; ip: string | null; created_at: string }>();
  return c.html(
    <Shell c={c} title="감사 로그" sub="접속, 개인정보 열람 및 내려받기, 주요 변경 이력 (최근 300건)">
      <Card>
        <form method="get" class="filter">
          <input name="q" placeholder="행위, 대상, 사용자 검색" value={q} maxlength={30} />
          <button class="btn sm">조회</button>
        </form>
        {results.length === 0 ? (
          <Empty />
        ) : (
          <div class="table-wrap">
            <table class="dense">
              <thead>
                <tr>
                  <th>일시(UTC)</th>
                  <th>사용자</th>
                  <th>행위</th>
                  <th>대상</th>
                  <th>내용</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {results.map((x) => (
                  <tr>
                    <td class="nowrap small">{x.created_at}</td>
                    <td class="nowrap">{x.user_name ?? '-'}</td>
                    <td class="nowrap">{ACTION_LABEL[x.action] ?? x.action}</td>
                    <td class="small">{x.target ?? ''}</td>
                    <td class="small">{x.detail ?? ''}</td>
                    <td class="small muted">{x.ip ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="hint">개인정보의 안전성 확보조치 기준에 따른 접속기록 보관 기간(1년 이상, 대상에 따라 2년 이상)을 고려해 D1 자료를 정기 백업 권장.</p>
      </Card>
    </Shell>,
  );
});

export default defineModule({
  key: 'settings',
  label: '설정',
  desc: '사용자 및 권한, 화이트라벨, 운영 기준, 기능 사용, 기관, 감사 로그',
  core: true,
  menu: [
    { section: '설정', href: '/admin/users', label: '사용자 및 권한', perm: 'user.admin', order: 0 },
    { section: '설정', href: '/admin/settings/brand', label: '화이트라벨', perm: 'settings.admin', order: 10 },
    { section: '설정', href: '/admin/settings/policy', label: '운영 기준', perm: 'settings.admin', order: 20 },
    { section: '설정', href: '/admin/settings/modules', label: '기능 사용 설정', perm: 'settings.admin', order: 30 },
    { section: '설정', href: '/admin/tenants', label: '기관(테넌트) 관리', perm: 'tenant.admin', order: 40 },
    { section: '설정', href: '/admin/audit', label: '감사 로그', perm: 'audit.read', order: 50 },
  ],
  admin,
});
