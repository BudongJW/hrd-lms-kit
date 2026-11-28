/** Tenant lookup and white-label merge */
import { getCookie } from 'hono/cookie';
import { DEFAULT_BRAND, DEFAULT_MODULES, DEFAULT_POLICY, type Brand, type Modules, type Policy } from '../config';
import type { Ctx, Tenant } from '../types';
import { isHex, safeJson } from './util';

interface TenantRow {
  id: number;
  slug: string;
  name: string;
  domains: string;
  active: number;
  brand: string;
  policy: string;
  modules: string;
}

export function parseTenant(r: TenantRow): Tenant {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    domains: r.domains,
    active: r.active,
    brand: { ...DEFAULT_BRAND, ...safeJson<Partial<Brand>>(r.brand, {}) },
    policy: { ...DEFAULT_POLICY, ...safeJson<Partial<Policy>>(r.policy, {}) },
    modules: { ...DEFAULT_MODULES, ...safeJson<Partial<Modules>>(r.modules, {}) },
  };
}

export async function tenantById(db: D1Database, id: number): Promise<Tenant | null> {
  const r = await db.prepare('SELECT * FROM tenants WHERE id = ? AND active = 1').bind(id).first<TenantRow>();
  return r ? parseTenant(r) : null;
}

/** Tenant by hostname, falling back to the first tenant */
export async function tenantByHost(db: D1Database, host: string): Promise<Tenant | null> {
  const h = host.toLowerCase().split(':')[0];
  const { results } = await db.prepare('SELECT * FROM tenants WHERE active = 1 ORDER BY id').all<TenantRow>();
  if (!results.length) return null;
  const hit = results.find((r) =>
    r.domains
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean)
      .includes(h),
  );
  return parseTenant(hit ?? results[0]);
}

/* ---------- Demo preview (cookie) ---------- */

export const PREVIEW_KEYS = ['orgName', 'shortName', 'primary', 'accent', 'termTrainee', 'termCourse', 'termInstructor', 'logoUrl', 'font', 'loginNotice'] as const;

export function previewCookieName(tenantId: number): string {
  return `bp_${tenantId}`;
}

/** In demo mode, white-label changes live in a cookie for this visitor only */
export function applyPreview(c: Ctx, t: Tenant): { tenant: Tenant; previewing: boolean } {
  const raw = getCookie(c, previewCookieName(t.id));
  if (!raw) return { tenant: t, previewing: false };
  const p = safeJson<Record<string, string>>(decodeURIComponent(raw), {});
  const brand: Brand = { ...t.brand };
  for (const k of PREVIEW_KEYS) {
    const v = p[k];
    if (typeof v !== 'string') continue;
    if ((k === 'primary' || k === 'accent') && !isHex(v)) continue;
    if (k === 'logoUrl' && v && !/^https:\/\//.test(v)) continue;
    if (k === 'font') {
      if (v === 'pretendard' || v === 'system') brand.font = v;
      continue;
    }
    (brand as unknown as Record<string, string>)[k] = v.slice(0, 120);
  }
  return { tenant: { ...t, brand }, previewing: true };
}
