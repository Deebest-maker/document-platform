# ADR-039: Brand, publisher line and structured data (M6D)

**Status:** Implemented under the approved M6 gate; accepted by the Product Owner on 2026-12-20 and merged (`09a28c2`)
**Date:** 2026-12-20
**Scope:** The public brand name in the places visitors read it, one publisher line, structured data (JSON-LD) where it describes something the page shows, a visible breadcrumb and byline on the Learn guides, and one fix to the post-build policy audit that an indexing build exposed. No new dependency, route, endpoint, storage or analytics. No change to any tool, limit or processing location.
**Relates to:** SEO strategy §11–12 (structured data policy: markup describes visible content, no forced eligibility); ADR-028 (build-time site address and indexing switch); ADR-031 (guides were unsigned until M6D); ADR-034 (page script policy and the post-build audit).

## Context

Until now the site had a working name ("Document & File Platform") and no public identity, and the guides carried no byline because inventing one would have been a false statement. The Product Owner has now decided:

- **Brand:** PDF Clasp.
- **Domain:** `pdfclasp.app`, registered 2026-12-20 on the GitHub Student Developer Pack (free for the first year, then it renews at the registrar's normal price).
- **Publisher line:** the brand only. No person's name is published as an author.

## Decision

### 1. The brand

`SITE_NAME` in `lib/seo.ts` is "PDF Clasp". The page title template, Open Graph site name, header, footer and About page use it. A test fails if the old working name returns to the code a visitor reads. The repository, packages and documents keep their internal project name; only what visitors see changed.

The production address is **not** written into the code. It stays the `SITE_URL` build setting of ADR-028; the value to set at M8 is `https://pdfclasp.app` together with `SITE_INDEXING=on`.

### 2. The publisher line

The publisher and the author of every page is the Organization "PDF Clasp". Each guide shows "By PDF Clasp" under its title, and the markup says the same, so the byline and the markup match. A test checks that no markup names a person.

### 3. Markup in use

| Type             | Where            | Why it is justified                                                                         |
| ---------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| `Organization`   | Home page        | The brand and its address are visible in the header, footer and About page.                 |
| `WebSite`        | Home page        | States the site's name so a result shows the brand rather than a hostname.                  |
| `BreadcrumbList` | Each Learn guide | A visible breadcrumb (Home, Learn, the guide) is rendered from the same list as the markup. |
| `Article`        | Each Learn guide | Headline, description and address are the page's own; author and publisher are the brand.   |

### 4. Markup deliberately not used

- **SoftwareApplication** on tool pages: Google's feature needs a rating or review and price data the product does not have, and the SEO strategy says not to force markup for eligibility.
- **FAQPage / HowTo**: the guides use questions and steps for readers; the strategy says not to build around rich results.
- **Dates, images, logo, `sameAs`, `contactPoint`**: none exists to describe. The guides show no date, so the markup has none. There is no logo file, no approved social profile and no approved contact channel.

### 5. When markup is written

Only when the site is indexable: a valid `SITE_URL` and `SITE_INDEXING=on`. A preview build, a staging build (address set, indexing off) and a build with no address contain no structured data, because it needs absolute addresses and describing pages search engines were told to ignore adds nothing. The breadcrumb and byline are visible on every build.

### 6. Script policy

The markup is a `<script type="application/ld+json">` data block. The browser never runs it, so it is not subject to the page's script policy, and the post-build step already treats it as data (the count of hashed inline scripts is unchanged at 29).

### 7. A fix found by building with indexing on

The post-build audit (ADR-034) refused any `<link>` that pointed to another origin. An indexable build writes `<link rel="canonical" href="https://pdfclasp.app/...">` on every page, so **an indexing build failed the audit** and would have blocked the M8 production build. A canonical link names the page's own address and loads nothing. The audit now ignores `<link>` elements whose every `rel` word only describes the page (canonical, alternate, author, bookmark, help, license, next, prev, search), and still refuses any `<link>` that loads something, including one that adds `stylesheet` to `canonical`. This had never been exercised because no earlier test built the site with indexing on.

## Alternatives considered

| Option                                         | Why not                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Write the production address into the code     | Breaks "one build is one environment" (ADR-028); a staging build would claim the production address.          |
| Markup on every page, including staging        | Absolute addresses would point at the wrong site, and the pages are noindex anyway.                           |
| Breadcrumbs and `SoftwareApplication` on tools | Tool pages are one level under the home page, and the product does not qualify for software rich results.     |
| A named person as author                       | The Product Owner chose the brand only. A name can be added later in one place (`articleJsonLd`, the byline). |

## Consequences and limitations

- Search-engine ranking and rich results are not guaranteed by markup.
- The guides still show no date. Dates should be added with the real publication date at launch, and only then added to the markup.
- No social preview image (Open Graph image): it needs designed brand artwork, which does not exist yet.
- The home page and preview strip still describe a "product preview" with "tools planned". That copy needs a launch pass in M8.
- The contact page is still a placeholder. A real contact channel is needed before public launch and before an AdSense application.
