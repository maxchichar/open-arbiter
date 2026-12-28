// Sprint 1 slice 4: the deployed two-site check runs on a GitHub runner only when started by hand, reads
// the two staging sites and nothing else, and passes the repository's workflow guards (no credential,
// no secrets, no upload, actions pinned by SHA).
import "../../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workflowProblems } from "../../../scripts/ci-guards.mjs";

const FILE = new URL("../../../.github/workflows/cross-site.yml", import.meta.url);
const text = () => readFileSync(FILE, "utf8");
const envs = JSON.parse(readFileSync(new URL("../environments.json", import.meta.url), "utf8"));

test("cross-site.yml passes the workflow guards", () => {
  assert.deepEqual(workflowProblems(text(), "cross-site.yml"), []);
});

test("it runs only on workflow_dispatch, read-only, in Chrome, Firefox and WebKit", () => {
  const t = text();
  assert.match(t, /^on:\n  workflow_dispatch:\n\n/m);
  assert.doesNotMatch(t, /^\s+(push|pull_request|schedule)\b/m);
  assert.match(t, /^permissions:\n  contents: read\n/m);
  assert.match(t, /browser: \[chromium, firefox, webkit\]/);
  assert.match(t, /fail-fast: false/);
});

test("it checks exactly the staging storefront and staging Oja, never production", () => {
  const t = text();
  assert.ok(t.includes(`SHOP_URL: ${envs.staging.origin}\n`));
  assert.ok(t.includes(`OJA_URL: ${new URL(envs.staging.oja_page).origin}\n`));
  assert.doesNotMatch(t, /production/);
  assert.doesNotMatch(t, /secrets|token|password|API_KEY|wrangler|\bdeploy\b/i);
});

test("its conformance job runs upstream's checker at the pinned commit on the staging storefront only", () => {
  const t = text();
  const lock = JSON.parse(readFileSync(new URL("../../oja/tests/runtime-lock.json", import.meta.url), "utf8"));
  assert.equal((t.match(new RegExp(lock.commit, "g")) || []).length, 2, "the checkout ref and the rev-parse test name the pin");
  assert.ok(t.includes(`run: node .agentic-web/conformance/check_site.mjs "${envs.staging.origin}/" --chrome /usr/bin/google-chrome\n`));
  assert.equal((t.match(/check_site\.mjs/g) || []).length, 1);
});
