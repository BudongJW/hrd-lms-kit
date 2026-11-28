import type { Context } from 'hono';
import type { Brand, Modules, Policy, Role } from './config';

export interface Env {
  DB: D1Database;
  DEMO_MODE?: string;
  SETUP_TOKEN?: string;
  PBKDF2_ITERATIONS?: string;
  /** Public-sector API keys (Worker secrets, all optional; see docs/06-integrations.md) */
  DATA_GO_KR_KEY?: string;
  WORK24_COURSE_KEY?: string;
  WORK24_JOB_KEY?: string;
  /** HRD-Net Open API key (training institution members only), used for attendance reconciliation */
  HRDNET_KEY?: string;
  /** Public site address for canonical links and the sitemap, e.g. https://hrd-lms.site */
  SITE_URL?: string;
  /** Search Console and Naver Search Advisor ownership tokens (optional) */
  GOOGLE_SITE_VERIFICATION?: string;
  NAVER_SITE_VERIFICATION?: string;
  /** Policy preset applied when the first institution is created (kdt, ai-metro, ai-nonmetro, ai-depop, partner-metro, partner-nonmetro, partner-depop, card) */
  POLICY_PRESET?: string;
  /** "off" disables the AI crawler and scraper 403 check */
  BOT_POLICY?: string;
  /** Cloudflare Turnstile on login and application forms (optional, both required to enable) */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** Workers rate limiting bindings (optional) */
  RL_AUTH?: RateLimit;
  RL_WRITE?: RateLimit;
  /** Discord community module (all optional; see docs/12-discord.md) */
  DISCORD_APP_ID?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_API?: string;
  /** R2 bucket for evidence files (optional; without it files are stored in the database) */
  FILES?: R2Bucket;
}

export interface Tenant {
  id: number;
  slug: string;
  name: string;
  domains: string;
  active: number;
  brand: Brand;
  policy: Policy;
  modules: Modules;
}

export interface SessionUser {
  id: number;
  tenant_id: number; // home tenant
  login_id: string;
  name: string;
  role: Role;
  session_id: string;
  active_tenant_id: number; // tenant in use (platform admins can switch)
  session_created?: string; // sessions.created_at (UTC, SQLite format)
  session_expires?: string; // sessions.expires_at (ISO)
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    tenant: Tenant;
    user: SessionUser | null;
    demo: boolean;
    previewing: boolean;
    tenantList: { id: number; name: string }[];
  };
};

export type Ctx = Context<AppEnv>;

export interface Course {
  id: number;
  tenant_id: number;
  program: string;
  name: string;
  cohort: string;
  hrd_course_id: string | null;
  hrd_round: string | null;
  ncs_code: string | null;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  daily_hours: number;
  weekdays: string;
  capacity: number;
  location: string | null;
  manager_id: number | null;
  status: string;
  recruit_start: string | null;
  recruit_end: string | null;
  description: string | null;
}

export interface Trainee {
  id: number;
  tenant_id: number;
  course_id: number;
  user_id: number | null;
  name: string;
  birth: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  enrolled_at: string | null;
  dropped_at: string | null;
  drop_reason: string | null;
  allowance_excluded: number;
  outcome_excluded: number;
  cert_competency: string | null;
  cert_project: string | null;
  memo: string | null;
}

export interface AttRow {
  trainee_id: number;
  date: string;
  status: string;
  check_in: string | null;
  check_out: string | null;
  note: string | null;
  source: string | null;
}
