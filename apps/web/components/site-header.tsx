import { SiteLink } from "./site-link";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="page-width header-inner">
        <SiteLink className="site-name" href="/" aria-label="PDF Clasp home">
          PDF Clasp
        </SiteLink>
        <nav aria-label="Main navigation">
          <SiteLink href="/tools">All tools</SiteLink>
          <SiteLink href="/learn">Learn</SiteLink>
          <SiteLink href="/privacy">Privacy</SiteLink>
        </nav>
      </div>
    </header>
  );
}
