// The restyled storefront (docs/rpi/design-overhaul/plan.md): what can be checked without a browser. How it looks and
// works in Chromium, Firefox and WebKit is tests/design_check.py; its colours and fonts are design/tests/design.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { DEFAULT_ARBITER_URL } from "../../oja/js/config.js";
import { buildTundolari, checkBuiltStorefront } from "../../../scripts/build-tundolari.mjs";
import { sitePaths } from "../../../scripts/check-headers.mjs";

const SITE = new URL("../", import.meta.url), REPO = new URL("../../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, SITE), "utf8");
const json = (p) => JSON.parse(readFileSync(new URL(p, REPO), "utf8"));
const badge = (html) => html.match(/<a class="arbiter-badge" href="([^"]*)"><img src="([^"]*)" alt="" width="48" height="48"><span>Prices by <strong>OpenArbiter<\/strong><\/span><\/a>/);

test("the storefront has the badge: OpenArbiter's own seal, leading to the arbiter that Oja uses", () => {
  const b = badge(read("index.html"));
  assert.ok(b, "no badge, or it says something else");
  assert.equal(b[1], `${new URL(DEFAULT_ARBITER_URL).origin}/`);
  assert.ok(readFileSync(new URL(b[2], SITE)).equals(readFileSync(new URL("brand/openarbiter-seal.svg", REPO))), "the seal is not the brand's file, byte for byte");
});

test("a built storefront's badge leads to its own environment's arbiter; the build refuses any other", async () => {
  const work = mkdtempSync(join(tmpdir(), "tundolari-design-"));
  try {
    const envs = json("sites/tundolari/environments.json"), oja = json("sites/oja/environments.json");
    for (const name of ["staging", "production"]) {
      const dir = await buildTundolari(name, { outDir: join(work, name) }), file = join(dir, "index.html");
      const html = readFileSync(file, "utf8"), want = `${oja[name].arbiter_url}/`;
      assert.equal(badge(html)?.[1], want, name);
      const other = `${oja[name === "staging" ? "production" : "staging"].arbiter_url}/`;
      for (const wrong of ["https://example.com/", other]) {
        writeFileSync(file, html.replace(`href="${want}"`, `href="${wrong}"`));
        await assert.rejects(() => checkBuiltStorefront(dir, envs[name], oja[name].arbiter_url), /badge/, `${name}: ${wrong}`);
      }
    }
  } finally { rmSync(work, { recursive: true }); }
});

test("the page starts with the banner, then a skip link to its main part; the not-found page has the banner too", () => {
  for (const p of ["index.html", "404.html"]) assert.match(read(p), /<body>\s*<header class="top">\s*<p class="demo-banner" role="note">Demo: no real payment<\/p>/, p);
  assert.match(read("index.html"), /Demo: no real payment<\/p>\s*<a class="skip" href="#main">Skip to the content<\/a>/);
  assert.equal(read("index.html").match(/<main\b[^>]*\bid="main"/g)?.length, 1);
  // styles.css is built (design/): from 40rem up the whole header stays in view, on a phone the banner alone.
  const css = read("styles.css");
  assert.match(css, /@media \(min-width:40rem\)\{\.top\{[^}]*position:sticky/);
  assert.match(css, /@media not all and \(min-width:40rem\)\{\.demo-banner\{[^}]*position:sticky/);
  for (const [, r] of css.matchAll(/\.demo-banner\{([^}]*)\}/g)) assert.doesNotMatch(r, /display:none|visibility|opacity/);
});

test("the page loads its heading font early, from this site; the not-found page finds its styles from any address", () => {
  const preload = read("index.html").match(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin>/);
  assert.ok(preload, "no preload");
  assert.ok(read("styles.css").includes(preload[1]), `${preload[1]} is not in styles.css, so it would load twice or for nothing`);
  assert.match(read("404.html"), /<link rel="stylesheet" href="\/styles\.css">/);
  for (const p of ["index.html", "404.html"]) assert.doesNotMatch(read(p), /fonts\.g(oogleapis|static)\.com/, p);
});

test("the header check covers the new files, and the fonts' licences are published with them", () => {
  const { paths } = sitePaths("tundolari");
  const fonts = readdirSync(new URL("fonts/", SITE));
  for (const f of ["/styles.css", "/assistant.css", "/brand/openarbiter-seal.svg", ...fonts.map((f) => `/fonts/${f}`)]) assert.ok(paths.includes(f), f);
  assert.deepEqual(fonts.sort(), ["Fraunces-OFL.txt", "Fraunces.woff2", "WorkSans-OFL.txt", "WorkSans.woff2"]);
});

test("a first visit's own files stay within 75 KB, compressed", () => {
  // The scripts the page starts with, and every script they import; runtime/ is upstream's and counted apart.
  const seen = new Set(["index.html", "styles.css", "assistant.css", "favicon.svg", "brand/openarbiter-seal.svg", "agent-manifest.json", "tundolari_shop.network.json", "site-actions.js",
    ...readdirSync(new URL("fonts/", SITE)).filter((f) => f.endsWith(".woff2")).map((f) => `fonts/${f}`)]);
  const follow = (f) => {
    if (seen.has(f) || f.startsWith("runtime/")) return;
    seen.add(f);
    for (const [, to] of read(f).matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+\.js)"/g)) follow(new URL(to, new URL(f, "http://x/")).pathname.slice(1));
  };
  for (const [, src] of read("index.html").matchAll(/<script type="module" src="([^"]+)"/g)) follow(src);
  assert.ok(seen.size >= 13, [...seen].join(" "));
  const size = [...seen].reduce((n, f) => { const b = readFileSync(new URL(f, SITE)); return n + (f.endsWith(".woff2") ? b.length : brotliCompressSync(b).length); }, 0) / 1024;
  assert.ok(size <= 75, `${size.toFixed(1)} KB`);
});
