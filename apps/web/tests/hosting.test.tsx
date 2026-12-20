import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getHostingConfig } from "../lib/hosting";

// M8A (ADR-040): a static export is chosen at build time by STATIC_EXPORT=on
// and is off unless the value is exactly that.

const received: Record<string, unknown>[] = [];

vi.mock("next/link", () => ({
  default: (props: Record<string, unknown>) => {
    received.push(props);
    return null;
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  received.length = 0;
});

describe("M8A hosting mode", () => {
  it("is off by default and only the exact value 'on' turns it on", () => {
    expect(getHostingConfig({})).toEqual({ staticExport: false });
    expect(getHostingConfig({ STATIC_EXPORT: "on" })).toEqual({
      staticExport: true,
    });
    for (const value of ["ON", "true", "1", " on", "on ", "yes", ""])
      expect(getHostingConfig({ STATIC_EXPORT: value }).staticExport).toBe(
        false,
      );
  });
});

describe("M8A site link", () => {
  it("does not prefetch on a static export", async () => {
    vi.stubEnv("STATIC_EXPORT", "on");
    const { SiteLink } = await import("../components/site-link");
    renderToStaticMarkup(<SiteLink href="/tools">Tools</SiteLink>);
    expect(received[0]).toMatchObject({ href: "/tools", prefetch: false });
  });

  it("keeps the default behaviour of the normal build", async () => {
    vi.stubEnv("STATIC_EXPORT", "");
    const { SiteLink } = await import("../components/site-link");
    renderToStaticMarkup(<SiteLink href="/tools">Tools</SiteLink>);
    expect(received[0]?.prefetch).toBeUndefined();
    renderToStaticMarkup(
      <SiteLink href="/tools" prefetch={false}>
        Tools
      </SiteLink>,
    );
    expect(received[1]?.prefetch).toBe(false);
  });

  it("is the only file that imports next/link, so no page can bring prefetching back", () => {
    const root = resolve(__dirname, "..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = join(dir, name);
        if (statSync(file).isDirectory()) {
          if (["node_modules", ".next", "out", "tests", "e2e"].includes(name))
            continue;
          walk(file);
        } else if (/\.(tsx?|mts)$/.test(name)) {
          if (name === "site-link.tsx") continue;
          if (/from\s+["']next\/link["']/.test(readFileSync(file, "utf8")))
            offenders.push(file.slice(root.length + 1));
        }
      }
    };
    walk(join(root, "app"));
    walk(join(root, "components"));
    walk(join(root, "lib"));
    expect(offenders).toEqual([]);
  });
});
