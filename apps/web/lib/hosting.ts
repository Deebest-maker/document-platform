/**
 * Hosting mode (M8A, ADR-040).
 *
 * One build-time setting, read once per build:
 *
 *   STATIC_EXPORT  the exact value "on" builds the site as plain files (the
 *                  `out/` folder) for a static host such as Cloudflare.
 *
 * It is off by default, so `next build` and `next start` behave exactly as
 * before. Like SITE_INDEXING, one build is one environment: the same files are
 * never served both ways.
 *
 * What changes when it is on:
 *  - there is no Next.js server, so no proxy.ts, no `headers()` and no
 *    `rewrites()`: the security headers become a `_headers` file written by
 *    scripts/static-headers.mjs, and the Word to PDF API is reached through
 *    the host's own routing (M8B);
 *  - links do not prefetch (see components/site-link.tsx).
 */

export interface HostingConfig {
  /** True only when STATIC_EXPORT is exactly "on". */
  readonly staticExport: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;

export function getHostingConfig(env: Env = process.env): HostingConfig {
  return { staticExport: env.STATIC_EXPORT === "on" };
}
