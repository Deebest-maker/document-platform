# ADR-042: Modal as the first host of the Word to PDF processor

**Status:** Implemented under the M8 gate; deployed and tested on Modal 2026-12-28; accepted by the Product Owner on 2026-12-28 and merged (PR #49)
**Date:** 2026-12-28
**Scope:** Which container host runs the processor for the first two months, how it is configured, what it costs, and what is still unproven. Not in scope: the domain, the Worker's deployment, HTTPS, Search Console (the rest of M8C), and any change to the processor, the Worker or the site.
**Relates to:** ADR-041 (edge proxy and host settings; this **refines decision 6**, which named Cloud Run first and said any host that runs the image can replace it), ADR-024 (limits, single conversion slot), ADR-033 (abuse controls), governance §9.3 and §14.4

## Context

The Product Owner has no money for hosting until AdSense earns, and wants every tool working for roughly two months. Eleven tools run in the browser. Word to PDF needs LibreOffice, so it needs one container host.

Hosts tried or checked, and why each is out for now:

| Host                 | Result                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hugging Face Spaces  | Docker Spaces need a paid plan.                                                                                                                                        |
| Azure for Students   | Student verification failed (school domain not recognised).                                                                                                            |
| AWS (new account)    | New-customer credits are unlikely: the Product Owner already runs an AWS account. About 55 USD a month for one Fargate task and a load balancer.                       |
| DigitalOcean         | The advertised trial did not apply; the account shows a 5 USD AI-only credit and asks for a card with a hold of up to about 10 USD.                                    |
| Google Cloud Run     | Billing shows a paid account with a prepayment banner. The always-free allowance might still apply; the Product Owner has not confirmed.                               |
| Modal (Starter plan) | 30 USD a month of free credits, reset monthly. The Product Owner's own screen: 1 USD at sign-up, the other 29 USD after a card is added (0.50 USD one-time check fee). |

The Modal figures come from Modal's pricing page and the Product Owner's account screen; per-second rates and some limits come from third-party summaries and must be read off Modal's own pricing page before launch.

## Decisions

**1. Modal runs the processor, and the processor's code does not change.** `deploy/modal-host/processor_app.py` builds the processor's own `Dockerfile` (the image CI already builds and tests) and starts the same `uvicorn` command as the image's `CMD`. The Worker (ADR-041) calls the `*.modal.run` address as its `PROCESSOR_ORIGIN`. The file is deployment tooling and is not in the image.

**2. One container, none kept warm.** Jobs live in the processor's memory, so exactly one process owns them (governance §9.3).

| Setting                            | Value                    | Why                                                                                                                                            |
| ---------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `max_containers`                   | 1                        | One owner of in-memory jobs; also the ceiling on spend.                                                                                        |
| `min_containers`                   | 0 (default)              | Nothing is billed while nobody converts. The cost is a slow first conversion.                                                                  |
| `scaledown_window`                 | 120 s                    | Modal's default is 60 s. A person finishing a conversion keeps the container; it also covers the processor's 120 s idle rule for created jobs. |
| `cpu`, `memory`                    | 0.5 core (1 vCPU), 2 GiB | Same sizes as ADR-041. Modal counts physical cores; 1 core is 2 vCPU.                                                                          |
| `@modal.concurrent(max_inputs=20)` | 20 requests              | A conversion holds one request while status checks and uploads continue (as ADR-041).                                                          |
| `PROCESSOR_MAX_INFLIGHT_JOBS`      | 8                        | Bounds the in-memory jobs folder (ADR-041).                                                                                                    |
| `PROCESSOR_EDGE_SECRET`            | Modal Secret             | Never in the repository, the image or the Worker's file.                                                                                       |
| Public address                     | yes                      | The edge secret is the gate (ADR-041 decision 3). Modal's own proxy-auth option is not used: the Worker already sends the secret.              |
| `timeout`                          | 3600 s                   | Modal's default is 300 s. Whether that ends a web server container that is still serving is not documented; a restart loses all jobs.          |

**3. `web_server`, not Modal's newer `Server`.** A Server answers `503` when no container is running, instead of waiting for one to start (Modal's guide). That would fail the first conversion after every quiet period. `web_server` holds the request while the container starts. Modal also advises against `max_containers=1` on a Server.

**4. The 150-second request cap fits, narrowly.** Modal ends any web request at 150 s with a `303` redirect to a result address. The processor's longest wait is 120 s conversion plus 20 s queue, 140 s. The Worker does not follow redirects and treats one as "not the processor" (`503 not_ready`, ADR-041 decision 4), so a request that somehow passes 150 s shows "server unavailable" rather than a wrong answer. The first request after a quiet period also waits for the container to start (Modal holds it); that is the small job-creation call, so the start plus a few seconds must fit in 150 s. The conversion call comes later, with the container already up.

**5. Spend is capped at zero.** The Product Owner enters the card himself (Modal's check fee is 0.50 USD) and sets the workspace spend limit to 0 USD, so only the free 30 USD of credits can be used. When credits run out Modal stops the work that would cost money; Word to PDF shows "server unavailable" and the other eleven tools are unaffected. If the limit will not accept 0, the usage limit is set to 30 USD instead. A card on file is the only exposure; it is never given to Claude.

**6. Disclosure.** Word to PDF sends the file to Modal's servers (region chosen by Modal; not pinned, because pinning costs extra). The privacy policy written in M8D names Cloudflare (site and relay) and Modal (processor), says the file is deleted when the job ends, and states the processing region once it is known. The "server processing" label on the tool page already says the file leaves the device.

**7. The processor does not run as root.** Modal ignores the Dockerfile's `USER` instruction, so the first deployment most likely ran as root. The wrapper now starts the processor as the image's own user (10001), with no extra groups and only the environment variables it needs. If that fails, nothing is served. The start line in the log shows the ids. Modal's small launcher still runs as root; it does not open documents.

## Cost (estimate, to be replaced by the first month's usage page)

At Modal's published per-second rates (third-party summary, unchecked): CPU about 0.0000131 USD per core-second, memory about 0.00000222 USD per GiB-second. For 0.5 core and 2 GiB that is about 0.04 USD per container-hour, so 30 USD buys about 750 container-hours a month. A single conversion with an empty container before and after keeps it up about 150 s (about 0.0017 USD), so roughly 18,000 isolated conversions a month, more when conversions arrive close together. Neither number is a promise; the Modal usage page is the measure.

## Questions the first deployment had to answer

Answered on 2026-12-28: the build (after naming the package index), Python 3.13, LibreOffice, the cold start (about 7 s) and the card check. The rest stay open.

| Question                                                                           | If it fails                                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Modal builds the multi-stage `Dockerfile` as written (the SDK accepts it)          | Build the same image with `debian_slim` plus `apt_install` and a venv in the wrapper. |
| Modal runs the image's Python alongside its own client (image uses Python 3.13)    | Same fallback.                                                                        |
| LibreOffice converts inside Modal's container                                      | Switch to a fallback host below.                                                      |
| Cold-start time, and that it stays under what a visitor tolerates                  | Raise `scaledown_window` or keep one container warm only if credits allow.            |
| Container is not ended by `timeout` while serving; one container really owns state | Check logs; set `timeout` higher; if two containers appear, stop and report.          |
| The Product Owner's card passes Modal's check (no prepaid or virtual cards)        | Another card; otherwise a fallback host.                                              |
| The 0 USD spend limit is accepted and stops work at the limit                      | Use the 30 USD usage limit.                                                           |

## Alternatives considered

| Option                            | Why not first                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Cloud Run                         | Needs the Google billing question settled; the free allowance may still apply. Kept as the fallback with the runbook already written. |
| Azure free account (not Students) | 200 USD for 30 days then pay-as-you-go; the Container Apps free grant stays. Fallback if Modal fails.                                 |
| Cloudflare Containers             | Needs the 5 USD a month paid Workers plan. Fits later, once income exists.                                                            |
| Oracle Always Free VM             | Large free allowance but a VM to run and patch, and a card check that rejects virtual cards.                                          |

## What changed

- `deploy/modal-host/processor_app.py` (new), `docs/runbooks/processor-host-modal.md` (new), this record, the ADR index and the governance M8 row.
- `services/processor/Dockerfile`: `uv sync` names the PyPI index. The first Modal build (2026-12-28) failed because Modal's builder points uv at its own mirror, which uv reports as an out-of-date lockfile. Same locked versions and hashes; a stale lockfile is still refused.
- No change to the processor's code, `apps/web`, CI or any dependency. The Modal client is installed on the Product Owner's computer only.

## Evidence

- The wrapper imports under Modal client 1.7.1 and registers one function; ruff (the processor's configuration) is clean. The SDK's own check reports the `Dockerfile` as multi-stage and builds it as one image.
- First deployment (2026-12-28, commit `f6a8134`, before decision 7): built and deployed; first call 7.18 s; health 200; no secret 403; two small synthetic files converted in 2.72 s and 2.22 s; one container, no errors.
- Second deployment (2026-12-28, commit `51b1ddb`, with decision 7): the log shows the web server as user and group 10001 with no capabilities; first call 7.26 s; no secret 403; two conversions in 2.59 s and 2.71 s; one container, no errors. LibreOffice's own user was not read on Modal; in the same test outside Modal it was 10001.
- Not run: large files on Modal, peak memory, the 150-second behaviour, work stopping at the spend limit.
