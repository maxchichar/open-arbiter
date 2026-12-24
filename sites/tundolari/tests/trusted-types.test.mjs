// Sprint 1 slice 3: the storefront turns on Trusted Types like Oja, so its own code may not write
// HTML, parse HTML or start a worker except through the runtime's policy (upstream's sink patterns,
// as sites/oja/tests/trusted-types.test.mjs). The runtime copy is checked by Oja's test and the lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("../", import.meta.url));
const SINKS = [
  /\.(?:inner|outer)HTML\s*=(?!\s*trustedHtml\()/g,
  /\.insertAdjacentHTML\([^,]+,(?!\s*trustedHtml\()/g,
  /\.parseFromString\((?!\s*trustedHtml\()/g,
  /new Worker\((?!\s*trustedScriptUrl\()/g,
  /document\.write(?:ln)?\(/g, /\.srcdoc\s*=/g, /\.setHTMLUnsafe\(/g, /\beval\(/g, /new Function\(/g,
];
const own = (dir) => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  if (statSync(p).isDirectory()) return ["runtime", "tests"].includes(name) ? [] : own(p);
  return /\.m?js$/.test(name) ? [p] : [];
});

test("the storefront's own code has no HTML, eval or worker sink", () => {
  const files = own(SITE);
  assert.ok(files.length >= 3, `expected site.js, site-actions.js and js/*.js, found ${files.map((f) => relative(SITE, f))}`);
  const found = files.flatMap((f) => SINKS.flatMap((re) => [...readFileSync(f, "utf8").matchAll(re)].map((m) => `${relative(SITE, f)}: ${m[0]}`)));
  assert.deepEqual(found, []);
});
