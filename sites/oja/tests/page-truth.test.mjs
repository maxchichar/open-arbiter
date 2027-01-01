// Red-team pass, 1 Jan 2027: what the visitor is told. The bid's box names every kind of goods that the bid covers; a
// purchase whose answer was lost is looked up again until the arbiter answers, and the page then says what happened.
// The browser half is in design_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { market, RICE } from "./market-harness.mjs";
import { Market } from "../js/market.js";
import { afterLookingAgain } from "../js/turn-notice.js";

const TERMS = { sku: "rice-50kg", quantity: 2, max_total: 200_000, deliver_within_hours: 100 };
const OFADA = { ...RICE, seller: "Okapemi Provisions", title: "Ofada rice, 50 kg bag", ask_cents: 8_900_000, delivery_hours: 6 };
const LONG = { ...RICE, seller: "Zuvaleko Grains", title: "Long-grain rice, 50 kg bag", ask_cents: 9_500_000, delivery_hours: 72 };
const item = (m, extra) => m.checkNegotiation({ ...TERMS, ...extra }).details.Item;

test("the bid's box names each kind of goods the bid covers, not only the cheapest seller's", async () => {
  const { market: page } = await market({ listings: [RICE, OFADA, LONG] });
  assert.equal(item(page), "2 × bag of ofada rice, rice or long-grain rice (rice-50kg)");
  const id = (name) => page.catalog.find((r) => r.vendor_name === name).vendor_id;
  assert.equal(item(page, { seller_ids: [id("Zuvaleko Grains")] }), "2 × bag of long-grain rice (rice-50kg)", "only the chosen sellers' goods");
  const one = await market({ listings: [RICE, { ...RICE, seller: "Another" }] });
  assert.equal(item(one.market), "2 × bag of rice (rice-50kg)", "the same goods are named once");
});

test("the page knows when it has to ask again: no market, or a purchase without an answer", () => {
  const m = new Market({});
  assert.equal(m.unsettled(), false);
  m.catalogError = "Too many requests from this address. Retry in 60 s.";
  assert.equal(m.unsettled(), true);
  m.catalogError = null;
  m.unknownOffers.add("off_1");
  assert.equal(m.unsettled(), true);
});

test("two looks at once add a lost purchase's receipt once", async () => {
  const { page, client, state } = await lost();
  state.back = true;
  await Promise.all([page.refreshCatalog(), page.refreshCatalog(), page.refreshCatalog()]);
  assert.equal(page.receipts.length, 1);
  assert.equal(page.unsettled(), false);
  assert.ok(client);
});

/** A purchase that the arbiter made, whose answer was lost; then the arbiter is away until state.back. */
async function lost() {
  const made = await market({ listings: [RICE] });
  const { market: page } = made, client = page.client, state = { back: false };
  const deal = await page.negotiate({ ...TERMS, quantity: 1 });
  const accept = client.accept.bind(client), outcome = client.outcome.bind(client);
  client.accept = async (id, o) => { await accept(id, o); return { ok: false, unknown: true, reason: "No answer" }; };
  client.outcome = async (id) => (state.back ? outcome(id) : { ok: false, reason: "away" });
  await assert.rejects(page.acceptOffer({ offer_id: deal.offers[0].offer_id }));
  return { page, client, state, offerId: deal.offers[0].offer_id };
}

test("after a lost answer the page says what the arbiter says, and nothing before it knows", async () => {
  const { page, state, offerId } = await lost();
  await page.refreshCatalog();
  assert.equal(afterLookingAgain(page.getState(), offerId), null, "still unknown: nothing to say");
  state.back = true;
  await page.refreshCatalog();
  const [receipt] = page.getState().receipts;
  assert.deepEqual(afterLookingAgain(page.getState(), offerId), { text: `Your purchase went through after all. Receipt ${receipt.receipt_id} is on this page.`, error: false });
  const not = { negotiations: [{ offers: [{ offer_id: "off_1", state: "OPEN" }], receipt_id: null }], receipts: [] };
  assert.deepEqual(afterLookingAgain(not, "off_1"), { text: "That purchase didn't go through: the arbiter has no deal for this offer. Nothing was bought.", error: true });
  const other = { negotiations: [{ offers: [{ offer_id: "off_1", state: "VOID" }, { offer_id: "off_2", state: "ACCEPTED" }], receipt_id: "rct_2" }], receipts: [] };
  assert.match(afterLookingAgain(other, "off_1").text, /didn't go through/);
  assert.equal(afterLookingAgain({ negotiations: [], receipts: [] }, "off_1"), null);
});

test("a checkpoint that couldn't be loaded isn't called unverified", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /!r\.ok\) status\.textContent = "The latest checkpoint could not be loaded\./);
});
