// The deal instrument on the arbiter's page (docs/rpi/deal-instrument/plan.md): it runs the arbiter's own price rule, what it
// says a buyer can work out is exact, and the buyer's picture never depends on where in that range the hidden limit is.
// Its behaviour in real browsers is in page_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, unitStep, maxFloor, checkListing } from "../src/mechanism.js";
import * as built from "../public/ui/mechanism.js";
import { another, BUDGETS, hunted, learned, meets, moved } from "../public/ui/deal.js";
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

test("the legs stand on the price, and lie halfway between the limits without one", () => {
  assert.deepEqual(meets(8_000_000, 8_640_000, 8_320_000), { at: 8_320_000, up: true });
  assert.deepEqual(meets(8_800_000, 8_000_000, null), { at: 8_400_000, up: false });
});

test("the hunt, for every limit that can be sealed here: never narrower than one step, never without the true limit, and one step wide within two deals", () => {
  assert.deepEqual(BUDGETS, [86_400, 88_000, 80_000, 81_600, 84_800, 83_200, 89_600, 78_400, 76_800, 75_200, 73_600, 72_000], "the owner's budgets, in their order");
  let limits = 0;
  for (let floor = LOW; floor <= TOP; floor += 10_000, limits++) {
    let known = { from: 0, to: TOP };
    for (let n = 0; n < 200; n++) {
      const asked = [], next = another(known, n, floor, { ask: ASK, step: STEP, top: TOP, resolve: (...terms) => { asked.push(terms); return built.resolve(...terms); } });
      const where = `the seller's lowest ${floor}, deal ${n + 1}: ${next.from} to ${next.to}`;
      // One real call of the price rule: the next quantity, the budget for one bag times the quantity, and enough in stock.
      const [[mandate, [listing]]] = asked;
      assert.deepEqual([asked.length, mandate.quantity, mandate.max_total_cents, listing.ask_cents, listing.floor_cents], [1, n + 1, BUDGETS[n % 12] * 100 * (n + 1), ASK, floor], where);
      assert.ok(listing.stock >= mandate.quantity, where);
      assert.deepEqual(built.resolve(...asked[0]), resolve(...asked[0]), where);
      assert.ok(next.from < floor && floor <= next.to, `the true limit is lost: ${where}`);
      assert.ok(next.to - next.from >= STEP, `narrower than one step: ${where}`);
      assert.ok(next.from >= known.from && next.to <= known.to, `it knows less than before: ${where}`);
      if (n >= 1) assert.equal(next.to - next.from, STEP, `not down to one step: ${where}`);
      known = next;
    }
  }
  assert.equal(limits, 177);
});

test("the hunt's words come from what the buyer has: two limits with the same outcomes give the same words at every deal", () => {
  const all = { from: 0, to: TOP }, seen = new Map();
  assert.deepEqual(hunted(all, 0, 0), { range: "at most ₦89,600", wide: "", count: "", enough: "", label: "The seller’s lowest is at most ₦89,600." });
  for (let floor = LOW; floor <= TOP; floor += 10_000) {
    let known = all, still = 0, outcomes = "", words = "";
    for (let n = 0; n < 14; n++) {
      const next = another(known, n, floor, { ask: ASK, step: STEP, top: TOP, resolve: (...terms) => { const got = built.resolve(...terms); outcomes += `${got.offers[0]?.total_cents} `; return got; } });
      still = next.from === known.from && next.to === known.to ? still + 1 : 0;
      known = next; words += JSON.stringify(hunted(known, n + 1, still));
    }
    if (seen.has(outcomes)) assert.equal(words, seen.get(outcomes)); else seen.set(outcomes, words);
    assert.equal(seen.get(outcomes), words);
  }
  assert.equal(seen.size, 12, "sixteen limits or so behind each picture");
  assert.deepEqual(hunted({ from: 7_840_000, to: 8_160_000 }, 1, 0), { range: "above ₦78,400, at most ₦81,600", wide: "₦3,200", count: "1 deal. Down to ₦3,200.", enough: "", label: "The seller’s lowest is above ₦78,400, at most ₦81,600." });
  assert.equal(hunted({ from: 7_840_000, to: 8_000_000 }, 7, 5).count, "7 deals. Still ₦1,600.");
  assert.deepEqual([2, 3].map((still) => hunted({ from: 7_840_000, to: 8_000_000 }, 5, still).enough), ["", "₦1,600. That’s as close as it gets."]);
});

test("the sentence says what came of it, in amounts with their currency", () => {
  assert.equal(moved(-90_000, 8_320_000, 8_320_000), "Moved ₦900. Price unchanged.");
  assert.equal(moved(0, 8_320_000, 8_320_000), "Price unchanged.");
  assert.equal(moved(-160_000, 8_320_000, 8_160_000), "New price: ₦81,600.");
  assert.equal(moved(-900_000, null, 8_000_000), "New price: ₦80,000.");
  assert.equal(moved(-700_000, 8_320_000, null), "The limits don’t meet.");
  assert.equal(moved(20_000, null, null), "Moved ₦200. Still no agreement.");
});
