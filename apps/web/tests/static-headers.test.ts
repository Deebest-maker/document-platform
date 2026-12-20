import { describe, expect, it } from "vitest";
import {
  HEADERS_FILE,
  MAX_LINE_LENGTH,
  MAX_RULES,
  checkHeadersFile,
  indexingEnabled,
  indexingOfBuild,
  parseHeadersFile,
  renderHeadersFile,
  ruleMatches,
} from "../../../scripts/static-headers.mjs";
import {
  SECURITY_HEADERS,
  WORKER_POLICY,
  documentPolicy,
} from "../lib/security/policy.mjs";
import { getSiteConfig } from "../lib/site";

// M8A (ADR-040): a static host has no proxy.ts, so the security headers are a
// `_headers` file generated from the same policy and the same page hashes. The
// file must give every page exactly one Content-Security-Policy; a page that
// inherited a second policy would have both enforced and lose its scripts.

const A = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const B = "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=";
const C = "sha256-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=";

const manifest = {
  routes: {
    "/": [A, B],
    "/about": [A, C],
    "/learn/make-a-pdf-smaller": [A, B, C],
  },
  fallback: [A],
};

const policyOf = (hashes: string[]) =>
  documentPolicy(hashes.map((hash) => `'${hash}'`));

describe("M8A _headers generation", () => {
  it("gives every page exactly one policy, its own", () => {
    const { rules } = parseHeadersFile(
      renderHeadersFile({ manifest, indexing: true }),
    );
    for (const [route, hashes] of Object.entries(manifest.routes)) {
      const rule = rules.find((r) => r.pattern === route);
      expect(rule?.headers).toEqual([
        {
          name: "Content-Security-Policy",
          value: policyOf(hashes),
        },
      ]);
    }
  });

  it("passes its own check, for an indexed and a not indexed build", () => {
    for (const indexing of [true, false]) {
      const text = renderHeadersFile({ manifest, indexing });
      expect(checkHeadersFile(text, { manifest, indexing })).toEqual([]);
    }
  });

  it("puts the plain headers on every response and no policy on the shared rule", () => {
    const { rules } = parseHeadersFile(
      renderHeadersFile({ manifest, indexing: true }),
    );
    const shared = rules.find((r) => r.pattern === "/*");
    expect(shared?.headers).toEqual(
      SECURITY_HEADERS.map(({ key, value }) => ({ name: key, value })),
    );
    expect(
      shared?.headers.some((h) => h.name === "Content-Security-Policy"),
    ).toBe(false);
  });

  it("never uses the detach operator", () => {
    const text = renderHeadersFile({ manifest, indexing: false });
    expect(text).not.toMatch(/^\s*!/m);
  });

  it("sends noindex exactly when the build is not indexed", () => {
    const off = renderHeadersFile({ manifest, indexing: false });
    const on = renderHeadersFile({ manifest, indexing: true });
    expect(off).toContain("X-Robots-Tag: noindex, nofollow");
    expect(on).not.toContain("X-Robots-Tag");
  });

  it("gives script files the worker policy and the PDF engine files a year of cache", () => {
    const { rules } = parseHeadersFile(
      renderHeadersFile({ manifest, indexing: true }),
    );
    const scripts = rules.find((r) => r.pattern === "/_next/static/*");
    expect(scripts?.headers).toContainEqual({
      name: "Content-Security-Policy",
      value: WORKER_POLICY,
    });
    const engine = rules.find((r) => r.pattern === "/vendor/pdfjs/*");
    expect(engine?.headers).toEqual([
      {
        name: "Cache-Control",
        value: "public, max-age=31536000, immutable",
      },
    ]);
    // The engine files get no page policy, as on the Node server.
    expect(engine?.headers.some((h) => h.name.startsWith("Content-"))).toBe(
      false,
    );
  });

  it("is named for the host that reads it", () => {
    expect(HEADERS_FILE).toBe("_headers");
  });
});

describe("M8A _headers check refuses an unsafe file", () => {
  const good = renderHeadersFile({ manifest, indexing: true });
  const check = (text: string, indexing = true) =>
    checkHeadersFile(text, { manifest, indexing });

  it("refuses a policy that a page would inherit from the shared rule", () => {
    const text = good.replace(
      "/*\n",
      `/*\n  Content-Security-Policy: ${policyOf([A])}\n`,
    );
    const problems = check(text);
    expect(problems.some((p) => p.includes("exactly one"))).toBe(true);
    // 3 pages, plus script files and others that must not inherit one.
    expect(problems.length).toBeGreaterThanOrEqual(3);
  });

  it("refuses the detach operator, which hosts handle differently", () => {
    const text = good.replace(
      "\n/about\n",
      "\n/about\n  ! Content-Security-Policy\n",
    );
    expect(check(text).some((p) => p.includes("detach"))).toBe(true);
  });

  it("refuses a page with no rule", () => {
    const text = good.replace(
      /\n\/about\n  Content-Security-Policy: .*\n/,
      "\n",
    );
    expect(check(text).some((p) => p.includes("page /about gets 0"))).toBe(
      true,
    );
  });

  it("refuses a page that carries another page's policy", () => {
    const text = good.replace(policyOf([A, C]), policyOf([A, B]));
    expect(check(text).some((p) => p.includes("not its own"))).toBe(true);
  });

  it("refuses more rules than the host allows", () => {
    const many = { routes: {} as Record<string, string[]>, fallback: [A] };
    for (let i = 0; i < MAX_RULES; i++) many.routes[`/page-${i}`] = [A];
    const text = renderHeadersFile({ manifest: many, indexing: true });
    expect(
      checkHeadersFile(text, { manifest: many, indexing: true }).some((p) =>
        p.includes("the host allows 100"),
      ),
    ).toBe(true);
  });

  it("refuses a line longer than the host allows", () => {
    const wide = {
      routes: {
        "/": Array.from(
          { length: 60 },
          (_, i) => `sha256-${String(i).padStart(43, "A")}=`,
        ),
      },
      fallback: [A],
    };
    const text = renderHeadersFile({ manifest: wide, indexing: true });
    expect(text.split("\n").some((l) => l.length > MAX_LINE_LENGTH)).toBe(true);
    expect(
      checkHeadersFile(text, { manifest: wide, indexing: true }).some((p) =>
        p.includes("the host allows 2000"),
      ),
    ).toBe(true);
  });

  it("refuses a page path a host would read as a pattern", () => {
    const odd = { routes: { "/a*b": [A], "/x:y": [A] }, fallback: [A] };
    const text = renderHeadersFile({ manifest: odd, indexing: true });
    expect(
      checkHeadersFile(text, { manifest: odd, indexing: true }).filter((p) =>
        p.includes("read as a pattern"),
      ),
    ).toHaveLength(2);
  });

  it("refuses a missing plain header", () => {
    const text = good.replace("X-Frame-Options: DENY\n", "");
    expect(check(text).some((p) => p.includes("X-Frame-Options"))).toBe(true);
  });

  it("refuses the wrong robots header for the build", () => {
    expect(check(good, false).some((p) => p.includes("noindex"))).toBe(true);
    const noindex = renderHeadersFile({ manifest, indexing: false });
    expect(check(noindex, true).some((p) => p.includes("must not send"))).toBe(
      true,
    );
  });

  it("refuses a header line with no rule above it", () => {
    expect(check(`  X-Test: 1\n${good}`).length).toBeGreaterThan(0);
  });
});

describe("M8A rule matching follows the host's rules", () => {
  it("matches exact paths, splats and placeholders", () => {
    expect(ruleMatches("/about", "/about")).toBe(true);
    expect(ruleMatches("/about", "/about/")).toBe(false);
    expect(ruleMatches("/", "/")).toBe(true);
    expect(ruleMatches("/", "/about")).toBe(false);
    expect(ruleMatches("/*", "/")).toBe(true);
    expect(ruleMatches("/*", "/a/b/c")).toBe(true);
    expect(ruleMatches("/_next/static/*", "/_next/static/a/b.js")).toBe(true);
    expect(ruleMatches("/_next/static/*", "/_next/other")).toBe(false);
    expect(ruleMatches("/learn/:slug", "/learn/x")).toBe(true);
    expect(ruleMatches("/learn/:slug", "/learn/x/y")).toBe(false);
  });

  it("treats dots and other characters in a path literally", () => {
    expect(ruleMatches("/robots.txt", "/robots.txt")).toBe(true);
    expect(ruleMatches("/robots.txt", "/robotsXtxt")).toBe(false);
    expect(ruleMatches("/a+b", "/a+b")).toBe(true);
  });
});

describe("M8A indexing is decided the same way as the build", () => {
  const cases: Record<string, string | undefined>[] = [
    {},
    { SITE_INDEXING: "on" },
    { SITE_URL: "https://pdfclasp.app" },
    { SITE_URL: "https://pdfclasp.app", SITE_INDEXING: "on" },
    { SITE_URL: "https://pdfclasp.app/", SITE_INDEXING: "on" },
    { SITE_URL: "https://pdfclasp.app", SITE_INDEXING: "ON" },
    { SITE_URL: "https://pdfclasp.app", SITE_INDEXING: "true" },
    { SITE_URL: "https://pdfclasp.app/path", SITE_INDEXING: "on" },
    { SITE_URL: "https://user@pdfclasp.app", SITE_INDEXING: "on" },
    { SITE_URL: "http://pdfclasp.app", SITE_INDEXING: "on" },
    { SITE_URL: "http://localhost:3000", SITE_INDEXING: "on" },
    { SITE_URL: "not a url", SITE_INDEXING: "on" },
    { SITE_URL: "https://pdfclasp.app?x=1", SITE_INDEXING: "on" },
  ];
  it.each(cases)("agrees with getSiteConfig for %j", (env) => {
    expect(indexingEnabled(env)).toBe(getSiteConfig(env).indexing);
  });

  it("reads the decision back from the robots.txt of the build", () => {
    expect(indexingOfBuild("User-Agent: *\nDisallow: /\n")).toBe(false);
    expect(indexingOfBuild("User-Agent: *\nDisallow:  / \n")).toBe(false);
    expect(
      indexingOfBuild(
        "User-Agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://pdfclasp.app/sitemap.xml\n",
      ),
    ).toBe(true);
  });
});
