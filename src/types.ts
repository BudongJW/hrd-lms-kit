import type { Context } from 'hono';
import type { Brand, Modules, Policy, Role } from './config';

export interface Env {
  DB: D1Database;
  DEMO_MODE?: string;
  SETUP_TOKEN?: string;
  PBKDF2_ITERATIONS?: string;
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
