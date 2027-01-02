// CPU time of the arbiter's own code for one deal and for the nightly check, in a fresh Worker instance each time: the
// bundle a deploy would make, in workerd, with a throwaway key and a seeded throwaway database. Nothing is sent anywhere.
//   node arbiter/scripts/cpu-profile.mjs [--trials 12] [--json out.json] [--top 0] [--src <another arbiter/src>]
// "first" is a call's first run in an instance, after the browser's preflight, which is what a quiet arbiter mostly serves;
// "warm" is the same call after 12 deals. V8's sampling profiler watches the arbiter's isolate only, so the database that runs
// in the same process is not counted. The numbers compare two versions on one computer; they are not Cloudflare's.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { generateSigningKey, keyId, publicFromPrivate } from "../src/crypto.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const TRIALS = Number(opt("trials", 12)), TOP = Number(opt("top", 0)), LANES = 3, WARM = 12, INTERVAL_US = 50;
const arbiterDir = fileURLToPath(new URL("..", import.meta.url));
const src = resolve(opt("src", join(arbiterDir, "src")));
const root = mkdtempSync(join(tmpdir(), "open-arbiter-cpu-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

const bundle = (await build({ entryPoints: [join(src, "index.js")], bundle: true, format: "esm", target: "es2024", write: false, external: ["cloudflare:*"],
  // Locally, console.log formats an object for a terminal, several ms the first time. Cloudflare stores it as JSON, so this does too.
  banner: { js: "{ let last; console.log = (...a) => { last = a.map((x) => JSON.stringify(x)); }; }" } })).outputFiles[0].text;
const seedState = join(root, "seed");
const migrated = spawnSync(join(arbiterDir, "../node_modules/.bin/wrangler"), ["d1", "migrations", "apply", "open-arbiter", "--local", "--persist-to", seedState], { cwd: arbiterDir, encoding: "utf8", env: { ...process.env, CI: "1" } });
if (migrated.status !== 0) { console.error(migrated.stdout, migrated.stderr); process.exit(2); }

const { privateJwk } = await generateSigningKey();
const { kty, crv, x, y } = publicFromPrivate(privateJwk);
const pinned = { kid: await keyId({ kty, crv, x, y }), kty, crv, x, y };
const ADMIN = "cpu-admin-token";
const start = async (state) => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    name: "arbiter", modules: true, script: bundle, compatibilityDate: "2026-11-01", host: "127.0.0.1", port: 0, inspectorPort: 0, cf: false, handleStructuredLogs: () => {}, // the request log is not wanted here
    resourcePersistencePath: join(state, "v3"), d1Databases: { DB: "00000000-0000-0000-0000-000000000000" }, kvNamespaces: ["AUDIT_ANCHOR"],
    bindings: { ENVIRONMENT: "local", ADMIN_TOKEN: ADMIN, BUYER_SALT: "cpu", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk), ARBITER_VERIFY_KEYS: JSON.stringify([pinned]), MANDATES_PER_ITEM_PER_DAY: "1000", IP_LIMIT_PER_60S: "100000" },
  }));
  return { mf, base: String(await mf.ready).replace(/\/$/, "") };
};

/** Chrome's debugging protocol on the arbiter's isolate. */
async function inspector(mf) {
  const http = await mf.getInspectorURL();
  const list = await (await fetch(new URL("/json", String(http).replace(/^ws/, "http")))).json();
  const ws = new WebSocket(list[0].webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("inspector: no connection")); });
  let id = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { waiting.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  await send("Profiler.enable"); await send("Profiler.setSamplingInterval", { interval: INTERVAL_US });
  return { close: () => ws.close(), async measure(fn) { await send("Profiler.start"); const out = await fn(); const { profile } = await send("Profiler.stop"); return { out, profile }; } };
}

/** Samples in the isolate that are not idle, in ms, and the self time of each function with its file and line. */
function cost(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n])); const self = new Map(), where = { "the arbiter's code": 0, "the D1 client": 0, "the runtime (crypto, streams, collector)": 0 }; let busy = 0;
  profile.samples.forEach((s) => {
    const { functionName, url, lineNumber } = byId.get(s).callFrame; if (functionName === "(idle)" || functionName === "(root)") return;
    busy++; where[url.includes("d1-api") ? "the D1 client" : url ? "the arbiter's code" : "the runtime (crypto, streams, collector)"]++; const f = `${functionName || "(anonymous)"}${url ? `  ${url.split("/").at(-1)}:${lineNumber + 1}` : ""}`; self.set(f, (self.get(f) || 0) + 1);
  });
  return { ms: busy * INTERVAL_US / 1000, self, where };
}

const api = (base, origin = "https://oja-demo.example") => async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { origin, ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};

const secrets = { open: `open-${Math.random()}`, resolved: `resolved-${Math.random()}` };
const bid = (call, i, secret) => call("POST", "/v1/mandates", { sku: "rice-50kg", quantity: 1 + (i % 9), max_total_cents: 9_000_000 * (1 + (i % 9)), deliver_within_hours: 100 + i, buyer_token_hash: createHash("sha256").update(secret).digest("hex") });
const settle = (call, m, secret) => call("POST", `/v1/mandates/${m.mandate_id}/resolve`, undefined, secret);
const accept = (call, o, secret) => call("POST", `/v1/offers/${o.offers[0].offer_id}/accept`, undefined, secret);
async function deal(call, i, measure = async (_, f) => f()) {
  const secret = `s${i}-${Math.random()}`;
  const m = await measure("bid", () => bid(call, i, secret)), o = await measure("resolve", () => settle(call, m, secret));
  return measure("accept", () => accept(call, o, secret));
}

// The demo's market: three sellers, ten listings, and a log of about 70 events with one checkpoint, as production has,
// with one bid left open and one answered for the calls that are measured first in their instance.
const waiting = {};
{
  const { mf, base } = await start(seedState);
  const seeded = spawnSync(process.execPath, [join(arbiterDir, "scripts/seed.mjs"), base, ADMIN, "http://127.0.0.1:8080"], { encoding: "utf8", env: { ...process.env, SEED_KEYS_OUT: join(root, "keys.json") } });
  if (seeded.status !== 0) { console.error(seeded.stdout, seeded.stderr); process.exit(2); }
  const call = api(base);
  for (let i = 0; i < 12; i++) await deal(call, i);
  const w = await mf.getWorker(); await w.scheduled({ cron: "0 2 * * *", scheduledTime: new Date() });
  await deal(call, 12); // the night's check finds something new
  waiting.open = await bid(call, 13, secrets.open); waiting.resolved = await settle(call, await bid(call, 14, secrets.resolved), secrets.resolved);
  await mf.dispose();
}

const results = {}; const selfs = {}, places = {};
const note = (k, c) => { (results[k] ??= []).push(c.ms); const s = (selfs[k] ??= new Map()); for (const [f, n] of c.self) s.set(f, (s.get(f) || 0) + n); const p = (places[k] ??= {}); for (const [w, n] of Object.entries(c.where)) p[w] = (p[w] || 0) + n; };
const first = {
  nightly: async (mf) => { const w = await mf.getWorker(); return async () => { const r = await w.scheduled({ cron: "0 2 * * *", scheduledTime: new Date() }); if (r.outcome !== "ok") throw new Error(`cron: ${r.outcome}`); }; },
  bid: async (_, call) => () => bid(call, 50, `b-${Math.random()}`),
  resolve: async (_, call) => () => settle(call, waiting.open, secrets.open),
  accept: async (_, call) => () => accept(call, waiting.resolved, secrets.resolved),
  negotiate: async (_, call) => async () => { const r = await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "negotiate", arguments: { sku: "rice-50kg", quantity: 3, max_total: 270_000, deliver_within_hours: 90 } } }); if (!r.result?.structuredContent?.agreement) throw new Error(JSON.stringify(r)); }, // a bid and its answer in one call
};
const queue = Array.from({ length: TRIALS }, (_, i) => Object.keys(first).map((kind) => [i, kind])).flat();
await Promise.all(Array.from({ length: LANES }, async () => {
  for (let job; (job = queue.shift());) {
    const [n, kind] = job, state = join(root, `t${n}-${kind}`); cpSync(seedState, state, { recursive: true });
    const { mf, base } = await start(state), insp = await inspector(mf), call = api(base);
    try {
      const run = await first[kind](mf, call);
      if (kind !== "nightly") await fetch(base + "/v1/mandates", { method: "OPTIONS", headers: { origin: "https://oja-demo.example" } }); // the instance starts here
      note(`first ${kind}`, cost((await insp.measure(run)).profile));
      if (kind === "accept") {
        for (let i = 1; i <= WARM; i++) await deal(call, 100 + i);
        await deal(call, 150, async (k, f) => { const { out, profile } = await insp.measure(f); note(`warm ${k}`, cost(profile)); return out; });
      }
    } finally { insp.close(); await mf.dispose(); }
    rmSync(state, { recursive: true, force: true });
  }
}));
const median = (v) => { const s = [...v].sort((a, b) => a - b); return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2; };
const summary = {};
for (const k of ["first bid", "first resolve", "first accept", "first negotiate", "first nightly", "warm bid", "warm resolve", "warm accept"]) { const v = results[k]; summary[k] = { trials: v.length, median_ms: +median(v).toFixed(2), min_ms: +Math.min(...v).toFixed(2), max_ms: +Math.max(...v).toFixed(2) };
  console.log(`${k.padEnd(14)} median ${summary[k].median_ms.toFixed(2).padStart(6)} ms   (${summary[k].min_ms.toFixed(2)} to ${summary[k].max_ms.toFixed(2)}, ${v.length} trials)`);
  console.log("      on average: " + Object.entries(places[k]).map(([w, n]) => `${w} ${(n * INTERVAL_US / 1000 / v.length).toFixed(2)}`).join(", "));
  if (TOP) console.log([...selfs[k]].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([f, n]) => `    ${(n * INTERVAL_US / 1000 / v.length).toFixed(2).padStart(6)}  ${f}`).join("\n")); }
if (opt("json")) writeFileSync(opt("json"), JSON.stringify(summary, null, 1) + "\n");
