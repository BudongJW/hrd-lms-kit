/**
 * Module contract
 *
 * A module is one feature folder under src/modules/<key>/ that exports a ModuleDef.
 * The registry (src/modules/index.ts) mounts its routes, adds its menu items,
 * creates its tables and checks its dependencies. Delete a module from the
 * registry and everything it brought disappears from the build.
 */
import type { Hono } from 'hono';
import type { Perm } from '../config';
import type { AppEnv } from '../types';

/** Sidebar sections in display order */
export const SECTIONS = ['현황', '과정 운영', '출결 및 수당', '성과 관리', '기록', '연동', '설정'] as const;
export type Section = (typeof SECTIONS)[number];

export interface Terms {
  trainee: string;
  course: string;
  instructor: string;
}

export interface MenuItem {
  section: Section;
  href: string;
  /** Static label, or a function of the tenant's terminology */
  label: string | ((t: Terms) => string);
  perm?: Perm;
  /** Highlight only on an exact path match */
  exact?: boolean;
  /** Sort order inside the section (lower first) */
  order?: number;
}

export interface ModuleDef {
  /** Unique key. Also the key tenants use to switch the module on or off */
  key: string;
  /** Name shown in the Features screen (Korean UI) */
  label: string;
  /** One-line description shown in the Features screen */
  desc: string;
  /** Core modules are always on and cannot be switched off per tenant */
  core?: boolean;
  /** Keys of modules this one needs */
  requires?: string[];
  /** CREATE TABLE / CREATE INDEX statements (use IF NOT EXISTS) */
  tables?: string[];
  /** Names of the tables above (used by demo seeding and cleanup) */
  tableNames?: string[];
  /** Sidebar entries */
  menu?: MenuItem[];
  /** Routes mounted at /admin (admin guard applied) */
  admin?: Hono<AppEnv>;
  /** Routes mounted at /me (trainee portal) */
  portal?: Hono<AppEnv>;
  /** Routes mounted at / (public) */
  web?: Hono<AppEnv>;
}

export function defineModule(m: ModuleDef): ModuleDef {
  return m;
}
