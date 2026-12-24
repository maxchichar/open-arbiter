// Sprint 1 slice 3: the storefront's runtime/ is the same unedited upstream copy as Oja's (invariant 6),
// checked against Oja's lock, so one re-pin (scripts/runtime-lock.mjs) covers both sites.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RUNTIME = fileURLToPath(new URL("../runtime/", import.meta.url));
const lock = JSON.parse(readFileSync(new URL("../../oja/tests/runtime-lock.json", import.meta.url), "utf8"));
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? walk(p) : [relative(RUNTIME, p).split("\\").join("/")];
});

test("runtime/ is exactly the locked upstream copy Oja uses: same files, same bytes", () => {
  const actual = Object.fromEntries(walk(RUNTIME).sort().map((f) => [f, createHash("sha256").update(readFileSync(join(RUNTIME, f))).digest("hex")]));
  const missing = Object.keys(lock.files).filter((f) => !(f in actual));
  const extra = Object.keys(actual).filter((f) => !(f in lock.files));
  const changed = Object.keys(lock.files).filter((f) => f in actual && actual[f] !== lock.files[f]);
  assert.deepEqual({ missing, extra, changed }, { missing: [], extra: [], changed: [] });
});
