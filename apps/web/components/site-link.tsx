import Link from "next/link";
import type { ComponentProps } from "react";
import { getHostingConfig } from "../lib/hosting";

/**
 * The site's link (M8A, ADR-040). Use this instead of importing next/link.
 *
 * On a static export, Next.js prefetches a linked page by first sending a HEAD
 * request to it, then fetching its data files. The requests carry no document
 * data, but they are extra traffic on every page view and the browser tests
 * state that a page only ever makes plain GET requests. So a static export
 * does not prefetch; navigation fetches the page when the link is followed.
 * The normal build is unchanged.
 *
 * This runs while pages are prerendered, so the setting is read at build time.
 */
export function SiteLink(props: ComponentProps<typeof Link>) {
  const { staticExport } = getHostingConfig();
  return <Link {...props} prefetch={staticExport ? false : props.prefetch} />;
}
