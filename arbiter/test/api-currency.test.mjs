// Multi-currency slice 3a, the arbiter API (docs/rpi/multi-currency/research-plan.md, "Arbiter API"):
//  - a mandate names its currency (optional; NGN for older clients), stored and part of its terms;
//  - 422 currency_unavailable when the sku is listed, but not in that currency (checked before the
//    insert, so it never counts against the daily cap; the catalogue is public, so it reveals nothing);
//  - offers and outcomes carry the offer's own currency; receipts are version 2, take their currency
//    from the offer, sign its id and decimals, and name their amounts *_minor;
//  - MCP and REST give amounts in major units of each item's currency (USDC has 6 decimals), and
//    MCP's max_total converts to minor units exactly, refusing more decimals than the currency has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Arbiter } from "../src/core.js";
import { MECHANISM } from "../src/mechanism.js";
import { callTool, presentCatalog, TOOLS } from "../src/mcp.js";
import { ERRORS } from "../src/errors.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { prng } from "./seeded.mjs";

const RICE = { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", currency: "NGN", ask_cents: 9_000_000, floor_cents: 8_000_000, delivery_hours: 24, stock: 5 };
const SESAME = { sku: "sesame-25kg", title: "Sesame, 25 kg bag (export price)", unit: "bag", currency: "USD", ask_cents: 4_500, floor_cents: 4_000, delivery_hours: 72, stock: 5 };
const SHEA = { sku: "shea-1kg", title: "Shea butter, 1 kg (export price)", unit: "kg", currency: "USDC", ask_cents: 12_500_000, floor_cents: 10_000_000, delivery_hours: 72, stock: 5 };

async function market(listings = [RICE, SESAME, SHEA]) {
  const db = memoryD1();
  const arb = new Arbiter(db, { allowGeneratedKey: true, random: prng() });
  const v = await arb.vendorByKey((await arb.createVendor({ name: "Okapemi Provisions" })).api_key);
  for (const l of listings) await arb.upsertListing(v, l);
  return { db, arb, v };
}
const n = (db, sql) => db.raw.prepare(sql).get().n;
const terms = (sku, max, extra = {}) => ({ sku, quantity: 1, max_total_cents: max, deliver_within_hours: 96, ...extra });

test("a mandate in USD is stored as USD, priced on USD listings, and its offers and outcome say USD", async () => {
  const { db, arb } = await market();
  const m = await arb.createMandate(terms("sesame-25kg", 4_500, { currency: "USD" }), { buyerKey: "b" });
  assert.equal(db.raw.prepare("SELECT currency FROM mandates WHERE id = ?").get(m.mandate_id).currency, "USD");
  const out = await arb.resolveMandate(m.mandate_id, m.buyer_token);
  assert.equal(out.agreement, true);
  assert.deepEqual(out.offers.map((o) => o.currency), ["USD"]);
  assert.equal(out.terms.currency, "USD");
  assert.equal(db.raw.prepare("SELECT currency FROM offers WHERE mandate_id = ?").get(m.mandate_id).currency, "USD");
});

test("no currency means NGN, exactly as before: same terms key, same offers", async () => {
  const { db, arb } = await market();
  const a = await arb.createMandate(terms("rice-50kg", 9_000_000), { buyerKey: "a" });
  const b = await arb.createMandate(terms("rice-50kg", 9_000_000, { currency: "NGN" }), { buyerKey: "b" });
  const rows = db.raw.prepare("SELECT currency, terms_key FROM mandates ORDER BY buyer_key").all().map((r) => ({ ...r }));
  assert.deepEqual(rows.map((r) => r.currency), ["NGN", "NGN"]);
  assert.equal(rows[0].terms_key, rows[1].terms_key, "NGN named or not: the same terms");
  const oa = await arb.resolveMandate(a.mandate_id, a.buyer_token), ob = await arb.resolveMandate(b.mandate_id, b.buyer_token);
  assert.deepEqual(oa.offers.map((o) => [o.total_cents, o.currency]), ob.offers.map((o) => [o.total_cents, o.currency]));
  // the same buyer asking again with NGN named is the identical terms
  await assert.rejects(arb.createMandate(terms("rice-50kg", 8_000_000, { currency: "NGN" }), { buyerKey: "a" }), (e) => e.code === "identical_terms");
});

test("422 currency_unavailable: the sku is listed, but not in that currency; nothing written, not counted against the cap", async () => {
  const { db, arb } = await market();
  assert.equal(ERRORS.currency_unavailable.status, 422);
  const before = { m: n(db, "SELECT COUNT(*) AS n FROM mandates"), e: n(db, "SELECT COUNT(*) AS n FROM events") };
  for (let i = 0; i < 25; i++) {
    await assert.rejects(arb.createMandate(terms("sesame-25kg", 450_000 + i, { currency: "NGN" }), { buyerKey: "b" }),
      (e) => e.code === "currency_unavailable" && /sesame-25kg/.test(e.message) && /USD/.test(e.message));
  }
  await assert.rejects(arb.createMandate(terms("sesame-25kg", 4_500), { buyerKey: "b" }), (e) => e.code === "currency_unavailable", "no currency = NGN, not listed in NGN");
  await assert.rejects(arb.createMandate(terms("rice-50kg", 9_000, { currency: "EUR" }), { buyerKey: "b" }), (e) => e.code === "currency_unavailable");
  assert.deepEqual({ m: n(db, "SELECT COUNT(*) AS n FROM mandates"), e: n(db, "SELECT COUNT(*) AS n FROM events") }, before);
  // 26 refusals later, the daily cap (20) is untouched: a real mandate is still accepted
  const ok = await arb.createMandate(terms("sesame-25kg", 4_500, { currency: "USD" }), { buyerKey: "b" });
  assert.match(ok.mandate_id, /^man_/);
});

test("an sku nobody lists behaves as before (no currency_unavailable)", async () => {
  const { arb } = await market();
  const m = await arb.createMandate(terms("no-such-sku", 9_000), { buyerKey: "b" });
  const out = await arb.resolveMandate(m.mandate_id, m.buyer_token);
  assert.equal(out.state, "NO_AGREEMENT");
});

test("an unknown currency on a mandate is 400 invalid", async () => {
  const { arb } = await market();
  for (const c of ["GBP", "usd", "", 1]) {
    await assert.rejects(arb.createMandate(terms("sesame-25kg", 4_500, { currency: c }), { buyerKey: "b" }), (e) => e.code === "invalid" && /currency must be one of/.test(e.message), String(c));
  }
});

test("receipts are version 2: the currency comes from the offer, with its id and decimals, signed; they verify", async () => {
  const { arb } = await market();
  for (const [sku, max, currency] of [["shea-1kg", 12_500_000, "USDC"], ["sesame-25kg", 4_500, "USD"], ["rice-50kg", 9_000_000, "NGN"]]) {
    const m = await arb.createMandate(terms(sku, max, { currency }), { buyerKey: `b-${sku}` });
    const out = await arb.resolveMandate(m.mandate_id, m.buyer_token);
    const r = await arb.acceptOffer(out.offers[0].offer_id, m.buyer_token);
    assert.equal(r.receipt.version, 2);
    assert.equal(r.receipt.currency, currency);
    assert.equal(r.receipt.currency_id, MECHANISM.currencies[currency].id);
    assert.equal(r.receipt.currency_decimals, MECHANISM.currencies[currency].decimals);
    assert.equal(r.receipt.mechanism.version, "4.0.0");
    // Amounts are minor units of the receipt's currency (micro-units for USDC), and their names say so.
    const o = out.offers[0], { total_minor, list_total_minor, unit_step_minor, grid_step_minor } = r.receipt;
    assert.deepEqual({ total_minor, list_total_minor, unit_step_minor, grid_step_minor },
      { total_minor: o.total_cents, list_total_minor: o.list_total_cents, unit_step_minor: o.unit_step_cents, grid_step_minor: o.grid_step_cents });
    assert.ok(!JSON.stringify(r.receipt).includes('_cents"'), "no field of a version 2 receipt is called cents");
    assert.equal((await arb.verifyReceipt({ receipt: r.receipt, signature: r.signature, key_id: r.key_id })).valid, true);
    assert.equal((await arb.verifyReceipt({ receipt: { ...r.receipt, total_minor: 1 }, signature: r.signature, key_id: r.key_id })).valid, false);
  }
});

test("MCP and REST: amounts in major units of each item's currency (USDC 6 decimals), with currency_decimals", async () => {
  const { arb } = await market();
  const { items } = await arb.catalogPage({});
  const shown = Object.fromEntries(presentCatalog(items).map((r) => [r.sku, [r.currency, r.currency_decimals, r.list_price]]));
  assert.deepEqual(shown, { "rice-50kg": ["NGN", 2, 90_000], "sesame-25kg": ["USD", 2, 45], "shea-1kg": ["USDC", 6, 12.5] });
  const viaMcp = await callTool(arb, "list_catalog", {}, {});
  assert.deepEqual(viaMcp.items.find((r) => r.sku === "shea-1kg").list_price, 12.5);
});

test("MCP negotiate: currency names the mandate's; max_total converts exactly; more decimals than the currency has are refused", async () => {
  const { arb, db } = await market();
  const ctx = { buyerKey: "mcp" };
  const out = await callTool(arb, "negotiate", { sku: "shea-1kg", quantity: 1, max_total: 12.5, deliver_within_hours: 96, currency: "USDC" }, ctx);
  assert.equal(out.offers[0].currency, "USDC");
  assert.equal(out.offers[0].currency_decimals, 6);
  assert.equal(db.raw.prepare("SELECT max_total_cents FROM mandates WHERE id = ?").get(out.mandate_id).max_total_cents, 12_500_000);
  assert.ok(out.offers[0].total <= 12.5 && out.offers[0].total > 10);
  const usd = await callTool(arb, "negotiate", { sku: "sesame-25kg", quantity: 1, max_total: 45.01, deliver_within_hours: 96, currency: "USD" }, { buyerKey: "mcp2" });
  assert.equal(db.raw.prepare("SELECT max_total_cents FROM mandates WHERE id = ?").get(usd.mandate_id).max_total_cents, 4_501, "45.01 is 4501 cents, not 4500.999…");
  for (const [max_total, currency] of [[45.001, "USD"], [12.0000001, "USDC"], [1e21, "USD"]]) {
    await assert.rejects(callTool(arb, "negotiate", { sku: currency === "USD" ? "sesame-25kg" : "shea-1kg", quantity: 2, max_total, deliver_within_hours: 96, currency }, { buyerKey: "mcp3" }),
      (e) => e.code === "invalid" && /max_total/.test(e.message), `${max_total} ${currency}`);
  }
  const neg = TOOLS.find((t) => t.name === "negotiate").inputSchema.properties;
  assert.deepEqual(neg.currency.enum, ["NGN", "USD", "EUR", "USDC"]);
  assert.match(neg.max_total.description, /item's currency/);
});
