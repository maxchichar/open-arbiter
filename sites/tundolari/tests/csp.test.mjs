// Sprint 1 slice 3: the storefront's page CSP is Oja's (invariant 13), with exactly two changes:
// connect-src and frame-src gain Oja's origin (the partner's files, then its bridge frame), and
// connect-src has no arbiter (S1-4). The browser half, 0 violations on both sites with the Oja
// bridge frame included, is tests/cross_site_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const SITE = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, SITE), "utf8");
const OJA_ORIGIN = "http://127.0.0.1:8080";

function parseHeaders(text) {
  const rules = {};
  let current = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { current = rules[line.trim()] = {}; continue; }
    const i = line.indexOf(":");
    current[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return rules;
}
const directives = (csp) => Object.fromEntries(csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
  const [name, ...values] = d.split(/\s+/);
  return [name, values];
}));
const rules = () => parseHeaders(read("_headers"));
const PAGES = ["/", "/index.html"];

async function runtimeStyleHash() {
  const { PRESENTATION_CSS } = await import("../runtime/cruse-render.js");
  const m = read("runtime/ui.js").match(/const BASE_CSS = PRESENTATION_CSS \+ `([\s\S]*?)`;/);
  assert.ok(m && !m[1].includes("${"), "BASE_CSS not found or not static in runtime/ui.js");
  const css = PRESENTATION_CSS + new Function(`return \`${m[1]}\`;`)();
  return `'sha256-${createHash("sha256").update(css, "utf8").digest("base64")}'`;
}

test("every page gets the same CSP, strict for scripts and locked down elsewhere", async () => {
  const r = rules();
  const csp = r["/"]?.["content-security-policy"];
  assert.ok(csp, "no Content-Security-Policy for / in _headers");
  for (const p of PAGES) assert.equal(r[p]?.["content-security-policy"], csp, `${p} differs`);
  const d = directives(csp);
  assert.deepEqual(d["default-src"], ["'none'"]);
  assert.deepEqual(d["script-src"], ["'self'"]);
  assert.deepEqual(d["object-src"], ["'none'"]);
  assert.deepEqual(d["base-uri"], ["'none'"]);
  assert.deepEqual(d["frame-ancestors"], ["'none'"]);
  assert.deepEqual(d["form-action"], ["'self'"]);
  assert.deepEqual(d["worker-src"], ["'self'"]);
  assert.deepEqual(d["img-src"], ["'self'"]);
  assert.deepEqual(d["font-src"], ["'self'"], "the page's own two font files (owner, 2026-12-25), from nowhere else");
  assert.deepEqual(d["style-src-elem"].sort(), ["'self'", await runtimeStyleHash()].sort());
  assert.deepEqual(d["style-src-attr"], ["'unsafe-inline'"]);
  assert.deepEqual(d["require-trusted-types-for"], ["'script'"]);
  assert.deepEqual(d["trusted-types"], ["agentify-website"]);
  for (const name of ["script-src", "style-src-elem", "connect-src", "frame-src"]) {
    for (const bad of ["'unsafe-eval'", "'unsafe-inline'", "*", "https:", "http:", "data:", "blob:"]) {
      assert.ok(!(d[name] || []).includes(bad), `${name} must not allow ${bad}`);
    }
  }
});

test("frame-src is exactly Oja (its bridge frame); connect-src is Oja's page CSP set with Oja in place of the arbiter", async () => {
  const d = directives(rules()["/"]["content-security-policy"]);
  assert.deepEqual(d["frame-src"], [OJA_ORIGIN]);
  const { API_KEY_PROVIDERS } = await import("../runtime/ui.js");
  const { OtariConnect } = await import("../runtime/otari-connect.js");
  const { OpenRouterConnect } = await import("../runtime/openrouter-connect.js");
  const manifest = JSON.parse(read("agent-manifest.json"));
  const expected = new Set(["'self'", OJA_ORIGIN,
    ...API_KEY_PROVIDERS.map((p) => new URL(p.router).origin),
    ...[OtariConnect.TOKEN_URL, OtariConnect.EU_TOKEN_URL, OpenRouterConnect.KEYS_URL].map((u) => new URL(u).origin),
    ...[manifest.llm_router?.base_url, manifest.llm_router?.byok_router].filter(Boolean).map((u) => new URL(u).origin)]);
  assert.deepEqual(new Set(d["connect-src"]), expected);
  assert.ok(!d["connect-src"].includes("http://localhost:8787"), "no arbiter (S1-4)");
});

test("the bridge can be framed but runs only this site's scripts, with Trusted Types", () => {
  const d = directives(rules()["/bridge/*"]?.["content-security-policy"] || "");
  assert.deepEqual(d["script-src"], ["'self'"]);
  assert.equal(d["frame-ancestors"], undefined);
  assert.equal(d["font-src"], undefined, "the bridge shows no text");
  assert.deepEqual(d["require-trusted-types-for"], ["'script'"]);
  assert.deepEqual(d["trusted-types"], ["agentify-website"]);
});

test("the public agent files send CORS *, and the coded-tool worker keeps the skill's CSP", () => {
  const r = rules();
  for (const p of ["/agent-manifest.json", "/tundolari_shop.network.json", "/links.json", "/agent-mcp.json", "/.well-known/*"]) {
    assert.equal(r[p]?.["access-control-allow-origin"], "*", p);
  }
  assert.equal(r["/runtime/sandbox-worker.js"]["content-security-policy"], "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
});

test("the storefront's HTML has no inline script, event handler or style attribute", () => {
  for (const f of ["index.html", "404.html", "bridge/action-bridge.html"]) {
    const html = read(f);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${f}: inline <script>`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${f}: inline event handler`);
    assert.doesNotMatch(html, /\sstyle\s*=/i, `${f}: style attribute`);
  }
});
