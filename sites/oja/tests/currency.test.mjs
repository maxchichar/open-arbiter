// Multi-currency slice 3b, Oja (docs/rpi/multi-currency/research-plan.md, "Oja, the bridge, the network
// and the storefront"): amounts shown and taken in each item's currency (USDC with 6 decimals), the
// negotiate action naming the currency, receipts and the verifier showing currency and decimals (a
// receipt without a currency is NGN, MC5), the bridge's copies, and the vendor page's currency select.
// The real ArbiterClient runs against the real arbiter core (in-memory SQLite), as in market.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Market } from "../js/market.js";
import { ArbiterClient, DECIMALS as CLIENT_DECIMALS } from "../js/arbiter-client.js";
import { MECHANISM } from "../../../arbiter/src/mechanism.js";
import { formatAmount, toMinor, fromMinor, receiptMoney, CURRENCY_DECIMALS } from "../js/money.js";
import { registerActions } from "../site-actions.js";
import worker from "../../../arbiter/src/index.js";
import { memoryD1 } from "../../../arbiter/test/sqlite-d1.mjs";
import { generateSigningKey, keyId } from "../../../arbiter/src/crypto.js";

const SITE = new URL("../", import.meta.url);
const LISTINGS = [
  { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", currency: "NGN", ask_cents: 9_200_000, floor_cents: 8_100_000, delivery_hours: 24, stock: 10 },
  { sku: "sesame-25kg", title: "Sesame, 25 kg bag (export price)", unit: "bag", currency: "USD", ask_cents: 4_500, floor_cents: 4_000, delivery_hours: 72, stock: 10 },
  { sku: "shea-1kg", title: "Shea butter, 1 kg (export price)", unit: "kg", currency: "USDC", ask_cents: 12_500_000, floor_cents: 10_000_000, delivery_hours: 72, stock: 10 },
];

async function setup(extra = []) {
  const { privateJwk, publicJwk } = await generateSigningKey();
  const pub = { kid: await keyId(publicJwk), kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
  const env = { DB: memoryD1(), ADMIN_TOKEN: "admin", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk) };
  const requests = [];
  const fetchImpl = (url, init = {}) => { requests.push({ url: String(url), method: init.method ?? "GET", body: init.body }); return worker.fetch(new Request(url, init), env); };
  const seller = async (name, listings) => {
    const reg = await (await fetchImpl("https://arb.test/v1/vendors", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ name, origin: "https://seller.test" }) })).json();
    for (const l of listings) {
      const r = await fetchImpl("https://arb.test/v1/listings", { method: "PUT", headers: { authorization: `Bearer ${reg.api_key}`, "content-type": "application/json" }, body: JSON.stringify(l) });
      assert.equal(r.status, 200, await r.clone().text());
    }
  };
  await seller("Okapemi Provisions", LISTINGS);
  for (const [name, ls] of extra) await seller(name, ls);
  const m = new Market(new ArbiterClient("https://arb.test", { fetchImpl, pinnedKeys: [pub] }));
  await m.refreshCatalog();
  m.requests = requests;
  return m;
}

test("formatAmount: NGN as before; USD and EUR with their sign and 2 decimals; USDC as 'x.xx USDC', up to 6 decimals", () => {
  assert.equal(formatAmount(94_400, "NGN"), "₦94,400");
  assert.equal(formatAmount(94_400.5, "NGN"), "₦94,400.5");
  assert.equal(formatAmount(45, "USD"), "$45.00");
  assert.equal(formatAmount(1_234.5, "USD"), "$1,234.50");
  assert.equal(formatAmount(45, "EUR"), "€45.00");
  assert.equal(formatAmount(12.5, "USDC"), "12.50 USDC");
  assert.equal(formatAmount(12.345678, "USDC"), "12.345678 USDC");
  assert.equal(formatAmount(0.1, "USDC"), "0.10 USDC");
  assert.equal(formatAmount(10_000_000, "USDC"), "10,000,000.00 USDC");
  assert.equal(formatAmount(500, undefined), "₦500", "no currency means NGN");
  assert.deepEqual(CURRENCY_DECIMALS, { NGN: 2, USD: 2, EUR: 2, USDC: 6 });
  const arbiter = Object.fromEntries(Object.entries(MECHANISM.currencies).map(([c, x]) => [c, x.decimals]));
  assert.deepEqual({ ...CURRENCY_DECIMALS }, arbiter, "money.js agrees with the arbiter's signed table");
  assert.deepEqual({ ...CLIENT_DECIMALS }, arbiter, "arbiter-client.js agrees with the arbiter's signed table");
});

test("toMinor converts exactly through decimal digits and refuses more decimals than the currency has; fromMinor is its inverse", () => {
  assert.equal(toMinor(45.01, "USD"), 4_501);
  assert.equal(toMinor(0.29, "USD"), 29, "0.29 × 100 is 28.999… in floating point");
  assert.equal(toMinor(12.5, "USDC"), 12_500_000);
  assert.equal(toMinor(170_000, "NGN"), 17_000_000);
  assert.equal(toMinor("12.000001", "USDC"), 12_000_001);
  for (const [v, c] of [[45.001, "USD"], [12.0000001, "USDC"], [1e21, "USD"], [-1, "NGN"], [Number.NaN, "NGN"], ["1e3", "NGN"], [10, "GBP"]]) {
    assert.equal(toMinor(v, c), null, `${v} ${c}`);
  }
  assert.equal(fromMinor(12_500_000, "USDC"), 12.5);
  assert.equal(fromMinor(4_501, "USD"), 45.01);
  assert.equal(fromMinor(9_440_000, undefined), 94_400);
});

test("receiptMoney: a version 2 receipt's own currency and decimals; a receipt with no currency is NGN with 2 (MC5)", () => {
  assert.deepEqual(receiptMoney({ version: 2, currency: "USDC", currency_decimals: 6, currency_id: "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", total_minor: 12_160_000, list_total_minor: 12_500_000 }),
    { currency: "USDC", currency_id: "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, total: 12.16, list_total: 12.5 });
  assert.deepEqual(receiptMoney({ total_cents: 16_640_000, list_total_cents: 18_400_000 }), { currency: "NGN", currency_id: "iso4217:NGN", decimals: 2, total: 166_400, list_total: 184_000 });
  assert.deepEqual(receiptMoney({ currency: "NGN", total_cents: 100, list_total_cents: 200 }).decimals, 2, "a version 1 receipt names NGN without decimals");
});

test("a USD deal through the page: the currency follows the item; offers, receipt and verifier say USD with 2 decimals", async () => {
  const m = await setup();
  const check = m.checkNegotiation({ sku: "sesame-25kg", quantity: 1, max_total: 45, deliver_within_hours: 96 });
  assert.equal(check.ok, true);
  assert.equal(check.details["Your sealed maximum"], "$45.00 in total (sellers never see it)");
  assert.equal(check.details["Lowest list price"], "$45.00");
  const neg = await m.negotiate({ sku: "sesame-25kg", quantity: 1, max_total: 45, deliver_within_hours: 96 });
  assert.equal(neg.ok, true, neg.reason);
  assert.equal(neg.terms.currency, "USD");
  assert.equal(neg.offers[0].currency, "USD");
  assert.ok(neg.offers[0].total > 40 && neg.offers[0].total <= 45, String(neg.offers[0].total));
  assert.match(m.checkAccept({ offer_id: neg.offers[0].offer_id }).details.Price, /^\$\d\d\.\d\d \(list \$45\.00, you save \$\d+\.\d\d\)$/);
  const acc = await m.acceptOffer({ offer_id: neg.offers[0].offer_id });
  assert.equal(acc.ok, true);
  assert.equal(acc.signature_verified_in_browser, true);
  assert.equal(acc.currency, "USD");
  assert.equal(acc.currency_decimals, 2);
  const v = await m.verifyReceipt({ receipt_id: acc.receipt_id });
  assert.equal(v.valid, true);
  assert.deepEqual([v.currency, v.currency_decimals, v.currency_id, v.total], ["USD", 2, "iso4217:USD", neg.offers[0].total]);
});

test("a USDC deal: 6 decimals end to end; the budget converts exactly", async () => {
  const m = await setup();
  const neg = await m.negotiate({ sku: "shea-1kg", quantity: 1, max_total: 12.5, deliver_within_hours: 96 });
  assert.equal(neg.ok, true, neg.reason);
  assert.equal(neg.offers[0].currency, "USDC");
  const acc = await m.acceptOffer({ offer_id: neg.offers[0].offer_id });
  assert.equal(acc.currency_decimals, 6);
  const v = await m.verifyReceipt({ receipt_id: acc.receipt_id });
  assert.equal(v.currency_id, "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.equal(v.currency_decimals, 6);
  const state = JSON.stringify(m.getState());
  assert.ok(!state.includes("10000000") && !state.includes('"floor'), "floor leaked into state");
});

test("max_total with more decimals than the item's currency has is refused before anything is sent", async () => {
  const m = await setup();
  for (const [sku, max] of [["sesame-25kg", 45.001], ["shea-1kg", 12.0000001], ["rice-50kg", 170_000.001]]) {
    const r = m.checkNegotiation({ sku, quantity: 1, max_total: max, deliver_within_hours: 96 });
    assert.equal(r.ok, false, `${sku} ${max}`);
    assert.equal(r.field, "max_total");
    assert.match(r.reason, /decimal/);
  }
});

test("an sku listed in two currencies: the visitor must name one; then only that currency's sellers negotiate", async () => {
  const m = await setup([["Euro Exports", [{ sku: "sesame-25kg", title: "Sesame, 25 kg bag (export price)", unit: "bag", currency: "EUR", ask_cents: 4_200, floor_cents: 3_800, delivery_hours: 96, stock: 10 }]]]);
  const none = m.checkNegotiation({ sku: "sesame-25kg", quantity: 1, max_total: 45, deliver_within_hours: 120 });
  assert.equal(none.ok, false);
  assert.equal(none.field, "currency");
  assert.match(none.reason, /EUR/);
  assert.match(none.reason, /USD/);
  assert.equal(m.checkNegotiation({ sku: "sesame-25kg", quantity: 1, max_total: 45, deliver_within_hours: 120, currency: "GBP" }).field, "currency");
  const eur = await m.negotiate({ sku: "sesame-25kg", quantity: 1, max_total: 42, deliver_within_hours: 120, currency: "EUR" });
  assert.equal(eur.ok, true, eur.reason);
  assert.deepEqual(eur.offers.map((o) => [o.seller, o.currency]), [["Euro Exports", "EUR"]]);
  const items = m.items().filter((i) => i.sku === "sesame-25kg");
  assert.deepEqual(items.map((i) => [i.currency, i.lowest_list_price]).sort(), [["EUR", 42], ["USD", 45]], "list prices are never compared across currencies");
});

test("NGN through the page is unchanged: no currency is sent, the same offer as before (₦166,400)", async () => {
  const m = await setup();
  const neg = await m.negotiate({ sku: "rice-50kg", quantity: 2, max_total: 171_717, deliver_within_hours: 48 });
  const creates = m.requests.filter((r) => r.method === "POST" && r.url.endsWith("/v1/mandates")).map((r) => JSON.parse(r.body));
  assert.equal(creates.length, 1);
  assert.equal("currency" in creates[0], false, "an NGN request is the same as before 4.0.0");
  assert.equal(creates[0].max_total_cents, 17_171_700);
  const usd = await m.negotiate({ sku: "sesame-25kg", quantity: 1, max_total: 45, deliver_within_hours: 96 });
  assert.equal(usd.ok, true);
  assert.equal(JSON.parse(m.requests.filter((r) => r.method === "POST" && r.url.endsWith("/v1/mandates")).at(-1).body).currency, "USD");
  assert.equal(neg.offers[0].total, 166_400);
  assert.equal(neg.offers[0].currency, "NGN");
  assert.equal(m.checkAccept({ offer_id: neg.offers[0].offer_id }).details.Price, "₦166,400 (list ₦184,000, you save ₦17,600)");
});

test("actions: negotiate takes an optional currency (runtime keywords only); every amount is described in the item's currency, never 'in naira'", () => {
  const actions = [];
  registerActions({ register: (a) => actions.push(a) });
  const neg = actions.find((a) => a.name === "negotiate");
  assert.equal(neg.inputSchema.properties.currency?.type, "string");
  assert.deepEqual(neg.inputSchema.properties.currency.enum, ["NGN", "USD", "EUR", "USDC"]);
  assert.ok(!neg.inputSchema.required.includes("currency"));
  const allowed = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "format", "title", "description", "default"]);
  for (const k of Object.keys(neg.inputSchema.properties.currency)) assert.ok(allowed.has(k), k);
  for (const a of actions) assert.doesNotMatch(JSON.stringify(a.inputSchema) + a.description, /in naira/, a.name);
  assert.match(neg.inputSchema.properties.max_total.description, /item's currency/);
});

test("the bridge's copies: get_market_state says the item's currency and gives its decimals; verify_receipt gives currency and decimals", () => {
  const src = readFileSync(new URL("bridge/bridge-actions.js", SITE), "utf8");
  assert.doesNotMatch(src, /in naira/);
  assert.match(src, /currency_decimals/);
  assert.match(src, /receiptMoney/);
  assert.doesNotMatch(src, /total_cents \/ 100/);
});

test("pages: the verifier and receipts show the currency; no '/ 100' left in Oja's scripts; the vendor page has a currency select", () => {
  for (const f of ["js/app.js", "js/market.js", "js/vendor.js", "bridge/bridge-actions.js"]) {
    const src = readFileSync(new URL(f, SITE), "utf8");
    assert.doesNotMatch(src, /\/ 100\b|\* 100\b/, `${f} converts at 2 decimals`);
    assert.doesNotMatch(src, /\bnaira\(/, `${f} still formats everything as naira`);
  }
  const html = readFileSync(new URL("vendor.html", SITE), "utf8");
  const select = html.match(/<select id="currency"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(select, "a <select id=currency>");
  assert.deepEqual([...select[1].matchAll(/<option value="([A-Z]+)"/g)].map((x) => x[1]), ["NGN", "USD", "EUR", "USDC"]);
  assert.doesNotMatch(html, /\(₦\)|₦, sealed/, "price labels follow the chosen currency");
  const vendor = readFileSync(new URL("js/vendor.js", SITE), "utf8");
  assert.match(vendor, /\$\("#currency"\)\.value/);
  assert.match(vendor, /toMinor\(/);
  assert.doesNotMatch(vendor, /currency: "NGN"/);
  const app = readFileSync(new URL("js/app.js", SITE), "utf8");
  assert.match(app, /currency_decimals/, "the verifier line shows decimals");
});
