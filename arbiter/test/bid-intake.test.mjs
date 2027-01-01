// Red-team pass, 1 Jan 2027. What a bid must name before anything is written, who counts as one caller, and what a
// malformed request gets. One address could send bids on invented items without end (the daily cap is per item), which
// fills the log and the database; and each IPv6 address of one /64 counted as another buyer.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { Arbiter } from "../src/core.js";
import * as quota from "../src/quota.js";
import { generateSigningKey, sha256Hex } from "../src/crypto.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";

const BID = { sku: "rice-50kg", quantity: 1, max_total_cents: 9_000_000, deliver_within_hours: 48 };

async function setup(extra = {}) {
  const { privateJwk } = await generateSigningKey();
  const DB = memoryD1();
  const arb = new Arbiter(DB, { signingJwk: privateJwk });
  const seller = async (name, listings) => {
    const v = await arb.createVendor({ name });
    for (const l of listings) await arb.upsertListing(await arb.vendorByKey(v.api_key), { title: l.sku, unit: "bag", delivery_hours: 24, stock: 500, ...l });
    return v.vendor_id;
  };
  const rice = { sku: "rice-50kg", ask_cents: 9_000_000, floor_cents: 7_800_000 };
  const a = await seller("A", [rice]), b = await seller("B", [rice]), beans = await seller("C", [{ ...rice, sku: "beans-50kg" }]);
  return { a, b, beans, seller, env: { DB, ADMIN_TOKEN: "a", BUYER_SALT: "s", ENVIRONMENT: "staging", IP_LIMIT_PER_60S: "100000", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk), ...extra } };
}
async function call(env, method, path, { body, raw, token, ip = "192.0.2.10" } = {}) {
  const r = await worker.fetch(new Request(`https://arb.test${path}`, {
    method, headers: { "cf-connecting-ip": ip, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(raw !== undefined ? { body: raw, duplex: "half" } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  }), env);
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
const bid = (env, extra, ip) => call(env, "POST", "/v1/mandates", { body: { ...BID, ...extra }, ip });
const rpc = (env, message, ip) => call(env, "POST", "/mcp", { body: message, ip });
const tool = (name, args, id = 1) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const rows = (env) => ["mandates", "events", "offers"].map((t) => env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);

// ---------- what a bid must name ----------
test("a bid on an item nobody lists is refused with its own code, and writes nothing however often it is sent", async () => {
  const { env } = await setup();
  const before = rows(env);
  for (let i = 0; i < 30; i++) {
    const r = await bid(env, { sku: `made-up-${i}` });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, "item_unavailable");
    assert.match(r.body.message, /Nothing was written/);
  }
  assert.deepEqual(rows(env), before);
});

test("vendor_ids may name only sellers of the item: padding can't make the same negotiation look new", async () => {
  const { env, a, beans } = await setup();
  assert.equal((await bid(env, { vendor_ids: [a] })).status, 201);
  const before = rows(env);
  assert.equal((await bid(env, { vendor_ids: [a, a], max_total_cents: 8_000_000 })).body.error, "identical_terms", "named twice is named once");
  for (const pad of ["ven_nobody", "", beans, "x".repeat(60_000)]) {
    const r = await bid(env, { vendor_ids: [a, pad], max_total_cents: 8_000_000 });
    assert.equal(r.body.error, "item_unavailable", pad.slice(0, 20));
    assert.ok(r.body.message.length < 300, "the answer doesn't repeat what was sent");
  }
  assert.deepEqual(rows(env), before);
});

test("a list of several real sellers, in any order, still negotiates with each of them", async () => {
  const { env, a, b } = await setup();
  const made = await bid(env, { vendor_ids: [b, a, b] });
  assert.equal(made.status, 201);
  const out = await call(env, "POST", `/v1/mandates/${made.body.mandate_id}/resolve`, { token: made.body.buyer_token });
  assert.deepEqual(out.body.offers.map((o) => o.vendor_id).sort(), [a, b].sort());
  assert.equal((await bid(env, { vendor_ids: [a, b] })).body.error, "identical_terms");
});

test("a bid written before this rule can still be retried with its own secret", async () => {
  const { env } = await setup();
  const secret = `bt_${"k".repeat(43)}`, hash = await sha256Hex(secret);
  env.DB.raw.prepare(`INSERT INTO mandates (id, token_hash, buyer_key, terms_key, sku, quantity, currency, max_total_cents, deliver_within_hours, state, created_at)
    VALUES ('man_before', ?, 'k', 'no-such-sku|1|48|*', 'no-such-sku', 1, 'NGN', 9000000, 48, 'OPEN', 1)`).run(hash);
  const again = await bid(env, { sku: "no-such-sku", buyer_token_hash: hash });
  assert.deepEqual([again.status, again.body.mandate_id, again.body.replayed], [200, "man_before", true]);
});

test("a seller that lists the item only in another currency isn't one of its sellers", async () => {
  const { env, a, seller } = await setup();
  const dollars = await seller("D", [{ sku: "rice-50kg", currency: "USD", ask_cents: 6_000, floor_cents: 5_000 }]);
  const before = rows(env);
  assert.equal((await bid(env, { vendor_ids: [a, dollars] })).body.error, "item_unavailable");
  assert.equal((await bid(env, { vendor_ids: [dollars] })).body.error, "item_unavailable");
  assert.equal((await bid(env, { currency: "EUR" })).body.error, "currency_unavailable");
  assert.deepEqual(rows(env), before);
  assert.equal((await bid(env, { currency: "USD", max_total_cents: 6_000, vendor_ids: [dollars] })).status, 201);
});

// ---------- who is one caller ----------
test("one IPv6 /64 is one buyer: the daily cap and the identical-terms rule hold across its addresses", async () => {
  const { env } = await setup({ MANDATES_PER_ITEM_PER_DAY: "5" });
  const from = (n) => `2001:db8:7:1:${n.toString(16)}::${n}`;
  assert.equal((await bid(env, {}, from(1))).status, 201);
  assert.equal((await bid(env, {}, from(2))).body.error, "identical_terms");
  for (let i = 1; i < 5; i++) assert.equal((await bid(env, { deliver_within_hours: 48 + i }, from(i))).status, 201);
  assert.equal((await bid(env, { deliver_within_hours: 99 }, from(9))).body.error, "rate_limited");
  assert.equal((await bid(env, {}, "2001:db8:7:2::1")).status, 201, "the next /64 is somebody else");
});

test("one IPv6 /64 shares one allowance of requests a minute", async () => {
  const { env } = await setup({ IP_LIMIT_PER_60S: "3" });
  for (let i = 1; i <= 3; i++) assert.equal((await call(env, "GET", "/v1/catalog", { ip: `2001:db8:9:9::${i}` })).status, 200);
  assert.equal((await call(env, "GET", "/v1/catalog", { ip: "2001:db8:9:9:ffff::4" })).body.error, "rate_limited_ip");
  assert.equal((await call(env, "GET", "/v1/catalog", { ip: "2001:db8:9:a::4" })).status, 200);
});

test("the caller's network: every spelling of an address in one /64 is the same, and IPv4 counts by address", () => {
  const same = ["2001:db8:0:1::1", "2001:DB8::1:0:0:0:2", "2001:0db8:0000:0001:ffff:ffff:ffff:ffff", "2001:db8:0:1:2:3:4:5"];
  assert.deepEqual([...new Set(same.map(quota.callerNetwork))], ["2001:db8:0:1::/64"]);
  assert.equal(quota.callerNetwork("::1"), "0:0:0:0::/64");
  assert.equal(quota.callerNetwork("2001:db8::"), "2001:db8:0:0::/64");
  assert.equal(quota.callerNetwork("192.0.2.1"), "192.0.2.1");
  assert.equal(quota.callerNetwork("::ffff:192.0.2.1"), "192.0.2.1");
  assert.notEqual(quota.callerNetwork("::ffff:192.0.2.1"), quota.callerNetwork("::ffff:192.0.2.2"));
  assert.equal(quota.callerNetwork("unknown"), "unknown");
  assert.equal(quota.callerNetwork("local"), "local");
});

// ---------- malformed requests ----------
test("a body over 64 KB is refused also when it comes without a length", async () => {
  const { env } = await setup();
  const big = new TextEncoder().encode(JSON.stringify({ ...BID, note: "y".repeat(70_000) }));
  const raw = new ReadableStream({ start(c) { c.enqueue(big.slice(0, 30_000)); c.enqueue(big.slice(30_000)); c.close(); } });
  const r = await call(env, "POST", "/v1/mandates", { raw });
  assert.deepEqual([r.status, r.body.error], [413, "too_large"]);
});

test("a body that is JSON but no object is 400 invalid, not 500", async () => {
  const { env } = await setup();
  for (const path of ["/v1/mandates", "/v1/receipts/verify"]) for (const raw of ["null", "1", '"x"', "true"]) {
    const r = await call(env, "POST", path, { raw });
    assert.deepEqual([r.status, r.body.error], [400, "invalid"], `${path} ${raw}`);
  }
});

test("over MCP, a missing or wrong-typed argument is a tool error that names it, not a 500", async () => {
  const { env } = await setup();
  for (const [name, args, said] of [
    ["accept_offer", {}, /offer_id/], ["accept_offer", { offer_id: { a: 1 }, buyer_token: "x" }, /offer_id/], ["accept_offer", { offer_id: "off_x", buyer_token: 7 }, /buyer_token/],
    ["get_receipt", undefined, /receipt_id/], ["get_receipt", { receipt_id: ["rct_x"] }, /receipt_id/], ["list_catalog", { sku: { a: 1 } }, /sku/],
    ["list_catalog", [], /arguments/], ["list_catalog", "x", /arguments/],
  ]) {
    const r = await rpc(env, tool(name, args));
    assert.equal(r.status, 200, `${name} ${JSON.stringify(args)}`);
    assert.equal(r.body.result.isError, true);
    assert.match(r.body.result.content[0].text, /^invalid: /);
    assert.match(r.body.result.content[0].text, said);
  }
  assert.equal((await rpc(env, tool("list_catalog", { sku: null, after: null }))).body.result.isError, undefined, "null for an optional text is still taken");
});

test("one message that breaks doesn't lose the others in its batch: the bid's secret still arrives", async () => {
  const { env } = await setup();
  const good = { sku: BID.sku, quantity: 1, max_total: 90_000, deliver_within_hours: 48 };
  env.DB.setFault((sql) => /FROM receipts WHERE id/.test(sql)); // the database fails for this one message
  const { result, calls } = await captureLogs(() => rpc(env, [tool("negotiate", good), tool("get_receipt", { receipt_id: "rct_x" }, 2)]));
  assert.equal(result.status, 200);
  assert.match(result.body[0].result.structuredContent.buyer_token, /^bt_/);
  assert.deepEqual(result.body[1], { jsonrpc: "2.0", id: 2, error: { code: -32603, message: "Unexpected error." } });
  const line = calls[0].args[0];
  assert.deepEqual(line.mcp.map((m) => m.code).sort(), ["internal", null].sort());
  assert.ok(line.error_fingerprint, "the failure can still be found in the log");
});

test("a single message that breaks is a JSON-RPC error with its own id, not an HTTP 500, and the log still has it", async () => {
  const { env } = await setup();
  env.DB.setFault((sql) => /FROM receipts WHERE id/.test(sql));
  const { result, calls } = await captureLogs(() => rpc(env, tool("get_receipt", { receipt_id: "rct_x" }, 7)));
  assert.deepEqual([result.status, result.body], [200, { jsonrpc: "2.0", id: 7, error: { code: -32603, message: "Unexpected error." } }]);
  assert.ok(calls[0].args[0].error_fingerprint);
});

test("what /mcp refuses as a whole is a JSON-RPC error too: the HTTP status stays, and data names the arbiter's own code", async () => {
  const { env } = await setup();
  const ping = (n) => Array.from({ length: n }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }));
  const two = [tool("negotiate", {}), tool("accept_offer", {}, 2)];
  for (const [options, status, code, own] of [
    [{ raw: "{oops" }, 400, -32700, "invalid_json"], [{ raw: "" }, 400, -32700, "invalid_json"], [{ raw: `"${"y".repeat(70_000)}"` }, 413, -32600, "too_large"],
    [{ body: ping(21) }, 400, -32600, "invalid"], [{ body: two }, 400, -32600, "invalid"],
  ]) {
    const r = await call(env, "POST", "/mcp", options);
    assert.equal(r.status, status, own);
    const { error, ...rest } = r.body;
    assert.deepEqual(rest, { jsonrpc: "2.0", id: null });
    assert.deepEqual([error.code, error.data.error], [code, own]);
    assert.ok(error.message && error.data.request_id);
  }
  const limited = { ...env, IP_LIMIT_PER_60S: "1" }, ip = "198.51.100.77";
  await rpc(limited, tool("list_catalog", {}), ip);
  const r = await rpc(limited, tool("list_catalog", {}), ip);
  assert.deepEqual([r.status, r.body.error.code, r.body.error.data.error], [429, -32600, "rate_limited_ip"]);
  assert.equal((await call(env, "POST", "/v1/mandates", { raw: "{oops" })).body.error, "invalid_json", "REST answers stay as they are");
});

test("a message without an id asks for no answer: nothing runs and nothing is answered", async () => {
  const { env } = await setup();
  const before = rows(env);
  const r = await rpc(env, { jsonrpc: "2.0", method: "tools/call", params: { name: "negotiate", arguments: { sku: BID.sku, quantity: 1, max_total: 90_000, deliver_within_hours: 48 } } });
  assert.deepEqual([r.status, r.body], [202, null]);
  assert.deepEqual(rows(env), before);
});
