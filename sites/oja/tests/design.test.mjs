// The restyled Oja (docs/rpi/design-overhaul/plan.md): what can be checked without a browser. How it looks and works
// in Chromium, Firefox and WebKit is tests/design_check.py; its colours, fonts and CSS size are design/tests/design.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { DEFAULT_ARBITER_URL } from "../js/config.js";
import { buildOja, checkBuiltSite } from "../../../scripts/build-oja.mjs";
import { sitePaths } from "../../../scripts/check-headers.mjs";

const SITE = new URL("../", import.meta.url), REPO = new URL("../../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, SITE), "utf8");
const PAGES = readdirSync(SITE).filter((f) => f.endsWith(".html"));
const badge = (html) => html.match(/<a class="arbiter-badge" href="([^"]*)"><img src="([^"]*)" alt="" width="48" height="48"><span>Prices by <strong>OpenArbiter<\/strong><\/span><\/a>/);

test("the market has the badge: OpenArbiter's own seal, leading to the arbiter this page uses", () => {
  const b = badge(read("index.html"));
  assert.ok(b, "no badge, or it says something else");
  assert.equal(b[1], `${new URL(DEFAULT_ARBITER_URL).origin}/`);
  assert.ok(readFileSync(new URL(b[2], SITE)).equals(readFileSync(new URL("brand/openarbiter-seal.svg", REPO))), "the seal is not the brand's file, byte for byte");
});

test("a built site's badge leads to its own arbiter, and no page names a local address", async () => {
  const work = mkdtempSync(join(tmpdir(), "oja-design-"));
  try {
    const envs = JSON.parse(read("environments.json"));
    for (const name of ["staging", "production"]) {
      const dir = await buildOja(name, { outDir: join(work, name) });
      const html = Object.fromEntries(PAGES.map((p) => [p, readFileSync(join(dir, p), "utf8")]));
      assert.equal(badge(html["index.html"])?.[1], `${envs[name].arbiter_url}/`, name);
      for (const [p, h] of Object.entries(html)) assert.doesNotMatch(h, /localhost|127\.0\.0\.1/, `${name}: ${p}`);
      // The build's own check notices a badge that leads elsewhere.
      writeFileSync(join(dir, "index.html"), html["index.html"].replace(`href="${envs[name].arbiter_url}/"`, 'href="https://example.com/"'));
      assert.throws(() => checkBuiltSite(dir, envs[name]), /badge/);
    }
  } finally { rmSync(work, { recursive: true }); }
});

test("every page starts with the banner, then a skip link to its main part", () => {
  for (const p of PAGES) {
    assert.match(read(p), /<p class="demo-banner" role="note">Demo: no real payment<\/p>\s*<a class="skip" href="#main">Skip to the content<\/a>/, p);
    assert.equal(read(p).match(/<main\b[^>]*\bid="main"/g)?.length, 1, p);
  }
});

test("every page loads its heading font early, from this site", () => {
  for (const p of PAGES) {
    const preload = read(p).match(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin>/);
    assert.ok(preload, `${p}: no preload`);
    assert.ok(read("styles.css").includes(preload[1]), `${p}: ${preload[1]} is not in styles.css, so it would load twice or for nothing`);
    readFileSync(new URL(preload[1], SITE));
    assert.doesNotMatch(read(p), /fonts\.g(oogleapis|static)\.com/, p);
  }
});

test("the header check covers the new files, and the fonts' licences are published with them", () => {
  const { paths } = sitePaths("oja");
  const fonts = readdirSync(new URL("fonts/", SITE));
  for (const f of ["/styles.css", "/assistant.css", "/brand/openarbiter-seal.svg", ...fonts.map((f) => `/fonts/${f}`)]) assert.ok(paths.includes(f), f);
  assert.equal(fonts.filter((f) => f.endsWith(".woff2")).length, 2);
  assert.equal(fonts.filter((f) => f.endsWith("-OFL.txt")).length, 2);
});

test("a first visit's own files stay within 95 KB, compressed", () => {
  // The scripts the page starts with, and every script they import; runtime/ is upstream's and counted apart.
  const seen = new Set(["index.html", "styles.css", "assistant.css", "favicon.svg", "brand/openarbiter-seal.svg", "agent-manifest.json", "oja_market.network.json", "site-actions.js",
    ...readdirSync(new URL("fonts/", SITE)).filter((f) => f.endsWith(".woff2")).map((f) => `fonts/${f}`)]);
  const follow = (f) => {
    if (seen.has(f) || f.startsWith("runtime/")) return;
    seen.add(f);
    for (const [, to] of read(f).matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+\.js)"/g)) follow(new URL(to, new URL(f, "http://x/")).pathname.slice(1));
  };
  for (const [, src] of read("index.html").matchAll(/<script type="module" src="([^"]+)"/g)) follow(src);
  assert.ok(seen.size >= 15, [...seen].join(" "));
  const size = [...seen].reduce((n, f) => { const b = readFileSync(new URL(f, SITE)); return n + (f.endsWith(".woff2") ? b.length : brotliCompressSync(b).length); }, 0) / 1024;
  assert.ok(size <= 95, `${size.toFixed(1)} KB`);
});
