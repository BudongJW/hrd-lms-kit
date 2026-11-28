/**
 * Module registry
 *
 * This list decides what goes into your build. To drop a feature, delete its line
 * (and anything that requires it). Its routes, menu items and tables go with it.
 * To add a feature, create src/modules/<key>/index.tsx with defineModule() and add it here.
 *
 * Optional modules can also be switched off per tenant in Admin > 기능 사용 설정
 * without rebuilding.
 */
import type { ModuleDef } from './types';
import site from './site';
import dashboard from './dashboard';
import courses from './courses';
import trainees from './trainees';
import attendance from './attendance';
import portal from './portal';
import settings from './settings';
import applicants from './applicants';
import counseling from './counseling';
import leaves from './leaves';
import allowance from './allowance';
import assessments from './assessments';
import completion from './completion';
import employment from './employment';
import logs from './logs';
import notices from './notices';
import selfCheckin from './selfCheckin';
import integrations from './integrations';
import intro from './intro';
import seo from './seo';
import protect from './protect';

export const MODULE_LIST: ModuleDef[] = [
  // Core (always on)
  site,
  dashboard,
  courses,
  trainees,
  attendance,
  portal,
  settings,
  seo,
  // Optional
  applicants,
  counseling,
  leaves,
  allowance,
  assessments,
  completion,
  employment,
  logs,
  notices,
  selfCheckin,
  integrations,
  intro,
  protect,
];

const BY_KEY = new Map(MODULE_LIST.map((m) => [m.key, m]));

// Fail fast on a broken selection (missing dependency or duplicate key)
for (const m of MODULE_LIST) {
  for (const dep of m.requires ?? []) {
    if (!BY_KEY.has(dep)) throw new Error(`Module "${m.key}" requires "${dep}", which is not in src/modules/index.ts`);
  }
}
if (BY_KEY.size !== MODULE_LIST.length) throw new Error('Duplicate module key in src/modules/index.ts');

/** Is the module part of this build? */
export function installed(key: string): boolean {
  return BY_KEY.has(key);
}

export function getModule(key: string): ModuleDef | undefined {
  return BY_KEY.get(key);
}

/** Optional modules (shown in the per-tenant feature toggles) */
export function optionalModules(): ModuleDef[] {
  return MODULE_LIST.filter((m) => !m.core);
}

/** All CREATE statements from installed modules */
export function moduleTables(): string[] {
  return MODULE_LIST.flatMap((m) => m.tables ?? []);
}

/** Names of tables that exist in this build */
export const INSTALLED_TABLES = new Set(['meta', 'tenants', 'users', 'sessions', 'audit_logs', ...MODULE_LIST.flatMap((m) => m.tableNames ?? [])]);

export function hasTable(name: string): boolean {
  return INSTALLED_TABLES.has(name);
}
