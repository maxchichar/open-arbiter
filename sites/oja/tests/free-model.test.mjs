// Oja's free model, paid for by the site (docs/rpi/llm-proxy/plan.md): the network's model, the build, the policy and
// what the page says. The proxy itself is llm-proxy/test/; the page in a browser is free_model_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API_KEY_PROVIDERS } from "../runtime/ui.js";
import { MODEL } from "../../../llm-proxy/src/wire.js";
import { buildOja, checkBuiltSite, directives, parseHeaders, validateEnvironments } from "../../../scripts/build-oja.mjs";
import * as guard from "../js/provider-guard.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const envs = () => JSON.parse(read("../environments.json"));
const FREE = "https://oja-llm.example.workers.dev", PAGES_WITH_CHAT = ["/", "/index.html"];

async function built(change, check) {
  const work = mkdtempSync(join(tmpdir(), "oja-free-")), environments = envs();
  change(environments.staging);
  try {
    const dir = await buildOja("staging", { environments, outDir: join(work, "site") }), file = (p) => readFileSync(join(dir, p), "utf8");
    await check({ dir, env: environments.staging, manifest: JSON.parse(file("agent-manifest.json")), policy: (rule) => directives(parseHeaders(file("_headers"))[rule]["content-security-policy"])["connect-src"], file });
  } finally { rmSync(work, { recursive: true }); }
}

test("the network names the model that answers without a key; every key still gets its own provider's model", async () => {
  assert.equal(JSON.parse(read("../oja_market.network.json")).llm_config.model_name, MODEL);
  for (const p of API_KEY_PROVIDERS) assert.ok(p.model, `${p.name} has no model of its own, so it would be sent ${MODEL}`);
  assert.equal(API_KEY_PROVIDERS.find((p) => p.name === "Otari").model, "alibaba/qwen3.8-flash");
});

test("built with a free model: the manifest says who pays, a visitor's key goes where it went, and only the page with the chat may call it", async () => {
  const before = JSON.parse(read("../agent-manifest.json")).llm_router;
  await built((env) => { env.free_model = FREE; }, ({ manifest, policy }) => {
    assert.deepEqual(manifest.llm_router, { ...before, base_url: `${FREE}/v1`, publisher_funded: true });
    assert.equal(manifest.llm_router.byok_router, "https://api.otari.ai/api/v1");
    const plain = directives(parseHeaders(read("../_headers"))["/"]["content-security-policy"])["connect-src"].length;
    for (const rule of PAGES_WITH_CHAT) assert.deepEqual([policy(rule).length, policy(rule).filter((o) => o === FREE).length], [plain + 1, 1], rule);
    for (const rule of ["/vendor", "/vendor.html", "/bridge/*"]) assert.ok(!policy(rule).includes(FREE), `${rule} calls no model`);
  });
});

test("built without one: the manifest's router and the policy are as they were", async () => {
  await built((env) => { env.free_model = null; }, ({ manifest, policy, file }) => {
    assert.deepEqual(manifest.llm_router, JSON.parse(read("../agent-manifest.json")).llm_router);
    assert.equal(policy("/").length, directives(parseHeaders(read("../_headers"))["/"]["content-security-policy"])["connect-src"].length);
    assert.doesNotMatch(file("_headers") + file("agent-manifest.json"), /oja-llm|publisher_funded/);
  });
});

test("the build refuses a site whose manifest and policy disagree about it", async () => {
  await built((env) => { env.free_model = FREE; }, ({ dir, env, file }) => {
    for (const [name, from, to] of [["_headers", ` ${FREE}`, ""], ["agent-manifest.json", '"publisher_funded": true', '"publisher_funded": false'], ["agent-manifest.json", `${FREE}/v1`, "https://other.example/v1"]]) {
      const good = file(name);
      writeFileSync(join(dir, name), good.replace(from, to));
      assert.throws(() => checkBuiltSite(dir, env), /free model/, `${name}: ${from}`);
      writeFileSync(join(dir, name), good);
    }
    checkBuiltSite(dir, env);
    assert.throws(() => checkBuiltSite(dir, { ...env, free_model: null }), /free model/, "a site that shouldn't have one");
  });
});

test("environments: a free model is null or a bare public https origin, never the arbiter's, never shared", () => {
  validateEnvironments(envs());
  for (const bad of ["http://x.example", "https://127.0.0.1", `${FREE}/v1`, `${FREE}/`, "x", 5, undefined, envs().staging.arbiter_url]) {
    const e = envs();
    e.staging.free_model = bad;
    assert.throws(() => validateEnvironments(e), /free_model/, String(bad));
  }
  const e = envs();
  e.staging.free_model = e.production.free_model = FREE;
  assert.throws(() => validateEnvironments(e), /free_model/);
});

test("staging's free model is staging's own Worker; production has none until its own list", () => {
  assert.equal(envs().staging.free_model, "https://oja-llm-staging.openarbiter.workers.dev");
  assert.equal(envs().production.free_model, null);
});

test("the page says who reads the messages: with the free model this site's server and Google, with a key the provider", async () => {

  const { AssistantMount } = await import("../site.js"), note = { textContent: "as in the page" }, doc = { querySelector: (q) => (q === ".assistant-note" ? note : null) };
  AssistantMount.sayWhoPays({ publisherFundedLLM: false }, doc);
  assert.equal(note.textContent, "as in the page");
  AssistantMount.sayWhoPays({ publisherFundedLLM: true }, doc);
  for (const says of [/free/i, /this site's server/, /Google/, /maximum you type/, /doesn't (keep|store)/, /Sellers never see it/, /15 seconds/, /your own key/, /You confirm every bid and every purchase/]) assert.match(note.textContent, says);
});

test("the settings don't call the free model's own address blocked", () => {
  const page = "https://oja.example/";
  assert.equal(guard.blockedProviderOrigin(`${FREE}/v1`, page), FREE);
  guard.allowRouter(`${FREE}/v1`);
  assert.equal(guard.blockedProviderOrigin(`${FREE}/v1`, page), null);
  assert.doesNotThrow(() => guard.allowRouter(undefined));
});
