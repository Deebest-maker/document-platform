# Runbook: the Word to PDF processor on Modal

**Status:** used for the first two deployments on 2026-12-28 (ADR-042, accepted). On Windows use `python -m modal` in place of `modal`.
**Who does what:** The Product Owner enters payment details, signs in, creates the secret and runs the deploy himself. Engineering never receives card details, the secret or a Modal token. This replaces section 1 to 3 of `processor-host.md`; its section 4 checks and settings reference still apply.

## 1. Account (Product Owner)

1. Sign in at modal.com (workspace `deebest-maker`, Starter plan).
2. Add a card or Google Pay on the billing page. Modal charges 0.50 USD once to check it and unlocks the other 29 USD of the 30 USD monthly credit. No prepaid or virtual cards; one card works on one Modal account.
3. Settings, Usage and Billing: set the **spend limit to 0 USD**. If it is refused, set the **usage limit to 30 USD**. Check that Credits shows 30 USD.
4. Two-step sign-in on the sign-in account (GitHub or Google).

## 2. Computer setup (Product Owner, once)

```
pip install modal
python3 -m modal setup
```

The second command opens a browser tab to log in. The token stays on that computer.

## 3. Secret

Make one random value of at least 32 characters. Keep a copy in a password manager: the Worker needs the same value later.

```
openssl rand -base64 48 | tr -d '\n'
```

Create the Modal Secret (paste the value in place of `VALUE`; do not share it in chat):

```
modal secret create pdfclasp-processor PROCESSOR_EDGE_SECRET='VALUE'
```

To rotate: create the secret again with the new value, deploy, then set the new value in the Worker (`wrangler secret put PROCESSOR_EDGE_SECRET` in `apps/web`). Expect a few seconds of `503` while they differ.

## 4. Deploy

From the repository root:

```
modal deploy --strategy recreate deploy/modal-host/processor_app.py
```

The first build installs LibreOffice and takes several minutes. The command prints the address of the `Processor` server. That address, without a path, is the Worker's `PROCESSOR_ORIGIN`.

## 5. Check before connecting the site

Replace `ADDRESS`. After a quiet period Modal answers `503` until a container is up: repeat the first call every two seconds and note how long it takes.

```
curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" ADDRESS/health/live    # 200
curl -s -o /dev/null -w "%{http_code}\n" ADDRESS/health/ready                   # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST ADDRESS/v1/jobs                # 403: no secret
```

Run `modal app logs pdfclasp-processor`. The `processor started` line must show `Uid: 10001 10001 10001 10001`. If it shows 0, stop the app (section 6).

In the Modal dashboard, Apps, `pdfclasp-processor`: confirm **one** container at most, and read the logs for errors. Then convert a real Word file through the site (rest of M8C) and record: the first conversion after 15 quiet minutes, a 50-page and a 1,000-page file, the peak memory, and the credits used.

If the build fails on the `Dockerfile`, or LibreOffice does not start, stop and report the log. Nothing is lost: the fallbacks are in ADR-042.

## 6. Stopping spending quickly

- Stop the app: `modal app stop pdfclasp-processor`
- Or in the dashboard: Apps, the app, Stop.
- The spend limit of 0 USD already stops work that would be charged.

Word to PDF then shows "server unavailable"; the other eleven tools are unaffected. Redeploy with the command in section 4.

## 7. Settings reference

| Setting                       | Value                  | Notes                                                   |
| ----------------------------- | ---------------------- | ------------------------------------------------------- |
| `PROCESSOR_ENV`               | `production`           | Set in the wrapper. Uses LibreOffice.                   |
| `PROCESSOR_EDGE_SECRET`       | Modal Secret           | At least 32 characters. Never logged.                   |
| `PROCESSOR_MAX_INFLIGHT_JOBS` | `8`                    | Set in the wrapper (ADR-041 limit 6).                   |
| Containers                    | 1 at most, 0 when idle | `max_containers=1`; stays up 120 s after the last call. |
| Size                          | 1 vCPU, 2 GiB          | `cpu=0.5` (Modal counts physical cores), `memory=2048`. |
| everything else               | defaults               | As in ADR-021, ADR-024, ADR-033, ADR-032.               |
