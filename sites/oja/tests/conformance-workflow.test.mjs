// Criterion 6 (docs/rpi/sprint-1/research-plan.md): upstream's conformance check, run on a GitHub runner against
// the published staging and production Oja (.github/workflows/conformance.yml). It checks the deployed sites, not
// the PR's code. Public reads only: no credential, no key, no secrets.*, no upload; actions pinned by SHA; the
// checker comes from agentic-web at the runtime's pin.
import "../../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { workflowProblems } from "../../../scripts/ci-guards.mjs";

const WORKFLOW = new URL("../../../.github/workflows/conformance.yml", import.meta.url);
const lock = JSON.parse(readFileSync(new URL("./runtime-lock.json", import.meta.url), "utf8"));
const text = () => readFileSync(WORKFLOW, "utf8");

test("conformance.yml exists and passes the workflow guards", () => {
  assert.ok(existsSync(WORKFLOW), "missing .github/workflows/conformance.yml");
  assert.deepEqual(workflowProblems(text()), []);
});

test("it runs by hand or on a PR that touches sites/oja or the workflow, never on push or a schedule", () => {
  const t = text();
  assert.match(t, /^on:\s*\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(t, /^\s+(push|schedule|pull_request_target|workflow_run):/m);
  const paths = t.match(/pull_request:\s*\n\s+paths:\s*\n((?:\s+- .*\n)+)/)?.[1].trim().split(/\n\s*/);
  assert.deepEqual(paths, ['- "sites/oja/**"', '- ".github/workflows/conformance.yml"']);
  assert.match(t, /^permissions:\s*\n\s+contents: read\s*$/m);
  assert.doesNotMatch(t, /write-all|: write\b/);
});

test("it checks exactly the published staging and production Oja", () => {
  const sites = [...text().matchAll(/^\s+- (https:\/\/\S+)\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(sites, [
    "https://oja-staging.openarbiter.workers.dev/",
    "https://oja-production.openarbiter.workers.dev/",
  ]);
  assert.match(text(), /fail-fast: false/, "a failing site does not cancel the other");
});

test("the checker is upstream's, from agentic-web at the runtime's pin, with the page check on", () => {
  const t = text();
  const refs = [...t.matchAll(/repository:\s*cognizant-ai-labs\/agentic-web\s*\n\s*ref:\s*([0-9a-f]{40})/g)].map((m) => m[1]);
  assert.deepEqual(refs, [lock.commit]);
  assert.match(t, /test "\$\(git -C \.agentic-web rev-parse HEAD\)" = "[0-9a-f]{40}"/);
  assert.equal(t.match(/rev-parse HEAD\)" = "([0-9a-f]{40})"/)[1], lock.commit);
  assert.match(t, /run: node \.agentic-web\/conformance\/check_site\.mjs "\$\{\{ matrix\.site \}\}" --chrome \/usr\/bin\/google-chrome\s*$/m);
  assert.doesNotMatch(t, /--files-only|--scripted-only|--show-browser|--local-site/, "P1 must run as for judging");
  assert.equal([...t.matchAll(/uses:\s*actions\/checkout@/g)].length, 1, "only agentic-web is checked out");
});

test("no key, credential or install: the real model request is skipped, nothing but the log leaves the runner", () => {
  const t = text();
  assert.doesNotMatch(t, /CONFORMANCE_|API_KEY|secrets|token|password/i);
  assert.doesNotMatch(t, /npm (ci|install)|pip install|playwright/i);
});
