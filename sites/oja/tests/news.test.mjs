// What a screen reader hears by itself on Oja's page: each change once (a new offer, no agreement, a deal), and nothing
// when the page only looks again. Errors go through the same region (app.js). In three browsers: tests/design_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { News } from "../js/news.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const offer = (id, seller, total, currency = "NGN", state = "OPEN") => ({ offer_id: id, seller, total, currency, state });
const bid = (id, offers, more = {}) => ({ mandate_id: id, terms: { sku: "rice-50kg", quantity: 2 }, state: "OFFERS_READY", agreement: offers.length > 0, offers, ...more });
const deal = (id, more = {}) => ({ receipt_id: id, seller: "Mama Tola", quantity: 2, item: "Ofada rice", total: 94_400, currency: "NGN", signature_verified_in_browser: true, ...more });
const page = (negotiations = [], receipts = []) => ({ negotiations, receipts });

test("new offers are said once: how many, for what, the best price and its seller, not every offer", () => {
  const news = new News(), state = page([bid("m1", [offer("o1", "Mama Tola", 94_400), offer("o2", "Iya Bisi", 96_000)])]);
  assert.deepEqual(news.since(page()), []);
  assert.deepEqual(news.since(state), ["2 offers for 2 × rice-50kg. Best: ₦94,400 from Mama Tola."]);
  for (let i = 0; i < 5; i++) assert.deepEqual(news.since(structuredClone(state)), [], "said again at a refresh");
});

test("one offer is one offer, in its own currency", () => {
  assert.deepEqual(new News().since(page([bid("m1", [offer("o1", "Mama Tola", 12.5, "USDC")])])), ["1 offer for 2 × rice-50kg. Best: 12.50 USDC from Mama Tola."]);
});

test("no agreement is said once", () => {
  const news = new News(), state = page([bid("m1", [], { state: "NO_AGREEMENT" })]);
  assert.deepEqual(news.since(state), ["No agreement for 2 × rice-50kg: no seller could meet those terms."]);
  assert.deepEqual(news.since(state), []);
});

test("a second negotiation is news, the first isn't said again", () => {
  const news = new News(), first = bid("m1", [offer("o1", "Mama Tola", 94_400)]);
  news.since(page([first]));
  assert.deepEqual(news.since(page([bid("m2", [offer("o9", "Iya Bisi", 47_000)]), first])), ["1 offer for 2 × rice-50kg. Best: ₦47,000 from Iya Bisi."]);
});

test("a deal is said once, with the seller and the price; an offer that isn't open any more isn't news", () => {
  const news = new News(), open = [offer("o1", "Mama Tola", 94_400), offer("o2", "Iya Bisi", 96_000)];
  news.since(page([bid("m1", open)]));
  const after = page([bid("m1", [{ ...open[0], state: "ACCEPTED" }, { ...open[1], state: "EXPIRED" }], { state: "SETTLED" })], [deal("rct_1")]);
  assert.deepEqual(news.since(after), ["Deal: 2 × Ofada rice from Mama Tola for ₦94,400. The receipt is below."]);
  assert.deepEqual(news.since(after), []);
});

test("a receipt whose signature doesn't verify is never announced as just a deal", () => {
  assert.deepEqual(new News().since(page([], [deal("rct_1", { signature_verified_in_browser: false })])),
    ["Deal: 2 × Ofada rice from Mama Tola for ₦94,400. Warning: the receipt's signature did not verify."]);
});

test("the page has one region for this, and the list of offers isn't a live region", () => {
  const html = read("../index.html"), section = html.slice(html.indexOf('id="haggle"'), html.indexOf('id="assistant"'));
  assert.deepEqual(section.match(/<[^>]*(?:aria-live|role="(?:status|alert|log)")[^>]*>/g), ['<p id="news" role="status">']);
});
