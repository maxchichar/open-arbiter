// After a failed message the chat shows only the failure, though the bid or the purchase may have gone through
// (docs/rpi/assistant-turn/plan.md). The page then says what it holds. The browser half is in design_check.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TraceBus } from "../runtime/trace.js";
import { afterFailure, watchTurns } from "../js/turn-notice.js";

const offer = (o = {}) => ({ offer_id: "off_1", seller: "Tundolari Foodstuff", state: "OPEN", ...o });
const bid = (id, offers, o = {}) => ({ mandate_id: id, offers, receipt_id: null, ...o });
const receipt = (id, o = {}) => ({ receipt_id: id, signature_verified_in_browser: true, ...o });
const state = (negotiations = [], receipts = []) => ({ negotiations, receipts });
const said = (before, after) => afterFailure(before, after)?.text;

test("a bid that went through is named, with its open offers", () => {
  assert.deepEqual(afterFailure(state(), state([bid("m1", [offer(), offer({ offer_id: "off_2" })])])), {
    text: "The assistant's reply failed, but your bid went through. Its 2 offers are on this page, and you can accept one there. Don't send the same bid again.", link: "See your offers", href: "#negotiations" });
  assert.match(said(state(), state([bid("m1", [offer()])])), /Its 1 offer is on this page, and you can accept it there/);
  assert.match(said(state(), state([bid("m1", [])])), /your bid went through\. No seller could meet those terms/);
});

test("a purchase that went through is named first, so nobody buys twice", () => {
  const before = state([bid("m1", [offer()])]), after = state([bid("m1", [offer({ state: "ACCEPTED" })])], [receipt("rct_1")]);
  assert.deepEqual(afterFailure(before, after), {
    text: "The assistant's reply failed, but your purchase went through. Its signed receipt is on this page. Don't buy again.", link: "See your receipt", href: "#receipts" });
  assert.match(said(before, state(after.negotiations, [receipt("rct_1", { signature_verified_in_browser: false })])), /purchase went through\. Warning: its receipt's signature did not verify/);
});

test("a purchase with no answer is never called done", () => {
  const before = state([bid("m1", [offer()])]);
  const text = said(before, state([bid("m1", [offer({ state: "UNKNOWN" })])]));
  assert.match(text, /it isn't known yet whether your purchase went through/);
  assert.match(text, /Don't accept again/);
  assert.doesNotMatch(text, /but your/);
});

test("nothing new: what the page shows still stands; an empty page or an expired offer claims nothing", () => {
  const open = state([bid("m1", [offer()])]), bought = state([], [receipt("rct_1")]);
  assert.equal(said(open, open), "The assistant's reply failed. The offers on this page still stand.");
  assert.equal(said(bought, bought), "The assistant's reply failed. Your receipts on this page still stand.");
  const both = state([bid("m1", [offer()])], [receipt("rct_1")]);
  assert.equal(said(both, both), "The assistant's reply failed. The offers and receipts on this page still stand.");
  for (const gone of [state(), state([bid("m1", [])]), state([bid("m1", [offer({ state: "EXPIRED" })])]), state([bid("m1", [offer({ state: "VOID" })])])]) assert.equal(afterFailure(gone, gone), null);
});

test("a purchase with no answer is asked about once more, and the notice then says what came of it", async () => {
  const trace = new TraceBus(), shown = [];
  let now = state([bid("m1", [offer()])]), asked = 0;
  watchTurns(trace, () => now, (notice) => shown.push(notice?.text ?? null), async () => { asked += 1; now = state([bid("m1", [offer({ state: "ACCEPTED" })])], [receipt("rct_1")]); });
  const run = trace.start("run", {});
  now = state([bid("m1", [offer({ state: "UNKNOWN" })])]);
  trace.fail(run, new Error("HTTP 503"));
  await new Promise((done) => setTimeout(done));
  assert.equal(asked, 1);
  assert.match(shown[1], /isn't known yet/);
  assert.match(shown[2], /your purchase went through/);
});

test("it listens to the runtime's own events: only a failed message shows a notice, and the next message clears it", () => {
  const trace = new TraceBus(), shown = [];
  let now = state();
  watchTurns(trace, () => now, (notice) => shown.push(notice?.text ?? null));
  const first = trace.start("run", { input: "hello" });
  trace.fail(trace.start("model_call", {}), new Error("HTTP 503")); // one call failing isn't the message failing
  assert.deepEqual(shown, [null]);
  now = state([bid("m1", [offer()])]);
  trace.fail(first, new Error("HTTP 503"));
  assert.match(shown[1], /your bid went through/);
  trace.end(trace.start("run", { input: "again" }), { answerPreview: "ok" });
  assert.deepEqual(shown.slice(2), [null]);
});
