/**
 * Crawler policy
 *
 * Search engines (Google, Naver, Bing, Daum) are welcome. AI training and answer-engine
 * crawlers and common scraping tools are refused twice:
 *   1. robots.txt lists them with Disallow: / (polite crawlers stop here)
 *   2. botGuard returns 403 when the User-Agent matches (for crawlers that ignore robots.txt)
 * Set BOT_POLICY = "off" to turn the 403 check off. Cloudflare's own "Block AI bots" and
 * "Bot Fight Mode" switches add network-level blocking on top (see docs/07-security.md).
 */
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';

/** AI crawlers and AI agents, by robots.txt token. Kept in one list so robots.txt and the 403 check agree */
export const AI_CRAWLERS = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'Claude-Web',
  'anthropic-ai',
  'Google-Extended',
  'Google-CloudVertexBot',
  'GoogleOther',
  'Applebot-Extended',
  'PerplexityBot',
  'Perplexity-User',
  'CCBot',
  'Bytespider',
  'Amazonbot',
  'meta-externalagent',
  'meta-externalfetcher',
  'FacebookBot',
  'cohere-ai',
  'cohere-training-data-crawler',
  'Diffbot',
  'YouBot',
  'AI2Bot',
  'Ai2Bot-Dolma',
  'DuckAssistBot',
  'MistralAI-User',
  'ImagesiftBot',
  'Omgilibot',
  'Timpibot',
  'img2dataset',
  'Kangaroo Bot',
  'Webzio-Extended',
  'iaskspider',
  'Brightbot',
  'TikTokSpider',
  'SemrushBot-OCOB',
  'Scrapy',
];

/** Scraping libraries and headless browsers (User-Agent substrings, matched case-insensitively) */
const SCRAPERS = [
  'python-requests',
  'python-urllib',
  'python-httpx',
  'aiohttp',
  'httpclient',
  'go-http-client',
  'okhttp',
  'node-fetch',
  'axios/',
  'undici',
  'headlesschrome',
  'phantomjs',
  'selenium',
  'puppeteer',
  'playwright',
  'colly',
  'zgrab',
  'masscan',
  'nikto',
  'sqlmap',
  'nuclei',
  'wpscan',
  'dirbuster',
  'gobuster',
];

/* Google's Search crawlers use "Googlebot"; Google-Extended is only a robots.txt token, so blocking it does not affect Search */
const blockList = [...AI_CRAWLERS, ...SCRAPERS].map((s) => s.toLowerCase());

export function isBlockedAgent(ua: string): boolean {
  const u = ua.toLowerCase();
  if (!u.trim()) return true; // no User-Agent at all
  return blockList.some((t) => u.includes(t));
}

/** Paths every client may read (crawler policy files and the health check) */
// Discord's command requests are checked by their Ed25519 signature instead
const OPEN_PATHS = /^\/(robots\.txt|sitemap\.xml|health|favicon\.svg|\.well-known\/.*|discord\/interactions)$/;

export const botGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.env.BOT_POLICY === 'off' || OPEN_PATHS.test(c.req.path)) return next();
  if (isBlockedAgent(c.req.header('user-agent') ?? '')) {
    return c.text('Automated access to this site is not permitted. See /robots.txt', 403, {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, noai, noimageai',
    });
  }
  return next();
};
