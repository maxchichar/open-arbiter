// Runs checks against a throwaway local Worker: its own D1 state in a temp directory,
// a free port and fixed test variables, so a developer's local data is never touched.
//   node arbiter/scripts/worker-harness.mjs [step ...]      (steps: seed e2e concurrency browser; default all but browser)
//   node arbiter/scripts/worker-harness.mjs --serve         (start, print the URL, wait for Ctrl-C)
//   node arbiter/scripts/worker-harness.mjs --port 8787 --serve seed
//       the same with the demo sellers in it: the local arbiter of docs/quickstart.md
//   node arbiter/scripts/worker-harness.mjs --port 8787 browser
//       browser (P1.3 CI): seed, then serve sites/oja on :8080 with the agentify skill's serve_site.mjs
//       from $AGENTIC_WEB (a clone at the pinned commit), tests/fake-llm.mjs on :8799, and run
//       sites/oja/tests/browser_check.py into $BROWSER_OUT. The page expects the arbiter on :8787.
//   node arbiter/scripts/worker-harness.mjs --port 8787 crosssite
//       crosssite (Sprint 1 slice 3): seed, then Oja on :8080 (with a request log), the Tundolari
//       storefront on :8081 and the scripted LLM on :8799, and run sites/tundolari/tests/cross_site_check.py
//       (BROWSERS, default "chromium firefox"; screenshots into $BROWSER_OUT if set).
//   node arbiter/scripts/worker-harness.mjs --port 8787 interop
//       interop (Sprint 2, spec §6): the same two sites, and sites/tundolari/tests/interop_check.py, which
//       alters one served file per case. INTEROP_CONTROLS=1 breaks each case's protection instead.
//   node arbiter/scripts/worker-harness.mjs [--port 8787] page
//       page (Sprint 3, slice 2): the arbiter's own public page. The Worker gets two throwaway keys, one of
//       them retired; then scripts/check-headers.mjs and arbiter/test/page_check.py. PAGE_CONTROLS=1 breaks
//       the page instead; PAGE_REHEARSE=1 also tries the read-only check for a deployed arbiter. Needs neither Oja nor AGENTIC_WEB.
//   node arbiter/scripts/worker-harness.mjs --port 8787 oja
//       oja (design overhaul): sites/oja, its files at hashed addresses as in a deploy, on :8080 with its own _headers (design/tests/compress-proxy.mjs) and the
//       scripted LLM on :8799; sites/oja/tests/design_check.py in every browser at once, then the slow-network check.
//       PAGE_CONTROLS=1 breaks the site instead. Needs no AGENTIC_WEB.
//   node arbiter/scripts/worker-harness.mjs --port 8787 tundolari
//       tundolari: the same for the storefront, on http://localhost:8081, with Oja on :8080 for it to ask.
//   node arbiter/scripts/worker-harness.mjs --port 8787 quickstart
//       quickstart (Sprint 3): the page of docs/quickstart.md section 4, served as the document says, in three browsers
//       (arbiter/test/quickstart_check.py). PAGE_CONTROLS=1 breaks the page instead. Needs no AGENTIC_WEB.
// Run one harness at a time: of two started together from this folder, one never answers (seen 2026-12-25).
// Exits non-zero if any step fails. Every step runs even if an earlier one failed,
// except that e2e and concurrency need seed.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { hashFiles } from "../../scripts/hashed.mjs";

const arbiterDir = fileURLToPath(new URL("..", import.meta.url));
const wrangler = join(arbiterDir, "..", "node_modules", ".bin", "wrangler");
const ADMIN = "harness-admin-token";
const args = process.argv.slice(2);
const serveOnly = args.includes("--serve");
const portArg = args.indexOf("--port");
const fixedPort = portArg >= 0 ? Number(args[portArg + 1]) : 0;
if (portArg >= 0 && !(Number.isInteger(fixedPort) && fixedPort > 0)) { console.error("--port needs a port number"); process.exit(2); }
const steps = args.filter((a, i) => !a.startsWith("--") && !(portArg >= 0 && i === portArg + 1));
const unknown = steps.filter((s) => !["seed", "e2e", "concurrency", "browser", "crosssite", "interop", "page", "oja", "tundolari", "quickstart"].includes(s));
if (unknown.length) { console.error(`unknown step(s): ${unknown.join(" ")}`); process.exit(2); }
const want = steps.length ? steps : ["seed", "e2e", "concurrency"];

const freePort = () => new Promise((res) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
});

const state = mkdtempSync(join(tmpdir(), "open-arbiter-harness-"));
// An explicit env file, so the developer's .dev.vars (other admin token, maybe no DEV) is not used.
const envFile = join(state, "harness.env");
// The page check needs a published key set with a retired key: throwaway keys, only in this temp file.
const fixtures = want.includes("page") ? await (await import("../test/page-fixtures.mjs")).pageFixtures() : null;
writeFileSync(envFile, `ADMIN_TOKEN=${ADMIN}\nBUYER_SALT=harness\nDEV=1\n${Object.entries(fixtures?.env ?? {}).map(([k, v]) => `${k}='${v}'\n`).join("")}`, { mode: 0o600 });
// The page step serves the page as a deploy publishes it, its files at hashed addresses.
const publicDir = join(state, "public");
if (want.includes("page")) { cpSync(join(arbiterDir, "public"), publicDir, { recursive: true }); hashFiles(publicDir, "arbiter"); }
const port = fixedPort || await freePort();
const base = `http://127.0.0.1:${port}`;

// The same migrations a deployment gets (arbiter/migrations/); not interactive, so wrangler does not prompt.
const schema = spawnSync(wrangler, ["d1", "migrations", "apply", "open-arbiter", "--local", "--persist-to", state], { cwd: arbiterDir, encoding: "utf8", env: { ...process.env, CI: "1" } });
if (schema.status !== 0) { console.error(schema.stdout, schema.stderr); process.exit(2); }

const server = spawn(wrangler, ["dev", "--local", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", state, ...(want.includes("page") ? ["--assets", publicDir] : []),
  "--env-file", envFile, "--var", `ADMIN_TOKEN:${ADMIN}`, "--var", "BUYER_SALT:harness", "--var", "DEV:1",
  ...(want.includes("quickstart") || process.env.PAGE_CONTROLS === "1" ? ["--var", "MANDATES_PER_ITEM_PER_DAY:200", "--var", "MAX_QUANTITY_PER_MANDATE:10000"] : []), // one address asks for every browser, and once per breakage
  "--show-interactive-dev-session=false", "--log-level", "warn"], { cwd: arbiterDir, detached: true, stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => { serverLog += d; });
server.stderr.on("data", (d) => { serverLog += d; });

const helpers = []; // the servers that a step starts beside the Worker
const stop = () => {
  for (const k of helpers) { try { process.kill(-k.pid, "SIGTERM"); } catch { /* already gone */ } }
  try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ }
  rmSync(state, { recursive: true, force: true });
};
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) process.on(signal, () => { stop(); process.exit(code); });

let up = false;
for (const end = Date.now() + 60_000; !up && Date.now() < end;) {
  // With a time limit, so a server that never answers fails here instead of hanging the run.
  try { up = (await fetch(base + "/", { signal: AbortSignal.timeout(5000) })).ok; } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!up) { console.error("Worker did not start.\n" + serverLog); stop(); process.exit(2); }
console.log(`harness: worker at ${base}, state in ${state}`);

const run = (name, script, extra = [], env = {}) => {
  console.log(`\n=== ${name} ===`);
  const r = spawnSync(process.execPath, [join(arbiterDir, "scripts", script), base, ...extra], { stdio: "inherit", env: { ...process.env, ...env } });
  return r.status === 0;
};

const seed = () => run("seed", "seed.mjs", [ADMIN, "http://127.0.0.1:8080"], { SEED_KEYS_OUT: join(state, "seed-keys.json") });
if (serveOnly) {
  if (steps.includes("seed") && !seed()) { stop(); process.exit(1); }
  console.log(`\nharness: ready at ${base} (admin token ${ADMIN}). Ctrl-C to stop; the data is thrown away.`);
  await new Promise(() => {});
}

const results = {};
if (want.length) {
  results.seed = seed()
    && run("seed again: nothing changes", "seed.mjs", [ADMIN, "http://127.0.0.1:8080", "--expect-unchanged"], { SEED_KEYS_OUT: join(state, "seed-keys.json") });
}
if (want.includes("e2e")) results.e2e = results.seed && run("e2e", "e2e.mjs", [ADMIN]);
if (want.includes("concurrency")) results.concurrency = results.seed && run("concurrency", "concurrency.mjs", [ADMIN]);
if (want.includes("browser")) results.browser = results.seed && await browser();
if (want.includes("crosssite")) results.crosssite = results.seed && await crosssite();
if (want.includes("interop")) results.interop = results.seed && await crosssite("interop", "sites/tundolari/tests/interop_check.py");

if (want.includes("page")) results.page = results.seed && await page();
if (want.includes("quickstart")) {
  console.log("\n=== quickstart ===");
  results.quickstart = results.seed && await python([join(arbiterDir, "test/quickstart_check.py"), ...(process.env.BROWSER_OUT ? [process.env.BROWSER_OUT] : [])], { ...process.env, SEED_KEYS: join(state, "seed-keys.json") });
}
if (want.includes("oja")) results.oja = results.seed && await site("oja", "http://127.0.0.1:8080");
if (want.includes("tundolari")) results.tundolari = results.seed && await site("tundolari", "http://localhost:8081", ["oja", 8080]);

/** A copy of a site as a deploy publishes it: its files at hashed addresses, still with the local addresses. */
function built(name) {
  const from = join(arbiterDir, "../sites", name), to = join(state, `site-${name}`);
  if (existsSync(to)) return to;
  cpSync(from, to, { recursive: true, filter: (path) => !/[\\/](tests|\.wrangler)([\\/]|$)/.test(path.slice(from.length)) });
  hashFiles(to, name);
  return to;
}

/** A site's design check in every browser at once, then a first visit on a slow network. partner: the site it asks. */
async function site(name, url, partner) {
  console.log(`\n=== ${name} ===`);
  const repo = join(arbiterDir, ".."), out = process.env.BROWSER_OUT, dir = join(repo, "sites", name), llm = "http://127.0.0.1:8799";
  const sites = [[name, Number(new URL(url).port)], ...(partner ? [partner] : [])];
  const kids = [
    spawn(process.execPath, [join(repo, "sites/oja/tests/fake-llm.mjs"), "8799"], { stdio: ["ignore", "ignore", "inherit"], detached: true }),
    ...sites.map(([s, port]) => [built(s), port]).map(([folder, port]) => spawn(process.execPath, [join(repo, "design/tests/compress-proxy.mjs"), folder, String(port), "--headers", join(folder, "_headers"), "--connect", llm], { stdio: ["ignore", "ignore", "inherit"], detached: true })),
  ];
  helpers.push(...kids);
  try {
    for (const at of [`${llm}/`, ...sites.map(([, port]) => `http://127.0.0.1:${port}/`)]) if (!await answers(at)) { console.error(`${name}: ${at} did not start`); return false; }
    const env = { ...process.env, SITE_URL: url, SEED_KEYS: join(state, "seed-keys.json") };
    const browsers = (process.env.BROWSERS || "chromium firefox webkit").split(" ");
    const seen = await Promise.all(browsers.map((b) => python([join(dir, "tests/design_check.py"), ...(out ? [out] : [])], { ...env, BROWSERS: b })));
    const load = await python([join(repo, "design/tests/load_check.py"), name], { ...process.env, LOAD_CONTROLS: process.env.PAGE_CONTROLS ?? "" });
    return seen.every(Boolean) && load;
  } finally {
    for (const k of kids) { try { process.kill(-k.pid, "SIGTERM"); } catch { /* gone */ } }
  }
}

async function answers(url) {
  for (let i = 0; i < 60; i++) { try { await fetch(url); return true; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  return false;
}

/** The arbiter's own page, as the Worker serves it: headers, then real browsers at the same time, then a slow network. */
async function page() {
  console.log("\n=== page ===");
  const repo = join(arbiterDir, ".."), file = join(state, "page-fixtures.json"), out = process.env.BROWSER_OUT;
  writeFileSync(file, JSON.stringify(fixtures.data));
  const check = join(arbiterDir, "test/page_check.py"), deal = join(state, "page-deal.json");
  const env = { ...process.env, ARBITER_URL: base, PAGE_FIXTURES: file, PAGE_DEAL: deal };
  const browsers = (process.env.BROWSERS || "chromium firefox webkit").split(" ");
  const each = (vars) => Promise.all(browsers.map((b) => python([check, ...(out ? [out] : [])], { ...vars, BROWSERS: b })));
  if (spawnSync(process.execPath, [join(repo, "scripts/check-headers.mjs"), base, join(publicDir, "_headers"), "--site", "arbiter"], { stdio: "inherit" }).status !== 0) return false;
  if (spawnSync("python3", [check], { stdio: "inherit", env: { ...env, PAGE_SETUP: "1" } }).status !== 0) return false;
  let good = (await each(env)).every(Boolean);
  // A first visit on a slow phone network, against the size budget (docs/rpi/design-overhaul/plan.md §6).
  good = await python([join(repo, "design/tests/load_check.py"), "arbiter"], { ...process.env, LOAD_CONTROLS: process.env.PAGE_CONTROLS ?? "" }) && good;
  if (process.env.PAGE_REHEARSE !== "1") return good;
  // The read-only mode for a deployed arbiter, tried here on the receipt that the setup made.
  const keys = join(state, "page-keys.json"), id = JSON.parse(readFileSync(deal, "utf8")).receipt.receipt_id;
  writeFileSync(keys, fixtures.env.ARBITER_VERIFY_KEYS);
  return (await each({ ...process.env, ARBITER_URL: base, PAGE_LIVE: keys, RECEIPTS: id })).every(Boolean) && good;
}

/** Run a Python check; its output is printed whole when it ends, so checks at the same time don't mix lines. */
function python(args, env) {
  return new Promise((done) => {
    const kid = spawn("python3", ["-u", ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    kid.stdout.on("data", (d) => { said += d; });
    kid.stderr.on("data", (d) => { said += d; });
    kid.on("close", (code) => { process.stdout.write(said); done(code === 0); });
  });
}

/** Site on :8080 and the scripted LLM on :8799, then browser_check.py. Both are stopped afterwards. */
async function browser() {
  return withSites("browser", [["oja", 8080]], "sites/oja/tests/browser_check.py");
}

/** Oja on :8080 (logging its requests), the storefront on :8081 and the scripted LLM, then cross_site_check.py. */
async function crosssite(name = "crosssite", check = "sites/tundolari/tests/cross_site_check.py") {
  const log = join(state, "oja-requests.jsonl");
  return withSites(name, [["oja", 8080, log], ["tundolari", 8081]], check, { OJA_LOG: log, SHOP_DIST: built("tundolari") });
}

/** Start the scripted LLM and each site with the skill's serve_site.mjs, run one Python check, stop them all. */
async function withSites(name, sites, check, env = {}) {
  console.log(`\n=== ${name} ===`);
  const repo = join(arbiterDir, "..");
  const aw = process.env.AGENTIC_WEB;
  if (!aw) { console.error(`${name}: set AGENTIC_WEB to a clone of cognizant-ai-labs/agentic-web at the pinned commit`); return false; }
  const serve = join(aw, "skills/agentify-website/scripts/serve_site.mjs");
  const kids = [
    spawn(process.execPath, [join(repo, "sites/oja/tests/fake-llm.mjs"), "8799"], { stdio: "inherit", detached: true }),
    ...sites.map(([s, port, log]) => spawn(process.execPath, [serve, built(s), "--host", "127.0.0.1", "--port", String(port), ...(log ? ["--log", log] : [])], { stdio: "inherit", detached: true })),
  ];
  helpers.push(...kids);
  try {
    for (const url of ["http://127.0.0.1:8799/", ...sites.map(([, port]) => `http://127.0.0.1:${port}/`)]) {
      if (!await answers(url)) { console.error(`${name}: ${url} did not start`); return false; }
    }
    const out = process.env.BROWSER_OUT; // screenshots only when asked for; CI asks for none
    const r = spawnSync("python3", [join(repo, check), ...(out ? [out] : [])], { stdio: "inherit", env: { ...process.env, OJA_DIST: built("oja"), ...env } });
    if (out) console.log(`${name}: screenshots in ${out}`);
    return r.status === 0;
  } finally {
    for (const k of kids) { try { process.kill(-k.pid, "SIGTERM"); } catch { /* gone */ } }
  }
}

stop();
// The start-up rehearsal (src/rehearse.js) only saves time, so nothing else would notice it failing under the real runtime's rules.
results.rehearsal = !/rehearsal_failed/.test(serverLog);
if (!results.rehearsal) console.error(`\nFAIL the start-up rehearsal failed in workerd:\n${serverLog.slice(0, 2000)}`);
console.log("\nharness results:", JSON.stringify(results));
process.exit(Object.values(results).every(Boolean) ? 0 : 1);
