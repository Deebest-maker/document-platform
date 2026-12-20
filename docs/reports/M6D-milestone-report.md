# M6D Milestone Report: Brand, publisher line and structured data

**Date:** 2026-12-20
**Status:** Implemented; Product Owner acceptance pending
**Preceding slice:** [M7I](M7I-milestone-report.md) (accepted 2026-11-04, merged `1ee0994`); M6C was the last M6 slice before it ([M6C](M6C-milestone-report.md), `a5a26c9`).
**Part of:** M6 Content/SEO (governance §14.2). This is the last M6 slice.
**Decision record:** [ADR-039](../adr/039-m6d-brand-and-structured-data.md)

## Summary

The site now has its public identity: **PDF Clasp**, on `pdfclasp.app`, with the brand as the only publisher (no person named). Each Learn guide shows a breadcrumb and "By PDF Clasp". When the site is built as indexable, the pages carry structured data that matches what they show. The real address is still set at M8 (`SITE_URL=https://pdfclasp.app`, `SITE_INDEXING=on`); until then every build is a preview with no markup, as before.

## What I implemented

1. **Brand.** "PDF Clasp" replaces the working name in the title template, header, footer and About page. A test fails if the old name returns to what visitors read.
2. **Byline and breadcrumb** on the eight guides: "Home › Learn › guide" (the current page is text, not a link) and "By PDF Clasp".
3. **Structured data** (JSON-LD), only on an indexable build: `Organization` and `WebSite` on the home page; `BreadcrumbList` and `Article` on each guide. Author and publisher are the brand. No date, image, logo, rating or price is invented.
4. **A build fix** (finding 1).

## What I found

1. **An indexing build failed the post-build security audit.** The audit refused every `<link>` that points to another origin, and an indexable build writes `<link rel="canonical" href="https://pdfclasp.app/...">` on every page. Nothing had ever built the site with indexing on, so this was never seen. It would have stopped the M8 production build. The audit now ignores links that only describe the page (canonical, alternate and similar) and still refuses a `<link>` that loads something (tested, including `canonical stylesheet`).
2. **Dependency advisories, and a CI gate that is now red (not changed here).** New advisories have been published since the last green run on 2026-11-04. CI's audit step fails on 2 critical and 2 high: `cross-spawn` (Windows-only, through the `cross-env` build tool) and `vite` (a development server, through `vitest`). Separately, `pnpm audit --prod` reports 7 moderate advisories on Next.js 16.4.2 (patched in 16.4.5; they concern caching, response handling in self-hosted setups and image handling), moderate `semver` advisories under Next, and critical/high `cross-spawn` advisories that the registry describes as Windows-only, through the `cross-env` build tool. I have not assessed how far a static, prerendered site is exposed. This needs a separate, small upgrade slice, since it changes pinned versions. It must land before this PR can merge on a green CI.
3. **Preview copy is stale.** The home page and the preview strip still say "in progress" and "tools planned", although 12 tools work. This needs a launch-copy pass in M8; I did not change it here.

## Verification

- **Unit tests:** web 471 (up from 452: 17 new structured-data and brand tests, 2 new audit tests), library 315. Format, lint, type check pass; `pnpm check:traceability` passes.
- **Real indexing-on build** (`SITE_URL=https://pdfclasp.app SITE_INDEXING=on`): passes the policy audit; 29 inline scripts hashed, the same as a default build (the markup is data, not script). 29 pages checked: the home page has `Organization` and `WebSite`; each guide has `Article` and `BreadcrumbList`; tool, About and Learn hub pages have none. Every canonical link is the page's own address. 59 addresses inside the markup were compared with the built sitemap (27 entries): all are in it. `robots.txt` allows the site and names the sitemap.
- **Browser tests** (new `structured-data.spec.ts`: no markup on a preview build, breadcrumb items and links, byline). Full local suite on a default build: **489 passed, 3 skipped** (desktop and mobile Chromium). On CI, both browser jobs (chromium, mobile-chromium), the processor and the processor container pass.
- **CI is red on one step that is not M6D.** `web-quality` fails at `pnpm audit --audit-level=high`, the dependency gate (finding 2). The lockfile is unchanged by this PR, so `main` would fail the same step if it ran today. Every other `web-quality` step passes (format, lint, type check, unit tests, traceability, build).

## Known limitations

- Markup does not guarantee rich results or ranking.
- No dates on guides or in the markup. Add the real publication date at launch, in the page and the markup together.
- No social preview image: it needs designed brand artwork, which does not exist. Original M6 plans also mentioned category pages; none were requested.
- Breadcrumbs only on guides. Tool pages sit one level under the home page and have no breadcrumb.
- Structured data has been checked against my own rules and the built pages, not against Google's Rich Results Test (it needs the live site, so it belongs to M8).

## Deviations from documentation

None. The structured-data policy (SEO strategy §12) is followed: markup only where the visible page matches, no forced `SoftwareApplication`, no FAQ markup.

## Security and privacy

No document data is involved. The only new output is public page metadata. The JSON is escaped so page text cannot end the script element (tested). The security policy is unchanged apart from finding 1.

## Files

- New: `apps/web/lib/structured-data.ts`, `apps/web/components/json-ld.tsx`, `apps/web/components/breadcrumbs.tsx`, `apps/web/tests/structured-data.test.tsx`, `apps/web/e2e/structured-data.spec.ts`, ADR-039, this report.
- Changed: `lib/seo.ts` (brand name), `components/site-header.tsx`, `components/site-footer.tsx`, `components/learn-article.tsx`, `app/page.tsx`, `app/about/page.tsx`, `app/globals.css` (breadcrumb, byline), `scripts/csp-manifest.mjs` and its test, `e2e/discovery.spec.ts` (title), ADR index, ADR-031 (one note), governance M6 row.

## Decisions for you

1. **Accept M6D**, or tell me what to change.
2. **Dependency upgrade slice** (finding 2), **before this PR can merge on green CI**: Next.js to 16.4.5 or later, plus the `cross-env` and `vitest` chains. My recommendation: yes, as its own small PR, merged first. Then I update this branch and CI should go green.
3. **Next:** M8 (staging and launch). It needs your hosting choice, final legal copy, a real contact channel, and a copy pass on the home page. Optional first: the small slice that runs the skipped real-LibreOffice and qpdf tests in CI (see the M7I report).
