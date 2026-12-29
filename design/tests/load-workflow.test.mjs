// The load check of a deployed site, on a GitHub runner, so that its times don't depend on anyone's own connection.
import "../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { workflowProblems } from "../../scripts/ci-guards.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("load-check.yml is manual or runs only on a PR that changes it, holds no credential and passes the guards", () => {
  const text = read(".github/workflows/load-check.yml");
  assert.deepEqual(workflowProblems(text), []);
  assert.match(text, /^on:\s*\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(text, /^\s+(push|schedule):/m);
  const paths = text.match(/pull_request:\s*\n\s+paths:\s*\n((?:\s+- .*\n)+)/)?.[1].trim().split(/\n\s*/);
  assert.deepEqual(paths, ['- ".github/workflows/load-check.yml"', '- "design/tests/load_check.py"']);
  assert.doesNotMatch(text, /secrets|token|https?:\/\//i, "no credential, and no address: load_check.py reads them from environments.json");
});

test("it loads all three sites, staging unless production is chosen by hand", () => {
  const text = read(".github/workflows/load-check.yml");
  assert.match(text, /^ +site: \[arbiter, oja, tundolari\]$/m);
  assert.match(text, /^ +fail-fast: false$/m);
  assert.match(text, /^ +options: \[staging, production\]$/m);
  assert.match(text, /^ +LOAD_ENV: \$\{\{ inputs\.where \|\| 'staging' \}\}$/m);
  assert.match(text, /^ +run: python design\/tests\/load_check\.py \$\{\{ matrix\.site \}\}$/m);
  assert.equal((text.match(/\$\{\{\s*inputs\./g) ?? []).length, 1, "the choice goes in as a variable, never into a command");
});

test("load_check.py knows every environment's address of every site", () => {
  const code = read("design/tests/load_check.py");
  assert.ok(existsSync(new URL("../../sites/oja/environments.json", import.meta.url)));
  const oja = JSON.parse(read("sites/oja/environments.json")), shop = JSON.parse(read("sites/tundolari/environments.json"));
  for (const env of ["staging", "production"]) for (const url of [oja[env].arbiter_url, shop[env].oja_page, shop[env].origin]) assert.match(url, /^https:\/\//);
  for (const key of ["arbiter_url", "oja_page", "origin"]) assert.ok(code.includes(`"${key}"`), key);
});
