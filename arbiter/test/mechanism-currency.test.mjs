// Multi-currency slice 1: mechanism 4.0.0 (docs/rpi/multi-currency/research-plan.md, owner's decisions
// MC1 to MC5, 24 Dec 2026).
//  - Four currencies, each with a grid base: NGN ₦100 (unchanged), USD and EUR 1 cent, USDC 10,000
//    micro-units (1 cent; 6 decimals, CAIP-19 on Base). Unknown currencies are refused.
//  - A mandate is priced only against listings in its own currency (the cross-currency bug: 3.0.0
//    priced any mandate against any listing of the sku).
//  - NGN prices are exactly 3.0.0's (oracle: fixtures/mechanism-3.0.0.mjs).
//  - The leakage bound (ADR 0001) holds per currency: one deal, three deals at q = 1..3, and
//    list-price changes leave at least one step of possible floors.
//  - Amounts stay exact at the USDC caps: arithmetic is BigInt inside, and a listing whose list
//    total would pass 2^53 - 1 is not offered at that quantity.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as mech from "../src/mechanism.js";
import * as old from "./fixtures/mechanism-3.0.0.mjs";
import { prng, replayable } from "./seeded.mjs";

const { resolve, MECHANISM } = mech;
const USDC_BASE = "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
// The rule, written independently: base × 2^k, the largest not above round_half_up(2.5% × ask), else base.
const BASE = { NGN: 10_000, USD: 1, EUR: 1, USDC: 10_000 };
const MAX = { NGN: 1e9, USD: 1e9, EUR: 1e9, USDC: 1e13 };
const unitStep = (ask, c) => { const t = (BigInt(ask) * 250n + 5_000n) / 10_000n; let s = BigInt(BASE[c]); while (s * 2n <= t) s *= 2n; return Number(s); };
const topFloor = (ask, c) => Math.floor(ask / unitStep(ask, c)) * unitStep(ask, c);
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const OTHERS = ["USD", "EUR", "USDC"];

const mandate = (o) => ({ sku: "x", quantity: 1, max_total_cents: 1, deliver_within_hours: 48, ...o });
const listing = (o) => ({ vendor_id: "v", sku: "x", ask_cents: 1, floor_cents: 1, delivery_hours: 1, stock: 1e6, ...o });

test("4.0.0: the currency table is NGN, USD, EUR and USDC, with their ids, decimals, grid bases and caps", () => {
  assert.equal(MECHANISM.version, "4.0.0");
  assert.equal(MECHANISM.name, "open-arbiter/nash-midpoint-grid");
  assert.deepEqual(Object.keys(MECHANISM.currencies).sort(), ["EUR", "NGN", "USD", "USDC"]);
  assert.deepEqual(MECHANISM.currencies, {
    NGN: { id: "iso4217:NGN", decimals: 2, grid_base: 10_000, max_amount: 1_000_000_000 },
    USD: { id: "iso4217:USD", decimals: 2, grid_base: 1, max_amount: 1_000_000_000 },
    EUR: { id: "iso4217:EUR", decimals: 2, grid_base: 1, max_amount: 1_000_000_000 },
    USDC: { id: USDC_BASE, decimals: 6, grid_base: 10_000, max_amount: 10_000_000_000_000 },
  });
  assert.ok(Object.isFrozen(MECHANISM.currencies) && Object.values(MECHANISM.currencies).every(Object.isFrozen), "the table cannot change at run time");
  assert.equal(MECHANISM.grid_min_unit_cents, undefined, "the single NGN base is gone: each currency has its own");
});

test("cross-currency bug: a mandate is never priced against a listing in another currency", () => {
  // In 3.0.0 this NGN mandate got an offer from the USD listing (priced on the ₦100 grid).
  const usd = listing({ vendor_id: "u", currency: "USD", ask_cents: 9_000_000, floor_cents: 8_000_000 });
  const ngn = listing({ vendor_id: "n", currency: "NGN", ask_cents: 9_000_000, floor_cents: 8_000_000 });
  const m = mandate({ max_total_cents: 9_000_000 });
  assert.equal(old.resolve(m, [usd]).agreement, true, "3.0.0 had the bug");
  assert.deepEqual(resolve(m, [usd]), { mechanism: MECHANISM, considered: 0, agreement: false, offers: [] }, "a mandate without a currency is NGN");
  for (const c of OTHERS) {
    const other = { ...usd, currency: c };
    assert.equal(resolve({ ...m, currency: "NGN" }, [other]).agreement, false, `NGN mandate, ${c} listing`);
    assert.equal(resolve({ ...m, currency: c }, [ngn]).agreement, false, `${c} mandate, NGN listing`);
  }
  // A listing without a currency is NGN too (rows stored before 4.0.0).
  assert.equal(resolve(mandate({ currency: "USD", max_total_cents: 9_000_000 }), [listing({ ask_cents: 9_000_000, floor_cents: 8_000_000 })]).agreement, false);
  // Mixed sets: only the mandate's currency is considered, and every offer names it.
  const out = resolve({ ...m, currency: "USD" }, [usd, ngn, { ...usd, vendor_id: "e", currency: "EUR" }, { ...usd, vendor_id: "u2" }]);
  assert.equal(out.considered, 2);
  assert.deepEqual(out.offers.map((o) => [o.vendor_id, o.currency]), [["u", "USD"], ["u2", "USD"]]);
});

test("cross-currency, random markets: offers equal resolving the mandate's own currency alone (5,000 markets)", replayable(() => {
  const r = prng();
  const CS = ["NGN", "USD", "EUR", "USDC"];
  for (let i = 0; i < 5_000; i++) {
    const ls = Array.from({ length: between(r, 1, 6) }, (_, k) => {
      const c = CS[between(r, 0, 3)], ask = between(r, BASE[c] * 2, BASE[c] * 400_000);
      return listing({ vendor_id: `v${k}`, currency: c, ask_cents: ask, floor_cents: between(r, 1, topFloor(ask, c)) });
    });
    const c = CS[between(r, 0, 3)], q = between(r, 1, 5);
    const m = mandate({ currency: c, quantity: q, max_total_cents: between(r, 1, Math.min(MAX[c], BASE[c] * 400_000 * q)) });
    const out = resolve(m, ls);
    const own = resolve(m, ls.filter((l) => l.currency === c));
    assert.deepEqual(out, own);
    assert.ok(out.offers.every((o) => o.currency === c));
  }
}));

test("NGN prices exactly as 3.0.0 (20,000 markets against the frozen 3.0.0 oracle)", replayable(() => {
  const r = prng();
  for (let i = 0; i < 20_000; i++) {
    const ls = Array.from({ length: between(r, 1, 4) }, (_, k) => {
      const ask = r() < 0.2 ? between(r, 10_000, 60_000) : between(r, 60_000, 1_000_000_000);
      return listing({ vendor_id: `v${k}`, ask_cents: ask, floor_cents: between(r, 1, old.maxFloor(ask)), delivery_hours: between(r, 0, 72), stock: between(r, 0, 20) });
    });
    const q = between(r, 1, 12);
    const m = mandate({ quantity: q, max_total_cents: between(r, 1, 1_000_000_000), deliver_within_hours: between(r, 0, 72) });
    const was = old.resolve(m, ls), now = resolve(m, ls), tagged = resolve({ ...m, currency: "NGN" }, ls.map((l) => ({ ...l, currency: "NGN" })));
    for (const out of [now, tagged]) {
      assert.equal(out.considered, was.considered);
      assert.equal(out.agreement, was.agreement);
      assert.deepEqual(out.offers.map(({ currency, ...o }) => (assert.equal(currency, "NGN"), o)), was.offers);
    }
    const ask = ls[0].ask_cents;
    assert.equal(mech.unitStep(ask, { currency: "NGN" }), old.unitStep(ask));
    assert.equal(mech.maxFloor(ask, { currency: "NGN" }), old.maxFloor(ask));
    assert.deepEqual(mech.checkListing({ ...ls[0], currency: "NGN" }), old.checkListing(ls[0]));
    assert.deepEqual(mech.checkMandate(m), old.checkMandate(m));
    assert.equal(mech.termsKey(m), old.termsKey(m), "NGN terms keys keep the 3.0.0 format, so stored UNIQUE rows still apply");
    assert.equal(mech.termsKey({ ...m, currency: "NGN" }), old.termsKey(m));
  }
}));

test("steps per currency: base × 2^k, 1.25-2.5% of the ask from 40 × base, and every two steps of a currency nest", replayable(() => {
  const r = prng();
  for (const c of ["NGN", ...OTHERS]) {
    const b = BASE[c];
    for (let i = 0; i < 3_000; i++) {
      const a = between(r, 1, MAX[c]), a2 = between(r, b, MAX[c]);
      const s = mech.unitStep(a, { currency: c }), s2 = mech.unitStep(a2, { currency: c });
      assert.equal(s, unitStep(a, c), `${c} ask ${a}`);
      assert.ok(Number.isInteger(Math.log2(s / b)), `${c}: ${s} is not ${b} × 2^k`);
      assert.equal(Math.max(s, s2) % Math.min(s, s2), 0, `${c}: steps ${s} and ${s2} do not nest`);
      if (a >= 40 * b) assert.ok(s * 80 + 40 >= a && s * 40 <= a + 20, `${c}: step ${s} is not 1.25-2.5% of ${a}`);
      assert.equal(mech.maxFloor(a, { currency: c }), topFloor(a, c));
    }
  }
  assert.equal(mech.unitStep(1, { currency: "USD" }), 1, "a 1-cent item has a 1-cent step");
  assert.equal(mech.unitStep(4_500, { currency: "USD" }), 64, "$45.00: largest 2^k cents not above $1.125");
  assert.equal(mech.unitStep(12_500_000, { currency: "USDC" }), 160_000, "12.50 USDC: 10,000 × 16 micro (0.16 USDC), not above 0.3125");
}));

test("unitStep and maxFloor take the currency by name, unitStep(ask, { currency }): required, validated, never a default", () => {
  assert.equal(mech.unitStep(4_500, { currency: "USD" }), 64);
  assert.equal(mech.maxFloor(4_500, { currency: "USD" }), 4_480);
  assert.equal(mech.unitStep(9_000_000, { currency: "NGN" }), 160_000);
  for (const bad of [undefined, null, "USD", "NGN", 0, 1, [], {}, { currency: undefined }, { currency: "GBP" }, { currency: "usd" }, { currency: 1 }]) {
    for (const f of [mech.unitStep, mech.maxFloor]) {
      assert.throws(() => f(4_500, bad), /\(ask, \{ currency \}\): currency must be one of NGN, USD, EUR, USDC/, `${f.name}(4500, ${JSON.stringify(bad)})`);
    }
  }
  // The hazard slice 1 found: Array.prototype.map passes the index as the second argument.
  assert.throws(() => [4_500, 9_000].map(mech.unitStep), /currency must be one of/);
  assert.throws(() => [4_500, 9_000].map(mech.maxFloor), /currency must be one of/);
  assert.throws(() => mech.unitStep(4.5, { currency: "USD" }), /whole number of minor units/);
});

test("listings and mandates: unknown currencies refused, caps and the cut-off step per currency", () => {
  const l = (o) => ({ sku: "x", ask_cents: 4_500, floor_cents: 4_000, delivery_hours: 1, stock: 1, currency: "USD", ...o });
  assert.deepEqual(mech.checkListing(l()), []);
  assert.deepEqual(mech.checkListing(l({ currency: undefined, ask_cents: 61_000, floor_cents: 60_000 })), [], "no currency is NGN");
  for (const bad of ["GBP", "usd", "USDT", "", 7, null]) {
    assert.deepEqual(mech.checkListing(l({ currency: bad })), ["currency must be one of NGN, USD, EUR, USDC"], String(bad));
    assert.deepEqual(mech.checkMandate({ sku: "x", quantity: 1, max_total_cents: 100, deliver_within_hours: 1, currency: bad }), ["currency must be one of NGN, USD, EUR, USDC"]);
  }
  // Caps: 1e9 minor units for NGN, USD and EUR (10M major units), 1e13 for USDC (10M USDC).
  assert.deepEqual(mech.checkListing(l({ currency: "USDC", ask_cents: 1e13, floor_cents: mech.maxFloor(1e13, { currency: "USDC" }) })), []);
  assert.match(mech.checkListing(l({ currency: "USDC", ask_cents: 1e13 + 1, floor_cents: 1 })).join(" "), /ask_cents must be a positive integer/);
  assert.match(mech.checkListing(l({ ask_cents: 1e9 + 1, floor_cents: 1 })).join(" "), /ask_cents must be a positive integer/);
  assert.deepEqual(mech.checkMandate({ sku: "x", quantity: 1, max_total_cents: 1e13, deliver_within_hours: 1, currency: "USDC" }), []);
  assert.match(mech.checkMandate({ sku: "x", quantity: 1, max_total_cents: 1e13, deliver_within_hours: 1, currency: "USD" }).join(" "), /max_total_cents/);
  // Below one step: USDC under 1 cent cannot be listed; every positive USD ask can.
  assert.match(mech.checkListing(l({ currency: "USDC", ask_cents: 9_999, floor_cents: 1 })).join(" "), /ask_cents must be at least 10000/);
  assert.deepEqual(mech.checkListing(l({ ask_cents: 1, floor_cents: 1 })), []);
  // The cut-off top step, per currency: $45.00 has a 64-cent step, so the highest floor is $44.80.
  assert.deepEqual(mech.checkListing(l({ floor_cents: 4_480 })), []);
  assert.match(mech.checkListing(l({ floor_cents: 4_481 })).join(" "), /floor_cents must be at most 4480/);
});

test("terms keys: NGN keeps the 3.0.0 format; other currencies are separate negotiations", () => {
  const m = { sku: "x", quantity: 2, deliver_within_hours: 24, max_total_cents: 5 };
  assert.equal(mech.termsKey(m), "x|2|24|*");
  assert.equal(mech.termsKey({ ...m, currency: "USD" }), "x|2|24|*|USD");
  assert.equal(mech.termsKey({ ...m, currency: "USDC", vendor_ids: ["b", "a"] }), "x|2|24|a,b|USDC");
});

test("USDC at its caps: totals are exact; a list total past 2^53 - 1 is never offered, and nothing throws", () => {
  // 900 × 1e10 = 9e12: an agreed price at a large quantity, every amount exact.
  const ok = resolve(mandate({ currency: "USDC", quantity: 900, max_total_cents: 1e13 }), [listing({ currency: "USDC", ask_cents: 1e10, floor_cents: 1 })]);
  assert.equal(ok.agreement, true);
  assert.equal(ok.offers[0].list_total_cents, 9e12);
  assert.ok([ok.offers[0].total_cents, ok.offers[0].saving_cents, ok.offers[0].grid_step_cents].every(Number.isSafeInteger));
  // At the unit cap, 901 and 10,000 units pass 2^53 - 1. A buyer's maximum is at most 1e13, and one step
  // at that quantity is already above it, so no deal was possible anyway: the rule keeps every
  // intermediate exact, and the listing still counts as considered.
  for (const q of [901, 10_000]) {
    const out = resolve(mandate({ currency: "USDC", quantity: q, max_total_cents: 1e13 }), [listing({ currency: "USDC", ask_cents: 1e13, floor_cents: 1 })]);
    assert.deepEqual([out.considered, out.agreement], [1, false], `q ${q}`);
  }
});

test("USDC exactness: totals equal a BigInt reference on large amounts (5,000 cases)", replayable(() => {
  const r = prng();
  let agreed = 0;
  for (let i = 0; i < 5_000; i++) {
    const ask = between(r, 1e9, 1e13), q = between(r, 1, Math.min(10_000, Math.floor(1e13 / ask))), floor = between(r, 1, topFloor(ask, "USDC"));
    const max = between(r, Math.floor(ask * q * 0.5), Math.min(1e13, Math.ceil(ask * q * 1.2)));
    const out = resolve(mandate({ currency: "USDC", quantity: q, max_total_cents: max }), [listing({ currency: "USDC", ask_cents: ask, floor_cents: floor })]);
    const g = BigInt(unitStep(ask, "USDC")) * BigInt(q);
    const list = BigInt(ask) * BigInt(q), lo = (BigInt(floor) * BigInt(q) + g - 1n) / g, upper = BigInt(max) < list ? BigInt(max) : list;
    const hi = upper / g;
    assert.equal(out.agreement, lo <= hi);
    if (lo > hi) continue;
    agreed++;
    assert.equal(BigInt(out.offers[0].total_cents), ((lo + hi) / 2n) * g);
    assert.equal(BigInt(out.offers[0].list_total_cents), BigInt(ask) * BigInt(q));
  }
  assert.ok(agreed > 500, `only ${agreed} agreements sampled`);
}));

// ---- ADR 0001's leakage bound, per currency ----

function key(c, floor, { ask, q, max }) {
  const out = resolve(mandate({ currency: c, quantity: q, max_total_cents: max }), [listing({ currency: c, ask_cents: ask, floor_cents: floor })]);
  return out.agreement ? out.offers[0].total_cents : Infinity;
}
function consistentFloors(c, deal, observed) {
  const first = (pred) => { let lo = 1, hi = topFloor(deal.ask, c) + 1; while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (pred(mid)) hi = mid; else lo = mid + 1; } return lo; };
  return [first((f) => key(c, f, deal) >= observed), first((f) => key(c, f, deal) > observed) - 1];
}
const randomAsk = (r, c) => (r() < 0.2 ? between(r, BASE[c], 60 * BASE[c]) : between(r, 60 * BASE[c], Math.min(MAX[c], 50_000 * BASE[c] * 100)));

for (const c of OTHERS) {
  test(`${c}: one agreed price leaves at least one step of possible floors (1,500 deals)`, replayable(() => {
    const r = prng();
    let agreed = 0;
    for (let i = 0; i < 1_500; i++) {
      const ask = randomAsk(r, c), q = between(r, 1, 12), floor = between(r, 1, topFloor(ask, c));
      const deal = { ask, q, max: between(r, 1, Math.min(MAX[c], ask * q * 2)) };
      const p = key(c, floor, deal);
      if (p === Infinity) continue;
      agreed++;
      const [lo, hi] = consistentFloors(c, deal, p);
      assert.ok(hi - lo + 1 >= unitStep(ask, c), `${c}: floors ${lo}..${hi} < step ${unitStep(ask, c)} (ask ${ask}, q ${q})`);
    }
    assert.ok(agreed > 200, `only ${agreed} agreements`);
  }));

  test(`${c}: three deals at q = 1, 2, 3 still leave at least one step (1,000 sequences, no-deals included)`, replayable(() => {
    const r = prng();
    for (let i = 0; i < 1_000; i++) {
      const ask = randomAsk(r, c), floor = between(r, Math.max(1, Math.min(Math.floor(ask / 2), topFloor(ask, c))), topFloor(ask, c));
      let lo = 1, hi = topFloor(ask, c);
      for (const q of [1, 2, 3]) {
        const deal = { ask, q, max: between(r, Math.max(1, Math.floor(ask * q * 0.5)), Math.min(MAX[c], Math.ceil(ask * q * 1.2))) };
        const [a, b] = consistentFloors(c, deal, key(c, floor, deal));
        lo = Math.max(lo, a); hi = Math.min(hi, b);
      }
      assert.ok(lo <= floor && floor <= hi, "the true floor is consistent");
      assert.ok(hi - lo + 1 >= unitStep(ask, c), `${c}: floors ${lo}..${hi} < ${unitStep(ask, c)} (ask ${ask}, floor ${floor})`);
    }
  }));

  test(`${c}: deals across 2-3 list-price changes leave at least the smallest step used (800 sequences)`, replayable(() => {
    const r = prng();
    for (let i = 0; i < 800; i++) {
      const asks = Array.from({ length: between(r, 2, 3) }, () => randomAsk(r, c));
      const top = Math.min(...asks.map((a) => topFloor(a, c)));
      if (top < 1) continue;
      const floor = between(r, 1, top);
      let lo = 1, hi = top;
      for (const ask of asks) {
        const deal = { ask, q: between(r, 1, 3), max: 0 };
        deal.max = between(r, 1, Math.min(MAX[c], ask * deal.q * 2));
        const obs = key(c, floor, deal);
        const first = (pred) => { let a = 1, b = top + 1; while (a < b) { const mid = Math.floor((a + b) / 2); if (pred(mid)) b = mid; else a = mid + 1; } return a; };
        lo = Math.max(lo, first((f) => key(c, f, deal) >= obs)); hi = Math.min(hi, first((f) => key(c, f, deal) > obs) - 1);
      }
      const smallest = Math.min(...asks.map((a) => unitStep(a, c)));
      assert.ok(lo <= floor && floor <= hi);
      assert.ok(hi - lo + 1 >= Math.min(smallest, top), `${c}: floors ${lo}..${hi} < ${smallest} (asks ${asks}, floor ${floor})`);
    }
  }));
}
