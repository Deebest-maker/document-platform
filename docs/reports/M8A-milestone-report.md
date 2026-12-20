# M8A Milestone Report: Static hosting mode

**Date:** 2026-12-20
**Status:** Accepted by the Product Owner on 2026-12-20; merged (`cc81d07`)
**Preceding slice:** [M6D](M6D-milestone-report.md) (accepted and merged `09a28c2`); dependency refresh PR #42 (`620256d`).
**Part of:** M8 Staging/Launch (governance §14.4). First slice.
**Decision record:** [ADR-040](../adr/040-m8a-static-hosting-mode.md)

## Summary

The website can now be built as plain files for a free static host, with the same page security policy as the Node server, and the normal build is unchanged. This is what lets the site run at no hosting cost on Cloudflare while the Word to PDF processor lives on its own host (M8B). Nothing is deployed and no account is involved yet.

## What I implemented

1. **Static build mode.** `STATIC_EXPORT=on` builds the site to `apps/web/out` (405 files, 9.9 MB, no file near the host's 25 MiB limit). `pnpm --filter @document-platform/web build:static` runs the whole chain. Off by default.
2. **Generated, checked `_headers`.** `scripts/static-headers.mjs` writes the security headers from the same policy constants and page hashes the Node server uses. It refuses to publish unless every page gets exactly one policy (its own), no rule uses the detach operator, the host's limits (100 rules, 2,000 characters a line) hold, and the file agrees with the built pages' indexing setting. 30 rules today.
3. **No link prefetch on a static export** (`components/site-link.tsx`; a test fails if any other file imports `next/link`).
4. **A CI job, `web-static`**, which builds the export, serves it with Cloudflare's own local server at a fixed version and runs the Chromium suite against it. The `web` gate requires it.
5. **Small supporting changes:** `robots` and `sitemap` marked static (no effect on the normal build); the out folder ignored by type check, lint and format; `E2E_BASE_URL` for the browser tests; `apps/web/wrangler.jsonc` (static assets, 404 page).

## What I found

1. **Next.js ignores `proxy.ts` in an export** with a warning, so the existing file needs no change and the Node build keeps its policy.
2. **Prefetching sends HEAD requests on a static export.** They carry no document data but broke the tests' "plain GET only" privacy check in ten tests (found in the spike). Fixed by decision 3.
3. **Two policies on one page.** Cloudflare's rules combine; a shared fallback policy plus a page's own policy would both be enforced and break the page. On the local Cloudflare server the documented detach operator also failed to remove it for the home page. The generator avoids both by giving each page one rule and the shared rule none, and the check proves it for all 27 pages.
4. **The 404 page cannot carry a policy on a static host** (a host matches rules by the requested path, and an unknown path has none). Limitation 1 of the ADR; needs your decision.
5. **Page caching is simpler on this host.** Pages revalidate on every visit, so a deploy needs no cache purge (the M7 note about purging no longer applies here).
6. **The export copies the workers' TypeScript source files** next to the compiled files. They are client code and already public; I left them alone.

## Verification

- **Unit tests:** web 508 (up from 471: 37 new for the headers generator and its checks, the hosting switch and the link rule), library 315. Format, lint and type check pass; `pnpm check:traceability` passes (Automated 66, Partial 17, Manual 2, Gap 2, Deferred 15).
- **Normal build, full browser suite (desktop and mobile Chromium):** 489 passed, 3 skipped, the same result as before this slice.
- **Static build, served by Cloudflare's local server, Chromium:** 243 passed, 3 skipped, 0 failed. Two tests check the static equivalent with `E2E_STATIC=1` (the 404 page; the page cache lifetime), both named in the test and the ADR.
- **Indexing-on static build** (`SITE_URL=https://pdfclasp.app SITE_INDEXING=on`): passes the policy audit; no `X-Robots-Tag`; structured data present; `robots.txt` allows the site and names the sitemap.
- **A build and a headers step run with different indexing settings** are refused (checked by hand and by test).
- **CI:** results are in the pull request.

## Known limitations

1. The 404 page and non-page files carry no page policy (ADR-040, 1 and 2).
2. Tested on Cloudflare's local server, not on Cloudflare itself (first exercised at M8C).
3. The static job runs desktop Chromium only; mobile Chromium, Firefox and WebKit ran on the normal build, not the static one.
4. The Word to PDF API is not reachable in a static export (M8B). The tests for that tool use a mocked processor, as before.
5. No HTTPS header (HSTS), domain or deploy pipeline yet (M8C).
6. The headers file allows 100 rules and 30 are used. If the site grows past that, the build fails with a message instead of publishing a file the host would cut short.

## Deviations from documentation

- The DevOps plan assumed a Node or Docker web host. This slice adds a static option with your approval (2026-12-20). The plan should be updated at M8C when the host is chosen for real.
- ADR-034's 404-page policy does not hold on a static host (limitation 1).

## Security and privacy

- LOCAL tools are unchanged: no document leaves the browser. A static host sees only page requests (network address, page, time).
- **The privacy page must name the hosting provider** (Cloudflare), at M8D.
- No new runtime dependency. Wrangler is installed only inside the CI job, at a fixed version, and is not in the lockfile or the shipped site.

## Decisions for the Product Owner

1. Accept the 404-page gap (limitation 1), or ask for another way?
2. Accept the CI job's use of Wrangler as test tooling only?

## Recommended next milestone

**M8B: the Word to PDF link and its processor host.** It needs you to open a Google Cloud account with your Mastercard (I cannot enter card details; I will give exact steps). Free tier, one container, capped to one instance so a traffic spike cannot run up a bill. Tested end to end with real Word files, including large ones and the first conversion after the host has gone to sleep.
