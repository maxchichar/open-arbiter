// The deal instrument on the arbiter's page (docs/rpi/deal-instrument/plan.md): it runs the arbiter's own price rule, what it
// says a buyer can work out is exact, and the buyer's picture never depends on where in that range the hidden limit is.
// Its behaviour in real browsers is in page_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, unitStep, maxFloor, checkListing } from "../src/mechanism.js";
import * as built from "../public/ui/mechanism.js";
import { learned, meets, moved, knows } from "../public/ui/deal.js";
import { bundle, BUILT } from "../../scripts/page-mechanism.mjs";

const NGN = { currency: "NGN" };
/** The agreed price, or null, for one unit: what the rule itself answers. */
const priceOf = (rule, ask, max, floor) => rule.resolve({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 1 }, [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]).offers[0]?.total_cents ?? null;
const source = { resolve, unitStep, maxFloor };

/** Numbers that are the same at every run. */
const seeded = (seed) => () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };

test("the page's price rule is built from the arbiter's own, and is not out of date", async () => {
  assert.equal(readFileSync(BUILT, "utf8"), await bundle(), "run node scripts/page-mechanism.mjs");
  assert.deepEqual(Object.keys(built).sort(), ["maxFloor", "resolve", "unitStep"]);
});

test("the built rule answers as the source does", () => {
  const next = seeded(7);
  for (let i = 0; i < 5_000; i++) {
    const ask = 10_000 + Math.floor(next() * 90_000_000), top = maxFloor(ask, NGN);
    const floor = 1 + Math.floor(next() * top), max = 1 + Math.floor(next() * ask * 1.2);
    assert.equal(built.unitStep(ask, NGN), unitStep(ask, NGN));
    assert.equal(built.maxFloor(ask, NGN), top);
    assert.equal(priceOf(built, ask, max, floor), priceOf(source, ask, max, floor), `${ask} ${max} ${floor}`);
  }
});

test("what the buyer can work out is exact: every seller's limit in the range gives the same outcome, every other a different one", () => {
  const next = seeded(11);
  let agreed = 0, none = 0;
  for (let i = 0; i < 6_000; i++) {
    const ask = 10_000 * (1 + Math.floor(next() * 2_000)) + Math.floor(next() * 10_000), step = unitStep(ask, NGN), top = maxFloor(ask, NGN);
    const floor = 1 + Math.floor(next() * top), max = Math.max(1, Math.round(ask * (0.6 + next() * 0.6)));
    const price = priceOf(source, ask, max, floor), known = learned({ ask, max, step, top, price });
    const where = `ask ${ask}, max ${max}, floor ${floor}, price ${price}, range ${known.from} to ${known.to}`;
    assert.ok(known.from < floor && floor <= known.to, `the true limit is outside: ${where}`);
    assert.ok(known.from >= 0 && known.to <= top, `limits that no listing can seal: ${where}`);
    const width = (known.to - known.from) / step;
    if (price === null) none++; else { agreed++; assert.ok(width === 1 || width === 2, `${width} steps: ${where}`); }
    // Both edges, and some limits on each side of them.
    const inside = [known.from + 1, known.to, known.from + 1 + Math.floor(next() * (known.to - known.from))];
    const outside = [known.from, known.to + 1, Math.floor(next() * known.from), known.to + 1 + Math.floor(next() * (top - known.to))].filter((f) => f > 0 && f <= top);
    for (const f of inside) assert.equal(priceOf(source, ask, max, f), price, `a limit of ${f} would show: ${where}`);
    for (const f of outside) assert.notEqual(priceOf(source, ask, max, f), price, `a limit of ${f} is possible too: ${where}`);
  }
  assert.ok(agreed > 1_000 && none > 500, `${agreed} deals and ${none} without one: too few of a kind`);
});

const ASK = 9_000_000, STEP = 160_000, TOP = 8_960_000, LOW = 7_200_000, HIGH = 9_120_000;
const known = (max, price) => learned({ ask: ASK, max, step: STEP, top: TOP, price });

test("the page's example: ₦1,500 lower changes nothing, ₦100 more moves the price one step", () => {
  assert.deepEqual([unitStep(ASK, NGN), maxFloor(ASK, NGN)], [STEP, TOP]);
  const price = (naira) => priceOf(source, ASK, 8_640_000, naira * 100) / 100;
  assert.deepEqual([80_000, 78_500, 78_400].map(price), [83_200, 83_200, 81_600]);
  assert.deepEqual(known(8_640_000, 8_320_000), { from: 7_840_000, to: 8_160_000 });
  for (const f of [LOW, 8_000_000, TOP]) assert.deepEqual(checkListing({ sku: "rice", ask_cents: ASK, floor_cents: f, delivery_hours: 1, stock: 1 }), []);
});

test("every price that the instrument can reach: nothing in the buyer's picture depends on where the hidden limit is", () => {
  let hidden = 0;
  for (let max = LOW; max <= HIGH; max += 10_000) {
    const seen = new Map(); // what the buyer has: the outcome. What the picture is made of must be a function of it.
    for (let floor = LOW; floor <= TOP; floor += 10_000) {
      const price = priceOf(built, ASK, max, floor), range = known(max, price);
      const picture = JSON.stringify([meets({ view: "buyer", floor, max, price }), range, knows(price, range, STEP)]);
      if (!seen.has(price)) seen.set(price, picture);
      assert.equal(picture, seen.get(price), `the buyer's highest ${max}, the seller's lowest ${floor}`);
      hidden++;
    }
  }
  assert.ok(hidden > 30_000);
  // With both limits in view the legs lie down halfway between them, which would tell the buyer the hidden one.
  assert.deepEqual(meets({ view: "both", floor: 8_800_000, max: 8_000_000, price: null }), { at: 8_400_000, up: false });
  assert.deepEqual(meets({ view: "buyer", floor: 8_800_000, max: 8_000_000, price: null }), { at: 8_000_000, up: false });
});

test("the sentences say what happened, in amounts with their currency", () => {
  assert.equal(moved("seller", -90_000, 8_320_000, 8_320_000), "You moved the seller’s limit by ₦900. The price stayed at ₦83,200.");
  assert.equal(moved("seller", -160_000, 8_320_000, 8_160_000), "You moved the seller’s limit by ₦1,600. The price moved from ₦83,200 to ₦81,600.");
  assert.equal(moved("buyer", 0, 8_320_000, 8_320_000), "The buyer’s limit is back where it was. The price stayed at ₦83,200.");
  assert.equal(moved("buyer", -700_000, 8_320_000, null), "You moved the buyer’s limit by ₦7,000. The limits no longer meet, so there is no price.");
  assert.equal(moved("seller", 20_000, null, null), "You moved the seller’s limit by ₦200. The limits still don’t meet.");
  assert.equal(moved("seller", -900_000, null, 8_000_000), "You moved the seller’s limit by ₦9,000. The limits meet, and the price is ₦80,000.");
  // In the buyer's view the amount of the hidden limit's move isn't given (null), nor that it came back.
  assert.equal(moved("seller", null, 8_320_000, 8_320_000), "You moved the seller’s limit. The price stayed at ₦83,200.");
  assert.equal(moved("seller", null, null, null), "You moved the seller’s limit. The limits still don’t meet.");
  assert.equal(knows(8_320_000, known(8_640_000, 8_320_000), STEP), "From this price, the buyer can work out that the seller’s lowest is above ₦78,400 and at most ₦81,600. That is two price steps.");
  assert.equal(knows(8_160_000, { from: 8_000_000, to: 8_160_000 }, STEP), "From this price, the buyer can work out that the seller’s lowest is above ₦80,000 and at most ₦81,600. That is one price step.");
  assert.equal(knows(null, known(8_000_000, null), STEP), "With no agreement, the buyer can work out only that the seller’s lowest is above ₦80,000 and, as on any listing at this price, at most ₦89,600.");
});
