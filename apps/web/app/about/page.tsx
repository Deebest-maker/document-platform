import type { Metadata } from "next";
import { SiteLink } from "../../components/site-link";
import {
  availabilityBreakdown,
  getAvailableTitles,
  listTitles,
  plannedRemainder,
} from "../../lib/availability";
import { seoMetadata } from "../../lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "About",
  description:
    "What PDF Clasp is for, which tools work today and where each one processes your files.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <article className="reading-page">
      <p className="eyebrow">About</p>
      <h1>A toolkit in progress</h1>
      <p className="intro">
        PDF Clasp is a collection of document utilities. It is a product
        preview: some tools work today and others are planned.
      </p>
      <p className="notice">
        Product preview. {availabilityBreakdown()} {plannedRemainder()}
      </p>
      <h2>The intended approach</h2>
      <p>
        Use the browser for suitable document operations and explain clearly
        when an operation requires server processing.
      </p>
      <p>
        {listTitles(getAvailableTitles("LOCAL"))} create downloads locally in
        your browser. Word to PDF is the exception: it uploads your Word file to
        our server to convert it, and says so before anything is uploaded. The
        catalog also describes tools planned for future releases.
      </p>
      <SiteLink className="text-link" href="/tools">
        Explore the tools
      </SiteLink>
    </article>
  );
}
