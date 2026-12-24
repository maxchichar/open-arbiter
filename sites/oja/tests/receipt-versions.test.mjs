// A receipt's amounts, read by its version (owner, 24 Dec 2026). Version 1 names them *_cents. Version 2
// names them *_minor: they are minor units of the receipt's own currency, and for USDC those are
// micro-units, so "cents" would mislead whoever reads the receipt. Receipts are signed and never change,
// so every one already issued must still verify and show its amount. The fixtures are real ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Market } from "../js/market.js";
import { ArbiterClient } from "../js/arbiter-client.js";
import { receiptMoney } from "../js/money.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const REAL = read("./fixtures/staging-receipts.json");
const STAGING = read("../environments.json").staging;
const USDC_ID = "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/** Oja's market on an arbiter that serves only these stored receipts, with staging's pinned keys. */
function verifierFor(records) {
  const byId = new Map(records.map((r) => [r.receipt.receipt_id, r]));
  const fetchImpl = async (url) => {
    const r = byId.get(new URL(url).pathname.split("/").pop());
    return new Response(JSON.stringify(r ?? { error: "not_found", message: "Unknown receipt." }), { status: r ? 200 : 404, headers: { "content-type": "application/json" } });
  };
  return new Market(new ArbiterClient(STAGING.arbiter_url, { fetchImpl, pinnedKeys: STAGING.keys }));
}

test("version 2 amounts are read from *_minor, in the receipt's own currency", () => {
  const usdc = receiptMoney({ version: 2, currency: "USDC", currency_id: USDC_ID, currency_decimals: 6, total_minor: 11_680_000, list_total_minor: 12_500_000 });
  assert.deepEqual(usdc, { currency: "USDC", currency_id: USDC_ID, decimals: 6, total: 11.68, list_total: 12.5 });
  const usd = receiptMoney({ version: 2, currency: "USD", currency_id: "iso4217:USD", currency_decimals: 2, total_minor: 4_224, list_total_minor: 4_500 });
  assert.deepEqual([usd.total, usd.list_total], [42.24, 45]);
});

test("the version decides: version 1 reads only *_cents, and version 2 prefers *_minor", () => {
  const both = { currency: "NGN", total_cents: 100, list_total_cents: 200, total_minor: 300, list_total_minor: 400 };
  assert.deepEqual([receiptMoney({ version: 1, ...both }).total, receiptMoney({ version: 1, ...both }).list_total], [1, 2]);
  assert.deepEqual([receiptMoney(both).total, receiptMoney(both).list_total], [1, 2], "no version: from before the field, so *_cents");
  assert.deepEqual([receiptMoney({ version: 2, ...both }).total, receiptMoney({ version: 2, ...both }).list_total], [3, 4]);
});

test("real version 1 receipts still verify and show their amounts, the retired key's included", async () => {
  const m = verifierFor(REAL.v1);
  const got = [];
  for (const r of REAL.v1) {
    assert.equal(r.receipt.version, 1);
    const v = await m.verifyReceipt({ receipt_id: r.receipt.receipt_id });
    got.push([v.valid, v.currency, v.currency_decimals, v.total]);
  }
  assert.deepEqual(got, [[true, "NGN", 2, 94_400], [true, "NGN", 2, 169_600], [true, "NGN", 2, 163_200]]);
});

test("the version 2 receipts staging issued before the rename still verify and show their amounts", async () => {
  const m = verifierFor(REAL.v2_early);
  const got = [];
  for (const r of REAL.v2_early) {
    assert.ok(r.receipt.version === 2 && "total_cents" in r.receipt && !("total_minor" in r.receipt));
    const v = await m.verifyReceipt({ receipt_id: r.receipt.receipt_id });
    got.push([v.valid, v.currency, v.currency_decimals, v.total]);
  }
  assert.deepEqual(got, [[true, "NGN", 2, 163_200], [true, "USD", 2, 42.24], [true, "USDC", 6, 11.68]]);
});

test("a receipt whose amount was renamed or changed after signing does not verify", async () => {
  const [{ receipt, signature, key_id }] = REAL.v1;
  const { total_cents, ...rest } = receipt;
  for (const forged of [{ ...rest, total_minor: total_cents }, { ...receipt, total_minor: 1 }, { ...receipt, total_cents: 1 }]) {
    const v = await verifierFor([{ receipt: forged, signature, key_id }]).verifyReceipt({ receipt_id: receipt.receipt_id });
    assert.equal(v.valid, false);
  }
});

test("scripts/check-receipts.mjs: fields by version, the expected amount, and *_cents in version 2 refused", async () => {
  const { receiptProblems, parseWant } = await import("../../../scripts/check-receipts.mjs");
  for (const r of REAL.v1) assert.deepEqual(receiptProblems(r.receipt, { version: 1, currency: "NGN" }), []);
  const early = REAL.v2_early.find((r) => r.receipt.currency === "USDC").receipt;
  assert.ok(receiptProblems(early).some((p) => p === "version 2 has total_cents"), "a receipt from before the rename is reported");
  const now = Object.fromEntries(Object.entries(early).map(([k, v]) => [k.replace(/_cents$/, "_minor"), v]));
  assert.deepEqual(receiptProblems(now, parseWant(`${now.receipt_id}=2:USDC:11.68`).want), []);
  assert.deepEqual(receiptProblems(now, { total: 11.69 }), ["total is 11.68, expected 11.69"]);
  assert.equal(receiptProblems({ ...now, currency_decimals: 2 }).length, 1);
  assert.throws(() => parseWant("rct_short"), /not a receipt id/);
});
