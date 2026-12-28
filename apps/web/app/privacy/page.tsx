import type { Metadata } from "next";
import { PrivacyIndicator } from "@document-platform/ui";
import {
  capitalise,
  countWord,
  getAvailabilitySummary,
  getLiveModes,
  getModeAvailability,
} from "../../lib/availability";
import { CONTACT_EMAIL, LEGAL_LAST_UPDATED } from "../../lib/contact";
import { abandonedJobSentence } from "../../lib/retention";
import { seoMetadata } from "../../lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "Privacy policy",
  description:
    "What happens to your files on PDF Clasp, which companies process data for us, how long anything is kept, and how cookies and ads work.",
  path: "/privacy",
});

export default function PrivacyPage() {
  const summary = getAvailabilitySummary();
  return (
    <article className="reading-page">
      <p className="eyebrow">Privacy policy</p>
      <h1>Know where the work happens</h1>
      <p className="small-copy">Last updated: {LEGAL_LAST_UPDATED}</p>
      <p className="intro">
        {capitalise(countWord(summary.local))} of the{" "}
        {countWord(summary.available)} available tools process documents and
        images entirely in your browser. For those tools, document bytes are
        never uploaded to our servers or third parties. Word to PDF is the one
        tool that uploads a file.
      </p>

      <h2>Files you use in on-device tools</h2>
      <p>
        Your files and results stay in the open page. Start over or leaving the
        page releases them. This is not a promise of secure memory erasure, and
        files you download stay on your device until you delete them.
      </p>

      <h2>Files you use in Word to PDF</h2>
      <p>
        Word to PDF uploads your Word file to our conversion server over an
        encrypted connection and converts it there. The tool tells you this
        before anything is uploaded. The server copy is deleted as soon as the
        PDF has reached your browser. {abandonedJobSentence}
      </p>
      <p>
        The file is used only to make your PDF. We do not read it, sell it, use
        it for advertising or use it to train AI. Our own logs record events
        such as “conversion finished”, a random job number and file sizes. They
        never contain your file, its name or its text.
      </p>

      <h2>The labels on each tool</h2>
      <p>Every tool shows where it works. These are the labels in use:</p>
      <div className="privacy-explanations">
        {getLiveModes().map((processingMode) => (
          <PrivacyIndicator
            key={processingMode}
            processingMode={processingMode}
            availability={getModeAvailability(processingMode)}
          />
        ))}
      </div>

      <h2>Companies that process data for us</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> delivers this website and passes Word to
          PDF uploads on to the conversion server. Like any web host, it handles
          technical data such as your IP address, browser type and the pages
          requested, to deliver the site and protect it from abuse. It also
          forwards the emails you send us.
        </li>
        <li>
          <strong>Modal</strong> runs the conversion server for Word to PDF. It
          receives your Word file only while the conversion takes place.
        </li>
        <li>
          <strong>Google</strong> hosts the mailbox that receives your emails.
        </li>
      </ul>
      <p>
        These companies may process data outside your country, including in the
        United States.
      </p>

      <h2>IP addresses</h2>
      <p>
        The conversion server uses your IP address for a short time, in memory
        only, to stop one visitor from overloading the service. We do not write
        it to our logs or use it to identify you.
      </p>

      <h2>Accounts, cookies and analytics</h2>
      <p>
        There are no accounts. PDF Clasp does not set cookies of its own and
        does not use analytics that follow you. Cloudflare may set a cookie that
        is strictly needed for security.
      </p>

      <h2>Advertising</h2>
      <p>
        PDF Clasp is free and is meant to be supported by ads from Google
        AdSense. Your documents are never shared with advertisers. When ads are
        shown on this site:
      </p>
      <ul>
        <li>
          Third-party vendors, including Google, use cookies to serve ads based
          on your earlier visits to this website or other websites.
        </li>
        <li>
          Google’s advertising cookies let it and its partners serve ads to you
          based on your visits to this site and other sites on the internet.
        </li>
        <li>
          You can turn off personalized ads in{" "}
          <a href="https://adssettings.google.com" rel="noreferrer">
            Google’s Ads Settings
          </a>
          , or turn off some other vendors’ use of cookies for personalized ads
          at{" "}
          <a href="https://www.aboutads.info" rel="noreferrer">
            www.aboutads.info
          </a>
          .
        </li>
        <li>
          Visitors in places that require consent, such as the European Economic
          Area, the United Kingdom and Switzerland, will be asked before cookies
          are used for personalized ads.
        </li>
      </ul>
      <p>
        Google explains{" "}
        <a
          href="https://policies.google.com/technologies/partner-sites"
          rel="noreferrer"
        >
          how it uses information from sites that use its services
        </a>
        .
      </p>

      <h2>Emails you send us</h2>
      <p>
        If you email us, we use your address and message to reply and to fix the
        problem you describe. We keep the message only as long as we need it for
        that. You can ask us to delete it.
      </p>

      <h2>Your choices and rights</h2>
      <p>
        If you would rather not upload a file, do not use Word to PDF; the other
        tools do not need an upload. Depending on where you live, you may have
        the right to see, correct or delete personal data about you, to object
        to its use, or to complain to your data protection authority. Email us
        at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We usually
        hold no data that identifies you unless you have written to us.
      </p>

      <h2>Children</h2>
      <p>
        PDF Clasp is a general tool. It is not aimed at children under 13, and
        we do not knowingly collect personal data from them.
      </p>

      <h2>Changes</h2>
      <p>
        If the way files are handled changes, we will update this page and its
        date before the change takes effect. A tool labelled as working on your
        device will not start uploading files without that label changing.
      </p>
    </article>
  );
}
