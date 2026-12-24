// Production demo floors (owner, 2026-12-20): drawn with crypto.getRandomValues, never Math.random or the
// test PRNG, and always valid under mechanism 4.0.0 (NGN, as 3.0.0) (at or below maxFloor: never in the cut-off step under the ask).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomFloor, FLOOR_RANGE } from "../scripts/seed.mjs";
import { checkListing, maxFloor, unitStep, MECHANISM } from "../src/mechanism.js";

test("the draw comes from crypto.getRandomValues; Math.random is never called", (t) => {
  const gv = t.mock.method(globalThis.crypto, "getRandomValues");
  t.mock.method(Math, "random", () => { throw new Error("Math.random used"); });
  randomFloor(9_200_000);
  assert.ok(gv.mock.callCount() >= 1);
  const src = readFileSync(new URL("../scripts/seed.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Math\.random|randomInt|seeded\.mjs|prng/);
});

test("mechanism 4.0.0 (NGN, as 3.0.0): every floor over 200,000 draws at many list prices is valid and in range", () => {
  assert.equal(MECHANISM.version, "4.0.0");
  const asks = [10_000, 10_100, 12_500, 15_000, 39_900, 40_000, 40_100, 99_900, 100_000, 410_000, 799_900, 800_000, 801_000,
    5_000_000, 6_100_000, 8_900_000, 9_200_000, 9_500_000, 11_800_000, 999_999_900, 1_000_000_000];
  let rng = 7;
  for (let i = 0; i < 80; i++) { rng = (rng * 48271) % 2147483647; asks.push(10_000 + (rng % 99_990_000)); }
  let draws = 0;
  for (const ask of asks) {
    const top = maxFloor(ask, { currency: "NGN" });
    const seen = new Set();
    for (let i = 0; i < 2_000; i++, draws++) {
      const floor = randomFloor(ask);
      assert.deepEqual(checkListing({ sku: "x", ask_cents: ask, floor_cents: floor, delivery_hours: 1, stock: 1 }), [], `ask ${ask} floor ${floor}`);
      assert.ok(floor <= top && floor <= ask * FLOOR_RANGE[1] + 100 && floor > 0, `ask ${ask} floor ${floor}`);
      assert.ok(floor >= Math.min(ask * FLOOR_RANGE[0], top) - 100, `ask ${ask} floor ${floor} below range`);
      assert.equal(floor % 100, 0, "whole naira");
      seen.add(floor);
    }
    if (top - Math.min(ask * FLOOR_RANGE[0], top) >= 10 * unitStep(ask, { currency: "NGN" })) assert.ok(seen.size > 50, `ask ${ask}: ${seen.size} distinct floors`);
  }
  assert.ok(draws >= 200_000, String(draws));
});

test("a list price below one step has no valid floor: refused, never a floor in the cut-off step", () => {
  assert.throws(() => randomFloor(9_900), /no valid floor/);
});

// Predictable floors (owner, 2026-12-21): at or below ₦499 the range holds one whole-naira value, and at or
// below ₦760 every value lies in one price step, so the deal outcome is predictable from public code. Every
// demo item must be well above both; the README states the cutoff.
test("cutoff: floors are deterministic at or below ₦499 and step-predictable at or below ₦760; no demo item is near", async () => {
  const { floorSpread, CATALOG } = await import("../scripts/seed.mjs");
  assert.equal(floorSpread(49_900).values, 1);
  assert.ok(floorSpread(50_000).values > 1);
  assert.equal(floorSpread(76_000).steps, 1);
  assert.equal(floorSpread(76_100).steps, 2);
  for (let ask = 50_000; ask <= 10_000_000; ask += 100) assert.ok(floorSpread(ask).values > 1, `ask ${ask}`);
  for (let ask = 76_100; ask <= 10_000_000; ask += 100) assert.ok(floorSpread(ask).steps > 1, `ask ${ask}`);
  for (const s of CATALOG) for (const l of s.listings.filter((x) => (x.currency ?? "NGN") === "NGN")) {
    const sp = floorSpread(l.ask * 100);
    assert.ok(sp.values > 1 && sp.steps > 1, `${s.seller_key} ${l.sku}`);
  } // other currencies: the catalogue test below
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  assert.match(readme, /₦499/);
  assert.match(readme, /₦760/);
});

// Multi-currency slice 3b: the demo catalogue names each listing's currency (NGN when absent), in major
// units; random floors are whole naira for NGN and whole cents for USD, EUR and USDC.
test("per currency: random floors are whole naira or whole cents, in FLOOR_RANGE, at or below maxFloor, and valid listings", async () => {
  const { randomFloor: draw, FLOOR_UNIT } = await import("../scripts/seed.mjs");
  assert.deepEqual(FLOOR_UNIT, { NGN: 100, USD: 1, EUR: 1, USDC: 10_000 });
  const asks = { USD: [4_000, 4_500, 12_345, 99_999, 1_000_000], EUR: [4_200, 50_000], USDC: [4_000_000, 12_500_000, 99_990_000, 1_000_000_000] };
  for (const [currency, list] of Object.entries(asks)) for (const ask of list) {
    const top = maxFloor(ask, { currency });
    for (let i = 0; i < 2_000; i++) {
      const floor = draw(ask, undefined, currency);
      assert.equal(floor % FLOOR_UNIT[currency], 0, `${currency} ${ask}: ${floor} is not whole units`);
      assert.ok(floor <= top && floor <= ask * FLOOR_RANGE[1], `${currency} ${ask}: ${floor} above range`);
      assert.ok(floor >= Math.min(ask * FLOOR_RANGE[0], top) - FLOOR_UNIT[currency], `${currency} ${ask}: ${floor} below range`);
    }
    assert.deepEqual(checkListing({ sku: "x", title: "x", unit: "bag", currency, ask_cents: ask, floor_cents: draw(ask, undefined, currency), delivery_hours: 24, stock: 1 }), [], `${currency} ${ask}`);
  }
  assert.throws(() => draw(4_500, undefined, "GBP"), /currency/);
});

test("the demo catalogue: Okapemi Provisions' export listings, sesame at USD 45.00 and shea butter at USDC 12.50; every fixture floor valid in its currency", async () => {
  const { CATALOG, floorSpread, minorOf } = await import("../scripts/seed.mjs");
  const okapemi = CATALOG.find((s) => s.seller_key === "okapemi-provisions");
  const byCurrency = Object.groupBy(okapemi.listings, (l) => l.currency ?? "NGN");
  assert.deepEqual(byCurrency.USD.map((l) => [l.ask, /sesame/i.test(l.title), /\(export price\)/.test(l.title)]), [[45, true, true]]);
  assert.deepEqual(byCurrency.USDC.map((l) => [l.ask, /shea butter/i.test(l.title), /\(export price\)/.test(l.title)]), [[12.5, true, true]]);
  assert.equal(minorOf(45, "USD"), 4_500);
  assert.equal(minorOf(12.5, "USDC"), 12_500_000);
  assert.equal(minorOf(92_000, "NGN"), 9_200_000);
  for (const s of CATALOG) for (const l of s.listings) {
    const currency = l.currency ?? "NGN";
    const ask = minorOf(l.ask, currency), floor = minorOf(l.floor, currency);
    assert.deepEqual(checkListing({ sku: l.sku, title: l.title, unit: l.unit, currency, ask_cents: ask, floor_cents: floor, delivery_hours: l.delivery_hours, stock: l.stock }), [], `${s.seller_key} ${l.sku}`);
    const sp = floorSpread(ask, currency);
    assert.ok(sp.values > 1 && sp.steps > 1, `${s.seller_key} ${l.sku}: random floors would be predictable`);
  }
});
