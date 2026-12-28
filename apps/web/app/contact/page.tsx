import type { Metadata } from "next";
import { SiteLink } from "../../components/site-link";
import { CONTACT_EMAIL } from "../../lib/contact";
import { seoMetadata } from "../../lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "Contact",
  description:
    "How to reach PDF Clasp to report a problem, ask a question or make a privacy request.",
  path: "/contact",
});

export default function ContactPage() {
  return (
    <article className="reading-page">
      <p className="eyebrow">Contact</p>
      <h1>Contact PDF Clasp</h1>
      <p className="intro">
        Email{" "}
        <a className="text-link" href={`mailto:${CONTACT_EMAIL}`}>
          {CONTACT_EMAIL}
        </a>{" "}
        to report a problem, ask a question, suggest an improvement or make a
        privacy request.
      </p>
      <h2>Reporting a problem with a tool</h2>
      <p>These details help us find the cause:</p>
      <ul>
        <li>the name of the tool and what you were trying to do</li>
        <li>the message you saw, if there was one</li>
        <li>your browser and device, for example Chrome on Android</li>
        <li>the type and rough size of the file</li>
      </ul>
      <h2>Please do not send your documents</h2>
      <p>
        We do not need your file to look into a problem, and email is not a safe
        way to send private documents. We cannot recover a file you used in a
        tool, because we do not keep it.
      </p>
      <p>
        The <SiteLink href="/privacy">Privacy page</SiteLink> explains what
        happens to files and to the emails you send us. The{" "}
        <SiteLink href="/learn">guides</SiteLink> answer many questions about
        the tools.
      </p>
    </article>
  );
}
