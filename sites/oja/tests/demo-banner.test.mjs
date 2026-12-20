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
  const css = read("styles.css");
  assert.match(css, /^\.top \{[^}]*position: sticky/m);
  assert.doesNotMatch(css.match(/^\.demo-banner \{[^}]*\}/m)?.[0] ?? "display: none", /display: none|visibility/);
});
