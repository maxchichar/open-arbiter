// Multi-currency slice 1, through the arbiter (docs/rpi/multi-currency/research-plan.md).
// The cross-currency bug: before 4.0.0 a mandate (always NGN, since mandates have no currency yet)
// was priced against every listing of its sku, a USD listing included, on the ₦100 grid. And a
// listing's currency was any three capital letters, with anything else (USDC included) silently
// stored as NGN. Now a listing's currency is one of NGN, USD, EUR and USDC or the listing is refused,
// and a mandate is priced only against listings in its own currency (NGN until mandates carry one,
// slice 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Arbiter } from "../src/core.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { prng } from "./seeded.mjs";

const RICE = { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_000_000, floor_cents: 8_000_000, delivery_hours: 24, stock: 5 };

async function market(listings) {
  const db = memoryD1();
  const arb = new Arbiter(db, { allowGeneratedKey: true, random: prng() });
  const vendors = {};
  for (const [name, l] of listings) {
    const v = await arb.createVendor({ name });
    vendors[name] = await arb.vendorByKey(v.api_key);
    await arb.upsertListing(vendors[name], l);
  }
  return { db, arb, vendors };
}

test("an NGN mandate gets offers only from NGN listings, never from a USD listing of the same sku", async () => {
  const { arb, vendors } = await market([["Naira Seller", { ...RICE, currency: "NGN" }], ["Dollar Seller", { ...RICE, currency: "USD" }]]);
  const m = await arb.createMandate({ sku: "rice-50kg", quantity: 1, max_total_cents: 9_000_000, deliver_within_hours: 48 }, { buyerKey: "b" });
  const out = await arb.resolveMandate(m.mandate_id, m.buyer_token);
  assert.deepEqual(out.offers.map((o) => o.vendor_id), [vendors["Naira Seller"].id], "the USD listing is not priced for an NGN buyer");
});

test("an NGN mandate on an sku listed only in USD is refused before it is made (slice 3: 422 currency_unavailable)", async () => {
  // Slice 1 resolved it to no agreement; since slice 3 a mandate names its currency, and one that no
  // listing of its sku can serve is refused up front, writing nothing (test/api-currency.test.mjs).
  const { arb, db } = await market([["Dollar Seller", { ...RICE, currency: "USD" }]]);
  await assert.rejects(arb.createMandate({ sku: "rice-50kg", quantity: 1, max_total_cents: 9_000_000, deliver_within_hours: 48 }, { buyerKey: "b" }),
    (e) => e.code === "currency_unavailable");
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM mandates").get().n, 0);
});

test("a listing's currency is NGN, USD, EUR or USDC (stored as given); anything else is refused, not stored as NGN", async () => {
  const { db, arb, vendors } = await market([["Seller", { ...RICE }]]);
  const v = vendors.Seller;
  const stored = async (sku) => (await db.prepare("SELECT currency FROM listings WHERE sku = ?").bind(sku).first())?.currency;
  assert.equal(await stored("rice-50kg"), "NGN", "no currency is NGN");
  await arb.upsertListing(v, { ...RICE, sku: "shea-1kg", currency: "USDC", ask_cents: 12_500_000, floor_cents: 10_000_000 });
  assert.equal(await stored("shea-1kg"), "USDC");
  await arb.upsertListing(v, { ...RICE, sku: "sesame-25kg", currency: "USD", ask_cents: 4_500, floor_cents: 4_000 });
  assert.equal(await stored("sesame-25kg"), "USD");
  for (const bad of ["GBP", "usd", "USDT", "", 5]) {
    await assert.rejects(arb.upsertListing(v, { ...RICE, sku: "bad-1", currency: bad }), (e) => e.code === "invalid" && /currency must be one of NGN, USD, EUR, USDC/.test(e.message), String(bad));
  }
  assert.equal(await stored("bad-1"), undefined, "nothing was written");
});

test("MC3: a listing's currency is fixed for its life; a new currency needs a new sku (409 currency_fixed, nothing written)", async () => {
  const { db, arb, vendors } = await market([["Seller", { ...RICE, currency: "USD", ask_cents: 4_500, floor_cents: 4_000 }]]);
  const before = await db.prepare("SELECT currency, ask_cents, floor_cents FROM listings").all();
  const events = (await db.prepare("SELECT COUNT(*) AS n FROM events").first()).n;
  for (const c of ["NGN", "EUR", "USDC", undefined]) {
    await assert.rejects(arb.upsertListing(vendors.Seller, { ...RICE, currency: c, ask_cents: 9_000_000, floor_cents: 8_000_000 }),
      (e) => e.code === "currency_fixed" && /already in USD/.test(e.message), String(c));
  }
  assert.deepEqual(await db.prepare("SELECT currency, ask_cents, floor_cents FROM listings").all(), before);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM events").first()).n, events);
  // The same currency updates as before.
  await arb.upsertListing(vendors.Seller, { ...RICE, currency: "USD", ask_cents: 4_600, floor_cents: 4_000 });
  assert.equal((await db.prepare("SELECT ask_cents FROM listings").first()).ask_cents, 4_600);
});
