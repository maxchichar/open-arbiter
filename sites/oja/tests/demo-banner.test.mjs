// Owner, 2026-12-20: every Oja page says, in a visible banner, that this is a demo with no real payment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const SITE = new URL("../", import.meta.url);
const read = (f) => readFileSync(new URL(f, SITE), "utf8");

test("every page a visitor sees starts with the demo banner, inside the sticky header", () => {
  const pages = readdirSync(SITE).filter((f) => f.endsWith(".html"));
  assert.ok(pages.length >= 2);
  for (const p of pages) {
    assert.match(read(p), /<body>\s*<header class="top">\s*<p class="demo-banner" role="note">Demo: no real payment<\/p>/, p);
    assert.match(read(p), /href="styles\.css"/, p);
  }
  // styles.css is built and minified (design/): from 40rem up the whole header stays in view, on a phone the banner alone.
  // That it is really seen, at every scroll position, is checked in browsers (browser_check.py, design_check.py).
  const css = read("styles.css");
  assert.match(css, /@media \(min-width:40rem\)\{\.top\{[^}]*position:sticky/);
  assert.match(css, /@media not all and \(min-width:40rem\)\{\.demo-banner\{[^}]*position:sticky/);
  const rules = [...css.matchAll(/\.demo-banner\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(rules.length >= 2);
  for (const r of rules) assert.doesNotMatch(r, /display:none|visibility|opacity/);
});
