/**
 * Search metadata for public pages (landing, intro deck)
 *
 * SITE_URL (for example https://hrd-lms.site) fixes the canonical address. Without it the
 * request origin is used. GOOGLE_SITE_VERIFICATION and NAVER_SITE_VERIFICATION are optional
 * Search Console and Naver Search Advisor tokens.
 */
import type { FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { PRODUCT } from '../config';
import type { Ctx } from '../types';

export interface SiteInfo {
  url: string; // origin, no trailing slash
  google?: string;
  naver?: string;
}

export function siteInfo(c: Ctx): SiteInfo {
  const fixed = (c.env.SITE_URL ?? '').trim().replace(/\/+$/, '');
  return {
    url: /^https?:\/\/[^/]+$/.test(fixed) ? fixed : new URL(c.req.url).origin,
    google: c.env.GOOGLE_SITE_VERIFICATION,
    naver: c.env.NAVER_SITE_VERIFICATION,
  };
}

export const SITE_NAME = 'HRD 키트';
export const SITE_DESC =
  'KDT, AI 캠퍼스, 국민내일배움카드 훈련기관을 위한 오픈소스 훈련행정 LMS. 출결, 훈련장려금, 수료 판정, 취업 관리를 한 곳에서 처리';
export const SITE_KEYWORDS = 'LMS, 훈련행정, KDT, K-디지털 트레이닝, AI 캠퍼스, 국민내일배움카드, 훈련장려금, 출결관리, 수료 판정, 취업률, HRD-Net, 오픈소스 LMS';

/** JSON-LD is a data block, so it is not affected by the script-src policy. "<" is escaped so the text cannot close the tag */
const jsonLd = (data: unknown) => raw(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);

export const SeoMeta: FC<{ site: SiteInfo; path: string; title: string; description: string; type?: 'website' | 'article'; home?: boolean }> = ({
  site,
  path,
  title,
  description,
  type = 'website',
  home,
}) => {
  const url = `${site.url}${path}`;
  const image = `${site.url}/assets/img/og.png?v=2`;
  return (
    <>
      <meta name="description" content={description} />
      <meta name="keywords" content={SITE_KEYWORDS} />
      <meta name="robots" content="index, follow, max-image-preview:large, noai, noimageai" />
      <link rel="canonical" href={url} />
      <meta name="theme-color" content="#3b6cf6" />
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:locale" content="ko_KR" />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={image} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content="HRD 키트 훈련행정 LMS" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={image} />
      {site.google ? <meta name="google-site-verification" content={site.google} /> : null}
      {site.naver ? <meta name="naver-site-verification" content={site.naver} /> : null}
      <link rel="sitemap" type="application/xml" href="/sitemap.xml" />
      {home
        ? jsonLd({
            '@context': 'https://schema.org',
            '@graph': [
              { '@type': 'WebSite', '@id': `${site.url}/#website`, url: `${site.url}/`, name: SITE_NAME, inLanguage: 'ko-KR', description },
              {
                '@type': 'SoftwareApplication',
                name: SITE_NAME,
                alternateName: 'HRD LMS Kit',
                url: `${site.url}/`,
                image,
                description,
                applicationCategory: 'EducationalApplication',
                applicationSubCategory: 'Learning Management System',
                operatingSystem: 'Web',
                inLanguage: 'ko-KR',
                softwareVersion: PRODUCT.version,
                license: 'https://opensource.org/licenses/MIT',
                sameAs: [PRODUCT.repo],
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
                featureList: ['훈련생 출결 관리', '훈련장려금 자동 산정', '수료 판정', '취업 성과 관리', '기관별 화이트라벨', '공공데이터 API 연동'],
              },
            ],
          })
        : null}
    </>
  );
};
