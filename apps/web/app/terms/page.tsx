import type { Metadata } from "next";
import { SiteLink } from "../../components/site-link";
import {
  capitalise,
  countWord,
  getAvailabilitySummary,
} from "../../lib/availability";
import { CONTACT_EMAIL, LEGAL_LAST_UPDATED } from "../../lib/contact";
import { seoMetadata } from "../../lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "Terms of use",
  description:
    "The terms for using PDF Clasp: what you may do with the tools, your files, and what we do and do not promise.",
  path: "/terms",
});

export default function TermsPage() {
  const summary = getAvailabilitySummary();
  return (
    <article className="reading-page">
      <p className="eyebrow">Terms</p>
      <h1>Terms of use</h1>
      <p className="small-copy">Last updated: {LEGAL_LAST_UPDATED}</p>
      <p className="intro">
        By using PDF Clasp you agree to these terms. If you do not agree, please
        do not use the site.
      </p>
      <h2>The service</h2>
      <p>
        PDF Clasp offers free document tools.{" "}
        {capitalise(countWord(summary.local))} tools process files in your
        browser, and Word to PDF converts files on our server. The{" "}
        <SiteLink href="/privacy">Privacy policy</SiteLink> explains how files
        are handled and is part of these terms.
      </p>
      <h2>Your files</h2>
      <p>
        Your files stay yours. We claim no rights over them. For Word to PDF you
        allow us, and the companies that run the server for us, to process your
        file only as needed to make your PDF. Use only files that you have the
        right to use.
      </p>
      <h2>Fair use</h2>
      <p>Please do not:</p>
      <ul>
        <li>use the site for anything illegal or to harm others</li>
        <li>upload malware or files made to break the service</li>
        <li>
          overload the service, get around its limits, or run Word to PDF with
          automated scripts
        </li>
        <li>try to reach other people’s files or our systems</li>
      </ul>
      <p>We may limit or block use that puts the service or others at risk.</p>
      <h2>Check your results</h2>
      <p>
        Keep your original file, and check the result before you rely on it or
        send it. A converted or compressed file can differ from the original.
        Removing metadata is not redaction: it does not hide anything written on
        the pages.
      </p>
      <h2>No guarantee</h2>
      <p>
        The site is provided free of charge and as it is. We work to keep it
        accurate and available, but we do not promise that it will always work,
        be free of errors or suit a particular purpose. Tools and limits may
        change, and a tool may be unavailable at times.
      </p>
      <h2>Liability</h2>
      <p>
        As far as the law allows, we are not responsible for loss that results
        from using the site, including lost data, lost profit or a document that
        did not convert as expected. Nothing in these terms limits rights or
        responsibilities that the law does not allow to be limited, including
        your rights as a consumer.
      </p>
      <h2>Ads and links</h2>
      <p>
        The site may show ads and link to other websites. We do not control
        those websites and are not responsible for them.
      </p>
      <h2>Changes and contact</h2>
      <p>
        We may update these terms. The date at the top shows the latest version,
        which applies from then on. Questions? Email{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </article>
  );
}
