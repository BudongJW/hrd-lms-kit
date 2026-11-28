/**
 * Crawler policy files: robots.txt, sitemap.xml, security.txt, tdmrep.json
 *
 * Demo mode (the public product site): search engines may index the landing page and the
 * intro deck; every app screen is excluded. Institution deployments (DEMO_MODE false) are
 * private systems, so the whole site is excluded from search.
 * AI crawlers are refused in both cases (list in src/lib/bots.ts).
 */
import { Hono } from 'hono';
import { PRODUCT } from '../../config';
import { AI_CRAWLERS } from '../../lib/bots';
import { siteInfo } from '../../lib/seo';
import type { AppEnv } from '../../types';
import { defineModule } from '../types';

/** Bump when the public pages change meaningfully */
const LAST_UPDATED = '2026-11-28';

/** Public pages listed in the sitemap (demo mode only) */
const PUBLIC_PAGES = [
  { path: '/', priority: '1.0', freq: 'weekly' },
  { path: '/intro', priority: '0.8', freq: 'monthly' },
  { path: '/download', priority: '0.7', freq: 'monthly' },
  { path: '/assets/download/hrd-lms-kit-intro.pdf', priority: '0.5', freq: 'monthly' },
];

const PRIVATE_PATHS = ['/admin', '/me', '/login', '/logout', '/tour', '/setup', '/account', '/apply'];

const web = new Hono<AppEnv>();
const text = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' };

web.get('/robots.txt', (c) => {
  const site = siteInfo(c);
  const demo = c.get('demo');
  const lines = [
    '# Crawler policy',
    '# Search engines may index the public pages. AI training, AI answer engines and scrapers may not.',
    '',
    ...AI_CRAWLERS.map((a) => `User-agent: ${a}`),
    'Disallow: /',
    '',
    'User-agent: *',
    'Content-Signal: search=yes, ai-input=no, ai-train=no',
    ...(demo ? PRIVATE_PATHS.map((p) => `Disallow: ${p}`) : ['Disallow: /']),
    '',
    ...(demo ? [`Sitemap: ${site.url}/sitemap.xml`] : []),
  ];
  return c.body(lines.join('\n') + '\n', 200, text);
});

web.get('/sitemap.xml', (c) => {
  if (!c.get('demo')) return c.notFound();
  const site = siteInfo(c);
  const urls = PUBLIC_PAGES.map(
    (p) => `  <url>\n    <loc>${site.url}${p.path}</loc>\n    <lastmod>${LAST_UPDATED}</lastmod>\n    <changefreq>${p.freq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`,
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});

/** RFC 9116. Expires is kept about six months ahead */
web.get('/.well-known/security.txt', (c) => {
  const site = siteInfo(c);
  const expires = new Date(Date.now() + 180 * 86400 * 1000);
  expires.setUTCHours(0, 0, 0, 0);
  const body = [
    `Contact: ${PRODUCT.repo}/security/advisories/new`,
    `Expires: ${expires.toISOString()}`,
    'Preferred-Languages: ko, en',
    `Policy: ${PRODUCT.repo}/blob/main/SECURITY.md`,
    `Canonical: ${site.url}/.well-known/security.txt`,
  ].join('\n');
  return c.body(body + '\n', 200, text);
});

/** W3C TDM Reservation Protocol: text and data mining rights are reserved for the whole site */
web.get('/.well-known/tdmrep.json', (c) => c.json([{ location: '/*', 'tdm-reservation': 1 }], 200, { 'Cache-Control': 'public, max-age=86400' }));

export default defineModule({
  key: 'seo',
  label: '검색 노출 정책',
  desc: 'robots.txt, 사이트맵, 보안 연락처, AI 수집 거부 표시',
  core: true,
  web,
});
