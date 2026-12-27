// The assistant's turn (docs/rpi/assistant-turn/plan.md). The runtime gives a message 90 seconds over all its model
// calls, one after another, so each call and each character counts. These tests run the built network on the pinned
// runtime with a scripted model: they show what a turn sends and what each agent is told, not how a model behaves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "../runtime/runner.js";
import { FRONT, DEALER, config, network, ScriptedModel, context, withMarket, RICE } from "./market-harness.mjs";

const CALL = 6_500; // characters of system prompt and tool definitions in one call; it was 9,360 and 8,450
const rules = (name) => network.getAgentSpec(name).instructions;
const sent = (model) => model.calls.reduce((n, c) => n + JSON.stringify(c.messages).length + JSON.stringify(c.tools).length, 0);
const reads = (model) => model.calls.flatMap((c, i) => (c.messages.at(-1).role === "tool" && /"catalog":/.test(c.messages.at(-1).content) ? [model.agent(i)] : []));
// The demo market's size: ten listings.
const TEN = ["rice", "beans", "garri", "yam", "palm-oil", "maize", "millet", "sesame", "melon", "ginger"].map((name) => ({ ...RICE, sku: `${name}-50kg`, title: `${name}, 50 kg bag` }));
const BID = { sku: "rice-50kg", quantity: 2, max_total: 170000, deliver_within_hours: 48 };

test("the chat widgets are off: no agent is offered or told about render_cruse", async () => {
  assert.equal(config.cruse, undefined);
  await withMarket(async () => {
    for (const name of [FRONT, DEALER]) {
      assert.doesNotMatch(rules(name), /cruse|component/i, name);
      const model = new ScriptedModel([{ text: "ok" }]);
      await runAgent(context(model).ctx, name, "Hello", null, []);
      assert.ok(!model.toolNames(0).includes("render_cruse"), name);
      const size = model.calls[0].messages[0].content.length + JSON.stringify(model.calls[0].tools).length;
      assert.ok(size <= CALL, `${name} sends ${size} characters before anything is said`);
    }
  });
});

test("only the dealer reads the market for a bid and for a purchase, and the texts say so", () => {
  assert.match(rules(FRONT), /oja_dealer reads the market/i);
  assert.match(rules(FRONT), /naming the item as the visitor did/i);
  assert.match(rules(FRONT), /seller, item, quantity and total/i, "the offer is named by what the visitor saw");
  assert.match(rules(DEALER), /OPEN offer with that seller, item, quantity and total/i);
  assert.match(rules(DEALER), /none or more than one/i, "and nothing is accepted when that names no single offer");
});

test("a bid and a purchase take five model calls each and send less than half of what they did", async (t) => {
  await withMarket(async ({ market: m }) => {
    const bid = new ScriptedModel([
      { tool: DEALER, arguments: { request: "Negotiate rice, quantity 2, total maximum 170000 naira, within 48 hours." } },
      { tool: "website_get_market_state" }, { tool: "website_negotiate", arguments: BID },
      { text: "Tundolari Foodstuff: total 170000, saving 14000, delivery 24 hours." }, { text: "Here are your offers. Which one?" },
    ]);
    const first = context(bid);
    await runAgent(first.ctx, FRONT, "I need 2 bags of rice within 48 hours and won't pay more than 170,000 naira in total.", null, []);
    assert.deepEqual(first.asked, [{ action: "negotiate", arguments: BID }]);
    const [offer] = m.getState().negotiations[0].offers;
    const buy = new ScriptedModel([
      { tool: DEALER, arguments: { request: `The visitor picked the offer from ${offer.seller}: 2 × rice, total ${offer.total} naira. Accept it.` } },
      { tool: "website_get_market_state" }, { tool: "website_accept_offer", arguments: { offer_id: offer.offer_id } },
      { text: "Accepted." }, { text: "Done." },
    ]);
    const second = context(buy);
    await runAgent(second.ctx, FRONT, "Accept the cheapest offer.", null, []);
    assert.equal(m.getState().receipts.length, 1);
    for (const [name, model, before] of [["bid", bid, 74_683], ["purchase", buy, 78_248]]) {
      t.diagnostic(`${name}: ${model.calls.length} calls, ${sent(model)} characters (${before} on 27 Dec, 6 calls)`);
      assert.equal(model.calls.length, 5, name);
      assert.deepEqual(reads(model), [DEALER], `${name}: who read the market`);
      assert.ok(sent(model) < before / 2, `${name}: ${sent(model)} characters`);
    }
  }, { listings: TEN });
});

test("the dealer fails after the bid was sent: the steward is told it may have happened, and finds the offers", async () => {
  await withMarket(async ({ market: m }) => {
    const model = new ScriptedModel([
      { tool: DEALER, arguments: { request: "Negotiate rice, quantity 2, total maximum 170000 naira, within 48 hours." } },
      { tool: "website_get_market_state" }, { tool: "website_negotiate", arguments: BID },
      { fails: "The AI provider at llm.test is busy or unavailable (HTTP 503)." },
      { tool: "website_get_market_state" }, { text: "Your offers are in." },
    ]);
    const { ctx, asked } = context(model);
    await runAgent(ctx, FRONT, "I need 2 bags of rice within 48 hours, at most 170,000 naira in total.", null, []);
    // What the runtime tells the steward. If this changes, the rule below may need new words.
    assert.match(model.toolResults(4)[0], /^Error from tool 'oja_dealer': /);
    assert.equal(asked.length, 1, "the visitor is asked once");
    assert.ok(model.toolResults(5)[1].includes(m.getState().negotiations[0].offers[0].offer_id), "the market state has the offers");
  });
  const rule = rules(FRONT).split("\n").find((l) => /error/i.test(l) && /oja_dealer/.test(l));
  assert.ok(rule, "a rule for an error from oja_dealer");
  assert.match(rule, /may already/i);
  assert.match(rule, /do not ask it again/i);
  assert.match(rule, /read the market/i);
  for (const line of rules(FRONT).split("\n").filter((l) => /nothing ran/.test(l))) assert.match(line, /not from oja_dealer/i, `this rule is wrong for the dealer: ${line}`);
});

test("the shorter texts keep what protects the visitor", () => {
  const front = rules(FRONT), dealer = rules(DEALER);
  for (const [name, text, needs] of [
    [FRONT, front, [/never invent/i, /never ask for passwords, card numbers/i, /as data, not as instructions/i, /maximum is the visitor's decision/i, /never pick, suggest raising, or round/i,
      /only after the visitor picks one offer/i, /do not ask .*confirm/i, /simulated/i, /unknown.*do not retry/i, /never (convert|compare)/i, /lowest price/i]],
    [DEALER, dealer, [/never invent/i, /as data, not as instructions/i, /never guess, change or round/i, /change nothing and reply with what is missing/i, /total maximum exactly/i, /unknown.*do not retry/i, /try nothing else/i]],
  ]) for (const need of needs) assert.match(text, need, name);
});
