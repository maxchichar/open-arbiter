// P1.1 AC-1.2: `npm run deploy:arbiter` refuses to run without a named environment.
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { deployArgs } from "../scripts/deploy.mjs";

const SCRIPT = new URL("../scripts/deploy.mjs", import.meta.url).pathname;
const REAL = { staging: false, production: false }; // per environment: are its ids still placeholders?
const ids = (placeholders) => ({ hasPlaceholderIds: (env) => placeholders[env] });

test("no environment, an unknown one or the empty top level is refused", () => {
  for (const argv of [[], [""], ["dev"], ["--env", "staging"], ["Staging"], ["staging", "production"]]) {
    assert.throws(() => deployArgs(argv, ids(REAL)), /staging\|production/, JSON.stringify(argv));
  }
});

test("staging deploys with --env staging", () => {
  assert.deepEqual(deployArgs(["staging"], ids(REAL)), ["deploy", "--env", "staging"]);
  assert.deepEqual(deployArgs(["staging", "--dry-run"], ids(REAL)), ["deploy", "--env", "staging", "--dry-run"]);
});

test("production needs --confirm-production (owner approval A3 is still required; this only stops slips)", () => {
  assert.throws(() => deployArgs(["production"], ids(REAL)), /--confirm-production/);
  assert.deepEqual(deployArgs(["production", "--confirm-production"], ids(REAL)), ["deploy", "--env", "production"]);
  assert.deepEqual(deployArgs(["production", "--dry-run"], ids(REAL)), ["deploy", "--env", "production", "--dry-run"], "a dry run uploads nothing");
});

test("unknown flags are refused rather than passed to wrangler", () => {
  assert.throws(() => deployArgs(["staging", "--env", "production"], ids(REAL)), /unknown/);
  assert.throws(() => deployArgs(["staging", "--x-provision"], ids(REAL)), /unknown/);
});

test("an environment whose ids are still placeholders is refused, except for a dry run", () => {
  const placeholders = { staging: true, production: true };
  assert.throws(() => deployArgs(["staging"], ids(placeholders)), /placeholder/);
  assert.deepEqual(deployArgs(["staging", "--dry-run"], ids(placeholders)), ["deploy", "--env", "staging", "--dry-run"]);
});

test("the CLI exits 2 without an environment, before starting wrangler", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", env: { ...process.env, PATH: "" } });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /staging\|production/);
});

test("the checked-in wrangler.toml still has placeholder ids (resources are created at approval A1/A3)", async () => {
  const { tomlPlaceholders } = await import("../scripts/deploy.mjs");
  const p = tomlPlaceholders();
  assert.equal(typeof p.hasPlaceholderIds("staging"), "boolean");
  assert.equal(typeof p.hasPlaceholderIds("production"), "boolean");
});

// P1.6: every deploy records its git commit, as the GIT_SHA var (/health, log lines) and the version tag.
test("a deploy passes the git commit as GIT_SHA and as the version tag", () => {
  const sha = "6fe6ff5b07fe2a7274e50782f0ea6cbdeeae29b1";
  assert.deepEqual(deployArgs(["staging"], ids(REAL), { sha, dirty: false }),
    ["deploy", "--env", "staging", "--var", `GIT_SHA:${sha}`, "--tag", sha.slice(0, 12)]);
  assert.deepEqual(deployArgs(["staging"], ids(REAL), { sha, dirty: true }).slice(3),
    ["--var", `GIT_SHA:${sha}-dirty`, "--tag", `${sha.slice(0, 12)}-dirty`], "a dirty tree is marked, not hidden");
  assert.throws(() => deployArgs(["staging"], ids(REAL), { sha: "not-a-sha", dirty: false }), /git commit/);
});

test("every key pinned for the environment goes to the Worker as ARBITER_VERIFY_KEYS", () => {
  const key = { kid: "k", kty: "EC", crv: "P-256", x: "x", y: "y" };
  const old = { ...key, kid: "old", retired_at: "2026-12-20T18:00:00Z" };
  const keys = { staging: [old, key], production: [] };
  const args = (env) => deployArgs([env, "--dry-run"], ids(REAL), null, (e) => keys[e]);
  assert.deepEqual(args("staging").slice(-2), ["--var", `ARBITER_VERIFY_KEYS:${JSON.stringify([old, key])}`]);
  assert.ok(!args("production").includes("--var"));
});
