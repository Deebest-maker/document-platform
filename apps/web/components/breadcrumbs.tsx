import { SiteLink } from "./site-link";
import type { SiteConfig } from "../lib/site";
import { breadcrumbJsonLd, type Crumb } from "../lib/structured-data";
import { JsonLd } from "./json-ld";

/**
 * A visible breadcrumb trail and, on an indexable build, the matching
 * BreadcrumbList markup (M6D, ADR-039). Both are made from the one list, so
 * the markup cannot describe a trail the visitor does not see. The last item
 * is the current page and is not a link.
 */
export function Breadcrumbs({
  trail,
  config,
}: {
  trail: readonly Crumb[];
  config?: SiteConfig;
}) {
  const last = trail.length - 1;
  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          {trail.map((crumb, index) => (
            <li key={crumb.path}>
              {index === last ? (
                <span aria-current="page">{crumb.name}</span>
              ) : (
                <SiteLink href={crumb.path}>{crumb.name}</SiteLink>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(trail, config)} />
    </>
  );
}
