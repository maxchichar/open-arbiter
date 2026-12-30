// Sprint 3, slice 2 (docs/rpi/sprint-3/plan.md §4, P1 to P5): the arbiter's public page at its root, next to
// the JSON that programs already read there. The browser half is page_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import { PAGE_HEADERS, wantsPage } from "../src/page.js";
import { MECHANISM, unitStep, maxFloor } from "../src/mechanism.js";
import { TOOLS } from "../src/mcp.js";
import { routeOf } from "../src/log.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { pair, iso } from "./signed-receipts.mjs";
import { parseHeaders } from "../../scripts/build-oja.mjs";
import { checkHeaders, sitePaths } from "../../scripts/check-headers.mjs";
import { createServer } from "node:http";
import { brotliCompressSync } from "node:zlib";
import { resolve as resolvePrice } from "../src/mechanism.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const bytes = (f) => readFileSync(join(PUBLIC, f)), text = (f) => bytes(f).toString("utf8");
const FILES = ["_headers", "ui/favicon.svg", "ui/fonts/Inter-OFL.txt", "ui/fonts/Inter.woff2", "ui/fonts/SpaceGrotesk-OFL.txt", "ui/fonts/SpaceGrotesk.woff2",
  "ui/openarbiter-seal-dark.svg", "ui/openarbiter-seal.svg", "ui/page.css", "ui/page.html", "ui/page.js", "ui/verify.js"];
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";

let ip = 0;
const A = await pair(), OLD = await pair();
/** Stands in for Cloudflare's static files: the real files, by exact path, with none of our headers. */
const ASSETS = { fetch: async (req) => { const p = new URL(req.url ?? req).pathname.slice(1); return FILES.includes(p) && p !== "_headers" ? new Response(bytes(p), { headers: { "content-type": "text/plain", "x-from": "assets" } }) : new Response("no", { status: 404 }); } };
const envWith = (over = {}) => ({ DB: memoryD1(), ADMIN_TOKEN: "admin", ARBITER_SIGNING_JWK: JSON.stringify(A.jwk), ASSETS, ...over });
const get = (path, { accept, method = "GET", env = envWith() } = {}) => worker.fetch(new Request(`https://arb.test${path}`, { method, headers: { "cf-connecting-ip": `203.0.113.${++ip}`, ...(accept === undefined ? {} : { accept }) } }), env);

// ---------- P1 ----------
test("a browser gets the page at the root; every program still gets the same JSON", async () => {
  const page = await get("/", { accept: BROWSER });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await page.text(), text("ui/page.html"));
  const want = { name: "Open Arbiter", description: "Deterministic, sealed-bid negotiation and signed receipts for the open agentic web.", mechanism: JSON.parse(JSON.stringify(MECHANISM)),
    endpoints: { mcp: "https://arb.test/mcp", catalog: "https://arb.test/v1/catalog", jwks: "https://arb.test/.well-known/jwks.json", health: "https://arb.test/health" },
    tools: TOOLS.map((t) => t.name), limits: { negotiations_per_item_per_day: 20, max_quantity_per_negotiation: 10000, requests_per_ip_per_minute: 100, catalog_page_max: 100 } };
  for (const accept of [undefined, "*/*", "application/json", "application/json, text/event-stream", "application/json, text/plain, */*", "application/json, text/html;q=0.5", "text/html;q=0"]) {
    const r = await get("/", { accept });
    assert.match(r.headers.get("content-type"), /^application\/json/, String(accept));
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual(await r.json(), want, String(accept));
  }
});

test("both answers say that they depend on Accept, so no cache mixes them up", async () => {
  for (const accept of [BROWSER, "application/json"]) assert.equal((await get("/", { accept })).headers.get("vary"), "Accept");
  assert.equal((await get("/", { accept: BROWSER })).headers.get("cache-control"), "no-cache");
});

test("which Accept headers want the page", () => {
  for (const yes of [BROWSER, "text/html", "TEXT/HTML", "text/html;q=0.9, application/json;q=0.8", "text/html, application/json"]) assert.equal(wantsPage(yes), true, yes);
  for (const no of [null, "", "*/*", "text/*", "application/json", "application/json, text/html;q=0.9", "text/html;q=0", "text/html;q=x", "text/htmlx", "x-text/html"]) assert.equal(wantsPage(no), false, String(no));
});

test("without its files, or when one can't be read, the root still answers with the JSON", async () => {
  for (const over of [{ ASSETS: undefined }, { ASSETS: { fetch: async () => new Response("no", { status: 404 }) } }, { ASSETS: { fetch: async () => { throw new Error("down"); } } }]) {
    const r = await get("/", { accept: BROWSER, env: envWith(over) });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).name, "Open Arbiter");
  }
});

test("only GET and HEAD, only the root: no other address became a page", async () => {
  assert.equal((await get("/", { accept: BROWSER, method: "HEAD" })).status, 200);
  assert.equal((await get("/", { accept: BROWSER, method: "POST" })).status, 404);
  for (const path of ["/v1/catalog", "/.well-known/jwks.json", "/v1/audit/checkpoint", "/nope", "/ui/nope"]) assert.match((await get(path, { accept: BROWSER })).headers.get("content-type"), /^application\/json/, path);
});

// ---------- P2 ----------
test("the page's CSP: only its own origin, no framing, Trusted Types with no policy at all; set by the Worker itself", async () => {
  const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
  const r = await get("/", { accept: BROWSER });
  assert.equal(r.headers.get("content-security-policy"), csp);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.equal(r.headers.get("x-from"), null, "headers of the file store don't pass through unread");
  // The same files are also reachable directly, where only _headers applies.
  const rules = parseHeaders(text("_headers"));
  assert.deepEqual(Object.keys(rules), ["/ui/*"]);
  assert.deepEqual(rules["/ui/*"], PAGE_HEADERS);
});

test("check-headers --site arbiter passes on this Worker and notices a lost policy, a page for programs and a published source file", async () => {
  const site = sitePaths("arbiter");
  const problems = async (change = (res) => res) => {
    const server = createServer(async (req, res) => {
      const path = req.url, file = path.slice(1);
      const accept = req.headers.accept;
      // As Cloudflare does it: a file with the _headers rules, anything else to the Worker.
      let r = FILES.includes(file) && file !== "_headers" ? new Response(bytes(file), { headers: PAGE_HEADERS }) : await get(path, { accept });
      r = change(new Response(r.body, r), path, accept) ?? r;
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
    }).listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    try { return (await checkHeaders(`http://127.0.0.1:${server.address().port}`, text("_headers"), site)).problems; } finally { server.close(); }
  };
  assert.deepEqual(await problems(), []);
  assert.match((await problems((r, p) => { if (p === "/") r.headers.delete("content-security-policy"); return r; })).join(), /to a browser: content-security-policy/);
  assert.match((await problems((r, p) => { if (p === "/ui/page.js") r.headers.delete("content-security-policy"); return r; })).join(), /\/ui\/page\.js/);
  assert.match((await problems((r, p, a) => (p === "/" && a === "application/json" ? new Response("<html>", { headers: { "content-type": "text/html" } }) : r))).join(), /to a program/);
  assert.match((await problems((r, p) => (p === "/wrangler.toml" ? new Response("name") : r))).join(), /wrangler\.toml: served/);
});

test("the page has no inline script, style or handler, and no HTML, eval or worker sink", () => {
  const html = text("ui/page.html"), js = text("ui/page.js").replace(/^[ \t]*\/\/.*$/gm, "");
  assert.doesNotMatch(html, /<style|\sstyle\s*=|\son[a-z]+\s*=|javascript:|<iframe|<object|<embed|<base/i);
  assert.deepEqual([...html.matchAll(/<script\b([^>]*)>([^<]*)<\/script>/g)].map((m) => [m[1].trim(), m[2]]), [['type="module" src="/ui/page.js"', ""]]);
  for (const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) assert.match(m[1], /^(\/ui\/[\w./-]+|#[\w-]+|\/[\w./-]*|https:\/\/github\.com\/maxchichar\/open-arbiter[\w./#-]*)$/, m[1]);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|srcdoc|setHTMLUnsafe|parseFromString|createPolicy|new Worker|\beval\(|new Function|\.style\b|setAttribute\(\s*["'](?:style|on)/);
});

// ---------- P3 ----------
test("the page only reads five public addresses, and knows nothing of keys that write", () => {
  const js = text("ui/page.js"), all = js + text("ui/page.html");
  assert.deepEqual([...new Set([...js.matchAll(/read\((["`])([^"`]+)\1/g)].map((m) => m[2]))].sort(), ["/", "/.well-known/jwks.json", "/v1/audit/checkpoint", "/v1/receipts/${id}"]);
  assert.equal([...js.matchAll(/\bfetch\(/g)].length, 1, "one place that makes requests");
  assert.doesNotMatch(js, /method\s*:|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(all, /vk_|bt_|admin|authorization|receipts\/verify|mandate_id|offer_id|caller_origin/i);
});

// ---------- P4 ----------
test("exactly these files are published, all under /ui/, where no API address lives", () => {
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [relative(PUBLIC, p)]; });
  assert.deepEqual(walk(PUBLIC).sort(), FILES);
  for (const f of FILES.slice(1)) assert.equal(routeOf(new Request(`https://arb.test/${f}`)), "unmatched");
});

test("every file that the page or its stylesheet names is published, and so is every published file named", () => {
  const html = [...text("ui/page.html").matchAll(/\s(?:src|srcset|href)="\/(ui\/[^"]+)"/g)].map((m) => m[1]);
  const css = [...text("ui/page.css").matchAll(/url\(["']?([^"')]+)/g)].map((m) => `ui/${m[1]}`);
  const js = [...text("ui/page.js").matchAll(/from "\.\/([\w.]+)"/g)].map((m) => `ui/${m[1]}`);
  const named = [...new Set([...html, ...css, ...js])].sort();
  assert.deepEqual(named, FILES.filter((f) => !["_headers", "ui/page.html"].includes(f) && !f.endsWith("-OFL.txt")));
});

test("the mark is the owner's own files, byte for byte, so their content credentials still hold", () => {
  for (const f of ["favicon.svg", "openarbiter-seal.svg", "openarbiter-seal-dark.svg"]) assert.ok(bytes(`ui/${f}`).equals(readFileSync(new URL(`../../brand/${f}`, import.meta.url))), f);
});

test("everything a first visit loads is at most 80 KB compressed", () => {
  const size = FILES.filter((f) => f.startsWith("ui/") && !f.endsWith(".txt")).reduce((n, f) => n + (f.endsWith(".woff2") ? bytes(f).length : brotliCompressSync(bytes(f)).length), 0);
  assert.ok(size <= 80 * 1024, `${(size / 1024).toFixed(1)} KB`);
});

test("the page says OpenArbiter, one word, starts with the demo banner, and says that no money moves", () => {
  const html = text("ui/page.html"), said = html + text("ui/page.js");
  assert.doesNotMatch(said, /Open Arbiter/);
  assert.match(html, /<title>OpenArbiter: /);
  assert.match(html, /<header class="top">\s*<p class="demo-banner" role="note">Demo: no real payment<\/p>/);
  assert.match(html, /Settlement is simulated\.<\/strong> No money moves here/);
});

test("the drawing's price is what the mechanism gives for the drawing's limits", () => {
  const html = text("ui/page.html"), [ask, floor, max] = [9_000_000, 8_000_000, 8_640_000];
  const { offers: [o] } = resolvePrice({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 24 }, [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]);
  const price = `₦${(o.total_cents / 100).toLocaleString("en-US")}`;
  assert.match(html, new RegExp(`one agreed price of ${price}"`));
  assert.match(html, new RegExp(`<text class="price"[^>]*>${price}<`));
  assert.match(html, /listed at ₦90,000\. Each mark on the line is one price step of ₦1,600\./);
  // The marks: both limits and the price sit on the step they stand for.
  const marks = [...html.match(/class="ticks">(.*?)<\/g>/)[1].matchAll(/M(\d+) 286v/g)].map((m) => Number(m[1]));
  const at = (kobo) => marks[(kobo - floor) / o.unit_step_cents];
  const limits = [...html.matchAll(/class="limit" cx="(\d+)"/g)].map((m) => Number(m[1])), pin = Number(html.match(/class="pin-dot" cx="(\d+)"/)[1]);
  assert.deepEqual([...limits, pin], [at(floor), at(max), at(o.total_cents)]);
});

// ---------- P5 ----------
test("the page states ADR 0001's bound, with an example and a currency table that the mechanism confirms", () => {
  const html = text("ui/page.html").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const naira = (kobo) => `₦${(kobo / 100).toLocaleString("en-US")}`;
  const ask = 9_000_000, floor = 7_900_000, u = unitStep(ask, { currency: "NGN" }), top = Math.ceil(floor / u) * u;
  for (const amount of [ask, floor, u, top - u, top, maxFloor(ask, { currency: "NGN" })]) assert.ok(html.includes(naira(amount)), `${naira(amount)} is missing: the example no longer matches the mechanism`);
  assert.match(html, /no less than one price step/i);
  assert.match(html, /any number of deals/i);
  assert.match(html, /1\.25% (?:to|and) 2\.5%/);
  assert.match(html, /operator can see/i, "what the bound doesn't cover");
  const base = { NGN: "₦100", USD: "$0.01", EUR: "€0.01", USDC: "0.01 USDC" };
  for (const [code, row] of Object.entries(MECHANISM.currencies)) {
    assert.equal(row.grid_base / 10 ** row.decimals, Number(base[code].replace(/[^\d.]/g, "")), code);
    assert.ok(html.includes(`${code} ${row.decimals} ${base[code]} ${row.id}`), `${code}: ${row.id}`);
  }
  assert.deepEqual(Object.keys(MECHANISM.currencies), Object.keys(base));
});

// ---------- the published key set ----------
test("the published key set gives retired_at for every key that has one, the key signing today included", async () => {
  const soon = "2099-01-01T00:00:00Z", listed = [{ ...A.pub, retired_at: soon }, { ...OLD.pub, retired_at: iso(1_700_000_000) }];
  const { keys } = await (await get("/.well-known/jwks.json", { env: envWith({ ARBITER_VERIFY_KEYS: JSON.stringify(listed) }) })).json();
  assert.deepEqual(keys.map((k) => [k.kid, k.retired_at]), [[A.pub.kid, soon], [OLD.pub.kid, iso(1_700_000_000)]]);
  const plain = await (await get("/.well-known/jwks.json", { env: envWith({ ARBITER_VERIFY_KEYS: JSON.stringify([A.pub]) }) })).json();
  assert.deepEqual(plain.keys, [{ ...A.pub, alg: "ES256", use: "sig" }], "and adds nothing otherwise");
  assert.ok(!JSON.stringify(keys).includes(A.jwk.d) && !JSON.stringify(plain).includes('"d"'));
});

test("every environment serves the same files the same way, through wrangler's own reading of the config", async () => {
  const { unstable_readConfig } = await import("wrangler");
  for (const env of [undefined, "staging", "production"]) {
    const { assets } = unstable_readConfig({ config: fileURLToPath(new URL("../wrangler.toml", import.meta.url)), env }, { hideWarnings: true });
    assert.equal(assets?.binding, "ASSETS", String(env));
    assert.equal(assets.html_handling, "none", "no redirects, no /ui/page");
    assert.equal(assets.not_found_handling, "none", "a missing file is the Worker's own 404");
    assert.ok(existsSync(join(assets.directory, "ui/page.html")) || existsSync(join(PUBLIC, "..", assets.directory, "ui/page.html")), assets.directory);
  }
});
