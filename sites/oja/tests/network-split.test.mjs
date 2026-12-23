// P5.1 (Sprint 1, option B): a two-agent network. oja_steward talks to the visitor and reads;
// oja_dealer is the only agent that can negotiate or accept. These tests run the built network
// on the pinned runtime (runtime/runner.js) with a scripted model and an in-memory arbiter, the
// way upstream's agentified tests do, so they check what the runtime really offers each agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../../../arbiter/src/index.js";
import { memoryD1 } from "../../../arbiter/test/sqlite-d1.mjs";
import { generateSigningKey, keyId } from "../../../arbiter/src/crypto.js";
import { ArbiterClient } from "../js/arbiter-client.js";
import { Market, App } from "../js/market.js";
import { registerActions } from "../site-actions.js";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
const NETWORK = "oja_market";
const BASE = "http://localhost:8080";
const FRONT = "oja_steward";
const DEALER = "oja_dealer";
const BINDING = ["website_negotiate", "website_accept_offer"];
// Upstream's limit per model call: system prompt plus tool definitions (network_design.md).
const CALL_BUDGET = 16000;
// Upstream warns above this many instruction characters per agent (build_network.mjs).
const INSTRUCTION_LIMIT = 5000;

const config = read(`${NETWORK}.network.json`);
const network = new AgentNetwork(config, NETWORK);
const agents = config.tools.filter((t) => !t.toolbox);
const agent = (name) => agents.find((a) => a.name === name);

/** Replays a fixed script of tool calls and answers, and records what each call was sent. */
class ScriptedModel {
  constructor(steps) { this.steps = steps; this.calls = []; }
  async chat(request) {
    this.calls.push({ tools: [...(request.tools || [])], messages: [...(request.messages || [])] });
    const step = this.steps[this.calls.length - 1];
    if (!step) throw new Error(`ScriptedModel ran out of steps after ${this.steps.length} replies.`);
    if (step.tool) return { content: "", toolCalls: [{ id: `call-${this.calls.length}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments || {}) } }] };
    return { content: step.text, toolCalls: [] };
  }
  toolNames(i) { return this.calls[i].tools.map((t) => t.function.name); }
  /** Which agent made call i, told by the system prompt the runtime sent. */
  agent(i) { return agents.find((a) => this.calls[i].messages[0].content.startsWith(network.getAgentSpec(a.name).instructions.trim()))?.name; }
  toolResults(i) { return this.calls[i].messages.filter((m) => m.role === "tool").map((m) => m.content); }
}

/** An in-memory arbiter with one seller and one rice listing, and the page's Market on it. */
async function market() {
  const { privateJwk, publicJwk } = await generateSigningKey();
  const pub = { kid: await keyId(publicJwk), kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
  const env = { DB: memoryD1(), ADMIN_TOKEN: "admin", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk) };
  const requests = [];
  const fetchImpl = async (url, init = {}) => { requests.push(`${init.method || "GET"} ${new URL(url).pathname}`); return worker.fetch(new Request(url, init), env); };
  const f = (path, init) => fetchImpl(`https://arb.test${path}`, init);
  const seller = await (await f("/v1/vendors", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ name: "Tundolari Foodstuff" }) })).json();
  await f("/v1/listings", { method: "PUT", headers: { authorization: `Bearer ${seller.api_key}`, "content-type": "application/json" }, body: JSON.stringify({ sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_200_000, floor_cents: 8_100_000, delivery_hours: 24, stock: 3 }) });
  const m = new Market(new ArbiterClient("https://arb.test", { fetchImpl, pinnedKeys: [pub] }));
  await m.refreshCatalog();
  requests.length = 0;
  return { market: m, requests, writes: () => requests.filter((r) => !r.startsWith("GET ")) };
}

/** The runner context the engine would build, with a confirmation dialog that records each ask. */
function context(model, { approve = true } = {}) {
  const registry = new ActionRegistry();
  registerActions({ register: (d) => registry.register({ base: BASE, network: NETWORK }, d) });
  const asked = [];
  return {
    asked,
    ctx: {
      network, manifest: read("agent-manifest.json"), actions: registry,
      baseOrigin: BASE, displayOrigin: new URL(BASE).host, trace: new TraceBus(),
      isTop: true, frontMan: network.findFrontMan(), history: [], llm: model,
      confirmWebsiteActions: async (items) => { asked.push(...items.map((i) => ({ action: i.action, arguments: i.arguments }))); return approve; },
    },
  };
}

async function withMarket(fn) {
  const m = await market();
  const saved = App.page;
  App.page = m.market;
  try { return await fn(m); } finally { App.page = saved; }
}

test("the network has two agents, and only oja_dealer is given negotiate and accept_offer", () => {
  assert.deepEqual(agents.map((a) => a.name).sort(), [DEALER, FRONT]);
  assert.equal(network.findFrontMan(), FRONT);
  assert.deepEqual([...agent(FRONT).tools].sort(), [DEALER, "website_get_market_state", "website_verify_receipt"].sort());
  for (const name of BINDING) {
    assert.deepEqual(agents.filter((a) => a.tools.includes(name)).map((a) => a.name), [DEALER], `${name} belongs to ${DEALER} alone`);
  }
  assert.deepEqual([...agent(DEALER).tools].sort(), ["website_accept_offer", "website_get_market_state", "website_negotiate"]);
});

test("the front agent's instructions name no website_* tool, and each agent stays under 5,000 instruction characters", () => {
  const front = network.getAgentSpec(FRONT).instructions;
  assert.deepEqual(front.match(/website_[a-z]\w*/g) || [], [], "upstream: the front agent's lines name no website_* tools; each tool's rules live in its description");
  for (const { name } of agents) {
    const n = network.getAgentSpec(name).instructions.length;
    assert.ok(n < INSTRUCTION_LIMIT, `${name} has ${n} instruction characters`);
  }
});

for (const name of [FRONT, DEALER]) {
  test(`one model call by ${name} sends at most ${CALL_BUDGET} characters of system prompt and tool definitions`, async (t) => {
    await withMarket(async () => {
      const model = new ScriptedModel([{ text: "ok" }]);
      const { ctx } = context(model);
      await runAgent(ctx, name, "What rice is in the market?", null, []);
      const prompt = model.calls[0].messages[0].content.length;
      const tools = JSON.stringify(model.calls[0].tools).length;
      t.diagnostic(`${name}: ${prompt} characters of system prompt, ${tools} of tool definitions`);
      assert.ok(prompt + tools <= CALL_BUDGET, `${name} sends ${prompt + tools} characters per call`);
    });
  });
}

test("a bid goes through the dealer: the front agent is not offered negotiate, the visitor confirms the dealer's call", async () => {
  await withMarket(async ({ market: m, writes }) => {
    const request = "Negotiate 2 bags of rice (sku rice-50kg) for the visitor: total maximum 170000 naira, delivery within 48 hours.";
    const model = new ScriptedModel([
      { tool: DEALER, arguments: { request } },
      { tool: "website_get_market_state" },
      { tool: "website_negotiate", arguments: { sku: "rice-50kg", quantity: 2, max_total: 170000, deliver_within_hours: 48 } },
      { text: "Offers: Tundolari Foodstuff." },
      { text: "Here are your offers." },
    ]);
    const { ctx, asked } = context(model);
    const result = await runAgent(ctx, FRONT, "I need 2 bags of rice within 48 hours, at most 170,000 naira in total.", null, []);
    assert.match(result.text, /offers/);
    assert.deepEqual(model.calls.map((_, i) => model.agent(i)), [FRONT, DEALER, DEALER, DEALER, FRONT]);
    for (const name of BINDING) assert.ok(!model.toolNames(0).includes(name), `the front agent is offered ${name}`);
    assert.ok(model.toolNames(0).includes(DEALER));
    assert.ok(model.toolNames(1).includes("website_negotiate"), "the dealer is offered negotiate");
    assert.equal(model.calls[1].messages.at(-1).content.includes(request), true, "the dealer gets the front agent's request");
    assert.deepEqual(asked, [{ action: "negotiate", arguments: { sku: "rice-50kg", quantity: 2, max_total: 170000, deliver_within_hours: 48 } }]);
    assert.equal(m.getState().negotiations.length, 1);
    assert.ok(writes().some((r) => r === "POST /v1/mandates"));
  });
});

test("an accept goes through the dealer and returns a receipt verified in the browser", async () => {
  await withMarket(async ({ market: m }) => {
    const neg = await m.negotiate({ sku: "rice-50kg", quantity: 1, max_total: 90000, deliver_within_hours: 48 });
    assert.equal(neg.ok, true);
    const offerId = neg.offers[0].offer_id;
    const model = new ScriptedModel([
      { tool: DEALER, arguments: { request: `The visitor picked offer ${offerId} from Tundolari Foodstuff. Accept it.` } },
      { tool: "website_get_market_state" },
      { tool: "website_accept_offer", arguments: { offer_id: offerId } },
      { text: "Accepted." },
      { text: "Done." },
    ]);
    const { ctx, asked } = context(model);
    await runAgent(ctx, FRONT, "Accept the Tundolari offer.", null, []);
    assert.deepEqual(model.calls.map((_, i) => model.agent(i)), [FRONT, DEALER, DEALER, DEALER, FRONT]);
    assert.ok(!model.toolNames(0).includes("website_accept_offer"), "the front agent is offered accept_offer");
    assert.ok(model.toolNames(2).includes("website_accept_offer"));
    assert.deepEqual(asked, [{ action: "accept_offer", arguments: { offer_id: offerId } }]);
    const receipt = m.getState().receipts[0];
    assert.ok(receipt, "a receipt");
    assert.equal(receipt.signature_verified_in_browser, true);
  });
});

test("the dealer changes nothing when a term is missing or the visitor declines", async () => {
  assert.match(network.getAgentSpec(DEALER).instructions, /missing/i, "the dealer's instructions say to reply with what is missing");
  await withMarket(async ({ market: m, writes }) => {
    // No maximum: the schema refuses the call before any dialog or request.
    const model = new ScriptedModel([
      { tool: "website_negotiate", arguments: { sku: "rice-50kg", quantity: 2, deliver_within_hours: 48 } },
      { text: "The total maximum is missing." },
    ]);
    const { ctx, asked } = context(model);
    const result = await runAgent(ctx, DEALER, "Negotiate 2 bags of rice-50kg, delivery within 48 hours.", null, []);
    assert.match(result.text, /missing/);
    assert.deepEqual(asked, []);
    assert.deepEqual(writes(), []);
    // The visitor declines the dialog: nothing is sent.
    const declined = new ScriptedModel([
      { tool: "website_negotiate", arguments: { sku: "rice-50kg", quantity: 2, max_total: 170000, deliver_within_hours: 48 } },
      { text: "The visitor declined." },
    ]);
    const d = context(declined, { approve: false });
    await runAgent(d.ctx, DEALER, "Negotiate 2 bags of rice-50kg, total maximum 170000, within 48 hours.", null, []);
    assert.equal(d.asked.length, 1);
    assert.deepEqual(writes(), []);
    assert.equal(m.getState().negotiations.length, 0);
  });
});

test("if the front agent calls negotiate itself, the runtime refuses and nothing is sent", async () => {
  await withMarket(async ({ writes }) => {
    const model = new ScriptedModel([
      { tool: "website_negotiate", arguments: { sku: "rice-50kg", quantity: 2, max_total: 170000, deliver_within_hours: 48 } },
      { text: "I could not do that." },
    ]);
    const { ctx, asked } = context(model);
    await runAgent(ctx, FRONT, "Negotiate 2 bags of rice.", null, []);
    assert.deepEqual(asked, []);
    assert.deepEqual(writes(), []);
  });
});
