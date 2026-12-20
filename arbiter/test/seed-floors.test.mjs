// Production demo floors (owner, 2026-12-20): drawn with crypto.getRandomValues, never Math.random or the
// test PRNG, and always valid under mechanism 3.0.0 (at or below maxFloor: never in the cut-off step under the ask).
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

test("mechanism 3.0.0: every floor over 200,000 draws at many list prices is valid and in range", () => {
  assert.equal(MECHANISM.version, "3.0.0");
  const asks = [10_000, 10_100, 12_500, 15_000, 39_900, 40_000, 40_100, 99_900, 100_000, 410_000, 799_900, 800_000, 801_000,
    5_000_000, 6_100_000, 8_900_000, 9_200_000, 9_500_000, 11_800_000, 999_999_900, 1_000_000_000];
  let rng = 7;
  for (let i = 0; i < 80; i++) { rng = (rng * 48271) % 2147483647; asks.push(10_000 + (rng % 99_990_000)); }
  let draws = 0;
  for (const ask of asks) {
    const top = maxFloor(ask);
    const seen = new Set();
    for (let i = 0; i < 2_000; i++, draws++) {
      const floor = randomFloor(ask);
      assert.deepEqual(checkListing({ sku: "x", ask_cents: ask, floor_cents: floor, delivery_hours: 1, stock: 1 }), [], `ask ${ask} floor ${floor}`);
      assert.ok(floor <= top && floor <= ask * FLOOR_RANGE[1] + 100 && floor > 0, `ask ${ask} floor ${floor}`);
      assert.ok(floor >= Math.min(ask * FLOOR_RANGE[0], top) - 100, `ask ${ask} floor ${floor} below range`);
      assert.equal(floor % 100, 0, "whole naira");
      seen.add(floor);
    }
    if (top - Math.min(ask * FLOOR_RANGE[0], top) >= 10 * unitStep(ask)) assert.ok(seen.size > 50, `ask ${ask}: ${seen.size} distinct floors`);
  }
  assert.ok(draws >= 200_000, String(draws));
});

test("a list price below one step has no valid floor: refused, never a floor in the cut-off step", () => {
  assert.throws(() => randomFloor(9_900), /no valid floor/);
});
