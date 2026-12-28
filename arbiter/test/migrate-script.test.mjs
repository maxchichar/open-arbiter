// migrate:arbiter never applies a migration without a Time Travel bookmark taken in the same run, and
// stops at the first failure. P1.4b applied 0002 and 0003 after a bookmark call that had timed out.
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { migrate } from "../scripts/migrate.mjs";

const BM = "00000008-00000000-00005147-d059aa64bf69756704f8cfa971860caf";
const SCRIPT = new URL("../scripts/migrate.mjs", import.meta.url).pathname;

/** A fake runner: `fail` maps a step to its result; every call is recorded by step. */
function fake(over = {}) {
  const calls = [], recorded = [];
  const results = { bookmark: { status: 0, stdout: JSON.stringify({ bookmark: BM }) }, premigrate: { status: 0, stdout: "" }, apply: { status: 0, stdout: "" }, ...over };
  const run = (step, args) => { calls.push(step); run.args[step] = args; return results[step]; };
  run.args = {};
  return { calls, recorded, opts: { run, record: over.record ?? ((line) => recorded.push(line)), account: "a".repeat(32), log: () => {} }, args: run.args };
}

test("bookmark, then its record, then the premigrate check, then apply", () => {
  const f = fake();
  assert.equal(migrate(["staging"], f.opts), BM);
  assert.deepEqual(f.calls, ["bookmark", "premigrate", "apply"]);
  assert.match(f.recorded[0], new RegExp(`staging ${BM}`));
  assert.deepEqual(f.args.apply.slice(-4), ["open-arbiter-staging", "--env", "staging", "--remote"]);
});

for (const [name, bookmark] of [
  ["the call fails or times out", { status: 1, stdout: "" }],
  ["the call is killed", { status: null, stdout: "" }],
  ["it exits 0 but prints an error", { status: 0, stdout: "ERROR The request to Cloudflare's API timed out." }],
  ["it exits 0 with no id", { status: 0, stdout: "{}" }],
  ["the id is malformed", { status: 0, stdout: JSON.stringify({ bookmark: "latest" }) }],
]) {
  test(`no bookmark, no migration: ${name}`, () => {
    const f = fake({ bookmark });
    assert.throws(() => migrate(["staging"], f.opts), /bookmark/);
    assert.deepEqual(f.calls, ["bookmark"]);
  });
}

test("an unrecorded bookmark or a premigrate finding stops before apply; a failed apply is an error", () => {
  const unrecorded = fake({ record: () => { throw new Error("disk full"); } });
  assert.throws(() => migrate(["staging"], unrecorded.opts), /disk full/);
  assert.deepEqual(unrecorded.calls, ["bookmark"]);
  const finding = fake({ premigrate: { status: 1, stdout: "" } });
  assert.throws(() => migrate(["staging"], finding.opts), /premigrate/);
  assert.deepEqual(finding.calls, ["bookmark", "premigrate"]);
  assert.throws(() => migrate(["staging"], fake({ apply: { status: 1, stdout: "" } }).opts), new RegExp(`apply.*${BM}`));
});

test("refuses without an environment, an account id or a production confirmation; --dry-run applies nothing", () => {
  const f = fake();
  assert.throws(() => migrate([], f.opts), /name an environment/);
  assert.throws(() => migrate(["staging", "--force"], f.opts), /unknown argument/);
  assert.throws(() => migrate(["staging"], { ...f.opts, account: undefined }), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => migrate(["production"], f.opts), /--confirm-production/);
  assert.deepEqual(f.calls, []);
  migrate(["staging", "--dry-run"], f.opts);
  assert.deepEqual(f.calls, ["bookmark", "premigrate"]);
});

test("the deploy and migrate commands exit non-zero when a step fails, so nothing chained after them runs", () => {
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: "" };
  for (const script of [SCRIPT, new URL("../scripts/deploy.mjs", import.meta.url).pathname, new URL("../../scripts/deploy-oja.mjs", import.meta.url).pathname]) {
    const r = spawnSync("bash", ["-c", 'set -euo pipefail; node "$0" nowhere; echo NEXT STEP RAN', script], { env, encoding: "utf8" });
    assert.notEqual(r.status, 0, script);
    assert.doesNotMatch(r.stdout, /NEXT STEP RAN/);
  }
});
