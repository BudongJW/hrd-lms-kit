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
import download from './download';
import lectures from './lectures';
import deadlines from './deadlines';
import evidence from './evidence';
import cases from './cases';
import acks from './acks';
import privacy from './privacy';
import discord from './discord';

const ALL_MODULES: ModuleDef[] = [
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
  deadlines,
  applicants,
  counseling,
  leaves,
  evidence,
  cases,
  acks,
  privacy,
  discord,
  allowance,
  assessments,
  completion,
  employment,
  logs,
  notices,
  selfCheckin,
  lectures,
  integrations,
  intro,
  protect,
  download,
];

/**
 * Optional selection without editing this file: a comma list of optional module keys in
 * globalThis.HRD_MODULES. The Docker and Node server set it from the MODULES variable; a Cloudflare
 * build can set it with "define" in wrangler.jsonc. Core modules and dependencies are added automatically.
 * Empty or unset means every module listed above.
 */
function select(all: ModuleDef[]): ModuleDef[] {
  const raw = ((globalThis as { HRD_MODULES?: string }).HRD_MODULES ?? '').trim();
  if (!raw || raw === 'all') return all;
  const byKey = new Map(all.map((m) => [m.key, m]));
  const keep = new Set(all.filter((m) => m.core).map((m) => m.key));
  const add = (k: string) => {
    const m = byKey.get(k);
    if (!m || keep.has(k)) return;
    keep.add(k);
    for (const d of m.requires ?? []) add(d);
  };
  for (const k of raw.split(/[\s,]+/)) add(k);
  return all.filter((m) => keep.has(m.key));
}

export const MODULE_LIST: ModuleDef[] = select(ALL_MODULES);

/** Every module in this source tree, selected or not (used by the package builder) */
export const AVAILABLE_MODULES: readonly ModuleDef[] = ALL_MODULES;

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
