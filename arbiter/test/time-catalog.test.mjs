// P1.4q: timing public GETs of /v1/catalog from a GitHub Actions runner (scripts/time-catalog.mjs and
// .github/workflows/catalog-timing.yml). Public reads only: no credential, no cookie, no upload.
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { timeGets, parseArgs, summarize } from "../../scripts/time-catalog.mjs";
import { workflowProblems } from "../../scripts/ci-guards.mjs";

const REPO = new URL("../../", import.meta.url).pathname;
const WORKFLOW = `${REPO}.github/workflows/catalog-timing.yml`;

async function withServer(handler, fn) {
  const seen = [];
  const server = createServer((req, res) => { seen.push({ method: req.method, url: req.url, headers: req.headers }); handler(req, res); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`, seen); } finally { server.close(); }
}

test("timeGets makes n plain GETs of /v1/catalog and records status, times, size and item count", async () => {
  const body = JSON.stringify({ items: [{ sku: "a" }, { sku: "b" }], next: null });
  await withServer((req, res) => { res.writeHead(200, { "content-type": "application/json", "cf-ray": "abc-AMS" }); res.end(body); }, async (base, seen) => {
    const runs = await timeGets(base, 5);
    assert.equal(runs.length, 5);
    assert.equal(seen.length, 5);
    for (const s of seen) {
      assert.equal(s.method, "GET");
      assert.equal(s.url, "/v1/catalog");
      assert.equal(s.headers.authorization, undefined);
      assert.equal(s.headers.cookie, undefined);
    }
    for (const r of runs) {
      assert.equal(r.status, 200);
      assert.equal(r.items, 2);
      assert.equal(r.bytes, Buffer.byteLength(body));
      assert.equal(r.colo, "AMS");
      assert.ok(r.headersMs >= 0 && r.totalMs >= r.headersMs);
    }
  });
});

test("timeGets records a non-200 or a network error per request and keeps going", async () => {
  let i = 0;
  await withServer((req, res) => { i++; if (i === 2) { res.writeHead(429); res.end("{}"); } else { res.writeHead(200); res.end('{"items":[]}'); } }, async (base) => {
    const runs = await timeGets(base, 3);
    assert.deepEqual(runs.map((r) => r.status), [200, 429, 200]);
  });
  const runs = await timeGets("http://127.0.0.1:1", 2);
  assert.equal(runs.length, 2);
  for (const r of runs) { assert.equal(r.status, null); assert.match(r.error, /\S/); }
});

test("summarize gives min, median and max over the successful requests only", () => {
  const s = summarize([{ status: 200, totalMs: 30 }, { status: 200, totalMs: 10 }, { status: 500, totalMs: 1 }, { status: 200, totalMs: 20 }]);
  assert.deepEqual(s, { ok: 3, of: 4, minMs: 10, medianMs: 20, maxMs: 30 });
  assert.deepEqual(summarize([{ status: null, error: "x" }]), { ok: 0, of: 1, minMs: null, medianMs: null, maxMs: null });
});

test("parseArgs takes an environment from environments.json and a count of 1 to 10, nothing else", () => {
  const envs = JSON.parse(readFileSync(`${REPO}sites/oja/environments.json`, "utf8"));
  assert.deepEqual(parseArgs(["production", "5"]), { base: envs.production.arbiter_url, n: 5 });
  assert.deepEqual(parseArgs(["staging"]), { base: envs.staging.arbiter_url, n: 5 });
  for (const bad of [[], ["local"], ["production", "0"], ["production", "11"], ["production", "2.5"], ["https://example.com"], ["production", "5", "x"]]) {
    assert.throws(() => parseArgs(bad), /usage/, JSON.stringify(bad));
  }
});

test("the CLI exits 1 unless every GET returned 200, and says how many did", async () => {
  await withServer((req, res) => { res.writeHead(503); res.end("{}"); }, async (base) => {
    // Async spawn: spawnSync would block this process's server and the GETs would time out instead.
    const child = spawn(process.execPath, [`${REPO}scripts/time-catalog.mjs`, "--base", base, "2"]);
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const status = await new Promise((r) => child.on("close", r));
    assert.equal(status, 1, stderr);
    assert.match(stdout, /^#1 503 /m);
    assert.match(stdout, /^#2 503 /m);
    assert.match(stdout, /0 of 2 returned 200/);
  });
});

test("the workflow is manual or runs only on a PR that changes it, holds no credential and passes the guards", () => {
  const text = readFileSync(WORKFLOW, "utf8");
  assert.deepEqual(workflowProblems(text), []);
  assert.match(text, /^on:\s*\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(text, /^\s+push:/m, "never on push");
  const paths = text.match(/pull_request:\s*\n\s+paths:\s*\n((?:\s+- .*\n)+)/)?.[1].trim().split(/\n\s*/);
  assert.deepEqual(paths, ['- ".github/workflows/catalog-timing.yml"', '- "scripts/time-catalog.mjs"']);
  assert.match(text, /run: node scripts\/time-catalog\.mjs production 5\s*$/m);
  assert.doesNotMatch(text, /npm (ci|install)|secrets|token|https?:\/\//i, "no install, no credential, no URL in the workflow");
});
