#!/usr/bin/env node
/**
 * Post-build step for a static export (M8A, ADR-040).
 *
 * `next build` with STATIC_EXPORT=on writes plain files to apps/web/out. A
 * static host has no proxy.ts and ignores next.config.ts headers(), so every
 * response header the Node server sends today has to be written down as a
 * file the host reads. This step writes `out/_headers` (the format Cloudflare
 * Pages and Workers static assets read) from the SAME sources the Node server
 * uses: the policy constants of apps/web/lib/security/policy.mjs and the page
 * hashes of .next/csp-manifest.json (scripts/csp-manifest.mjs, which must run
 * first). Nothing is written by hand.
 *
 * Design rules, each one checked by checkHeadersFile() and by the unit tests:
 *
 *  1. Rules never overlap on the Content-Security-Policy. A request that
 *     matches several rules inherits all of them, and two policies on one
 *     page are both enforced, so a page that also inherited a fallback policy
 *     would lose every inline script that is not on both lists. Each page
 *     therefore has exactly one rule that sets a policy, and the shared rule
 *     (/*) sets none. For the same reason the detach operator (`! Header`) is
 *     not used: on the local Cloudflare server it did not remove the
 *     inherited policy for the home page.
 *  2. The host limits are enforced at build time: at most 100 rules, at most
 *     2,000 characters on a line (Cloudflare Pages, "Headers").
 *  3. Known gap, stated in ADR-040: a path that is not a page is served the
 *     404 page, and a host cannot give that response a rule of its own, so it
 *     is sent without a page policy. It holds no user input and no document.
 *
 * Usage: node scripts/static-headers.mjs [outDirectory]
 *        (default apps/web/out; SITE_URL and SITE_INDEXING as for the build)
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SECURITY_HEADERS,
  WORKER_POLICY,
  documentPolicy,
} from "../apps/web/lib/security/policy.mjs";

export const HEADERS_FILE = "_headers";
export const MAX_RULES = 100;
export const MAX_LINE_LENGTH = 2000;

const CSP = "Content-Security-Policy";
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * Whether the build is meant to be indexed: the same rule as getSiteConfig()
 * in apps/web/lib/site.ts (SITE_INDEXING exactly "on" and a valid origin). A
 * unit test keeps the two in step.
 */
export function indexingEnabled(env = process.env) {
  if (env.SITE_INDEXING !== "on") return false;
  let url;
  try {
    url = new URL((env.SITE_URL ?? "").trim());
  } catch {
    return false;
  }
  const local =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    return false;
  if (url.username || url.password || url.search || url.hash) return false;
  return url.pathname === "/";
}

/**
 * Whether the pages that were built are meant to be indexed, read from the
 * robots.txt the build wrote (it disallows everything exactly when indexing
 * is off). The headers must say the same thing as the pages: this catches a
 * build and a headers step that ran with different SITE_URL / SITE_INDEXING.
 */
export function indexingOfBuild(robotsText) {
  return !/^Disallow:[ \t]*\/[ \t]*$/m.test(robotsText);
}

function pagePolicy(hashes) {
  return documentPolicy(hashes.map((hash) => `'${hash}'`));
}

/** The text of the `_headers` file for a manifest. */
export function renderHeadersFile({ manifest, indexing }) {
  const lines = [
    "# Written by scripts/static-headers.mjs (M8A, ADR-040). Do not edit.",
    "# Every Content-Security-Policy below is set by exactly one rule.",
    "",
    "/*",
  ];
  for (const { key, value } of SECURITY_HEADERS)
    lines.push(`  ${key}: ${value}`);
  if (!indexing) lines.push("  X-Robots-Tag: noindex, nofollow");

  lines.push("", "/_next/static/*");
  lines.push(`  ${CSP}: ${WORKER_POLICY}`);
  lines.push(`  Cache-Control: ${IMMUTABLE}`);

  lines.push("", "/vendor/pdfjs/*");
  lines.push(`  Cache-Control: ${IMMUTABLE}`);

  for (const [route, hashes] of Object.entries(manifest.routes)) {
    lines.push("", route, `  ${CSP}: ${pagePolicy(hashes)}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Read a `_headers` file. Returns the rules in file order and any lines that
 * are not valid (a header with no rule above it, a stray line).
 */
export function parseHeadersFile(text) {
  const rules = [];
  const problems = [];
  let current;
  text.split("\n").forEach((line, index) => {
    const number = index + 1;
    if (line.trim() === "" || line.startsWith("#")) return;
    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      current = { pattern: line.trim(), headers: [], detach: [] };
      rules.push(current);
      return;
    }
    if (!current) {
      problems.push(`line ${number}: a header with no rule above it`);
      return;
    }
    const body = line.trim();
    if (body.startsWith("!")) {
      current.detach.push(body.slice(1).trim());
      return;
    }
    const colon = body.indexOf(":");
    if (colon <= 0) {
      problems.push(`line ${number}: not a header ("${body.slice(0, 30)}")`);
      return;
    }
    current.headers.push({
      name: body.slice(0, colon).trim(),
      value: body.slice(colon + 1).trim(),
    });
  });
  return { rules, problems };
}

/**
 * Whether a host rule matches a path. A splat (*) matches anything; a
 * placeholder (:name) matches one path segment. Same rules as the host's.
 */
export function ruleMatches(pattern, pathname) {
  const source = pattern
    .split("*")
    .map((part) =>
      part
        .split(/(:[A-Za-z]\w*)/)
        .map((piece, i) =>
          i % 2 === 1 ? "[^/]+" : piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
        )
        .join(""),
    )
    .join(".*");
  return new RegExp(`^${source}$`).test(pathname);
}

function headersFor(rules, pathname, name) {
  const found = [];
  for (const rule of rules) {
    if (!ruleMatches(rule.pattern, pathname)) continue;
    for (const header of rule.headers)
      if (header.name.toLowerCase() === name.toLowerCase())
        found.push(header.value);
  }
  return found;
}

/**
 * Everything that must be true of a `_headers` file. Returns a list of
 * problems; an empty list means the file is safe to publish.
 */
export function checkHeadersFile(text, { manifest, indexing }) {
  const { rules, problems } = parseHeadersFile(text);

  if (rules.length > MAX_RULES)
    problems.push(
      `${rules.length} rules; the host allows ${MAX_RULES}. Group pages under one rule before adding more.`,
    );
  text.split("\n").forEach((line, index) => {
    if (line.length > MAX_LINE_LENGTH)
      problems.push(
        `line ${index + 1} is ${line.length} characters; the host allows ${MAX_LINE_LENGTH}`,
      );
  });
  for (const rule of rules) {
    if (rule.detach.length > 0)
      problems.push(
        `rule ${rule.pattern} uses the detach operator; rules must not overlap instead (see the header of scripts/static-headers.mjs)`,
      );
    if (rule.headers.length === 0 && rule.detach.length === 0)
      problems.push(`rule ${rule.pattern} sets no header`);
  }

  for (const [route, hashes] of Object.entries(manifest.routes)) {
    if (/[*:\s]/.test(route)) {
      problems.push(
        `page ${route} has a character a host rule would read as a pattern`,
      );
      continue;
    }
    const policies = headersFor(rules, route, CSP);
    if (policies.length !== 1)
      problems.push(
        `page ${route} gets ${policies.length} Content-Security-Policy headers; it must get exactly one`,
      );
    else if (policies[0] !== pagePolicy(hashes))
      problems.push(`page ${route} gets a policy that is not its own`);
  }

  // Files that are not pages.
  const workerFile = headersFor(rules, "/_next/static/chunks/x.js", CSP);
  if (workerFile.length !== 1 || workerFile[0] !== WORKER_POLICY)
    problems.push("script files do not get exactly the worker policy");
  for (const other of [
    "/vendor/pdfjs/1.0.0/x.wasm",
    "/robots.txt",
    "/sitemap.xml",
    "/no-such-page",
  ]) {
    const found = headersFor(rules, other, CSP);
    if (found.length > 0)
      problems.push(
        `${other} gets a page policy it must not inherit (${found.length})`,
      );
  }
  const cache = headersFor(
    rules,
    "/vendor/pdfjs/1.0.0/x.wasm",
    "Cache-Control",
  );
  if (cache.length !== 1 || cache[0] !== IMMUTABLE)
    problems.push("PDF engine files are not cached for a year");

  // Plain headers on every response.
  for (const { key, value } of SECURITY_HEADERS) {
    for (const sample of [
      "/",
      "/about",
      "/no-such-page",
      "/_next/static/a.js",
    ]) {
      const found = headersFor(rules, sample, key);
      if (found.length !== 1 || found[0] !== value)
        problems.push(`${sample} does not get ${key} exactly once as stated`);
    }
  }
  const robots = headersFor(rules, "/about", "X-Robots-Tag");
  if (indexing && robots.length > 0)
    problems.push("an indexed build must not send X-Robots-Tag");
  if (!indexing && (robots.length !== 1 || robots[0] !== "noindex, nofollow"))
    problems.push("a build that is not indexed must send X-Robots-Tag noindex");

  return problems;
}

export function writeHeadersFile(outDirectory, manifest, indexing) {
  const text = renderHeadersFile({ manifest, indexing });
  const problems = checkHeadersFile(text, { manifest, indexing });
  if (problems.length === 0)
    writeFileSync(path.join(outDirectory, HEADERS_FILE), text);
  return { text, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "apps",
    "web",
  );
  const outDirectory = path.resolve(process.argv[2] ?? path.join(root, "out"));
  const manifestFile = path.join(root, ".next", "csp-manifest.json");
  if (!existsSync(outDirectory) || !existsSync(manifestFile)) {
    console.error(
      "Build the site first: STATIC_EXPORT=on next build, then scripts/csp-manifest.mjs.",
    );
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  const robotsFile = path.join(outDirectory, "robots.txt");
  if (
    !existsSync(robotsFile) ||
    indexingOfBuild(readFileSync(robotsFile, "utf8")) !== indexingEnabled()
  ) {
    console.error(
      "SITE_URL / SITE_INDEXING are not the values the pages were built with " +
        "(robots.txt disagrees). Run the build and this step with the same settings.",
    );
    process.exit(1);
  }
  const { problems } = writeHeadersFile(
    outDirectory,
    manifest,
    indexingEnabled(),
  );
  if (problems.length > 0) {
    console.error(
      "The static headers are not safe to publish (ADR-040):\n" +
        problems.map((line) => `  - ${line}`).join("\n"),
    );
    process.exit(1);
  }
  console.log(
    `Static headers written: ${Object.keys(manifest.routes).length} page rules, ` +
      `${indexingEnabled() ? "indexing on" : "noindex"}.`,
  );
}
