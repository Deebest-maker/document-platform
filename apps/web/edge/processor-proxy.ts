/**
 * The website's edge proxy for the Word to PDF processor (M8B, ADR-041).
 *
 * The site is static files on a CDN, which cannot reverse-proxy. This handler
 * runs in a Cloudflare Worker for `/api/processor/*` only and forwards to the
 * processor, so the browser still calls its own origin (the page security
 * policy keeps `connect-src 'self'`, and there is no cross-site setup).
 *
 * It is deliberately narrow:
 *   - six routes, each with one method and a strict job-id shape; anything else
 *     is refused here and never reaches the processor;
 *   - a small header allowlist in each direction (no cookies, no forwarding
 *     headers a visitor could forge, no upstream `Set-Cookie` or `Server`);
 *   - a declared body-size cap, so an oversized upload is refused at the edge;
 *   - the shared secret and the visitor's address (from `CF-Connecting-IP`,
 *     which Cloudflare sets and a visitor cannot) are added on the way out, and
 *     the processor refuses anything without the secret (`app/edge.py`);
 *   - it fails closed: a missing or malformed origin or secret is "service
 *     unavailable", never an unauthenticated call.
 *
 * Documents stream through; nothing is logged or stored here. Only the tiny body
 * of the job-creation call is held, so that call can be repeated while the
 * processor's host starts a container (ADR-042).
 */

/** Settings and bindings of the Worker (see wrangler.jsonc). */
export interface ProcessorEnv {
  /** Where the processor listens, e.g. `https://processor-xyz.a.run.app`. */
  PROCESSOR_ORIGIN?: string;
  /** Shared secret; the same value as the processor's `PROCESSOR_EDGE_SECRET`. */
  PROCESSOR_EDGE_SECRET?: string;
}

export const API_PREFIX = "/api/processor/";

/** The processor accepts 20 MiB; one more MiB of slack lets it give the exact answer. */
export const MAX_UPLOAD_BYTES = 21 * 1024 * 1024;
/** Job creation and conversion carry at most a tiny JSON body. */
export const MAX_SMALL_BODY_BYTES = 8 * 1024;
/** Longer than the processor's conversion timeout plus its queue wait (140 s). */
export const UPSTREAM_TIMEOUT_MS = 170_000;
export const MIN_SECRET_LENGTH = 32;
/** How long the first call waits for the host to start a container (about 7 s measured). */
export const COLD_START_WAIT_MS = 45_000;
export const COLD_START_RETRY_MS = 1_500;

const ID = "[A-Za-z0-9_-]{1,64}";

interface Route {
  method: "GET" | "POST" | "PUT" | "DELETE";
  pattern: RegExp;
  maxBodyBytes: number;
  /** The first call of a conversion: it may find no container running. */
  startsJob?: true;
}

const ROUTES: readonly Route[] = [
  {
    method: "POST",
    pattern: /^jobs$/,
    maxBodyBytes: MAX_SMALL_BODY_BYTES,
    startsJob: true,
  },
  {
    method: "PUT",
    pattern: new RegExp(`^jobs/${ID}/input$`),
    maxBodyBytes: MAX_UPLOAD_BYTES,
  },
  {
    method: "POST",
    pattern: new RegExp(`^jobs/${ID}/convert$`),
    maxBodyBytes: MAX_SMALL_BODY_BYTES,
  },
  { method: "GET", pattern: new RegExp(`^jobs/${ID}$`), maxBodyBytes: 0 },
  {
    method: "GET",
    pattern: new RegExp(`^jobs/${ID}/output$`),
    maxBodyBytes: 0,
  },
  { method: "DELETE", pattern: new RegExp(`^jobs/${ID}$`), maxBodyBytes: 0 },
];

/** Request headers that go upstream. Everything else is dropped. */
const FORWARDED_REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "content-length",
  "accept",
] as const;

/** Response headers that never go back to the visitor. */
const DROPPED_RESPONSE_HEADERS = [
  "set-cookie",
  "set-cookie2",
  "server",
  "via",
  "x-powered-by",
  "location",
  "alt-svc",
] as const;

/** Same set as the processor's own middleware (ADR-033), so every answer matches. */
const API_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "no-referrer"],
  ["Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"],
  ["Cross-Origin-Resource-Policy", "same-site"],
  ["X-Robots-Tag", "noindex, nofollow"],
];

// The processor's fixed error vocabulary (services/processor/app/errors.py).
// Only the codes this file can produce.
const ERRORS = {
  invalid_job: {
    status: 404,
    message: "This job does not exist or has expired.",
  },
  invalid_input: {
    status: 400,
    message: "The uploaded file could not be accepted.",
  },
  limit_exceeded: {
    status: 413,
    message: "The request exceeds a configured processing limit.",
  },
  not_ready: {
    status: 503,
    message: "The service is not ready to accept new jobs.",
  },
} as const;

type ErrorCode = keyof typeof ERRORS;

function finish(response: Response): Response {
  for (const [name, value] of API_HEADERS) response.headers.set(name, value);
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

function refuse(
  code: ErrorCode,
  extra: Record<string, string> = {},
  status: number = ERRORS[code].status,
): Response {
  const body = { detail: { code, message: ERRORS[code].message } };
  return finish(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...extra },
    }),
  );
}

/** The configured origin, or null when it is missing or unsafe to send a secret to. */
export function upstreamOrigin(raw: string | undefined): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/") return null;
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && local) return url;
  return null;
}

/** Which route a request is for. `null` means no such route on any method. */
function findRoute(
  path: string,
  method: string,
): { route: Route } | { allow: string[] } | null {
  const rest = path.slice(API_PREFIX.length);
  const matching = ROUTES.filter((route) => route.pattern.test(rest));
  if (matching.length === 0) return null;
  const route = matching.find((candidate) => candidate.method === method);
  return route ? { route } : { allow: matching.map((r) => r.method) };
}

function declaredLength(request: Request): number | null {
  const raw = request.headers.get("content-length");
  if (raw === null) return null;
  if (!/^\d+$/.test(raw)) return Number.NaN;
  return Number(raw);
}

/**
 * A 503 from the host's own proxy (no container is up), not from the processor.
 * Every answer of the processor carries its security headers (ADR-033); the
 * host's do not. The host never passed such a request on, so repeating it is safe.
 */
function isHostStarting(response: Response): boolean {
  return (
    response.status === 503 &&
    response.headers.get("content-security-policy") !==
      "default-src 'none'; frame-ancestors 'none'"
  );
}

/** The whole body, or null when it is larger than `limit`. */
async function readSmallBody(
  body: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return whole;
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function handleProcessorRequest(
  request: Request,
  env: ProcessorEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const found = url.pathname.startsWith(API_PREFIX)
    ? findRoute(url.pathname, request.method)
    : null;
  if (found === null) return refuse("invalid_job");
  if ("allow" in found) {
    return refuse("invalid_input", { Allow: found.allow.join(", ") }, 405);
  }
  const { route } = found;

  const length = declaredLength(request);
  if (length !== null && Number.isNaN(length)) return refuse("invalid_input");
  if (length !== null && length > route.maxBodyBytes) {
    return refuse("limit_exceeded");
  }

  const origin = upstreamOrigin(env.PROCESSOR_ORIGIN);
  const secret = env.PROCESSOR_EDGE_SECRET;
  if (origin === null || !secret || secret.length < MIN_SECRET_LENGTH) {
    return refuse("not_ready", { "Retry-After": "30" });
  }

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set("X-Edge-Secret", secret);
  const visitor = request.headers.get("cf-connecting-ip");
  if (visitor) headers.set("X-Edge-Client-Address", visitor);

  const hasBody = route.maxBodyBytes > 0 && request.body !== null;
  if (!hasBody) headers.delete("content-length");

  const target = new URL(
    `/v1/${url.pathname.slice(API_PREFIX.length)}`,
    origin,
  );
  const init: RequestInit & { duplex?: "half" } = {
    method: route.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  };
  if (hasBody && route.startsJob) {
    let body: Uint8Array<ArrayBuffer> | null;
    try {
      body = await readSmallBody(request.body!, route.maxBodyBytes);
    } catch {
      return refuse("invalid_input");
    }
    if (body === null) return refuse("limit_exceeded");
    headers.delete("content-length"); // set again from the bytes themselves
    init.body = body;
  } else if (hasBody) {
    init.body = request.body;
    init.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(target, init);
    const giveUpAt = Date.now() + COLD_START_WAIT_MS;
    while (
      route.startsJob &&
      isHostStarting(upstream) &&
      Date.now() + COLD_START_RETRY_MS <= giveUpAt
    ) {
      await upstream.body?.cancel();
      await pause(COLD_START_RETRY_MS);
      upstream = await fetchImpl(target, init);
    }
  } catch {
    return refuse("not_ready", { "Retry-After": "5" });
  }
  // Still starting, or the container is gone: our own answer, not the host's page.
  if (isHostStarting(upstream)) {
    await upstream.body?.cancel();
    return refuse("not_ready", { "Retry-After": "5" });
  }
  // The processor never redirects. One that does is not the processor.
  if (upstream.status >= 300 && upstream.status < 400) {
    return refuse("not_ready", { "Retry-After": "30" });
  }

  const outgoing = new Headers(upstream.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) outgoing.delete(name);
  return finish(
    new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outgoing,
    }),
  );
}
