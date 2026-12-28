// Shared by network-split.test.mjs and injection.test.mjs: the built network on the pinned runtime
// (runtime/runner.js), a scripted model, and the page's Market on an in-memory arbiter.
import { readFileSync } from "node:fs";
import worker from "../../../arbiter/src/index.js";
import { memoryD1 } from "../../../arbiter/test/sqlite-d1.mjs";
import { generateSigningKey, keyId } from "../../../arbiter/src/crypto.js";
import { ArbiterClient } from "../js/arbiter-client.js";
import { Market, App } from "../js/market.js";
import { registerActions } from "../site-actions.js";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { TraceBus } from "../runtime/trace.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
export const NETWORK = "oja_market";
export const BASE = "http://localhost:8080";
export const FRONT = "oja_steward";
export const DEALER = "oja_dealer";

export const config = read(`${NETWORK}.network.json`);
export const network = new AgentNetwork(config, NETWORK);
export const agents = config.tools.filter((t) => !t.toolbox);

/** Replays a fixed script of tool calls and answers, and records what each call was sent. */
export class ScriptedModel {
  constructor(steps) { this.steps = steps; this.calls = []; }
  async chat(request) {
    this.calls.push({ tools: [...(request.tools || [])], messages: [...(request.messages || [])] });
    const step = this.steps[this.calls.length - 1];
    if (!step) throw new Error(`ScriptedModel ran out of steps after ${this.steps.length} replies.`);
    if (step.fails) throw new Error(step.fails); // the provider refused this call
    if (step.tool) return { content: "", toolCalls: [{ id: `call-${this.calls.length}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments || {}) } }] };
    return { content: step.text, toolCalls: [] };
  }
  toolNames(i) { return this.calls[i].tools.map((t) => t.function.name); }
  /** Which agent made call i, told by the system prompt the runtime sent. */
  agent(i) { return agents.find((a) => this.calls[i].messages[0].content.startsWith(network.getAgentSpec(a.name).instructions.trim()))?.name; }
  toolResults(i) { return this.calls[i].messages.filter((m) => m.role === "tool").map((m) => m.content); }
}

/** One seller's rice, the default catalogue. */
export const RICE = { seller: "Tundolari Foodstuff", sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_200_000, floor_cents: 8_100_000, delivery_hours: 24, stock: 3 };

/** An in-memory arbiter with these listings, and the page's Market on it. */
export async function market({ listings = [RICE] } = {}) {
  const { privateJwk, publicJwk } = await generateSigningKey();
  const pub = { kid: await keyId(publicJwk), kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
  const env = { DB: memoryD1(), ADMIN_TOKEN: "admin", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk) };
  const requests = [];
  const sent = []; // the body of each request that changes something
  const fetchImpl = async (url, init = {}) => {
    requests.push(`${init.method || "GET"} ${new URL(url).pathname}`);
    if (init.body) sent.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    return worker.fetch(new Request(url, init), env);
  };
  const f = (path, init) => fetchImpl(`https://arb.test${path}`, init);
  const keys = new Map();
  for (const { seller, ...listing } of listings) {
    if (!keys.has(seller)) {
      const made = await (await f("/v1/vendors", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ name: seller }) })).json();
      keys.set(seller, made.api_key);
    }
    const put = await f("/v1/listings", { method: "PUT", headers: { authorization: `Bearer ${keys.get(seller)}`, "content-type": "application/json" }, body: JSON.stringify(listing) });
    if (!put.ok) throw new Error(`listing refused: ${await put.text()}`);
  }
  const m = new Market(new ArbiterClient("https://arb.test", { fetchImpl, pinnedKeys: [pub] }));
  await m.refreshCatalog();
  requests.length = sent.length = 0;
  return { market: m, requests, sent, fetchImpl, writes: () => requests.filter((r) => !r.startsWith("GET ")) };
}

/** The runner context the engine would build, with a confirmation dialog that records each ask. */
export function context(model, { approve = true, isTop = true, actions = registerActions } = {}) {
  const registry = new ActionRegistry();
  actions({ register: (d) => registry.register({ base: BASE, network: NETWORK }, d) });
  const asked = [];
  return {
    asked,
    ctx: {
      network, manifest: read("agent-manifest.json"), actions: registry,
      baseOrigin: BASE, displayOrigin: new URL(BASE).host, trace: new TraceBus(),
      isTop, frontMan: network.findFrontMan(), history: [], llm: model,
      confirmWebsiteActions: async (items) => { asked.push(...items.map((i) => ({ action: i.action, arguments: i.arguments }))); return approve; },
    },
  };
}

export async function withMarket(fn, options) {
  const m = await market(options);
  const saved = App.page;
  App.page = m.market;
  try { return await fn(m); } finally { App.page = saved; }
}
