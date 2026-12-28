// The scripted LLM used by browser_check.py: when the arbiter refuses a negotiation up front, both
// Oja agents' answers name the refusal code, so a failed browser run says which rule refused it.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./fake-llm.mjs", import.meta.url));
const port = 18000 + (process.pid % 1000);
let child;

before(async () => {
  child = spawn(process.execPath, [script, String(port)], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => { if (String(d).includes("fake LLM on")) resolve(); });
    child.on("exit", (code) => reject(new Error(`fake-llm exited ${code}`)));
  });
});
after(() => child.kill());

/** One chat turn; returns the streamed text answer, or the tool it called. */
async function turn(tools, messages) {
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "fake-1", stream: true, tools: tools.map((name) => ({ type: "function", function: { name } })), messages }),
  });
  let text = "", tool = null;
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith("data: {")) continue;
    const delta = JSON.parse(line.slice(6)).choices[0].delta;
    text += delta.content ?? "";
    tool ??= delta.tool_calls?.[0]?.function?.name ?? null;
  }
  return { text, tool };
}

const DEALER = ["website_get_market_state", "website_negotiate", "website_accept_offer", "render_cruse"];
const STEWARD = ["website_get_market_state", "website_verify_receipt", "oja_dealer", "render_cruse"];
const refusal = { ok: false, reason: "These exact terms were already negotiated. Change the quantity, deadline or vendors to negotiate again; changing only the budget is not allowed.", code: "identical_terms" };
const calledWith = (name, content, id = name) => [
  { role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name, arguments: "{}" } }] },
  { role: "tool", tool_call_id: id, content },
];
// The dealer reads the market before it negotiates.
const readMarket = calledWith("website_get_market_state", JSON.stringify({ catalogue: [] }));

for (const [form, content] of [
  ["plain JSON", JSON.stringify(refusal)],
  ["JSON inside a string", JSON.stringify({ action: "https://oja.example/oja_market#negotiate", result: JSON.stringify(refusal) })],
]) {
  test(`the dealer names the refusal code (${form})`, async () => {
    const ask = { role: "user", content: "Negotiate sku rice-50kg quantity 2, total maximum 170000 naira, within 30 hours." };
    const { text, tool } = await turn(DEALER, [ask, ...readMarket, ...calledWith("website_negotiate", content)]);
    assert.equal(tool, null);
    assert.match(text, /^No agreement this time \(refusal code: identical_terms\)\./);
  });
}

test("the front agent passes the dealer's refusal code on", async () => {
  const ask = { role: "user", content: "I need 2 bags of rice within 30 hours and won't pay more than 170,000 naira in total." };
  const dealerSaid = `No agreement this time (refusal code: identical_terms). ${JSON.stringify(refusal).slice(0, 120)}`;
  const { text } = await turn(STEWARD, [ask, ...calledWith("oja_dealer", dealerSaid)]);
  assert.match(text, /^No agreement this time \(refusal code: identical_terms\)\./);
});

test("offers still come through unchanged", async () => {
  const ask = { role: "user", content: "Negotiate sku rice-50kg quantity 2, total maximum 170000 naira, within 30 hours." };
  const ok = JSON.stringify({ ok: true, offers: [{ offer_id: "off_1", seller: "Okapemi Provisions", total: 166400, saving: 3600, delivery_hours: 6 }] });
  const { text } = await turn(DEALER, [ask, ...readMarket, ...calledWith("website_negotiate", ok)]);
  assert.equal(text, "Okapemi Provisions: total 166400, saving 3600, delivery 6 hours");
});
