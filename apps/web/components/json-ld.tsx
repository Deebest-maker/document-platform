import {
  serializeJsonLd,
  type JsonLd as JsonLdData,
} from "../lib/structured-data";

/**
 * Writes structured data into the page (M6D, ADR-039). A server component:
 * the markup is in the HTML, and the script is a data block that the browser
 * never runs, so it needs no entry in the page's script policy (ADR-034).
 * Renders nothing when there is no markup, which is every preview build.
 */
export function JsonLd({ data }: { data: JsonLdData | undefined }) {
  if (!data) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
