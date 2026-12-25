// NumberFlow on Oja's offers (docs/rpi/design-overhaul/plan.md, D3): a new best price counts down once from the list
// price. It is only drawn over the plain price, which is in the page from the start. What it looks like, and that the
// policy allows its one <style>, is tests/design_check.py in three browsers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { brotliCompressSync } from "node:zlib";
import { formatToData } from "number-flow/lite";
import { buildStyles } from "number-flow/csp";
import { amountFormat, formatAmount } from "../js/money.js";
import { PriceCount } from "../js/price-count.js";
import { bundle } from "../../../scripts/number-flow.mjs";

const FILE = new URL("../js/number-flow.js", import.meta.url);

test("js/number-flow.js is NumberFlow 0.6.2 as the build script makes it, small, licensed and self-contained", async () => {
  const served = readFileSync(FILE, "utf8");
  assert.equal(served, await bundle(), "run node scripts/number-flow.mjs");
  assert.match(served, /^\/\*! number-flow 0\.6\.2 .* MIT/);
  assert.match(served, /esm-env/);
  assert.match(served, /Permission is hereby granted/);
  assert.ok(brotliCompressSync(served).length <= 5.5 * 1024, `${(brotliCompressSync(served).length / 1024).toFixed(1)} KB`);
  const code = served.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(code, /https?:|\bimport\b|\beval\(|new Function|innerHTML|createPolicy/);
  // The policy has a hash for exactly one stylesheet (csp.test.mjs): the one that the element puts in itself.
  assert.ok(served.includes(buildStyles("")[2].slice(0, 200)), "its stylesheet isn't the one the policy allows");
});

test("the counting number is written exactly as the plain price, in every currency", () => {
  const amounts = [1, 9.5, 12.5, 45, 999, 1000, 94_400, 163_200, 163_200.5, 1_234_567.89, 0.29];
  for (const currency of ["NGN", "USD", "EUR", "USDC", undefined]) {
    const { locales, format, numberPrefix, numberSuffix } = amountFormat(currency);
    for (const n of amounts) assert.equal(formatToData(n, new Intl.NumberFormat(locales, format), numberPrefix, numberSuffix).valueAsString, formatAmount(n, currency), `${n} ${currency}`);
  }
});

/** Just enough of a page: elements with classes and children, frames and timers run by hand. */
function stub({ still = false, hidden = false, fails = false } = {}) {
  const made = [], frames = [], timers = [];
  let loads = 0;
  const createElement = (tag) => {
    const e = {
      tag, children: [], className: "", textContent: "", attributes: {}, updates: [], on: {}, parent: null,
      classList: { add: (c) => { e.className = `${e.className} ${c}`.trim(); }, remove: (c) => { e.className = e.className.split(" ").filter((x) => x !== c).join(" "); } },
      append: (...c) => { for (const x of c) { x.parent = e; e.children.push(x); } }, remove: () => { if (e.parent) e.parent.children = e.parent.children.filter((x) => x !== e); },
      setAttribute: (k, v) => { e.attributes[k] = v; }, addEventListener: (k, f) => { e.on[k] = f; }, update: (v) => { e.updates.push(v); },
    };
    made.push(e);
    return e;
  };
  const count = new PriceCount({
    load: async () => { loads += 1; if (fails) throw new Error("offline"); }, still: () => still, doc: { createElement, hidden },
    frame: (f) => frames.push(f), later: (f, ms) => timers.push([f, ms]),
  });
  return { count, flows: () => made.filter((e) => e.tag === "number-flow"), loads: () => loads, run: () => { while (frames.length) frames.shift()(); }, timers };
}
const offer = (id = "o1", more = {}) => ({ offer_id: id, currency: "NGN", total: 163_200, list_total: 190_000, ...more });
const plain = (e) => e.children[0].textContent;

test("a new best price counts once from the list price; the plain price is there from the start and is all that stays", async () => {
  const s = stub();
  await s.count.prepare();
  const price = s.count.show(offer(), true);
  assert.equal(price.className, "price counting");
  assert.equal(plain(price), "₦163,200");
  const [flow] = s.flows();
  assert.equal(flow.attributes["aria-hidden"], "true", "a screen reader must hear only the plain price");
  assert.deepEqual(flow.updates, [190_000]);
  s.run();
  assert.deepEqual(flow.updates, [190_000, 163_200]);
  flow.on.animationsfinish();
  assert.equal(price.className, "price");
  assert.deepEqual(price.children.map((c) => c.textContent), ["₦163,200"]);
  // Drawn again, as Oja does whenever anything changes: no second count.
  assert.equal(s.count.show(offer(), true).className, "price");
  assert.equal(s.flows().length, 1);
});

test("the plain price comes back by itself if the count never reports its end", async () => {
  const s = stub();
  await s.count.prepare();
  const price = s.count.show(offer(), true);
  assert.equal(s.timers.length, 1);
  assert.ok(s.timers[0][1] <= 2000);
  s.timers[0][0]();
  assert.equal(price.className, "price");
  assert.equal(price.children.length, 1);
});

test("no count, only the plain price: less motion, not loaded yet, failed to load, hidden tab, not the best offer, no saving", async () => {
  const cases = { "less motion": [stub({ still: true }), offer(), true], "failed to load": [stub({ fails: true }), offer(), true], "a hidden tab": [stub({ hidden: true }), offer(), true],
    "not the best offer": [stub(), offer(), false], "no saving": [stub(), offer("o1", { list_total: 163_200 }), true] };
  for (const [what, [s, o, best]] of Object.entries(cases)) {
    await s.count.prepare();
    const price = s.count.show(o, best);
    assert.deepEqual([price.className, plain(price), s.flows().length], ["price", "₦163,200", 0], what);
  }
  assert.equal(cases["less motion"][0].loads(), 0, "the counter is not even fetched");
  const s = stub(); // not prepared: a price that is already shown must never jump back to the list price
  s.count.show(offer(), true);
  await s.count.prepare();
  assert.equal(s.count.show(offer(), true).className, "price");
});
