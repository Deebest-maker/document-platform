import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Breadcrumbs } from "../components/breadcrumbs";
import { LearnArticlePage } from "../components/learn-article";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { learnArticles } from "../content/learn-articles";
import HomePage from "../app/page";
import { SITE_NAME, buildSitemap } from "../lib/seo";
import type { SiteConfig } from "../lib/site";
import {
  MAX_HEADLINE_LENGTH,
  articleJsonLd,
  breadcrumbJsonLd,
  organizationJsonLd,
  serializeJsonLd,
  websiteJsonLd,
  type JsonLd,
} from "../lib/structured-data";

// M6D (ADR-039): the brand, the byline and the structured data. The markup is
// written only for an indexable build, names the brand and no person, and
// describes what the page shows.

const ORIGIN = "https://example.com";
const off: SiteConfig = { origin: undefined, indexing: false };
const stagingOff: SiteConfig = { origin: ORIGIN, indexing: false };
const on: SiteConfig = { origin: ORIGIN, indexing: true };

const guide = learnArticles[0]!;

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Every JSON-LD block in a piece of markup, parsed. */
function blocks(html: string): JsonLd[] {
  return [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    ),
  ].map((match) => JSON.parse(match[1]!) as JsonLd);
}

/** The visible breadcrumb items, as text. */
function visibleTrail(html: string): string[] {
  const nav = /<nav class="breadcrumbs"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  return [...nav.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((item) =>
    item[1]!.replace(/<[^>]+>/g, "").trim(),
  );
}

describe("M6D structured data is written only for an indexable build", () => {
  const everyBuilder = (config: SiteConfig) => [
    organizationJsonLd(config),
    websiteJsonLd(config),
    breadcrumbJsonLd([{ name: "Home", path: "/" }], config),
    articleJsonLd(guide, config),
  ];

  it("writes nothing with no site address", () => {
    expect(everyBuilder(off).every((data) => data === undefined)).toBe(true);
  });

  it("writes nothing on staging, where an address exists but indexing is off", () => {
    expect(everyBuilder(stagingOff).every((data) => data === undefined)).toBe(
      true,
    );
  });

  it("writes every block when indexing is on", () => {
    expect(everyBuilder(on).every((data) => data !== undefined)).toBe(true);
  });
});

describe("M6D markup content", () => {
  it("describes the brand as the organisation and the site", () => {
    expect(organizationJsonLd(on)).toEqual({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: SITE_NAME,
      url: ORIGIN,
    });
    expect(websiteJsonLd(on)).toMatchObject({
      "@type": "WebSite",
      name: SITE_NAME,
      url: ORIGIN,
      publisher: { "@type": "Organization", name: SITE_NAME },
    });
  });

  it("numbers a breadcrumb trail from 1 and uses the canonical address of each page", () => {
    const data = breadcrumbJsonLd(
      [
        { name: "Home", path: "/" },
        { name: "Learn", path: "/learn" },
        { name: "A guide", path: "/learn/a-guide" },
      ],
      on,
    ) as {
      itemListElement: { position: number; name: string; item: string }[];
    };
    expect(data.itemListElement.map((entry) => entry.position)).toEqual([
      1, 2, 3,
    ]);
    // The home page is the bare origin, exactly as the sitemap lists it.
    expect(data.itemListElement.map((entry) => entry.item)).toEqual([
      ORIGIN,
      `${ORIGIN}/learn`,
      `${ORIGIN}/learn/a-guide`,
    ]);
  });

  it("marks up every guide with its own title, description and sitemap address", () => {
    const sitemap = new Set(buildSitemap(on).map((entry) => entry.url));
    for (const article of learnArticles) {
      const data = articleJsonLd(article, on) as Record<string, unknown>;
      expect(data["@type"], article.slug).toBe("Article");
      expect(data.headline, article.slug).toBe(article.title);
      expect(data.description, article.slug).toBe(article.description);
      expect(sitemap.has(data.url as string), article.slug).toBe(true);
      expect(data.mainEntityOfPage).toEqual({
        "@type": "WebPage",
        "@id": data.url,
      });
    }
  });

  it("keeps every headline within the length Google documents", () => {
    for (const article of learnArticles) {
      expect(article.title.length, article.slug).toBeLessThanOrEqual(
        MAX_HEADLINE_LENGTH,
      );
    }
  });

  it("names the brand as author and publisher, and no person anywhere", () => {
    const all = [
      organizationJsonLd(on),
      websiteJsonLd(on),
      breadcrumbJsonLd([{ name: "Home", path: "/" }], on),
      ...learnArticles.map((article) => articleJsonLd(article, on)),
    ];
    for (const data of all) {
      expect(JSON.stringify(data)).not.toMatch(/"@type":"Person"/);
    }
    const article = articleJsonLd(guide, on) as Record<string, unknown>;
    const brand = { "@type": "Organization", name: SITE_NAME, url: ORIGIN };
    expect(article.author).toEqual(brand);
    expect(article.publisher).toEqual(brand);
  });

  it("invents no date, image, rating, review or price", () => {
    const all = [
      organizationJsonLd(on),
      websiteJsonLd(on),
      ...learnArticles.map((article) => articleJsonLd(article, on)),
    ];
    for (const data of all) {
      expect(JSON.stringify(data)).not.toMatch(
        /datePublished|dateModified|"image"|"logo"|aggregateRating|"review"|"offers"|"price"|sameAs|contactPoint/,
      );
    }
  });

  it("uses no software or FAQ markup, which the pages do not qualify for", () => {
    const all = JSON.stringify([
      organizationJsonLd(on),
      websiteJsonLd(on),
      ...learnArticles.map((article) => articleJsonLd(article, on)),
    ]);
    expect(all).not.toMatch(/SoftwareApplication|FAQPage|HowTo/);
  });
});

describe("M6D serialisation", () => {
  it("cannot be used to end the script element", () => {
    const hostile = { name: "</script><script>alert(1)</script> & \u2028" };
    const text = serializeJsonLd(hostile);
    expect(text).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(text)).toEqual(hostile);
  });
});

describe("M6D pages", () => {
  it("a guide shows a breadcrumb and a brand byline, with matching markup when indexing is on", () => {
    const html = renderToStaticMarkup(
      <LearnArticlePage slug={guide.slug} config={on} />,
    );
    const [article, breadcrumb, ...rest] = blocks(html) as [
      Record<string, unknown>,
      { itemListElement: { name: string }[] },
    ];
    expect(rest).toEqual([]);
    expect(article["@type"]).toBe("Article");
    expect(breadcrumb.itemListElement.map((entry) => entry.name)).toEqual(
      visibleTrail(html),
    );
    expect(visibleTrail(html)).toEqual(["Home", "Learn", guide.title]);
    expect(html).toContain(`<p class="learn-byline">By ${SITE_NAME}</p>`);
    expect(html).toContain('aria-current="page"');
  });

  it("a guide keeps the visible breadcrumb and byline but writes no markup when indexing is off", () => {
    for (const config of [off, stagingOff]) {
      const html = renderToStaticMarkup(
        <LearnArticlePage slug={guide.slug} config={config} />,
      );
      expect(blocks(html)).toEqual([]);
      expect(visibleTrail(html)).toEqual(["Home", "Learn", guide.title]);
      expect(html).toContain(`By ${SITE_NAME}`);
    }
  });

  it("the last breadcrumb item is the current page, not a link", () => {
    const html = renderToStaticMarkup(
      <Breadcrumbs
        trail={[
          { name: "Home", path: "/" },
          { name: "Here", path: "/here" },
        ]}
        config={off}
      />,
    );
    expect(html).toContain('<a href="/">Home</a>');
    expect(html).toContain('<span aria-current="page">Here</span>');
    expect(html).not.toContain('href="/here"');
  });

  it("the home page carries the organisation and site blocks only when indexing is on", () => {
    vi.stubEnv("SITE_URL", ORIGIN);
    vi.stubEnv("SITE_INDEXING", "on");
    const indexed = blocks(renderToStaticMarkup(<HomePage />));
    expect(indexed.map((data) => data["@type"])).toEqual([
      "Organization",
      "WebSite",
    ]);

    vi.stubEnv("SITE_INDEXING", "");
    expect(blocks(renderToStaticMarkup(<HomePage />))).toEqual([]);
  });
});

describe("M6D brand", () => {
  it("is PDF Clasp in the header and the footer", () => {
    expect(renderToStaticMarkup(<SiteHeader />)).toContain("PDF Clasp");
    expect(renderToStaticMarkup(<SiteFooter />)).toContain("PDF Clasp");
    expect(SITE_NAME).toBe("PDF Clasp");
  });

  it("leaves no trace of the old working name in what visitors read", () => {
    const root = resolve(__dirname, "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(tsx?|css)$/.test(entry)) files.push(path);
      }
    };
    for (const folder of ["app", "components", "content", "lib"])
      walk(join(root, folder));
    const stale = files.filter(
      (file) =>
        !/\.test\.tsx?$/.test(file) &&
        /Document (&|&amp;) File\s+(<span>)?Platform/.test(
          readFileSync(file, "utf8"),
        ),
    );
    expect(stale).toEqual([]);
  });
});
