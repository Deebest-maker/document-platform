// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COLD_START_WAIT_MS,
  MAX_SMALL_BODY_BYTES,
  MAX_UPLOAD_BYTES,
  handleProcessorRequest,
  upstreamOrigin,
  type ProcessorEnv,
} from "../edge/processor-proxy";

const SECRET = "s".repeat(40);
const ENV: ProcessorEnv = {
  PROCESSOR_ORIGIN: "https://processor.example.test",
  PROCESSOR_EDGE_SECRET: SECRET,
};
const JOB = "AbCdEfGhIjKlMnOpQrStUv";
const BASE = "https://pdfclasp.example/api/processor";

interface Call {
  url: URL;
  init: RequestInit & { duplex?: string };
}

/** A stand-in for fetch that records what the proxy sent. */
function upstream(
  answer: () => Response | Promise<Response> = () =>
    new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    }),
) {
  const calls: Call[] = [];
  const impl = (async (input: URL | string, init?: RequestInit) => {
    calls.push({ url: new URL(String(input)), init: init ?? {} });
    return answer();
  }) as unknown as typeof fetch;
  return { calls, impl };
}

function send(
  path: string,
  init: RequestInit = {},
  env: ProcessorEnv = ENV,
  impl: typeof fetch = upstream().impl,
) {
  return handleProcessorRequest(new Request(`${BASE}${path}`, init), env, impl);
}

function headersSent(call: Call): Headers {
  return new Headers(call.init.headers);
}

describe("routes", () => {
  const cases: Array<[string, string, string]> = [
    ["POST", "/jobs", "/v1/jobs"],
    ["PUT", `/jobs/${JOB}/input`, `/v1/jobs/${JOB}/input`],
    ["POST", `/jobs/${JOB}/convert`, `/v1/jobs/${JOB}/convert`],
    ["GET", `/jobs/${JOB}`, `/v1/jobs/${JOB}`],
    ["GET", `/jobs/${JOB}/output`, `/v1/jobs/${JOB}/output`],
    ["DELETE", `/jobs/${JOB}`, `/v1/jobs/${JOB}`],
  ];

  it.each(cases)("%s %s goes to %s", async (method, path, expected) => {
    const { calls, impl } = upstream();
    const body = method === "PUT" || method === "POST" ? "x" : undefined;
    const response = await send(path, { method, body }, ENV, impl);
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.href).toBe(`https://processor.example.test${expected}`);
    expect(calls[0].init.method).toBe(method);
  });

  it("drops the query string", async () => {
    const { calls, impl } = upstream();
    await send(`/jobs/${JOB}?debug=1&x=../..`, {}, ENV, impl);
    expect(calls[0].url.search).toBe("");
  });

  it.each([
    "/",
    "/jobs/",
    "/jobs//input",
    `/jobs/${JOB}/`,
    `/jobs/${JOB}/input/extra`,
    `/jobs/${JOB}/secrets`,
    "/jobs/a.b",
    "/jobs/a%2Fb",
    "/jobs/a%2e%2e/input",
    `/jobs/${"a".repeat(65)}`,
    "/health/live",
    "/v1/jobs",
    "/docs",
    "/openapi.json",
  ])("refuses %s without calling the processor", async (path) => {
    const { calls, impl } = upstream();
    const response = await send(path, {}, ENV, impl);
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("does not let dot segments leave the allowed routes", async () => {
    const { calls, impl } = upstream();
    const response = await send(
      `/jobs/${JOB}/../../health/live`,
      {},
      ENV,
      impl,
    );
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("answers a wrong method with 405 and the allowed ones", async () => {
    const { calls, impl } = upstream();
    const response = await send(
      `/jobs/${JOB}`,
      { method: "PUT", body: "x" },
      ENV,
      impl,
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, DELETE");
    expect(calls).toHaveLength(0);
    const other = await send("/jobs", { method: "GET" }, ENV, impl);
    expect(other.status).toBe(405);
    expect(other.headers.get("Allow")).toBe("POST");
  });

  it.each(["PATCH", "OPTIONS", "HEAD"])("refuses %s", async (method) => {
    const { calls, impl } = upstream();
    const response = await send(`/jobs/${JOB}`, { method }, ENV, impl);
    expect(response.status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("refuses the error shape in the processor's vocabulary", async () => {
    const response = await send("/nope");
    expect(await response.json()).toEqual({
      detail: {
        code: "invalid_job",
        message: "This job does not exist or has expired.",
      },
    });
  });
});

describe("what goes upstream", () => {
  it("forwards only the allowed headers and adds the secret and address", async () => {
    const { calls, impl } = upstream();
    await send(
      `/jobs/${JOB}`,
      {
        headers: {
          Authorization: "Bearer token-123",
          Accept: "application/json",
          Cookie: "session=1",
          Origin: "https://evil.example",
          Referer: "https://evil.example/page",
          "X-Forwarded-For": "6.6.6.6",
          "X-Real-IP": "6.6.6.6",
          Forwarded: "for=6.6.6.6",
          "User-Agent": "test",
          "Accept-Language": "ha",
          "CF-Connecting-IP": "203.0.113.9",
        },
      },
      ENV,
      impl,
    );
    const sent = headersSent(calls[0]);
    expect([...sent.keys()].sort()).toEqual([
      "accept",
      "authorization",
      "x-edge-client-address",
      "x-edge-secret",
    ]);
    expect(sent.get("authorization")).toBe("Bearer token-123");
    expect(sent.get("x-edge-secret")).toBe(SECRET);
    expect(sent.get("x-edge-client-address")).toBe("203.0.113.9");
  });

  it("never lets a visitor supply the secret or the address", async () => {
    const { calls, impl } = upstream();
    await send(
      `/jobs/${JOB}`,
      {
        headers: {
          "X-Edge-Secret": "forged",
          "X-Edge-Client-Address": "1.2.3.4",
          "CF-Connecting-IP": "203.0.113.9",
        },
      },
      ENV,
      impl,
    );
    const sent = headersSent(calls[0]);
    expect(sent.get("x-edge-secret")).toBe(SECRET);
    expect(sent.get("x-edge-client-address")).toBe("203.0.113.9");
  });

  it("sends no address header when Cloudflare gave none, not a visitor's", async () => {
    const { calls, impl } = upstream();
    await send(
      `/jobs/${JOB}`,
      { headers: { "X-Edge-Client-Address": "1.2.3.4" } },
      ENV,
      impl,
    );
    expect(headersSent(calls[0]).has("x-edge-client-address")).toBe(false);
  });

  it("streams a body through with a half-duplex stream", async () => {
    const { calls, impl } = upstream();
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    await send(
      `/jobs/${JOB}/input`,
      {
        method: "PUT",
        body: payload,
        headers: {
          "Content-Type": "application/octet-stream",
          Authorization: "Bearer t",
        },
      },
      ENV,
      impl,
    );
    const init = calls[0].init;
    expect(init.duplex).toBe("half");
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.body).toBeInstanceOf(ReadableStream);
    const bytes = new Uint8Array(
      await new Response(init.body as ReadableStream).arrayBuffer(),
    );
    expect([...bytes]).toEqual([1, 2, 3, 4, 5]);
    expect(headersSent(calls[0]).get("content-type")).toBe(
      "application/octet-stream",
    );
  });

  it("sends no body on a GET or DELETE even if the visitor attached one", async () => {
    const { calls, impl } = upstream();
    await send(
      `/jobs/${JOB}`,
      { method: "DELETE", body: "smuggled" },
      ENV,
      impl,
    );
    expect(calls[0].init.body).toBeUndefined();
    expect(headersSent(calls[0]).has("content-length")).toBe(false);
  });
});

describe("size limits", () => {
  function sized(length: number | string): Record<string, string> {
    return { "Content-Length": String(length) };
  }

  it("refuses an upload that declares more than the cap, before the processor", async () => {
    const { calls, impl } = upstream();
    const response = await send(
      `/jobs/${JOB}/input`,
      { method: "PUT", body: "x", headers: sized(MAX_UPLOAD_BYTES + 1) },
      ENV,
      impl,
    );
    expect(response.status).toBe(413);
    expect((await response.json()).detail.code).toBe("limit_exceeded");
    expect(calls).toHaveLength(0);
  });

  it("accepts an upload at exactly the cap", async () => {
    const { calls, impl } = upstream();
    const response = await send(
      `/jobs/${JOB}/input`,
      { method: "PUT", body: "x", headers: sized(MAX_UPLOAD_BYTES) },
      ENV,
      impl,
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("holds job creation and conversion to a tiny body", async () => {
    const { calls, impl } = upstream();
    for (const path of ["/jobs", `/jobs/${JOB}/convert`]) {
      const response = await send(
        path,
        { method: "POST", body: "x", headers: sized(MAX_SMALL_BODY_BYTES + 1) },
        ENV,
        impl,
      );
      expect(response.status).toBe(413);
    }
    expect(calls).toHaveLength(0);
  });

  it("refuses a malformed length instead of passing it on", async () => {
    const { calls, impl } = upstream();
    const response = await send(
      `/jobs/${JOB}/input`,
      { method: "PUT", body: "x", headers: sized("12abc") },
      ENV,
      impl,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("passes a body with no declared length to the processor, which counts it", async () => {
    const { calls, impl } = upstream();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    });
    const response = await handleProcessorRequest(
      new Request(`${BASE}/jobs/${JOB}/input`, {
        method: "PUT",
        body: stream,
        duplex: "half",
      } as RequestInit),
      ENV,
      impl,
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("fails closed", () => {
  const unusable: Array<[string, ProcessorEnv]> = [
    ["no origin", { PROCESSOR_EDGE_SECRET: SECRET }],
    ["no secret", { PROCESSOR_ORIGIN: ENV.PROCESSOR_ORIGIN }],
    [
      "a short secret",
      {
        PROCESSOR_ORIGIN: ENV.PROCESSOR_ORIGIN,
        PROCESSOR_EDGE_SECRET: "short",
      },
    ],
    [
      "a cleartext origin",
      {
        PROCESSOR_ORIGIN: "http://processor.example.test",
        PROCESSOR_EDGE_SECRET: SECRET,
      },
    ],
    [
      "an origin with a path",
      {
        PROCESSOR_ORIGIN: "https://processor.example.test/v1",
        PROCESSOR_EDGE_SECRET: SECRET,
      },
    ],
    [
      "an origin with credentials",
      {
        PROCESSOR_ORIGIN: "https://u:p@processor.example.test",
        PROCESSOR_EDGE_SECRET: SECRET,
      },
    ],
    [
      "a garbage origin",
      { PROCESSOR_ORIGIN: "not a url", PROCESSOR_EDGE_SECRET: SECRET },
    ],
  ];

  it.each(unusable)("%s: 503 not_ready and no call", async (_name, env) => {
    const { calls, impl } = upstream();
    const response = await send(
      "/jobs",
      { method: "POST", body: "{}" },
      env,
      impl,
    );
    expect(response.status).toBe(503);
    expect((await response.json()).detail.code).toBe("not_ready");
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(calls).toHaveLength(0);
  });

  it("allows cleartext only to this machine, for local development", () => {
    expect(upstreamOrigin("http://127.0.0.1:8000")?.href).toBe(
      "http://127.0.0.1:8000/",
    );
    expect(upstreamOrigin("http://localhost:8000")?.href).toBe(
      "http://localhost:8000/",
    );
    expect(upstreamOrigin("http://192.168.1.5:8000")).toBeNull();
    expect(upstreamOrigin("http://processor.example.test")).toBeNull();
  });

  it("answers 503 with a short retry hint when the processor cannot be reached", async () => {
    const response = await send(
      "/jobs",
      { method: "POST", body: "{}" },
      ENV,
      (() => {
        throw new TypeError("network down");
      }) as unknown as typeof fetch,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("5");
    expect(await response.text()).not.toContain("network down");
  });

  it("treats an upstream redirect as not being the processor", async () => {
    const { impl } = upstream(
      () =>
        new Response(null, {
          status: 302,
          headers: { Location: "https://elsewhere.example" },
        }),
    );
    const response = await send(
      "/jobs",
      { method: "POST", body: "{}" },
      ENV,
      impl,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Location")).toBeNull();
  });
});

describe("what comes back", () => {
  it("passes status, body and the download headers through", async () => {
    const pdf = new Uint8Array([37, 80, 68, 70]);
    const { impl } = upstream(
      () =>
        new Response(pdf, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="document.pdf"',
            "Cache-Control": "private, no-store",
          },
        }),
    );
    const response = await send(`/jobs/${JOB}/output`, {}, ENV, impl);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain(
      "document.pdf",
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      37, 80, 68, 70,
    ]);
  });

  it("passes processor errors and Retry-After through unchanged", async () => {
    const body = {
      detail: { code: "rate_limited", message: "Wait a moment." },
    };
    const { impl } = upstream(
      () =>
        new Response(JSON.stringify(body), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "7" },
        }),
    );
    const response = await send(
      "/jobs",
      { method: "POST", body: "{}" },
      ENV,
      impl,
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("7");
    expect(await response.json()).toEqual(body);
  });

  it("removes cookies and platform identification from the answer", async () => {
    const { impl } = upstream(
      () =>
        new Response("{}", {
          headers: {
            "Set-Cookie": "a=b",
            Server: "uvicorn",
            Via: "1.1 google",
            "X-Powered-By": "x",
            "Alt-Svc": 'h3=":443"',
          },
        }),
    );
    const response = await send(`/jobs/${JOB}`, {}, ENV, impl);
    for (const name of [
      "set-cookie",
      "server",
      "via",
      "x-powered-by",
      "alt-svc",
    ]) {
      expect(response.headers.has(name)).toBe(false);
    }
  });

  it("puts the API security headers on every answer, ours and theirs", async () => {
    const { impl } = upstream();
    const answers = [
      await send(`/jobs/${JOB}`, {}, ENV, impl),
      await send("/nope"),
      await send(`/jobs/${JOB}`, { method: "PUT", body: "x" }),
      await send("/jobs", { method: "POST", body: "{}" }, {}),
    ];
    for (const response of answers) {
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(response.headers.get("Content-Security-Policy")).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe(
        "same-site",
      );
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("never reveals the secret or the origin in any refusal", async () => {
    const refusals = [
      await send("/nope"),
      await send("/jobs", { method: "POST", body: "{}" }, {}),
      await send("/jobs", { method: "POST", body: "{}" }, ENV, (() => {
        throw new Error(`cannot reach ${ENV.PROCESSOR_ORIGIN} with ${SECRET}`);
      }) as unknown as typeof fetch),
    ];
    for (const response of refusals) {
      const text =
        JSON.stringify([...response.headers]) + (await response.text());
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain("processor.example.test");
    }
  });
});

describe("waiting for the host to start a container (ADR-042)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const hostDown = () => new Response("no container", { status: 503 });
  const create = { method: "POST", body: '{"tool":"word-to-pdf"}' };

  it("repeats job creation, with the same body and secret, until one is up", async () => {
    let n = 0;
    const { calls, impl } = upstream(() =>
      ++n < 4 ? hostDown() : new Response("{}", { status: 201 }),
    );
    const pending = send("/jobs", create, ENV, impl);
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await pending).status).toBe(201);
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(new TextDecoder().decode(call.init.body as Uint8Array)).toBe(
        create.body,
      );
      expect(headersSent(call).get("x-edge-secret")).toBe(SECRET);
    }
  });

  it("gives up with not_ready, and never shows the host's own page", async () => {
    const { calls, impl } = upstream(hostDown);
    const pending = send("/jobs", create, ENV, impl);
    await vi.advanceTimersByTimeAsync(COLD_START_WAIT_MS + 5_000);
    const response = await pending;
    expect(response.status).toBe(503);
    expect((await response.json()).detail.code).toBe("not_ready");
    // Within the free plan's 50 outgoing calls per request.
    expect(calls.length).toBeGreaterThan(10);
    expect(calls.length).toBeLessThan(45);
  });

  it("does not repeat the processor's own 503", async () => {
    const { calls, impl } = upstream(
      () =>
        new Response('{"detail":{"code":"not_ready","message":"busy"}}', {
          status: 503,
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; frame-ancestors 'none'",
          },
        }),
    );
    const response = await send("/jobs", create, ENV, impl);
    expect((await response.json()).detail.message).toBe("busy");
    expect(calls).toHaveLength(1);
  });

  it("does not repeat an upload or a conversion: that job is gone", async () => {
    for (const [method, path] of [
      ["PUT", `/jobs/${JOB}/input`],
      ["POST", `/jobs/${JOB}/convert`],
    ]) {
      const { calls, impl } = upstream(hostDown);
      const response = await send(path, { method, body: "x" }, ENV, impl);
      expect((await response.json()).detail.code).toBe("not_ready");
      expect(calls).toHaveLength(1);
    }
  });

  it("refuses an oversized creation body that declares no length", async () => {
    const { calls, impl } = upstream();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_SMALL_BODY_BYTES + 1));
        controller.close();
      },
    });
    const response = await send(
      "/jobs",
      { method: "POST", body, duplex: "half" } as RequestInit,
      ENV,
      impl,
    );
    expect(response.status).toBe(413);
    expect(calls).toHaveLength(0);
  });
});
