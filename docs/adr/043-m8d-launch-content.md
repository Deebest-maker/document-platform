# ADR-043: Launch content: contact, privacy policy, terms and home copy

**Status:** Proposed under the M8 gate (M8D approved to start 2026-12-28); awaiting the Product Owner's review of the text
**Date:** 2026-12-28
**Scope:** What the public pages say at launch. Not in scope: ads code, `ads.txt`, a consent tool or any security-policy change (M9).
**Relates to:** ADR-030 (copy follows the registry), ADR-032 (retention), ADR-039 (brand), ADR-041 and ADR-042 (edge proxy, processor host)

## Decisions

1. **One contact address:** `contact@pdfclasp.app`, forwarded by Cloudflare Email Routing to the Product Owner's mailbox. The forwarding address is not published. No contact form.
2. **The privacy policy names the companies that process data:** Cloudflare (site, relay, mail forwarding), Modal (conversion server) and Google (mailbox, and ads when they run). The sentence "never shared with third parties" is gone from Word to PDF copy, because the file does pass through hosting companies. On-device tools keep it.
3. **Ads are described before they run,** in words that are true both before and after ("when ads are shown"), with the disclosures AdSense asks for. Consent where it is required is promised, so M9 must provide it before ads are served there.
4. **"Preview" wording is removed:** the strip under the header, the home title, and the About, Terms and Privacy notices. Only processing modes in use are explained.
5. **PDF to Word stays in the catalog, labelled Planned, but is no longer featured** on the home page. Split PDF takes its place.

## Before the domain goes live

- The address must receive a test message.
- ADR-042's amendment (Modal Server) must be deployed: the retention wording is true only then.
- Cloudflare's Email Address Obfuscation must be off for the zone: it rewrites addresses in pages and adds a script that the page security policy would block.

## Limits

- The text was not reviewed by a lawyer. The policy does not name a legal person or country of the operator; some privacy laws (such as the GDPR) expect that. The Product Owner decides.
