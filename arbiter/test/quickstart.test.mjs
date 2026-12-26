// Sprint 3, slice 3 (docs/rpi/sprint-3/plan.md Q1): docs/quickstart.md is run, not just read. Its code blocks are
// taken from the document, in order, and run as a reader would against the arbiter's own code on a local port.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import worker from "../src/index.js";
import { ERRORS } from "../src/errors.js";
import { memoryD1 } from "./sqlite-d1.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const DOC = readFileSync(join(REPO, "docs/quickstart.md"), "utf8");
const DOCUMENTED = "http://127.0.0.1:8787";
const ADMIN = "quickstart-admin";
const dir = mkdtempSync(join(tmpdir(), "quickstart-"));
let base, server, dropAccepts = false, requests = 0;

/** The document's code blocks: ```<language> <name>. Every block that a reader runs has a name. */
const blocks = Object.fromEntries([...DOC.matchAll(/^```(\w+) ([\w.-]+)\n([\s\S]*?)^```$/gm)].map((m) => [m[2], { lang: m[1], code: m[3] }]));

function run(cmd, args, { env = {}, cwd = dir } = {}) {
  return new Promise((done) => {
    const p = spawn(cmd, args, { cwd, env: { PATH: process.env.PATH, HOME: dir, ...env } });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
    p.on("close", (status) => done({ status, out, err }));
  });
}
/** Run one shell block as written, with the arbiter's address swapped for the test's and the reader's own values set. */
const shell = (name, env) => {
  assert.equal(blocks[name]?.lang, "shell", `the document has no shell block named ${name}`);
  return run("bash", ["-euo", "pipefail", "-c", blocks[name].code.replaceAll(DOCUMENTED, base)], { env });
};
const answer = async (name, env) => { const r = await shell(name, env); assert.equal(r.status, 0, `${name}: ${r.err}`); return JSON.parse(r.out); };

before(async () => {
  const env = { DB: memoryD1(), ADMIN_TOKEN: ADMIN, DEV: "1", BUYER_SALT: "q", ENVIRONMENT: "local", IP_LIMIT_PER_60S: "1000" };
  server = createServer(async (req, res) => {
    requests++;
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await worker.fetch(new Request(base + req.url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
    if (dropAccepts && req.url.endsWith("/accept")) return res.destroy();
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  }).listen(0, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  base = `http://127.0.0.1:${server.address().port}`;
  const seeded = await run(process.execPath, [join(REPO, "arbiter/scripts/seed.mjs"), base, ADMIN, "http://127.0.0.1:8080"], { env: { SEED_KEYS_OUT: join(dir, "seed-keys.json") } });
  assert.equal(seeded.status, 0, seeded.out + seeded.err);
});
after(() => { server?.close(); rmSync(dir, { recursive: true, force: true }); });

test("every block that a reader would run is named here, so none is skipped", () => {
  const all = [...DOC.matchAll(/^```(.*)\n/gm)].map((m) => m[1]).filter(Boolean);
  assert.deepEqual(all, ["shell start", "js deal.mjs", "shell run-deal", "shell catalog", "shell mandate", "shell resolve", "shell accept", "json mcp", "shell mcp-negotiate", "shell pin", "shell offline", "html index.html", "js shop.js", "shell serve", "js site-actions.js"]);
});

test("the JavaScript way: negotiate, accept, verify; and the same terms again are refused with a reason", async () => {
  copyFileSync(join(REPO, "sites/oja/js/arbiter-client.js"), join(dir, "arbiter-client.js"));
  assert.match(DOC, /`sites\/oja\/js\/arbiter-client\.js`/, "says which file to copy");
  assert.ok(blocks["deal.mjs"].code.split(DOCUMENTED).length === 2, "names the arbiter once");
  writeFileSync(join(dir, "deal.mjs"), blocks["deal.mjs"].code.replaceAll(DOCUMENTED, base));
  assert.equal(blocks["run-deal"].code.trim(), "node deal.mjs");
  const r = await shell("run-deal");
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /NGN 1\d\d,?\d{3}/);
  assert.match(r.out, /rct_[\w-]{16}: valid\n$/);
  const again = await shell("run-deal");
  assert.notEqual(again.status, 0);
  assert.match(again.err, /already negotiated/i);
  assert.match(DOC, /identical_terms/, "the document explains that");
});

test("the HTTP way: catalogue, mandate, resolve, accept, step by step", async () => {
  const { items } = await answer("catalog");
  assert.ok(items.length >= 2 && items.every((i) => i.sku === "rice-50kg" && !("floor_cents" in i)));
  const m = await answer("mandate");
  const out = await answer("resolve", { MANDATE: m.mandate_id, TOKEN: m.buyer_token });
  assert.equal(out.agreement, true, JSON.stringify(out));
  const deal = await answer("accept", { OFFER: out.offers[0].offer_id, TOKEN: m.buyer_token });
  assert.equal(deal.receipt.version, 2);
  assert.match(deal.receipt.receipt_id, /^rct_/);
});

test("the MCP way: the settings name real tools without accept_offer, and the call works", async () => {
  const { url, tools } = JSON.parse(blocks.mcp.code);
  assert.equal(url, `${DOCUMENTED}/mcp`);
  assert.deepEqual(tools, ["list_catalog", "negotiate"]);
  const { result } = await answer("mcp-negotiate");
  assert.equal(result.structuredContent.agreement, true, JSON.stringify(result));
  assert.ok(result.structuredContent.buyer_token, "what the warning in the document is about");
  assert.match(DOC, /buyer_token/);
});

test("the receipt: pin the keys once, then check offline", async () => {
  const pinned = await shell("pin");
  assert.equal(pinned.status, 0, pinned.err);
  assert.ok(JSON.parse(readFileSync(join(dir, "keys.json"), "utf8")).keys.length >= 1);
  // The document runs this from the repository; the reader's files are in the folder of deal.mjs.
  const code = blocks.offline.code.replace("arbiter/scripts/", join(REPO, "arbiter/scripts/"));
  const r = await run("bash", ["-euc", code]);
  assert.equal(r.status, 0, r.out + r.err);
  assert.match(r.out, /^VALID/);
});

// arbiter/test/quickstart_check.py opens the page in real browsers. Here: what can be read from the code.
test("the page for another site: a policy that allows the arbiter only, text never as HTML, and one place that buys", () => {
  const page = blocks["index.html"]?.code, script = blocks["shop.js"]?.code;
  assert.ok(page && script, "the document has no page");
  const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
  assert.deepEqual(policy?.split("; "), ["default-src 'none'", "script-src 'self'", "img-src 'self'", `connect-src ${DOCUMENTED}`, "base-uri 'none'", "form-action 'none'"]);
  assert.doesNotMatch(page + script, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|\son\w+=|style=/);
  assert.equal(script.split(".accept(").length, 2, "one call of accept");
  assert.match(script, /at\("accept"\)\.addEventListener\("click"[\s\S]*\.accept\(/);
  assert.match(blocks.serve.code, /--bind 127\.0\.0\.1/, "the reader's folder isn't shown to the network");
});

test("the actions for an agentic site: the real runtime takes them, asks first, and never shows the buyer's secret", async () => {
  assert.ok(blocks["site-actions.js"], "the document has no actions");
  const { ActionRegistry } = await import("../../sites/oja/runtime/actions.js");
  copyFileSync(join(REPO, "sites/oja/js/arbiter-client.js"), join(dir, "arbiter-client.js"));
  writeFileSync(join(dir, "site-actions.mjs"), blocks["site-actions.js"].code.replaceAll(DOCUMENTED, base));
  const { registerActions } = await import(pathToFileURL(join(dir, "site-actions.mjs")));
  const registry = new ActionRegistry(), scope = { base: "https://shop.example/", network: "shop" };
  registerActions({ register: (d) => registry.register(scope, d) });
  const refs = Object.fromEntries([...registry.entries.keys()].map((k) => [k.split("#")[1], k]));
  assert.deepEqual(Object.keys(refs).sort(), ["accept_offer", "negotiate"]);
  let asked = 0;
  const call = async (name, args, yes, id) => ((await registry.execute(registry.prepare({ kind: "action", action: refs[name], arguments: args }), async () => { asked++; return yes; }, id)) ?? [{ status: "declined" }])[0];
  const terms = { sku: "rice-50kg", quantity: 5, max_total: 440000, deliver_within_hours: 48 };
  const before_ = requests;
  assert.notEqual((await call("negotiate", terms, false, "a")).status, "succeeded", "the visitor said no");
  assert.deepEqual([asked, requests], [1, before_], "so nothing reached the arbiter");
  const got = await call("negotiate", terms, true, "b");
  assert.equal(got.status, "succeeded", JSON.stringify(got));
  assert.equal(got.result.outcome.agreement, true, JSON.stringify(got));
  const { offer_id } = got.result.outcome.offers[0];
  assert.notEqual((await call("accept_offer", { offer_id }, false, "c")).status, "succeeded");
  const deal = await call("accept_offer", { offer_id }, true, "d");
  assert.deepEqual([asked, deal.status, deal.result.valid], [4, "succeeded", true], JSON.stringify(deal));
  assert.doesNotMatch(JSON.stringify([got, deal]), /bt_|buyer_token|440000|44000000/, "the secret or the maximum in what the model reads");

  // The arbiter takes the purchase, but its answer is lost: the runtime must say "unknown", not "failed".
  const more = await call("negotiate", { ...terms, quantity: 6, max_total: 528000 }, true, "e");
  dropAccepts = true;
  try {
    const lost = await call("accept_offer", { offer_id: more.result.outcome.offers[0].offer_id }, true, "f");
    assert.equal(lost.status, "unknown", JSON.stringify(lost));
  } finally { dropAccepts = false; }
});

test("the start command is one that the harness really has, and deals are made on a local arbiter only", () => {
  const harness = readFileSync(join(REPO, "arbiter/scripts/worker-harness.mjs"), "utf8");
  const start = blocks.start.code.trim().split("\n").at(-1);
  assert.equal(start, "node arbiter/scripts/worker-harness.mjs --port 8787 --serve seed");
  assert.ok(harness.includes(`//   ${start}`), "documented in the harness as well");
  const hosted = JSON.parse(readFileSync(join(REPO, "sites/oja/environments.json"), "utf8")).production.arbiter_url;
  assert.ok(DOC.includes(hosted), "production's address, for reading");
  for (const [name, { code }] of Object.entries(blocks)) assert.ok(!/https:\/\//.test(code.replace("https://github.com/maxchichar/open-arbiter", "")), `${name} calls a hosted address`);
});

test("every error code that the document names exists, and so does every file it links to", () => {
  const codes = [...DOC.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
  assert.ok(codes.length >= 5);
  for (const c of codes) assert.ok(c in ERRORS, c);
  for (const [, to] of DOC.matchAll(/\]\((?!https?:|#)([^)#]+)/g)) readFileSync(join(REPO, "docs", to));
});
