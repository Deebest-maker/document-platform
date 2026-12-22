# M8B Milestone Report: Edge proxy for Word to PDF and the processor host settings

**Date:** 2026-12-22
**Status:** Accepted by the Product Owner on 2026-12-22 (including the extension of ADR-033 decision 2); merged (`c2bfd72`)
**Preceding slice:** [M8A](M8A-milestone-report.md) (accepted 2026-12-20, merged `cc81d07`; record `37f7222`)
**Part of:** M8 Staging/Launch (governance §14.4). Second slice.
**Decision record:** [ADR-041](../adr/041-m8b-edge-proxy-and-processor-host.md)

## Summary

The static site can now reach the Word to PDF processor, and the processor only answers the site. A small Cloudflare Worker forwards `/api/processor/*`; the processor refuses everything else. A real Word file converts through both, in Cloudflare's own local runtime, with the test engine and with real LibreOffice. **Nothing is deployed and no account exists yet:** the processor's host is the one open item (below).

## What I implemented

1. **Edge Worker** (`apps/web/edge/`). Only `/api/processor/*` runs it; pages and files still run no code. Six allowed routes, four allowed request headers, size caps, streaming, no cookies either way, and it fails closed when its origin or secret is missing or unsafe.
2. **Processor lock** (`services/processor/app/edge.py`). Optional shared secret: with it set, every request except health checks needs it (`403 forbidden`), and the visitor's address comes from the Worker. Without it nothing changes.
3. **Checks:** 52 Worker unit tests; 16 processor tests; a script that runs the Worker in front of the real processor and goes through a conversion and the refusals; a new `edge` CI job, required by `web`.
4. **Host settings and runbook** (ADR-041 decision 6, `docs/runbooks/processor-host.md`): one instance at most, none kept warm, 2 GiB, secret from the host's secret store, how to stop spending in one command.

## What I found

1. **My earlier free-allowance numbers were for a different billing mode.** The free numbers for our mode (CPU only while a request runs) are 180,000 CPU-seconds, 360,000 memory-seconds and 2 million requests a month, not 240,000 and 450,000. At about 3 to 4 busy seconds per conversion that is **roughly 40,000 to 60,000 conversions a month**, not the 100,000 I told you. Still plenty to start with; it is an estimate until measured.
2. **Jobs are kept in memory and so is that host's disk.** One instance is required for correctness, not only cost, and the number of jobs held at once is capped at 8 so large uploads cannot exhaust memory.
3. **Google cannot hard-cap spending.** The worst case (one instance busy all month) is about 70 USD. It needs a sustained flood past the secret and per-address limits, and a budget alert emails long before. The runbook has the one-line stop. Automatic cut-off is an M8C item.
4. **A billing prepayment banner appeared on your Google account**, which does not match Google's published free trial. This blocks the host, not the code; see Decisions.

## Verification

- **Processor:** 264 pass, 1 skipped (as before); ruff and mypy strict clean; six deliberate breakages each caught.
- **Worker:** 52 unit tests; nine deliberate breakages each caught.
- **Worker plus real processor in Cloudflare's local runtime:** 15 checks pass with the test engine and 15 with real LibreOffice (a Word file in, a PDF out). Covers: pages still served, full job lifecycle, API headers, direct calls refused (no secret, wrong secret, forged address), separate budgets per visitor address, forged forwarding headers ignored, upload over the cap refused at the edge, a file just over the processor's limit answered by the processor, stopped processor gives `503` with no address or secret in the body.
- **Static site with the Worker present, no processor configured:** the full Chromium suite against it, result below. The proxy answers `503 not_ready` with the API headers.
- **CI:** results are in the pull request, including the first run of the `edge` job on GitHub.

## Known limitations

1. Not deployed; only a local copy of Cloudflare's runtime and a local processor were used. The real edge, host and network are first exercised at M8C.
2. Cold start (no instance kept warm) is not measured; the first conversion after a quiet period will be slower. Options if too slow are in ADR-041 limit 2.
3. Spending cannot be capped by the host (finding 3).
4. Free allowance numbers are estimates until measured (finding 1).
5. Cloudflare's free plan allows 100,000 Worker calls a day; a conversion is five or six.
6. Per-address limits are in memory in one process, as in ADR-033.
7. The Chromium suite on the static site is desktop only, as in M8A.

## Deviations from documentation

- Extends ADR-033 decision 2 (client identity): when the secret is set, the Worker's address header is used instead of counting proxy hops. Off unless configured. Needs your acceptance.
- The DevOps plan assumed one host for site and processor; this is the split approved at M8A (ADR-040).

## Security and privacy

- Word files already go to the processor today, with disclosure on the tool page, and are deleted after use. The Worker streams them without storing or logging anything and Cloudflare becomes one more party on the path: **the privacy page must name Cloudflare as both site host and relay for Word to PDF, and the host of the processor** (M8D).
- The processor can no longer be used around the site, and a caller cannot choose its own address for the limits.
- The secret is never in the repository, an image, a log or the Worker's configuration file; the settings object hides it.
- The other eleven tools are unchanged and send nothing.

## Decisions for the Product Owner

1. Accept extending ADR-033 as above?
2. **The processor's host.** Your Google billing page says a prepayment is required and shows no free trial credit. Before paying anything, tell me the minimum amount and whether your card was charged. If that is too much, the fallback is Azure for Students (needs a school email; commercial-use terms still to be checked). I will not start the first deployment until you choose.

## Recommended next milestone

**M8C: first deployment and domain.** Needs the processor's host from decision 2. Then: deploy the processor, set the Worker's two settings, deploy the site to Cloudflare, point pdfclasp.app at it (you change the nameservers at name.com), HTTPS and HSTS, Search Console, monitoring, a real Word to PDF check on the live site including cold start, and turn on `SITE_URL` and indexing.
