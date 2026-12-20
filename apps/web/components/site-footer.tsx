import { SiteLink } from "./site-link";
import { availabilityStatus } from "../lib/availability";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="page-width footer-inner">
        <div>
          <p className="footer-name">PDF Clasp</p>
          <p className="small-copy">{availabilityStatus()}</p>
        </div>
        <nav aria-label="Trust and legal">
          <SiteLink href="/about">About</SiteLink>
          <SiteLink href="/privacy">Privacy</SiteLink>
          <SiteLink href="/terms">Terms</SiteLink>
          <SiteLink href="/contact">Contact</SiteLink>
        </nav>
      </div>
    </footer>
  );
}
