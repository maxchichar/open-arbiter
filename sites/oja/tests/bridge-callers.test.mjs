// Sprint 1, slice 2 (S1-5, owner 23 Dec): verify_receipt is shared through the bridge with the seller
// storefront's exact origin, per environment. Locally that is the loopback storefront on
// http://localhost:8081 (a different site from Oja on 127.0.0.1:8080); deployed, the build writes each
// environment's bridge_callers from environments.json into js/config.js, and its tripwire checks them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateSigningKey, keyId } from "../../../arbiter/src/crypto.js";
import { buildOja, validateEnvironments, checkBuiltSite } from "../../../scripts/build-oja.mjs";
import * as config from "../js/config.js";
import { registerActions } from "../bridge/bridge-actions.js";

const LOCAL_STOREFRONT = "http://localhost:8081";
const STOREFRONT = "https://tundolari-staging.example.workers.dev";

async function pub() {
  const { publicJwk } = await generateSigningKey();
  return { kid: await keyId(publicJwk), kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
}
async function fixture() {
  return {
    staging: { arbiter_url: "https://open-arbiter-staging.example.workers.dev", bridge_callers: [STOREFRONT], free_model: null, keys: [await pub()] },
    production: { arbiter_url: "https://open-arbiter-production.example.workers.dev", bridge_callers: [], free_model: null, keys: [await pub()] },
  };
}
const shared = () => { const defs = []; registerActions({ register: (d) => defs.push(d) }); return defs; };

test("locally, verify_receipt is shared only with the loopback storefront, from config.js", () => {
  assert.deepEqual(config.BRIDGE_CALLERS, [LOCAL_STOREFRONT]);
  assert.deepEqual(shared().find((d) => d.name === "verify_receipt").callerOrigins, config.BRIDGE_CALLERS);
  assert.deepEqual(shared().find((d) => d.name === "get_market_state").callerOrigins, ["*"], "the catalogue stays shared with every site (owner, 27 Nov)");
});

test("environments.json gives each environment its bridge_callers", () => {
  const envs = JSON.parse(readFileSync(new URL("../environments.json", import.meta.url), "utf8"));
  for (const name of ["staging", "production"]) assert.ok(Array.isArray(envs[name].bridge_callers), name);
});

test("validation: a bridge caller must be an exact public https origin, listed once", async () => {
  const bad = ["*", "http://tundolari.example.workers.dev", "https://localhost:8081", "https://127.0.0.1", "https://tundolari.example.pages.dev/", "https://tundolari.example.pages.dev/shop", "https://u:p@tundolari.example.pages.dev", "not a url"];
  for (const caller of bad) {
    const envs = await fixture();
    envs.staging.bridge_callers = [caller];
    assert.throws(() => validateEnvironments(envs), /bridge_callers/, caller);
  }
  const envs = await fixture();
  envs.staging.bridge_callers = [STOREFRONT, STOREFRONT];
  assert.throws(() => validateEnvironments(envs), /bridge_callers/, "duplicate");
  const missing = await fixture();
  delete missing.production.bridge_callers;
  assert.throws(() => validateEnvironments(missing), /bridge_callers/, "missing");
});

test("the build writes the environment's bridge_callers into config.js, and its tripwire checks them", async () => {
  const envs = await fixture();
  const out = join(mkdtempSync(join(tmpdir(), "oja-callers-")), "oja-staging");
  try {
    await buildOja("staging", { environments: envs, outDir: out });
    const built = readFileSync(join(out, "js", "config.js"), "utf8");
    assert.deepEqual(JSON.parse(built.match(/^export const BRIDGE_CALLERS = (\[[\s\S]*?\]);$/m)[1]), [STOREFRONT]);
    checkBuiltSite(out, envs.staging);
    writeFileSync(join(out, "js", "config.js"), built.replace(STOREFRONT, LOCAL_STOREFRONT));
    assert.throws(() => checkBuiltSite(out, envs.staging), /BRIDGE_CALLERS/);
  } finally {
    rmSync(join(out, ".."), { recursive: true, force: true });
  }
});
