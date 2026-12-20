import type { Metadata } from "next";
import { SiteLink } from "../components/site-link";
import {
  categories,
  getToolHref,
  processingModes,
  tools,
} from "@document-platform/tool-registry";
import { PrivacyIndicator } from "@document-platform/ui";
import { learnArticles } from "../content/learn-articles";
import { LearnList } from "../components/learn-list";
import { ToolDiscovery } from "../components/tool-discovery";
import { ToolList } from "../components/tool-list";
import {
  capitalise,
  countWord,
  getAvailabilitySummary,
  getModeAvailability,
} from "../lib/availability";
import { DEFAULT_DESCRIPTION, seoMetadata } from "../lib/seo";
import { organizationJsonLd, websiteJsonLd } from "../lib/structured-data";
import { JsonLd } from "../components/json-ld";

export const metadata: Metadata = seoMetadata({
  description: DEFAULT_DESCRIPTION,
  path: "/",
});

export default function HomePage() {
  const summary = getAvailabilitySummary();
  return (
    <>
      <JsonLd data={organizationJsonLd()} />
      <JsonLd data={websiteJsonLd()} />
      <section className="home-hero" aria-labelledby="home-heading">
        <div>
          <p className="eyebrow">A document toolkit, in progress</p>
          <h1 id="home-heading">
            Find the right tool
            <br className="desktop-break" /> for your document.
          </h1>
          <p className="intro">
            Merge files or organize PDF pages on your device. Explore the tools
            planned for other everyday file tasks, with processing locations
            clearly explained.
          </p>
          <SiteLink className="text-link" href="/tools">
            Browse all tools <span aria-hidden="true">→</span>
          </SiteLink>
        </div>
        <div className="home-search">
          <p className="eyebrow">Start with a task</p>
          <ToolDiscovery records={tools} variant="compact" />
        </div>
      </section>
      <section className="home-section" aria-labelledby="featured-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">The toolkit</p>
            <h2 id="featured-heading">Common document tasks</h2>
          </div>
          <SiteLink className="text-link" href="/tools">
            View all tools <span aria-hidden="true">→</span>
          </SiteLink>
        </div>
        <ToolList records={tools.filter((tool) => tool.featured)} />
      </section>
      <section className="home-section" aria-labelledby="learn-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Learn</p>
            <h2 id="learn-heading">From the guides</h2>
          </div>
          <SiteLink className="text-link" href="/learn">
            All guides <span aria-hidden="true">→</span>
          </SiteLink>
        </div>
        <LearnList articles={learnArticles.filter((a) => a.featured)} />
      </section>
      <section className="home-section" aria-labelledby="categories-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Explore by purpose</p>
            <h2 id="categories-heading">What needs to change?</h2>
          </div>
        </div>
        <div className="category-browser">
          {categories.map((category) => (
            <section
              key={category.id}
              aria-labelledby={`category-${category.id}`}
            >
              <h3 id={`category-${category.id}`}>{category.title}</h3>
              <p>{category.description}</p>
              <ul>
                {tools
                  .filter((tool) => tool.category === category.id)
                  .slice(0, 2)
                  .map((tool) => (
                    <li key={tool.slug}>
                      <SiteLink href={getToolHref(tool)}>{tool.title}</SiteLink>
                    </li>
                  ))}
              </ul>
              <SiteLink className="text-link" href={`/tools#${category.id}`}>
                View {category.title.toLowerCase()} tools{" "}
                <span aria-hidden="true">→</span>
              </SiteLink>
            </section>
          ))}
        </div>
      </section>
      <section
        className="home-section privacy-section"
        aria-labelledby="privacy-heading"
      >
        <div>
          <p className="eyebrow">Privacy, explained</p>
          <h2 id="privacy-heading">
            Know where your
            <br className="desktop-break" /> document would go.
          </h2>
          <p>
            {capitalise(countWord(summary.local))} tools run in your browser
            without uploading your documents or images. Word to PDF is the
            exception: it uploads your file to our server to convert it, and
            says so before you upload. Other tools are planned; their labels
            explain the intended processing location.
          </p>
          <SiteLink className="text-link" href="/privacy">
            Read about privacy <span aria-hidden="true">→</span>
          </SiteLink>
        </div>
        <div className="privacy-explanations">
          {processingModes.map((mode) => (
            <PrivacyIndicator
              key={mode}
              processingMode={mode}
              availability={getModeAvailability(mode)}
            />
          ))}
        </div>
      </section>
    </>
  );
}
