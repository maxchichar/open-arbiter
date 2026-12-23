// P1.4q: time n public GETs of <arbiter>/v1/catalog, one after another, and print one line each and a summary.
//   node scripts/time-catalog.mjs <staging|production> [n]    the arbiter URL comes from sites/oja/environments.json
//   node scripts/time-catalog.mjs --base http://127.0.0.1:<port> [n]    loopback only (tests)
// n is 1 to 10 (default 5). Sends no credential, cookie or extra header and follows no redirect. Prints no
// response body or header except the item count, the cf-ray colo and cf-cache-status. Exits 0 only if every
// GET returned 200. Used by .github/workflows/catalog-timing.yml; tests: arbiter/test/time-catalog.test.mjs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ENVIRONMENTS = fileURLToPath(new URL("../sites/oja/environments.json", import.meta.url));
const USAGE = "usage: time-catalog.mjs <staging|production> [n 1..10] | --base http://127.0.0.1:<port> [n]";

export function parseArgs(argv) {
  const a = [...argv];
  let base;
  if (a[0] === "--base") {
    a.shift();
    const u = URL.canParse(a[0] ?? "") ? new URL(a.shift()) : null;
    if (!u || u.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) throw new Error(USAGE);
    base = u.origin;
  } else {
    const env = a.shift();
    if (env !== "staging" && env !== "production") throw new Error(USAGE);
    base = JSON.parse(readFileSync(ENVIRONMENTS, "utf8"))[env]?.arbiter_url;
    if (!/^https:\/\/[^/@]+$/.test(base ?? "")) throw new Error(`${USAGE} (no https arbiter_url for ${env})`);
  }
  const n = a.length ? Number(a.shift()) : 5;
  if (a.length || !Number.isInteger(n) || n < 1 || n > 10) throw new Error(USAGE);
  return { base, n };
}

export async function timeGets(base, n, { timeoutMs = 30000 } = {}) {
  const runs = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}/v1/catalog`, { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      const headersMs = performance.now() - t0;
      const buf = Buffer.from(await res.arrayBuffer());
      const totalMs = performance.now() - t0;
      let items = null;
      try { const j = JSON.parse(buf.toString("utf8")); if (Array.isArray(j.items)) items = j.items.length; } catch {}
      runs.push({
        status: res.status, headersMs, totalMs, bytes: buf.length, items,
        colo: res.headers.get("cf-ray")?.split("-").pop() ?? null,
        cache: res.headers.get("cf-cache-status"),
      });
    } catch (e) {
      runs.push({ status: null, totalMs: performance.now() - t0, error: `${e.name}: ${e.cause?.code ?? e.message}` });
    }
  }
  return runs;
}

export function summarize(runs) {
  const t = runs.filter((r) => r.status === 200).map((r) => r.totalMs).sort((x, y) => x - y);
  const median = t.length ? (t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2) : null;
  return { ok: t.length, of: runs.length, minMs: t[0] ?? null, medianMs: median, maxMs: t.at(-1) ?? null };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(2); }
  const ms = (x) => (x == null ? "-" : `${Math.round(x)} ms`);
  console.log(`${new Date().toISOString()} GET ${args.base}/v1/catalog x${args.n}, sequential`);
  const runs = await timeGets(args.base, args.n);
  runs.forEach((r, i) => console.log(r.status === null
    ? `#${i + 1} failed after ${ms(r.totalMs)}: ${r.error}`
    : `#${i + 1} ${r.status} headers ${ms(r.headersMs)} total ${ms(r.totalMs)} ${r.bytes} bytes ${r.items ?? "?"} items colo ${r.colo ?? "-"} cache ${r.cache ?? "-"}`));
  const s = summarize(runs);
  console.log(`${s.ok} of ${s.of} returned 200; total min ${ms(s.minMs)}, median ${ms(s.medianMs)}, max ${ms(s.maxMs)} (#1 includes DNS and TLS)`);
  process.exit(s.ok === s.of ? 0 : 1);
}
