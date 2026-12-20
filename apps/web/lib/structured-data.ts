/**
 * Structured data (JSON-LD) for search engines (M6D, ADR-039).
 *
 * Rules, from the SEO strategy (structured data policy):
 *
 *   - Markup describes what is visible on the page and nothing more.
 *   - It is written only when the site is meant to be indexed. A preview or
 *     staging build, and any build without a valid site address, has none: the
 *     markup needs absolute addresses, and describing a page search engines
 *     were told to leave alone adds nothing.
 *   - The publisher and author are the brand, as an Organization. No person is
 *     named, and no date, rating, price or image is invented.
 *
 * Types in use: Organization and WebSite (home page), BreadcrumbList (Learn
 * hub and guides, where the breadcrumb is visible) and Article (Learn guides).
 * Types deliberately not in use are listed in ADR-039.
 *
 * Every builder is pure and takes the site config as its last parameter, like
 * lib/seo.ts, so the indexing-on and indexing-off behaviour can both be tested.
 */

import { getSiteConfig, type SiteConfig } from "./site";
import { SITE_NAME } from "./seo";

export type JsonLd = Readonly<Record<string, unknown>>;

export interface Crumb {
  readonly name: string;
  /** Site-relative path, "/" for the home page. */
  readonly path: string;
}

/** Longest headline Google documents for Article markup. */
export const MAX_HEADLINE_LENGTH = 110;

const CONTEXT = "https://schema.org";

/**
 * The canonical address of a path, exactly as lib/seo.ts lists it in the
 * sitemap: the home page is the bare origin, every other page is origin + path.
 */
function absolute(origin: string, path: string): string {
  return path === "/" ? origin : `${origin}${path}`;
}

function publisher(origin: string): JsonLd {
  return { "@type": "Organization", name: SITE_NAME, url: origin };
}

/** The brand as a publisher. Home page only. */
export function organizationJsonLd(
  config: SiteConfig = getSiteConfig(),
): JsonLd | undefined {
  if (!config.indexing || !config.origin) return undefined;
  return {
    "@context": CONTEXT,
    "@type": "Organization",
    name: SITE_NAME,
    url: config.origin,
  };
}

/** The site's name, so search engines show the brand and not a hostname. */
export function websiteJsonLd(
  config: SiteConfig = getSiteConfig(),
): JsonLd | undefined {
  if (!config.indexing || !config.origin) return undefined;
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    name: SITE_NAME,
    url: config.origin,
    publisher: publisher(config.origin),
  };
}

/**
 * A breadcrumb trail, home first, ending at the current page. The trail must
 * match the breadcrumb a visitor sees; the page component renders both from
 * the same list.
 */
export function breadcrumbJsonLd(
  trail: readonly Crumb[],
  config: SiteConfig = getSiteConfig(),
): JsonLd | undefined {
  if (!config.indexing || !config.origin) return undefined;
  const origin = config.origin;
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absolute(origin, crumb.path),
    })),
  };
}

export interface ArticleFacts {
  readonly title: string;
  readonly description: string;
  readonly slug: string;
}

/**
 * A Learn guide. The author and publisher are the brand. There is no
 * datePublished or dateModified: the guides show no date, and a date in the
 * markup that a reader cannot see would not describe the page.
 */
export function articleJsonLd(
  article: ArticleFacts,
  config: SiteConfig = getSiteConfig(),
): JsonLd | undefined {
  if (!config.indexing || !config.origin) return undefined;
  const url = absolute(config.origin, `/learn/${article.slug}`);
  return {
    "@context": CONTEXT,
    "@type": "Article",
    headline: article.title,
    description: article.description,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    author: publisher(config.origin),
    publisher: publisher(config.origin),
  };
}

/**
 * JSON for a <script type="application/ld+json"> element. The characters that
 * could end the element or be misread by an HTML parser are written as
 * escapes, which JSON.parse turns back into the same text.
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
