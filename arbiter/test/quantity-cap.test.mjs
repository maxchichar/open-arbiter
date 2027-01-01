// Owner, 30 Dec 2026: one bid may ask for at most MAX_QUANTITY_PER_MANDATE units (10 in every environment of
// wrangler.toml, whose listings are all demo listings), so that one deal can't empty a listing. Over it: 422
// quantity_over_limit, before anything is written. It protects the demo's stock, not prices (ADR 0001).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";
import worker from "../src/index.js";
import { Arbiter } from "../src/core.js";
import { LIMITS } from "../src/mechanism.js";
import { generateSigningKey, sha256Hex } from "../src/crypto.js";
import { memoryD1 } from "./sqlite-d1.mjs";

const TOML = fileURLToPath(new URL("../wrangler.toml", import.meta.url));
const BID = { sku: "rice-50kg", quantity: 1, max_total_cents: 900_000_000, deliver_within_hours: 48 };

async function setup(extra = {}) {
  const { privateJwk } = await generateSigningKey();
  const DB = memoryD1();
  const arb = new Arbiter(DB, { signingJwk: privateJwk });
  const v = await arb.createVendor({ name: "V" });
  await arb.upsertListing(await arb.vendorByKey(v.api_key), { sku: BID.sku, title: "Rice", unit: "bag", ask_cents: 90_000, floor_cents: 78_000, delivery_hours: 24, stock: 20_000 });
  return { DB, ADMIN_TOKEN: "a", BUYER_SALT: "s", ENVIRONMENT: "staging", IP_LIMIT_PER_60S: "100000", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk), ...extra };
}
async function call(env, method, path, body, token) {
  const r = await worker.fetch(new Request(`https://arb.test${path}`, {
    method, headers: { "cf-connecting-ip": "192.0.2.10", "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);
  return { status: r.status, body: await r.json() };
}
const bid = (env, extra) => call(env, "POST", "/v1/mandates", { ...BID, ...extra });
const rows = (env) => ["mandates", "events", "offers"].map((t) => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);

test("at the cap a bid is taken; one unit over is refused with its own code and the maximum", async () => {
  const env = await setup({ MAX_QUANTITY_PER_MANDATE: "10" });
  assert.equal((await bid(env, { quantity: 10 })).status, 201);
  const over = await bid(env, { quantity: 11 });
  assert.equal(over.status, 422);
  assert.equal(over.body.error, "quantity_over_limit");
  assert.equal(over.body.max_quantity, 10, "a program can read the maximum");
  assert.match(over.body.message, /At most 10 units/);
  assert.match(over.body.message, /Nothing was written/);
});

test("a refused quantity writes nothing and doesn't count against the daily cap", async () => {
  const env = await setup({ MAX_QUANTITY_PER_MANDATE: "10", MANDATES_PER_ITEM_PER_DAY: "1" });
  const before = rows(env);
  for (const quantity of [11, 200, 10_000]) assert.equal((await bid(env, { quantity })).body.error, "quantity_over_limit");
  assert.deepEqual(rows(env), before);
  assert.equal((await bid(env)).status, 201, "the one negotiation of the day is still there");
});

test("a quantity that is no quantity is still 400 invalid", async () => {
  const env = await setup({ MAX_QUANTITY_PER_MANDATE: "10" });
  for (const quantity of [0, -1, 1.5, "11", 10_001]) assert.equal((await bid(env, { quantity })).body.error, "invalid", String(quantity));
});

test("the setting: absent means the mechanism's own limit; an unusable value means 10, never no cap", async () => {
  const none = await setup();
  assert.equal((await bid(none, { quantity: LIMITS.maxQuantity })).status, 201);
  const three = await setup({ MAX_QUANTITY_PER_MANDATE: "3" });
  assert.equal((await bid(three, { quantity: 3 })).status, 201);
  assert.equal((await bid(three, { quantity: 4 })).body.max_quantity, 3);
  for (const bad of ["", "0", "-1", "x", "1.5", "10001", " 10"]) {
    const env = await setup({ MAX_QUANTITY_PER_MANDATE: bad });
    assert.equal((await bid(env, { quantity: 11 })).body.max_quantity, 10, JSON.stringify(bad));
    assert.equal((await bid(env, { quantity: 10 })).status, 201, JSON.stringify(bad));
  }
});

test("over MCP the same refusal is a tool error, and nothing is written", async () => {
  const env = await setup({ MAX_QUANTITY_PER_MANDATE: "10" });
  const before = rows(env);
  const r = await call(env, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "negotiate", arguments: { sku: BID.sku, quantity: 11, max_total: 9_000_000, deliver_within_hours: 48 } } });
  assert.equal(r.body.result.isError, true);
  assert.match(r.body.result.content[0].text, /^quantity_over_limit: At most 10 units/);
  assert.deepEqual(rows(env), before);
});

test("what was agreed before the cap came stays good: the retry, the offer and the purchase", async () => {
  const env = await setup();
  const secret = "bt_" + "s".repeat(43), hash = await sha256Hex(secret);
  const made = await bid(env, { quantity: 50, buyer_token_hash: hash });
  assert.equal(made.status, 201);
  const capped = { ...env, MAX_QUANTITY_PER_MANDATE: "10" };
  const again = await bid(capped, { quantity: 50, buyer_token_hash: hash });
  assert.deepEqual([again.status, again.body.replayed, again.body.mandate_id], [200, true, made.body.mandate_id]);
  const out = await call(capped, "POST", `/v1/mandates/${made.body.mandate_id}/resolve`, null, secret);
  const deal = await call(capped, "POST", `/v1/offers/${out.body.offers[0].offer_id}/accept`, null, secret);
  assert.equal(deal.body.receipt.item.quantity, 50);
});

test("GET / publishes the cap", async () => {
  const limits = async (extra) => (await call(await setup(extra), "GET", "/")).body.limits.max_quantity_per_negotiation;
  assert.equal(await limits({ MAX_QUANTITY_PER_MANDATE: "10" }), 10);
  assert.equal(await limits({}), LIMITS.maxQuantity);
});

for (const env of [undefined, "staging", "production"]) {
  test(`${env ? `[env.${env}]` : "the top level"} sets MAX_QUANTITY_PER_MANDATE = "10"`, () => {
    assert.equal(unstable_readConfig({ config: TOML, env }, { hideWarnings: true }).vars.MAX_QUANTITY_PER_MANDATE, "10");
  });
}
