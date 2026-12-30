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
import { brotliCompressSync, gzipSync } from "node:zlib";
import { unstable_readConfig } from "wrangler";
import { mandateCap, quantityCap } from "../src/quota.js";
import { resolve as resolvePrice } from "../src/mechanism.js";
import { learned } from "../public/ui/deal.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const bytes = (f) => readFileSync(join(PUBLIC, f)), text = (f) => bytes(f).toString("utf8");
const FILES = ["_headers", "ui/deal.js", "ui/favicon.svg", "ui/fonts/Inter-OFL.txt", "ui/fonts/Inter.woff2", "ui/fonts/SpaceGrotesk-OFL.txt", "ui/fonts/SpaceGrotesk.woff2",
  "ui/mechanism.js", "ui/name.js", "ui/openarbiter-seal-dark.svg", "ui/openarbiter-seal.svg", "ui/page.css", "ui/page.html", "ui/page.js", "ui/verify.js"];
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

/** The page's own scripts. verify.js is the offline command's too and has its own tests; mechanism.js is built from src/. */
const SCRIPTS = ["ui/page.js", "ui/deal.js", "ui/mechanism.js", "ui/name.js"];

test("the page has no inline script, style or handler, and no HTML, eval or worker sink", () => {
  const html = text("ui/page.html");
  assert.doesNotMatch(html, /<style|\sstyle\s*=|\son[a-z]+\s*=|javascript:|<iframe|<object|<embed|<base/i);
  assert.deepEqual([...html.matchAll(/<script\b([^>]*)>([^<]*)<\/script>/g)].map((m) => [m[1].trim(), m[2]]), [['type="module" src="/ui/page.js"', ""]]);
  for (const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) assert.match(m[1], /^(\/ui\/[\w./-]+|#[\w-]+|\/[\w./-]*|https:\/\/github\.com\/maxchichar\/open-arbiter[\w./#-]*)$/, m[1]);
  for (const f of SCRIPTS) {
    const js = text(f).replace(/^[ \t]*\/\/.*$/gm, "");
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|srcdoc|setHTMLUnsafe|parseFromString|createPolicy|new Worker|\beval\(|new Function|\.style\b|setAttribute\(\s*["'](?:style|on)|adoptedStyleSheets|CSSStyleSheet|insertRule|\bstyle:/, f);
  }
});

// ---------- P3 ----------
test("the page only reads five public addresses, and knows nothing of keys that write", () => {
  const js = text("ui/page.js"), all = SCRIPTS.map(text).join("") + text("ui/page.html");
  assert.deepEqual([...new Set([...js.matchAll(/read\((["`])([^"`]+)\1/g)].map((m) => m[2]))].sort(), ["/", "/.well-known/jwks.json", "/v1/audit/checkpoint", "/v1/receipts/${id}"]);
  assert.equal([...js.matchAll(/\bfetch\(/g)].length, 1, "one place that makes requests");
  for (const f of SCRIPTS) assert.doesNotMatch(text(f), /method\s*:|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/, f);
  // The instrument, the hunt, the price rule and the name: nothing that a visitor does there can leave the page.
  for (const f of ["ui/deal.js", "ui/mechanism.js", "ui/name.js"]) assert.doesNotMatch(text(f), /fetch|\bimport\b|https?:|\bopen\(|location|navigator|postMessage/, f);
  assert.doesNotMatch(all, /vk_|bt_|admin|authorization|receipts\/verify|mandate_id|offer_id|caller_origin/i);
});

test("the one receipt number on the page is the owner's example, on a button of its own; no other receipt is named", () => {
  const all = [text("ui/page.html"), ...SCRIPTS.map(text), text("ui/verify.js")].join("\n");
  assert.deepEqual([...all.matchAll(/rct_[\w-]{16}/g)].map((m) => m[0]), ["rct_KF7Qt8z4X2JKeTrT"]);
  assert.match(text("ui/page.html"), /<button type="button" id="example" value="rct_KF7Qt8z4X2JKeTrT"[^>]*>Try an example<\/button>/);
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

test("everything a first visit loads is at most 80 KB compressed, and its style 8 KB", () => {
  const css = gzipSync(bytes("ui/page.css"), { level: 9 }).length;
  assert.ok(css <= 8000, `the style is ${css} bytes`);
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

// ---------- few words, and nothing hidden by it (the owner's second round, 30 Dec 2026) ----------
const words = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const MAIN = () => { const html = text("ui/page.html").replace(/<!--[\s\S]*?-->/g, ""); return html.slice(html.indexOf("<main"), html.indexOf("</main>")); };
/** What shows without opening anything: closed parts keep their summary. */
const unfolded = (html) => html.replace(/(<details>\s*<summary>[^<]*<\/summary>)[\s\S]*?<\/details>/g, "$1");

test("at most 150 words show in main: not counted are labels, buttons, amounts, code, and what is folded away or only for a page without a script", () => {
  const shown = words(unfolded(MAIN()).replace(/<(button|label|pre|noscript|template|svg)\b[\s\S]*?<\/\1>/g, " ").replace(/<p class="sr-only"[\s\S]*?<\/p>/g, " "));
  const counted = shown.split(" ").filter((w) => /\p{L}/u.test(w));
  assert.ok(counted.length > 60 && counted.length <= 150, `${counted.length} words: ${shown}`);
});

test("each screen is one heading of few words, at most one sentence under it, and at most one closed fine print, in the native element", () => {
  const sections = [...MAIN().matchAll(/<section\b[\s\S]*?<\/section>/g)].map((m) => m[0]);
  const headings = sections.map((s) => { const all = [...s.matchAll(/<h([12])[^>]*>([\s\S]*?)<\/h\1>/g)]; assert.equal(all.length, 1); return words(all[0][2]); });
  assert.deepEqual(headings, ["Agree on a price. Keep your limit sealed.", "Now try to find it.", "What it can’t hide.", "Don’t trust it. Check it.", "Every step, chained.", "One call away."]);
  for (const s of sections) {
    assert.ok((s.match(/<details/g) ?? []).length <= 1 && (unfolded(s).match(/<p class="say">/g) ?? []).length <= 1);
    assert.doesNotMatch(s, /<details [^>]*open|<details open/);
    for (const [, name] of s.matchAll(/<summary>([^<]*)<\/summary>/g)) assert.equal(name, "The fine print");
  }
});

test("what must stay visible is never folded: the banner, no money moves, the operator, and every place where a verdict or a warning appears", () => {
  const html = unfolded(text("ui/page.html")), folded = [...MAIN().matchAll(/<details>[\s\S]*?<\/details>/g)].map((m) => m[0]).join(""), js = text("ui/page.js");
  for (const said of ["Demo: no real payment", "Settlement is simulated. No money moves here.", "The operator can see both limits."]) assert.ok(words(html).includes(said), said);
  for (const id of ["result", "key-trouble", "checkpoint", "receipt", "example"]) assert.ok(html.includes(` id="${id}"`) && !folded.includes(` id="${id}"`), `#${id} is folded away`);
  assert.match(words(html), /Leave accept_offer out ?, and let your own code accept after a person agrees\./);
  // The verdict, its reason and the two warnings go to those places and no others.
  assert.match(js, /const box = \$\("result"\);/);
  assert.match(js, /trouble\(\[`\$\{unusable\.length/);
  assert.match(js, /showKeys\(\)\.catch\(\(e\) => \{ trouble\(/);
});

test("nothing on the page claims more than its fine print", () => {
  const said = words(text("ui/page.html")) + SCRIPTS.map(text).join("\n");
  assert.doesNotMatch(said, /nothing is revealed|zero[- ]knowledge|trustless|\bprivate\b|\bsecret(?!’s| itself)\b|impossible to find|unbreakable|guarantee|!(?=["`<\s]*$)/im);
});

test("the opening drawings are right before any script runs: both feet and the price stand on their marks, and the hunt starts knowing nothing but the listing", () => {
  const html = text("ui/page.html"), deal = html.slice(html.indexOf('<div id="deal"'), html.indexOf("<!-- the end of the instrument -->"));
  const [ask, floor, max] = [9_000_000, 8_000_000, 8_640_000], naira = (kobo) => `₦${(kobo / 100).toLocaleString("en-US")}`;
  assert.match(deal, /data-ask="90000"/);
  const { offers: [o] } = resolvePrice({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 24 }, [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]);
  const price = naira(o.total_cents), step = o.unit_step_cents, top = maxFloor(ask, { currency: "NGN" });
  assert.match(deal, new RegExp(`one agreed price of ${price}"`));
  assert.match(deal, new RegExp(`<text class="price"[^>]*>${price}<`));
  assert.match(html, new RegExp(`listed at ${naira(ask)}\\. Each mark on the line is one price step of ${naira(step)}\\.`));
  // The sliders: from ₦72,000 to the highest limit this listing can seal, and past the list price for the buyer.
  const slider = (name) => { const tag = deal.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))[0]; return Object.fromEntries(["min", "max", "step", "value"].map((k) => [k, Number(tag.match(new RegExp(` ${k}="(\\d+)"`))[1]) * 100])); };
  assert.deepEqual(slider("floor"), { min: 7_200_000, max: maxFloor(ask, { currency: "NGN" }), step: 10_000, value: floor });
  assert.deepEqual(slider("max"), { min: 7_200_000, max: 9_120_000, step: 10_000, value: max });
  for (const [name, value] of [["floor", floor], ["max", max]]) assert.match(deal, new RegExp(`data-amount="${name}">${naira(value)}<`));
  // Each mark is found by its amount: one at every step from the sliders' start to their end.
  const marks = [...deal.match(/class="ticks" d="([^"]+)"/)[1].matchAll(/M([\d.]+) \d+v\d+/g)].map((m) => Number(m[1]));
  assert.equal(marks.length, (9_120_000 - 7_200_000) / step + 1);
  const at = (kobo) => { const i = (kobo - 7_200_000) / step; assert.ok(Number.isInteger(i) && i in marks, `${naira(kobo)} has no mark`); return marks[i]; };
  const gaps = marks.slice(1).map((m, i) => m - marks[i]);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.02, "the marks are evenly spaced");
  const foot = (side) => Number(deal.match(new RegExp(`class="limit limit-${side}" transform="translate\\(([\\d.]+) 330\\)"`))[1]);
  const [, pin] = deal.match(/class="pin" d="M([\d.]+) 120V330"/), [, dot] = deal.match(/class="pin-dot" d="M([\d.]+) 330h/);
  assert.deepEqual([foot("l"), foot("r"), Number(pin), Number(dot)], [at(floor), at(max), at(o.total_cents), at(o.total_cents)]);
  assert.match(deal, new RegExp(`class="rise rise-l" d="M${at(floor)} 330L${pin} 120"`));
  assert.match(deal, new RegExp(`class="rise rise-r" d="M${at(max)} 330L${pin} 120"`));
  assert.ok(Math.abs(Number(deal.match(/class="price" x="([\d.]+)%"/)[1]) - pin / 10) < 0.01, "the price stands over the pin");
  // The hunt has the same line. Its band runs from the line's end to the highest limit any listing at this price can seal, and its
  // ring stands in the middle whatever the limit is. No amount but the listing's own is there.
  const hunt = html.slice(html.indexOf('<div id="hunt"'), html.indexOf("<details>", html.indexOf('<div id="hunt"')));
  assert.equal(hunt.match(/class="ticks" d="([^"]+)"/)[1], deal.match(/class="ticks" d="([^"]+)"/)[1]);
  const [, left, width] = hunt.match(/class="known" x="(-?[\d.]+)" y="\d+" width="([\d.]+)"/).map(Number);
  assert.ok(left === -40 && Math.abs(left + width - at(top)) < 0.02, `the band is from ${left} to ${left + width}`);
  assert.match(hunt, /class="limit sealed" transform="translate\(500 60\)"/);
  assert.deepEqual([...new Set(hunt.match(/₦[\d,]+/g))], [naira(top)]);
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
  // What learned() says after the deal above, and after a second one on other terms.
  const step = u;
  const after = (max) => {
    const { offers: [o] } = resolvePrice({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 24 }, [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]);
    return { price: o.total_cents, ...learned({ ask, max, step, top: maxFloor(ask, { currency: "NGN" }), price: o.total_cents }) };
  };
  const one = after(8_640_000), other = after(8_480_000), both = { from: Math.max(one.from, other.from), to: Math.min(one.to, other.to) };
  assert.equal(one.to - one.from, 2 * step);
  assert.equal(both.to - both.from, step, "a second deal really narrows it to one step");
  assert.ok(html.includes(`From a price of ${naira(one.price)}, the buyer can work out that it is above ${naira(one.from)} and at most ${naira(one.to)}: two steps.`));
  assert.ok(html.includes(`can narrow that to one step, above ${naira(both.from)} and at most ${naira(both.to)}. They never narrow it to less.`));
  const base = { NGN: "₦100", USD: "$0.01", EUR: "€0.01", USDC: "0.01 USDC" };
  for (const [code, row] of Object.entries(MECHANISM.currencies)) {
    assert.equal(row.grid_base / 10 ** row.decimals, Number(base[code].replace(/[^\d.]/g, "")), code);
    assert.ok(html.includes(`${code} ${row.decimals} ${base[code]} ${row.id}`), `${code}: ${row.id}`);
  }
  assert.deepEqual(Object.keys(MECHANISM.currencies), Object.keys(base));
});

// ---------- how to use it ----------
const LOCAL = "http://127.0.0.1:8787", PRODUCTION = JSON.parse(readFileSync(new URL("../../sites/oja/environments.json", import.meta.url), "utf8")).production.arbiter_url;
/** The page's commands: [name, text as copied]. */
const commands = (html) => [...html.matchAll(/<code data-from="([^"]+)" data-what="[^"]+">([\s\S]*?)<\/code>/g)].map((m) => [m[1], m[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")]);

test("every command on the page is the quickstart's own, asked of the public arbiter, whole or up to the step that buys, and its warning stands beside MCP", () => {
  const html = text("ui/page.html"), guide = readFileSync(new URL("../../docs/quickstart.md", import.meta.url), "utf8");
  const blocks = Object.fromEntries([...guide.matchAll(/^```\w+ ([\w.-]+)\n([\s\S]*?)^```$/gm)].map((m) => [m[1], m[2].trimEnd()]));
  const shown = commands(html);
  assert.deepEqual(shown.map(([name]) => name), ["deal.mjs", "mandate", "mcp", "start", "run-deal", "catalog", "mcp-negotiate"]);
  for (const [name, code] of shown) {
    // deal.mjs goes on to accept, which is binding: the page stops there, leaves out what only that part needs, and sends the reader to the guide.
    const want = name === "deal.mjs" ? blocks[name].slice(0, blocks[name].indexOf("// Accepting is binding.")).replace('import { writeFileSync } from "node:fs";\n', "").trimEnd() : blocks[name];
    assert.ok(want.length > 10, name);
    assert.equal(code, want.replaceAll(LOCAL, PRODUCTION), `${name} is not what docs/quickstart.md says`);
    assert.equal(code.includes(PRODUCTION), !["start", "run-deal"].includes(name), `${name}: the address`);
    for (const line of code.split("\n")) assert.ok(line.length <= 66, `${name}: a line of ${line.length} characters: ${line}`);
  }
  assert.equal((html.match(/<pre/g) ?? []).length, shown.length + 1, "a command that isn't compared; the one other is the offline check");
  // The warning stands beside MCP, unfolded, in the same way of using it; the reason is in the fine print, before the call by hand.
  const mcp = html.slice(html.indexOf("<h3>MCP</h3>"), html.indexOf("</section>", html.indexOf("<h3>MCP</h3>"))), way = mcp.slice(0, mcp.indexOf("<details>"));
  assert.match(way.replace(/<[^>]+>/g, ""), /Leave accept_offer out, and let your own code accept after a person agrees\./);
  assert.match(words(mcp.slice(way.length, mcp.indexOf('data-from="mcp-negotiate"'))), /Over MCP your model sees the buyer’s token, and a model that holds both can buy by itself\./);
  assert.match(guide, /\*\*Leave `accept_offer` out\*\*, and let your own code accept after a person agrees\./);
  for (const [, anchor] of html.matchAll(/quickstart\.md#([\w-]+)"/g)) {
    assert.ok([...guide.matchAll(/^#+ (.+)$/gm)].some(([, h]) => h.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s/g, "-") === anchor), `the quickstart has no heading #${anchor}`);
  }
});

test("the examples: JavaScript and HTTP ask for the same thing in their own units, within production's limits, and a reader can run every one", () => {
  const html = text("ui/page.html"), code = Object.fromEntries(commands(html)), number = (of, name) => Number(new RegExp(`\\b${name}"?: ?(\\d+)`).exec(code[of])?.[1]);
  const js = { sku: /sku: "([\w-]+)"/.exec(code["deal.mjs"])?.[1], quantity: number("deal.mjs", "quantity"), kobo: number("deal.mjs", "maxTotal") * 100 };
  const http = { sku: /"sku": "([\w-]+)"/.exec(code.mandate)?.[1], quantity: number("mandate", "quantity"), kobo: number("mandate", "max_total_cents") };
  assert.deepEqual(js, http, "the same item, quantity and maximum");
  assert.match(code["deal.mjs"], /maxTotal: \d+, \/\/ naira/);
  assert.ok(code.mandate.includes(`# Kobo: ${http.kobo} is ₦${(http.kobo / 100).toLocaleString("en-US")}.`), "the unit is said beside the number");
  // The arbiter answers the same question from one address only once (invariant 3), so no two examples may ask it.
  const asks = [["deal.mjs", "deliverWithinHours"], ["mandate", "deliver_within_hours"], ["mcp-negotiate", "deliver_within_hours"]].map(([name, hours]) => `${number(name, "quantity")} within ${number(name, hours)}`);
  assert.equal(new Set(asks).size, asks.length, `asked twice: ${asks.join(", ")}`);
  assert.match(code["deal.mjs"], /\/\/ change this to ask again/); assert.match(code.mandate, /Change the hours to ask again\./);
  const { vars } = unstable_readConfig({ config: fileURLToPath(new URL("../wrangler.toml", import.meta.url)), env: "production" }, { hideWarnings: true });
  assert.ok(Math.max(js.quantity, number("mcp-negotiate", "quantity")) <= quantityCap(vars) && asks.length <= mandateCap(vars), "within the limits");
  assert.ok(words(html).includes(`at most ${quantityCap(vars)} units a bid and ${mandateCap(vars)} bids per item a day from one address`), "production's limits are said");
});

test("above each example stands whose catalogue it is; your own arbiter comes second", () => {
  const html = text("ui/page.html"), ways = html.slice(html.indexOf('<div id="ways">'), html.indexOf("<details>", html.indexOf('<div id="ways">')));
  // Inside the block, so that it reads as a comment, but outside what is copied: JSON has no comments.
  const notes = [...ways.matchAll(/<pre><span class="note">(\S+) ([^<]+)\n<\/span><code data-from="([\w.-]+)"/g)].map((m) => m.slice(1));
  const says = "The catalogue is Oja’s demo market; any site can list its own goods.";
  assert.deepEqual(notes, [["//", says, "deal.mjs"], ["#", says, "mandate"], ["//", says, "mcp"]]);
  assert.match(ways, /<p>These ask the public arbiter, <a href="[^"]+quickstart\.md#1-start-an-arbiter">or run your own<\/a>\.<\/p>/);
  assert.doesNotMatch(words(html), /First, start an arbiter|Make your first deals on your own machine/);
});

test("the page asks for all its scripts at once: the preloads are exactly what page.js imports", () => {
  const links = [...text("ui/page.html").matchAll(/<link rel="modulepreload" href="\/ui\/([^"]+)">/g)].map((m) => m[1]).sort();
  assert.deepEqual(links, [...text("ui/page.js").matchAll(/from "\.\/([^"]+)"/g)].map((m) => m[1]).sort());
});

// ---------- the name at the end ----------
test("the name in capitals is for one place, plain without a script, and its drawing is hidden from screen readers", () => {
  const html = text("ui/page.html");
  assert.equal((html.match(/OPENARBITER/g) ?? []).length, 1);
  const name = html.slice(html.indexOf('<div class="name">'), html.indexOf("</footer>"));
  assert.match(name, /<svg viewBox="0 0 1000 170" aria-hidden="true"><text [^>]*>OPENARBITER<\/text><\/svg>\s*<canvas aria-hidden="true"><\/canvas>\s*<button type="button" aria-pressed="false">Pause the movement<\/button>/);
  assert.doesNotMatch(html + text("ui/page.css") + text("ui/page.js"), /class="flow|\.flow\b|flow-(?:back|mid|front|edge|pause)|data-flow/, "the wave version is gone");
});

test("the name only listens: it never stops the page from scrolling", () => {
  const js = text("ui/name.js");
  assert.doesNotMatch(js, /preventDefault|stopPropagation|scrollTo|scrollBy|scrollIntoView|touchAction|overscroll/);
  for (const [, what] of js.matchAll(/addEventListener\("(wheel|touch\w+)"/g)) assert.match(js, new RegExp(`addEventListener\\("${what}", .*\\{ passive: true \\}\\);`), what);
  assert.match(text("ui/page.css"), /\.name canvas\{[^}]*touch-action:pan-y/);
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
