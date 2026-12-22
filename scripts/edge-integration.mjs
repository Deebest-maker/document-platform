#!/usr/bin/env node
/**
 * End-to-end check of the edge proxy (M8B, ADR-041): the site's Worker in
 * Cloudflare's own local runtime (wrangler dev, workerd) in front of the real
 * processor, started the way production starts it.
 *
 * It starts both, runs the checks below through the Worker's address, and
 * stops both. Nothing leaves this machine.
 *
 *   WRANGLER_BIN   wrangler executable (default: `wrangler` on PATH)
 *   UV_BIN         uv executable (default: `uv`)
 *   EDGE_ENGINE    `fake` (default: the processor's test engine, no LibreOffice)
 *                  or `real` (LibreOffice must be installed)
 *
 * Run: node scripts/edge-integration.mjs
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const WRANGLER = process.env.WRANGLER_BIN ?? "wrangler";
const UV = process.env.UV_BIN ?? "uv";
const REAL = process.env.EDGE_ENGINE === "real";
const SECRET = "edge-integration-secret-0123456789abcdef";
const MIB = 1024 * 1024;

const children = [];
let work;
let site; // the Worker's address
let processor; // the processor's own address
let docx;

/** Stop a started program and everything it started. */
function stop(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch {
    /* already gone */
  }
}

function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

function start(command, args, options) {
  const child = spawn(command, args, {
    ...options,
    detached: true, // its own process group, so the whole tree can be stopped
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  child.log = () => output;
  children.push(child);
  return child;
}

async function waitFor(url, child, label) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${label} exited early:\n${child.log()}`);
    }
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${label} did not start:\n${child.log()}`);
}

before(async () => {
  work = mkdtempSync(join(tmpdir(), "edge-integration-"));
  const jobs = join(work, "jobs");
  const assets = join(work, "assets");
  mkdirSync(jobs);
  mkdirSync(assets);
  writeFileSync(join(jobs, ".document-platform-jobs-root"), "");
  writeFileSync(
    join(assets, "index.html"),
    "<!doctype html><title>home</title>",
  );
  writeFileSync(
    join(assets, "404.html"),
    "<!doctype html><title>missing</title>",
  );

  // The processor's own environment, so what runs is what the lock file says
  // and the program can be stopped directly (uv would be a middleman).
  const processorDir = join(ROOT, "services/processor");
  const synced = spawnSync(UV, ["sync", "--frozen", "--quiet"], {
    cwd: processorDir,
    encoding: "utf8",
  });
  assert.equal(synced.status, 0, synced.stderr);
  const venvBin = join(processorDir, ".venv/bin");

  // A Word file the processor will accept (the one its own tests use).
  docx = join(work, "sample.docx");
  const made = spawnSync(
    join(venvBin, "python"),
    [
      "-c",
      "import sys; sys.path.insert(0, '.'); " +
        "from tests.jobs.helpers import _loadable_docx; " +
        "open(sys.argv[1], 'wb').write(_loadable_docx())",
      docx,
    ],
    { cwd: processorDir, encoding: "utf8" },
  );
  assert.equal(made.status, 0, made.stderr);

  const processorPort = await freePort();
  processor = `http://127.0.0.1:${processorPort}`;
  const proc = start(
    join(venvBin, "uvicorn"),
    [
      "app.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      String(processorPort),
      "--no-access-log",
    ],
    {
      cwd: processorDir,
      env: {
        ...process.env,
        PROCESSOR_ENV: REAL ? "production" : "test",
        PROCESSOR_JOBS_ROOT: jobs,
        PROCESSOR_EDGE_SECRET: SECRET,
        PROCESSOR_JOB_CREATE_BURST: "3",
        PROCESSOR_JOB_CREATE_REFILL_SECONDS: "3600",
        PROCESSOR_MAX_ACTIVE_JOBS_PER_CLIENT: "20",
      },
    },
  );
  await waitFor(`${processor}/health/live`, proc, "processor");

  const sitePort = await freePort();
  site = `http://127.0.0.1:${sitePort}`;
  const worker = start(
    WRANGLER,
    [
      "dev",
      "--config",
      join(ROOT, "apps/web/wrangler.jsonc"),
      "--assets",
      assets,
      "--ip",
      "127.0.0.1",
      "--port",
      String(sitePort),
      "--var",
      `PROCESSOR_ORIGIN:${processor}`,
      "--var",
      `PROCESSOR_EDGE_SECRET:${SECRET}`,
    ],
    {
      cwd: join(ROOT, "apps/web"),
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        NO_UPDATE_NOTIFIER: "1",
        CI: "1",
        HOME: work,
      },
    },
  );
  await waitFor(`${site}/`, worker, "wrangler dev");
});

after(() => {
  for (const child of children) stop(child, "SIGTERM");
  if (work) rmSync(work, { recursive: true, force: true });
});

const api = (path) => `${site}/api/processor${path}`;
const json = { "Content-Type": "application/json" };

async function createJob(visitor) {
  const response = await fetch(api("/jobs"), {
    method: "POST",
    headers: { ...json, ...(visitor ? { "CF-Connecting-IP": visitor } : {}) },
    body: JSON.stringify({ tool: "word-to-pdf" }),
  });
  return response;
}

describe("the site still serves files", () => {
  it("answers a page from the static files", async () => {
    const response = await fetch(`${site}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>home<\/title>/);
  });

  it("answers an unknown path with the 404 page and a 404 status", async () => {
    const response = await fetch(`${site}/no-such-page`);
    assert.equal(response.status, 404);
    assert.match(await response.text(), /<title>missing<\/title>/);
  });
});

describe("a conversion through the Worker", () => {
  it("creates, uploads, converts, downloads and deletes", async () => {
    const created = await createJob("198.51.100.10");
    assert.equal(created.status, 201);
    const { id, token } = await created.json();
    const auth = { Authorization: `Bearer ${token}` };

    const { readFileSync } = await import("node:fs");
    const file = readFileSync(docx);
    const upload = await fetch(api(`/jobs/${id}/input`), {
      method: "PUT",
      headers: { ...auth, "Content-Type": "application/octet-stream" },
      body: file,
    });
    assert.ok(
      upload.status === 200 || upload.status === 204,
      `upload ${upload.status}`,
    );

    const converted = await fetch(api(`/jobs/${id}/convert`), {
      method: "POST",
      headers: auth,
    });
    assert.equal(converted.status, 200, await converted.clone().text());

    const state = await fetch(api(`/jobs/${id}`), { headers: auth });
    assert.equal(state.status, 200);
    assert.equal((await state.json()).state, "succeeded");

    const output = await fetch(api(`/jobs/${id}/output`), { headers: auth });
    assert.equal(output.status, 200);
    assert.equal(output.headers.get("content-type"), "application/pdf");
    const bytes = new Uint8Array(await output.arrayBuffer());
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");

    const removed = await fetch(api(`/jobs/${id}`), {
      method: "DELETE",
      headers: auth,
    });
    assert.equal(removed.status, 204);
    const gone = await fetch(api(`/jobs/${id}`), { headers: auth });
    assert.equal(gone.status, 404);
  });

  it("puts the API security headers on what comes back", async () => {
    const response = await createJob("198.51.100.11");
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(response.headers.get("set-cookie"), null);
  });
});

describe("the processor cannot be used around the Worker", () => {
  it("refuses a direct call with no secret", async () => {
    const response = await fetch(`${processor}/v1/jobs`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ tool: "word-to-pdf" }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).detail.code, "forbidden");
  });

  it("refuses a direct call that forges the address header", async () => {
    const response = await fetch(`${processor}/v1/jobs`, {
      method: "POST",
      headers: { ...json, "X-Edge-Client-Address": "203.0.113.77" },
      body: JSON.stringify({ tool: "word-to-pdf" }),
    });
    assert.equal(response.status, 403);
  });

  it("refuses a direct call with a wrong secret", async () => {
    const response = await fetch(`${processor}/v1/jobs`, {
      method: "POST",
      headers: { ...json, "X-Edge-Secret": "x".repeat(40) },
      body: JSON.stringify({ tool: "word-to-pdf" }),
    });
    assert.equal(response.status, 403);
  });

  it("still answers health checks, which carry no secret", async () => {
    assert.equal((await fetch(`${processor}/health/live`)).status, 200);
    assert.equal((await fetch(`${processor}/health/ready`)).status, 200);
  });
});

describe("limits follow the visitor, not the proxy", () => {
  it("gives each visitor address its own budget", async () => {
    const a = [];
    for (let i = 0; i < 4; i += 1)
      a.push((await createJob("203.0.113.1")).status);
    assert.deepEqual(a, [201, 201, 201, 429]);
    assert.equal((await createJob("203.0.113.2")).status, 201);
  });

  it("ignores a visitor's own forwarding headers", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await fetch(api("/jobs"), {
        method: "POST",
        headers: {
          ...json,
          "CF-Connecting-IP": "203.0.113.50",
          "X-Forwarded-For": `198.51.100.${i + 1}`,
          "X-Edge-Client-Address": `198.51.100.${i + 100}`,
          "X-Edge-Secret": "forged",
        },
        body: JSON.stringify({ tool: "word-to-pdf" }),
      });
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [201, 201, 201, 429]);
  });
});

describe("what the Worker refuses itself", () => {
  it("refuses a path that is not one of the six routes", async () => {
    for (const path of ["/health/live", "/jobs/", "/jobs/a.b", "/docs"]) {
      const response = await fetch(api(path));
      assert.equal(response.status, 404, path);
    }
  });

  it("refuses the wrong method", async () => {
    const response = await fetch(api("/jobs"));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
  });

  it("refuses an upload over the cap before it reaches the processor", async () => {
    const created = await createJob("198.51.100.20");
    assert.equal(created.status, 201);
    const { id, token } = await created.json();
    const response = await fetch(api(`/jobs/${id}/input`), {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: Buffer.alloc(21 * MIB + 1),
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).detail.code, "limit_exceeded");
  });

  it("lets the processor give the exact answer for a file just over its limit", async () => {
    const created = await createJob("198.51.100.21");
    const { id, token } = await created.json();
    const response = await fetch(api(`/jobs/${id}/input`), {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: Buffer.alloc(20 * MIB + 1),
    });
    assert.equal(response.status, 413);
  });
});

describe("when the processor is gone", () => {
  it("answers 503 not_ready, with a retry hint and no internals", async () => {
    stop(children[0], "SIGKILL");
    await new Promise((r) => setTimeout(r, 500));
    const response = await createJob("198.51.100.30");
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "5");
    const text = await response.text();
    assert.equal(JSON.parse(text).detail.code, "not_ready");
    assert.ok(!text.includes("127.0.0.1"));
    assert.ok(!text.includes(SECRET));
  });
});
