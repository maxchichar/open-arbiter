// The assistant is told how many negotiations per item per day the arbiter allows. That number is the
// arbiter's own setting (MANDATES_PER_ITEM_PER_DAY in arbiter/wrangler.toml, per environment): the
// build writes it into js/config.js, and the text in js/market.js takes it from there. It used to say
// "at most 3 times", left over from an old cap, while the arbiter allowed 20.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { unstable_readConfig } from "wrangler";
import { mandateCap } from "../../../arbiter/src/quota.js";
import { buildOja, checkBuiltSite } from "../../../scripts/build-oja.mjs";
import * as config from "../js/config.js";
import { Market } from "../js/market.js";

const TOML = new URL("../../../arbiter/wrangler.toml", import.meta.url).pathname;
const arbiterCap = (env) => mandateCap(unstable_readConfig({ config: TOML, env }, { hideWarnings: true }).vars);
const told = (MarketClass) => new MarketClass({ baseUrl: "https://arb.test" }).getState().how_prices_work.match(/at most (\S+) times per item per day/)?.[1];
const LINE = /^export const NEGOTIATIONS_PER_ITEM_PER_DAY = (\d+);$/m;

test("locally, the assistant is told the cap the local arbiter enforces, from config.js", () => {
  assert.equal(config.NEGOTIATIONS_PER_ITEM_PER_DAY, arbiterCap(undefined));
  assert.equal(told(Market), String(arbiterCap(undefined)));
});

test("each environment's build tells the assistant that environment's cap", async () => {
  assert.deepEqual([arbiterCap("staging"), arbiterCap("production")], [20, 5], "5 on production for the judging period (owner, 2026-12-30)");
  const root = mkdtempSync(join(tmpdir(), "oja-cap-"));
  try {
    for (const env of ["staging", "production"]) {
      const out = await buildOja(env, { outDir: join(root, env) });
      assert.equal(readFileSync(join(out, "js", "config.js"), "utf8").match(LINE)?.[1], String(arbiterCap(env)), env);
      const built = await import(pathToFileURL(join(out, "js", "market.js")).href);
      assert.equal(told(built.Market), String(arbiterCap(env)), env);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("another cap in the arbiter's configuration changes the built text, and the tripwire checks it", async () => {
  const root = mkdtempSync(join(tmpdir(), "oja-cap-"));
  try {
    const toml = join(root, "wrangler.toml");
    const text = readFileSync(TOML, "utf8");
    const at = text.indexOf("[env.staging.vars]");
    writeFileSync(toml, text.slice(0, at) + text.slice(at).replace(/^MANDATES_PER_ITEM_PER_DAY = "\d+"$/m, 'MANDATES_PER_ITEM_PER_DAY = "7"'));
    const envs = JSON.parse(readFileSync(new URL("../environments.json", import.meta.url), "utf8"));
    const out = await buildOja("staging", { outDir: join(root, "out"), arbiterToml: toml });
    const built = await import(pathToFileURL(join(out, "js", "market.js")).href);
    assert.equal(told(built.Market), "7");
    checkBuiltSite(out, envs.staging, 7);
    assert.throws(() => checkBuiltSite(out, envs.staging, 20), /NEGOTIATIONS_PER_ITEM_PER_DAY/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
