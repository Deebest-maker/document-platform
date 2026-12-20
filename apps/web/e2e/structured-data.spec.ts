import { test, expect } from "./fixtures";
import { learnArticles } from "../content/learn-articles";

// M6D (ADR-039). The e2e server is built without SITE_URL / SITE_INDEXING, so
// it is a preview: no structured data is written (the indexing-on markup is
// tested against the real components in tests/structured-data.test.tsx and
// against a real indexing-on build, see the M6D report). What a visitor sees
// is the same on every build: the breadcrumb and the brand byline.

const guide = learnArticles[0]!;

test("a preview build writes no structured data on any kind of page", async ({
  request,
}) => {
  for (const route of [
    "/",
    "/tools",
    "/merge-pdf",
    "/learn",
    `/learn/${guide.slug}`,
    "/about",
  ]) {
    const html = await (await request.get(route)).text();
    expect(html, route).not.toContain("application/ld+json");
  }
});

test("a guide shows a breadcrumb to the Learn hub and the home page", async ({
  page,
}) => {
  await page.goto(`/learn/${guide.slug}`);
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs).toBeVisible();
  await expect(crumbs.getByRole("listitem")).toHaveText([
    "Home",
    "Learn",
    guide.title,
  ]);
  await expect(crumbs.getByRole("link", { name: "Home" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(crumbs.getByRole("link", { name: "Learn" })).toHaveAttribute(
    "href",
    "/learn",
  );
  // The current page is text, not a link to itself.
  await expect(crumbs.getByRole("link", { name: guide.title })).toHaveCount(0);
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText(guide.title);
});

test("a guide names the brand as its publisher and no one else", async ({
  page,
}) => {
  await page.goto(`/learn/${guide.slug}`);
  await expect(page.locator(".learn-byline")).toHaveText("By PDF Clasp");
  await expect(page.locator(".site-name")).toHaveText("PDF Clasp");
  await expect(page.locator(".footer-name")).toHaveText("PDF Clasp");
});
