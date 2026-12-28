import type { Metadata } from "next";
import { SiteLink } from "../../components/site-link";
import {
  availabilityBreakdown,
  getAvailableTitles,
  listTitles,
} from "../../lib/availability";
import { seoMetadata } from "../../lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "About",
  description:
    "What PDF Clasp is for, how it handles your files and how it is paid for.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <article className="reading-page">
      <p className="eyebrow">About</p>
      <h1>About PDF Clasp</h1>
      <p className="intro">
        PDF Clasp is a set of free tools for everyday PDF and document tasks.
        You do not need an account, and nothing has to be installed.
      </p>
      <h2>Why it exists</h2>
      <p>
        Many online PDF tools upload your file even for a simple job such as
        joining two documents. Modern browsers can do most of that work
        themselves. PDF Clasp does the work on your device wherever it can, and
        tells you plainly when it cannot.
      </p>
      <h2>What works on your device</h2>
      <p>{availabilityBreakdown()}</p>
      <p>
        {listTitles(getAvailableTitles("LOCAL"))} run in your browser. Word to
        PDF is the exception: it needs a full word-processing engine, so it
        uploads your Word file to our server, and says so before anything is
        uploaded.
      </p>
      <h2>Honest limits</h2>
      <p>
        Each tool page states what the tool cannot do as well as what it can.
        For example, compressing helps some PDFs and not others, and removing
        metadata is not the same as redacting a document. The{" "}
        <SiteLink href="/learn">guides</SiteLink> explain these in more detail.
      </p>
      <h2>How it is paid for</h2>
      <p>
        The tools are free to use. The site is meant to be supported by
        advertising. Ads will never be placed inside the areas where you choose,
        process or download a file, and no document is ever used for
        advertising.
      </p>
      <p>
        Questions or problems? <SiteLink href="/contact">Contact us</SiteLink>.
      </p>
      <SiteLink className="text-link" href="/tools">
        Explore the tools
      </SiteLink>
    </article>
  );
}
