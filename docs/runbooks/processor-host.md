# Runbook: the Word to PDF processor on a container host

**Status:** written in M8B (ADR-041); first used at the first deployment, when each step is confirmed.
**Who does what:** The Product Owner opens the cloud account and enters payment details personally, and keeps the account password and two-step sign-in. Engineering never receives card details.

Google Cloud Run is the first choice. Any host that runs the image and sets the environment below works the same way (Azure Container Apps is the fallback).

## 1. Account (Product Owner)

1. Sign in to the Google account that should own the service, open the Cloud console, create a project named `pdfclasp`.
2. Billing: make sure the project is linked to a billing account. If the console asks for a prepayment, stop and read ADR-041 limit 3 and the Product Owner's note on cost before paying anything.
3. Set a budget alert at a small amount (for example 1 USD). It only emails; it does not stop spending.
4. Turn on two-step sign-in for the Google account.
5. Enable the Cloud Run, Cloud Build, Artifact Registry and Secret Manager services when the console asks.

## 2. Secret

The edge secret is one random value of at least 32 characters, shared by the processor and the Worker. Make it once, store it in the host's secret store and in the Worker's secret store, and never put it in the repository, an image, a build log or chat.

- Generate: `openssl rand -base64 48 | tr -d '\n'`
- Google: Secret Manager, create `processor-edge-secret`, paste the value.
- Cloudflare (M8C): `wrangler secret put PROCESSOR_EDGE_SECRET` in `apps/web`.

To rotate it: add a new version here, deploy the processor, set the new value in the Worker, in that order, and expect a few seconds of `503` while they differ.

## 3. Deploy

From a clone of the repository, signed in with `gcloud auth login`:

```
gcloud run deploy pdfclasp-processor \
  --source services/processor \
  --region REGION \
  --allow-unauthenticated \
  --port 8000 \
  --cpu 1 --memory 2Gi \
  --concurrency 20 --timeout 150 \
  --min-instances 0 --max-instances 1 \
  --set-env-vars PROCESSOR_ENV=production,PROCESSOR_MAX_INFLIGHT_JOBS=8 \
  --set-secrets PROCESSOR_EDGE_SECRET=processor-edge-secret:latest
```

- `REGION`: a Tier 1 region close to Nigeria on Google's Cloud Run pricing page (confirm the tier list there on the day; the free allowance is applied at Tier 1 prices).
- `--allow-unauthenticated` is intended: the edge secret is the gate (ADR-041 decision 6).
- The first build installs LibreOffice and takes several minutes.

The command prints the service address. That address, without a path, is the Worker's `PROCESSOR_ORIGIN`.

## 4. Check before connecting the site

Replace `ADDRESS`:

```
curl -s -o /dev/null -w "%{http_code}\n" ADDRESS/health/live          # 200
curl -s -o /dev/null -w "%{http_code}\n" ADDRESS/health/ready         # 200
curl -s -o /dev/null -w "%{http_code}\n" -X POST ADDRESS/v1/jobs      # 403: no secret
```

Then convert a real Word file through the site (M8C) and record: the time of the first conversion after at least 15 quiet minutes (cold start), a 50-page and a 1,000-page file, and the peak memory on the service's metrics page.

## 5. Stopping spending quickly

- Stop all traffic: `gcloud run services update pdfclasp-processor --region REGION --max-instances 0`
- Or remove public access: `gcloud run services remove-iam-policy-binding pdfclasp-processor --region REGION --member allUsers --role roles/run.invoker`

Word to PDF then shows "server unavailable"; the other eleven tools are unaffected.

## 6. Settings reference

| Variable                      | Value        | Notes                                                        |
| ----------------------------- | ------------ | ------------------------------------------------------------ |
| `PROCESSOR_ENV`               | `production` | Uses LibreOffice.                                            |
| `PROCESSOR_EDGE_SECRET`       | from secrets | At least 32 characters. Never logged.                        |
| `PROCESSOR_MAX_INFLIGHT_JOBS` | `8`          | Bounds the in-memory jobs folder (ADR-041 limit 6).          |
| everything else               | defaults     | Limits and timings as in ADR-021, ADR-024, ADR-033, ADR-032. |
