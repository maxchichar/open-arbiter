// P1.2 AC-2.3 (M2): every migration stays compatible with the previous Worker version. m2-check.mjs
// runs a previous release's own arbiter tests (from its git tag) against a database migrated to
// HEAD. Run with `npm run test:m2` (it needs the tags, so CI checks out with fetch-depth 0).
import "../isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { msUntilRoom } from "../../scripts/m2-own-tree.mjs";

const SCRIPT = new URL("../../scripts/m2-check.mjs", import.meta.url).pathname;
const FIX = new URL("../fixtures/m2-incompatible/", import.meta.url).pathname;
// Under `node --test`, NODE_TEST_CONTEXT would make the old suite report to this runner and exit 0.
const { NODE_TEST_CONTEXT, ...env } = process.env;
const m2 = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env, timeout: 300_000 });

test("HEAD's migrations: v0.0's own tests pass against the migrated database", () => {
  const r = m2("--ref", "v0.0");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /v0\.0: PASS/);
});

test("negative: a migration that drops a column v0.0 reads is caught", () => {
  const r = m2("--ref", "v0.0", "--extra-migration", `${FIX}drop_listing_title.sql`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /v0\.0: FAIL/);
});

test("negative: an 'additive' column on a table v0.0 inserts positionally is caught", () => {
  const r = m2("--ref", "v0.0", "--extra-migration", `${FIX}add_vendor_column.sql`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /v0\.0: FAIL/);
});

test("default: every release tag and every deployed rollback target is checked", () => {
  const r = m2();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /v0\.0: PASS/);
  assert.match(r.stdout, /v0\.1: PASS/);
  assert.match(r.stdout, /b72389a71434: PASS/, "staging's arbiter commit");
  assert.doesNotMatch(r.stdout, /: FAIL/);
});

// v0.1's arbiter tests also read files outside arbiter/ (README, scripts/, sites/, .githooks, docs/) and
// run git in the repository (M3 CLI, the tracked-file secret scan, the shallow-clone check). The release
// must run as a checkout of its tag, history included, so only the migrations differ.
test("a release whose tests read files outside arbiter/ and use git runs as a checkout of its tag", () => {
  const r = m2("--ref", "v0.1");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /v0\.1: PASS/);
});

test("an unknown ref is a usage error, not a pass", () => {
  assert.equal(m2("--ref", "no-such-tag").status, 2);
});

test("a release's per-minute limit tests begin with room left in the clock minute", () => {
  const at = (s) => Date.parse(`2026-12-25T15:25:${s}Z`);
  assert.equal(msUntilRoom(at("00.000")), 0);
  assert.equal(msUntilRoom(at("40.000")), 0, "exactly 20 s left");
  assert.equal(msUntilRoom(at("55.500")), 4_500, "waits for the next minute");
  assert.equal(msUntilRoom(at("59.999")), 1);
});
