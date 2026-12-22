# ADR-041: Edge proxy for Word to PDF and the processor's host settings

**Status:** Implemented under the M8 gate (approved 2026-12-20; route confirmed by the Product Owner 2026-12-22); accepted by the Product Owner on 2026-12-22 and merged (`c2bfd72`)
**Date:** 2026-12-22
**Scope:** How the static site (ADR-040) reaches the Word to PDF processor, how the processor refuses callers that did not come through the site, and the settings it needs on a free container host. Not in scope: opening the hosting account, the first deployment, the domain, HTTPS (M8C).
**Relates to:** ADR-021 (job core), ADR-024 (limits, single conversion slot), ADR-033 (abuse controls, client identity), ADR-034 (page security policy), ADR-040 (static hosting), governance §9.3 and §14.4

## Context

Eleven of the twelve tools run in the browser and need nothing but files. Word to PDF needs LibreOffice, which needs about 1 GB of memory; no free static host can run it. So the processor runs on a container host and the site calls it.

Two things changed with static hosting. The Node server's rewrite of `/api/processor/*` is gone, because a static host cannot proxy. And the processor's address would become public. Left alone, anyone could call it directly: spending the free hosting allowance, and choosing any address for the per-client limits (ADR-033 T4 only holds when a known number of proxies sit in front).

## Decisions

**1. The browser keeps calling its own origin.** A Cloudflare Worker answers `/api/processor/*` and forwards to the processor. The page code does not change, the page policy keeps `connect-src 'self'`, and the processor needs no cross-site (CORS) setup.

**2. The Worker is narrow.** Six routes (the processor's six), each with one method and a job id that must match `[A-Za-z0-9_-]{1,64}`. Anything else is answered at the edge (`404`, or `405` with `Allow`) and never reaches the processor. Only four request headers go upstream (`Authorization`, `Content-Type`, `Content-Length`, `Accept`): no cookies, no forwarding headers a visitor could forge. The query string is dropped. A declared body over the route's cap (21 MiB for the upload, 8 KiB for the two small calls) is refused at the edge. Bodies stream; nothing is buffered, stored or logged. Redirects are not followed, and an upstream redirect is treated as "not the processor". Cookies and platform headers (`Set-Cookie`, `Server`, `Via`, `Alt-Svc`, `Location`) never go back to the visitor.

**3. A shared secret, and the visitor's address from the edge.** The Worker adds `X-Edge-Secret` and, from `CF-Connecting-IP` (set by Cloudflare; a visitor cannot choose it), `X-Edge-Client-Address`. When `PROCESSOR_EDGE_SECRET` is set the processor refuses every request without the right secret (`403 forbidden`, constant-time compare) except `/health/*`, and takes the caller from that header. This **extends ADR-033 decision 2**: the number of proxy hops no longer has to match the host, and a direct call cannot pick its own bucket. Deny by default: a route added later is gated too. The setting is optional (off for tests and local use) and at least 32 characters.

**4. The Worker fails closed.** No origin, an origin that is not `https` (local development may use `http` to this machine only), one with a path or credentials, or no secret of 32 characters: `503 not_ready`, no call. Upstream unreachable or hung (170 s, longer than the processor's 120 s conversion plus 20 s queue): `503 not_ready` with `Retry-After: 5`. The web page already shows "server unavailable" for that.

**5. Same answers as the processor.** Refusals from the Worker use the processor's error vocabulary and the same security headers (ADR-033 T5), plus `X-Robots-Tag: noindex`. No answer names the secret or the origin.

**6. Host settings (first values, to be confirmed on the real host).** Cloud Run, one container image, built from the existing Dockerfile:

| Setting                       | Value                        | Why                                                                                                                        |
| ----------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Maximum instances             | 1                            | Jobs live in memory and one process owns them (governance §9.3, ADR-033 limit 1). It is also the ceiling on spend.         |
| Minimum instances             | 0                            | Idle instances are billed; free tier cannot cover one running all month. The cost is a slow first conversion.              |
| Memory, CPU                   | 2 GiB, 1 vCPU                | Measured peak 612 MiB (ADR-024) and Cloud Run's writable disk is memory. On the free tier both bind at the same 180,000 s. |
| Concurrency, timeout          | 20 requests, 150 s           | A conversion holds one request while status polls and uploads continue. 150 s is above 120 s plus 20 s.                    |
| `PROCESSOR_MAX_INFLIGHT_JOBS` | 8                            | Each job holds up to 20 MiB in and 32 MiB out in that memory disk.                                                         |
| Public invoke                 | allowed                      | The Worker cannot sign Google tokens. The edge secret is the gate.                                                         |
| Secret                        | from the host's secret store | Never in the image, the repository or the Worker's configuration file.                                                     |

Nothing here is Google-specific: any host that runs the image and sets the environment can replace it (Azure Container Apps is the fallback). The runbook is `docs/runbooks/processor-host.md`.

## What changed

- `services/processor/app/edge.py` (new gate), `app/config.py` (`edge_secret`, never in the repr), `app/jobs/client.py` (edge address first), `app/errors.py` (`forbidden`, 403), `app/main.py`.
- `apps/web/edge/processor-proxy.ts` (all logic, testable) and `apps/web/edge/worker.ts` (entry: only `/api/processor/*` runs it; anything else falls through to the files).
- `apps/web/wrangler.jsonc`: `main`, `run_worker_first: ["/api/processor/*"]`. Requests for pages and files still run no code and stay free and unmetered.
- `scripts/edge-integration.mjs` and the `edge` CI job. `web` (the required check) now needs it.

## Alternatives considered

| Option                                    | Why not                                                                                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser calls the processor's own address | Widens `connect-src` to a second origin, needs a CORS allowlist on the processor, publishes the address, and every visitor's call is a direct hit. |
| Keep a Node server for the site           | Needs paid hosting (ADR-040); that is the cost this slice avoids.                                                                                  |
| Cloudflare Tunnel from a home machine     | Depends on a machine and connection that must stay on.                                                                                             |
| Limit by `X-Forwarded-For` hops only      | The right count differs per host and changes silently; a direct call could still choose its bucket.                                                |
| Google identity tokens from the Worker    | A Worker cannot mint them without extra moving parts; a shared secret gives the same gate here.                                                    |

## Evidence

- Processor: 264 tests pass, 1 skipped (as before); 16 new for the gate. Ruff and mypy (strict) clean. Six deliberate breakages (comparison dropped, secret ignored, health gated, header trusted without the gate, edge address ignored, gate not installed) each failed a test.
- Worker: 52 unit tests (routes, refused paths and dot segments, headers each way, size caps, fail-closed settings, error and header shape). Nine deliberate breakages (secret not sent, every header forwarded, no size cap, cleartext allowed anywhere, redirect passed on, cookie kept, loose id pattern, visitor address trusted, failing open) each failed a test.
- Both together, in Cloudflare's own local runtime (wrangler dev, workerd) in front of the real processor started as in production: 15 checks pass with the test engine **and** with real LibreOffice. A Word file converts through the Worker (create, upload, convert, state, download, delete), pages still come from the files, a direct call without or with a forged secret or address gets `403`, two visitor addresses have separate budgets and forged forwarding headers change nothing, an upload over the cap is refused at the edge, one just over the processor's own limit gets the processor's answer, and a stopped processor gives `503 not_ready` with no address or secret in it.

## Not covered, and limits

1. **Not deployed.** It has run only on a local copy of Cloudflare's runtime and a local processor. Cloudflare's real edge, the real host and the real network are first exercised at M8C.
2. **Cold start is not measured.** With no minimum instance the first conversion after a quiet period waits for the container to start. It will be measured on the real host; if it is too slow the options are a page message, an automatic warm-up, or paying for one minimum instance.
3. **Spending cannot be hard-capped by Google.** One instance running flat out for a whole month would cost about 70 USD at published request-based prices (1 vCPU, 2 GiB). Reaching that needs a sustained flood past the secret and the per-address limits; a budget alert would email long before. The response is to set the host's maximum instances to 0 or remove public access. Automatic cut-off is an M8C monitoring item.
4. **Free allowance.** Request-based billing gives 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million requests a month. A conversion keeps the instance busy for a few seconds in all, so roughly 40,000 to 60,000 a month (an estimate until measured). Beyond that the account is billed.
5. **Worker plan limit.** Cloudflare's free plan allows 100,000 Worker requests a day; a conversion is five or six calls. Page and file requests do not count.
6. **Memory disk.** The jobs folder is in memory on this host. The in-flight cap of 8 keeps the worst case within 2 GiB; the ADR-024 limits are unchanged.
7. **Local runtime is not the edge.** `CF-Connecting-IP` is set by the real edge; the tests supply it themselves.
8. **Rate limits are still per address in memory** (ADR-033 limits 1 and 2): one process, reset on restart, shared by people behind one address.
