# ADR-040: Static hosting mode for the website (M8A)

**Status:** Implemented under the M8 gate approved by the Product Owner on 2026-12-20; accepted by the Product Owner on 2026-12-20 and merged (`cc81d07`)
**Date:** 2026-12-20
**Scope:** An opt-in build mode that produces the website as plain files for a static host, the response headers that mode needs, a link setting, and a CI job that tests it. No change to any tool, limit or processing location. No new runtime dependency. Nothing is deployed by this slice.
**Relates to:** DevOps plan (document 09: portable, low-cost deployment; web host on Node or Docker behind a reverse proxy); ADR-028 (build-time site settings); ADR-033 (the processor's own headers); ADR-034 (page script policy, set by `proxy.ts`).

## Context

The Product Owner cannot pay for hosting until AdSense shows what the site earns, every tool must work at launch, and the site must be allowed to show ads. Three facts fit together:

- **11 of the 12 working tools are `LOCAL`** (they run in the visitor's browser). Only Word to PDF is `SERVER`. The website itself is prerendered pages: no route handler, no cookie or header reading, no per-request data. `proxy.ts` does one thing, adding each page's Content-Security-Policy.
- **Free plans of the common web hosts are not allowed for an ad-funded site** (Vercel's Hobby plan defines commercial use as any deployment used for financial gain), and free server plans are too small for LibreOffice.
- **Cloudflare serves static files free with no request or bandwidth cap** and reads custom headers from a `_headers` file. A site of plain files can therefore be hosted at no cost, with the Word to PDF processor on a separate host (M8B).

The DevOps plan assumed a Node or Docker host for the web app. That is a hosting-architecture choice, so it needed the Product Owner's decision; he approved this direction on 2026-12-20 ("let's proceed with the best format"). The Node build stays supported (decision 4) and the plan's "provider-portable" principle is kept.

## Decision

### 1. A static build, chosen at build time

`STATIC_EXPORT=on` (exactly that value; anything else is off) makes `next build` write the site to `apps/web/out`. It is off by default, so `next build` and `next start` are unchanged. Like `SITE_INDEXING`, one build is one environment. `pnpm --filter @document-platform/web build:static` runs the whole sequence: PDF engine files, export, the post-build policy audit (ADR-034, unchanged), and the headers step below.

Next.js ignores `proxy.ts`, `headers()` and `rewrites()` in this mode (it prints a warning to say so); the config leaves the last two out of a static build.

### 2. Headers become a generated file

`scripts/static-headers.mjs` writes `out/_headers` from the same sources the Node server uses: the policy constants of `lib/security/policy.mjs` and the page hashes of `.next/csp-manifest.json`. Nothing is written by hand. Rules, each checked at build time and by unit tests:

- **Every page has exactly one rule that sets a Content-Security-Policy, and it is the page's own.** A request that matches several rules inherits all of them, and two policies on one page are both enforced, so a page that also inherited a shared policy would lose every inline script that is not on both lists. The shared rule (`/*`) therefore sets only the plain headers (nosniff, no-referrer, frame denial, permissions), plus `X-Robots-Tag: noindex, nofollow` when indexing is off, as `next.config.ts` does today.
- **The detach operator (`! Header`) is not used.** The host documents it, but on the local copy of Cloudflare's server it did not remove the inherited policy for the home page (two policies were sent). Disjoint rules do not depend on it.
- **Script files** keep the worker policy and a year of cache; **PDF engine files** keep a year of cache and no page policy, as on the Node server.
- **Host limits are enforced:** at most 100 rules and 2,000 characters on a line (Cloudflare Pages, "Headers"). Today there are 30 rules. The step fails with a message rather than publishing a file the host would truncate.
- **The headers must agree with the pages.** The step reads the built `robots.txt` and refuses to run if `SITE_URL`/`SITE_INDEXING` differ from what the pages were built with.

### 3. No link prefetching on a static export

On a static export Next.js prefetches a linked page with a HEAD request and then its data files. These carry no document data, but they add traffic to every page view and break the browser tests' statement that a page makes only plain GET requests. `components/site-link.tsx` wraps `next/link` and turns prefetch off in this mode; a unit test fails if any other file imports `next/link`. The normal build keeps Next's default.

### 4. The Node build stays

Nothing here removes or weakens the Node build, its `proxy.ts` policy or its tests. Moving the site to a Node or Docker host (the DevOps plan's original shape) is a change of build command and settings, not of code. That is the fallback if a static host ever stops fitting.

### 5. Caching without a purge step

The host's defaults send pages as `max-age=0, must-revalidate` with an ETag: the browser checks on each visit and gets a small "not modified" answer, and a new deploy is seen at once. Script files and PDF engine files carry a year of cache (their names change with their content or version). This replaces the M7 note "purge the CDN on every deploy" for this host.

### 6. A CI job tests the static site in a browser

`web-static` builds the export, serves it with Cloudflare's own local server (`wrangler dev`, run by `workerd`) at a fixed version, and runs the Chromium browser suite against it (`E2E_BASE_URL`). Wrangler is installed in the job only; it is not a dependency of the site. The `web` gate requires this job.

Three tests state something that is true of the Node server only. With `E2E_STATIC=1` they check the static equivalent instead, named in the test: the 404 page, and the cache lifetime of pages (decision 5).

## Known limitations and gaps

1. **The 404 page carries no page policy.** A host cannot give the response for an unknown path a rule of its own: rules match the requested path, and a path that is not a page has none. The page holds no user input and no document, and it still carries the plain headers. This is a deviation from ADR-034 (where the 404 page has a policy); the Product Owner is asked to accept it.
2. **`robots.txt`, `sitemap.xml` and other non-page files carry no page policy.** The Node server sent them one, which has no effect on a text or XML file.
3. **Verified on Cloudflare's local server, not on Cloudflare itself.** The same runtime serves the files, but the real edge is first exercised at M8C.
4. **Strict-Transport-Security** belongs to the HTTPS edge (M8C); this slice does not set it.
5. **The Word to PDF API is not reachable in a static export**: `/api/processor` was a Next.js rewrite. M8B adds the link (a small Cloudflare proxy rule or a direct address) with the processor's own host.
6. **Page rules grow with the site.** At 100 rules the build fails; pages would then be grouped under shared patterns, which the one-policy-per-page rule makes a deliberate change.
7. **Next.js prints a warning** that middleware is not applied. It is expected.

## Alternatives considered

| Option                                               | Why not now                                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Paid server running the Node build (Option A)        | Works and stays the fallback, but costs about $10 a month before there is income.                                      |
| Vercel                                               | The free plan forbids an ad-funded site; Pro is about $20 a month.                                                     |
| Cloudflare with an adapter that runs the server      | The adapter does not support Node middleware; the only route listed is an unproven port. Static files need none of it. |
| GitHub Pages                                         | Cannot set response headers, so the page policy and frame protection could not be kept.                                |
| Drop the strict policy to make static hosting easier | Conflicts with ADR-034; rejected.                                                                                      |

## Consequences

- **Cost:** the website costs nothing to host. The Word to PDF processor is the only part that needs a server (M8B).
- **Privacy:** LOCAL tools are unchanged: no document leaves the browser. The host sees ordinary page requests (network address, page, time). **The privacy page must name the hosting provider** (M8D).
- **Security:** the page policy is the same for 27 of 27 pages (checked), with the one gap above.
- **Performance:** no change to page weight; pages are served from Cloudflare's edge, close to Nigeria.
- **Rollback:** unset `STATIC_EXPORT` and build as before.
