// The Worker's configuration, as wrangler resolves it for a deploy.
import "../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unstable_readConfig } from "wrangler";
import { deployLlmArgs } from "../scripts/deploy.mjs";

const config = new URL("../wrangler.toml", import.meta.url).pathname;
const read = (env) => unstable_readConfig({ config, env }, { hideWarnings: true });
const git = { sha: "a".repeat(40), dirty: false }, created = { hasPlaceholderIds: () => false };

for (const env of ["staging", "production"]) {
  test(`${env}: its own Worker, database and rate limit; the owner's caps; both secrets required; only its own Oja`, () => {
    const c = read(env);
    assert.equal(c.name, `oja-llm-${env}`);
    assert.deepEqual({ ...c.vars }, { ENVIRONMENT: env, SITE_ORIGIN: `https://oja-${env}.openarbiter.workers.dev`, DAILY_USD: "2", ADDRESS_DAILY_USD: "0.20" });
    assert.deepEqual(c.secrets.required, ["PROVIDER_KEY", "IP_SALT"]);
    assert.deepEqual(c.d1_databases.map((d) => [d.binding, d.database_name]), [["DB", `oja-llm-${env}`]]);
    assert.deepEqual(c.ratelimits.map((r) => [r.name, r.simple.limit, r.simple.period]), [["CALLS", 40, 60]]);
    assert.equal(c.preview_urls, false);
    assert.equal(c.observability.enabled, true);
    assert.equal(c.observability.logs.invocation_logs, false);
  });
}

test("nothing is shared between the environments, nor with the arbiter", () => {
  const arbiter = new URL("../../arbiter/wrangler.toml", import.meta.url).pathname;
  const all = [undefined, "staging", "production"].flatMap((env) => [read(env), unstable_readConfig({ config: arbiter, env }, { hideWarnings: true })]);
  for (const of of [(c) => c.ratelimits[0].namespace_id, (c) => c.name]) assert.equal(new Set(all.map(of)).size, all.length);
  const ids = [undefined, "staging", "production"].map((env) => read(env).d1_databases[0].database_id);
  assert.equal(new Set(ids).size, 3);
});

test("no key, salt or other provider address in the file", () => {
  const text = readFileSync(config, "utf8").replace(/#.*$/gm, "");
  assert.doesNotMatch(text, /PROVIDER_KEY\s*=|IP_SALT\s*=|PROVIDER_URL|AIza|AQ\./);
});

test("deploy: a named environment, a created database, a confirmed production; --off is the switch", () => {
  const args = (...argv) => deployLlmArgs(argv, created, git);
  assert.deepEqual(args("staging"), ["deploy", "--env", "staging", "--var", `GIT_SHA:${git.sha}`, "--tag", "a".repeat(12)]);
  assert.deepEqual(args("staging", "--off").slice(-2), ["--var", "DAILY_USD:0"]);
  assert.deepEqual(args("production", "--off", "--confirm-production").slice(-2), ["--var", "DAILY_USD:0"]);
  assert.throws(() => args(), /name an environment/);
  assert.throws(() => args("production"), /--confirm-production/);
  assert.throws(() => args("staging", "--files"), /no pages/);
  assert.throws(() => args("staging", "--of"), /unknown/);
  assert.throws(() => deployLlmArgs(["staging"], { hasPlaceholderIds: () => true }, git), /placeholder/);
});
