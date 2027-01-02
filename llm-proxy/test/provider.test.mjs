// What goes to the provider and what comes back (docs/rpi/llm-proxy/plan.md, 5, 7 and 8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LlmClient } from "../../sites/oja/runtime/llm.js";
import { answer, ask, proxy, stream, BODY, PROVIDER_KEY, SITE } from "./fakes.mjs";
import { MAX_OUTPUT_TOKENS } from "../src/money.js";

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const SIGNATURE = { google: { thought_signature: "c2lnbmF0dXJl" } };
const PROJECT = "projects/made-up-project-0123456789";
const TOOL = { type: "function", function: { name: "website_negotiate", description: "Send a bid", parameters: { type: "object", properties: { sku: { type: "string" } } } } };

test("the provider gets the site's key, the known fields, a highest output length, and nothing else of the visitor's", async () => {
  const p = proxy();
  await p.ask(ask({ headers: { cookie: "a=b", "user-agent": "Visitor/1", referer: "https://oja.example/x" }, body: { ...BODY, tools: [TOOL], tool_choice: "auto",
    max_tokens: 60000, n: 8, service_tier: "priority", reasoning_effort: "high", extra_body: { google: { x: 1 } }, web_search_options: {}, user: "me" } }));
  const [{ url, method, headers, body, redirect }] = p.sent;
  assert.equal(redirect, "manual", "a redirect would take the key elsewhere");
  assert.equal(url, GOOGLE);
  assert.equal(method, "POST");
  assert.deepEqual([...headers].sort(), [["authorization", `Bearer ${PROVIDER_KEY}`], ["content-type", "application/json"]]);
  assert.deepEqual(JSON.parse(body), { model: "gemini-3.5-flash-lite", messages: BODY.messages, tools: [TOOL], tool_choice: "auto", stream: true, stream_options: { include_usage: true }, max_tokens: MAX_OUTPUT_TOKENS });
});

test("a tool call goes back with its signature, which Gemini demands, and without fields we don't know", async () => {
  const call = { id: "c1", type: "function", function: { name: "website_negotiate", arguments: "{}" } };
  const p = proxy();
  await p.ask(ask({ body: { ...BODY, messages: [...BODY.messages, { role: "assistant", content: null, tool_calls: [{ ...call, extra_content: SIGNATURE, more: 1 }], more: 1 }, { role: "tool", tool_call_id: "c1", name: "website_negotiate", content: "{}" }] } }));
  assert.deepEqual(JSON.parse(p.sent[0].body).messages.slice(2), [{ role: "assistant", content: null, tool_calls: [{ ...call, extra_content: SIGNATURE }] }, { role: "tool", content: "{}", name: "website_negotiate", tool_call_id: "c1" }]);
});

test("the provider's key goes to Google only: a deployed Worker ignores another address, a local one takes a loopback one", async () => {
  for (const ENVIRONMENT of ["staging", "production", undefined]) {
    const p = proxy({ env: { ENVIRONMENT, PROVIDER_URL: "http://127.0.0.1:8799/chat/completions" } });
    await p.ask();
    assert.equal(p.sent[0].url, GOOGLE, String(ENVIRONMENT));
  }
  const local = proxy({ env: { ENVIRONMENT: "local", PROVIDER_URL: "http://127.0.0.1:8799/chat/completions" } });
  await local.ask();
  assert.equal(local.sent[0].url, "http://127.0.0.1:8799/chat/completions");
  const elsewhere = proxy({ env: { ENVIRONMENT: "local", PROVIDER_URL: "https://evil.example/" } });
  await elsewhere.ask();
  assert.equal(elsewhere.sent[0].url, GOOGLE);
});

test("the log names an answer without a token count: its hold stands", async () => {
  const p = proxy({ replies: [() => answer("x", null)] });
  await p.ask();
  assert.equal(p.lines.at(-1).code, "uncounted");
});

test("the runtime's own client reads the answer: text, a tool call with its signature, and the tokens, however the bytes are cut", async () => {
  const text = [{ choices: [{ index: 0, delta: { role: "assistant", content: "₦91,200 " } }] },
    { choices: [{ index: 0, delta: { tool_calls: [{ id: "c1", type: "function", function: { name: "website_negotiate", arguments: '{"sku":"rice"}' }, extra_content: SIGNATURE }] } }] },
    { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 12 } }].map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join("") + "data: [DONE]"; // no last line end
  const bytes = new TextEncoder().encode(text);
  const p = proxy({ replies: [() => new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } }), { headers: { "content-type": "text/event-stream; charset=utf-8" } })] });
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => p.send(new Request(url, { ...init, signal: undefined, headers: { ...init.headers, origin: SITE, "cf-connecting-ip": "203.0.113.7" } }));
  try {
    const client = new LlmClient({ baseUrl: "https://oja-llm.example/v1", publisherFunded: true, apiKey: "visitor-key" });
    const got = await client.chat({ model: BODY.model, messages: BODY.messages, tools: [TOOL] });
    assert.equal(got.content, "₦91,200 ");
    assert.deepEqual(got.toolCalls, [{ id: "c1", type: "function", function: { name: "website_negotiate", arguments: '{"sku":"rice"}' }, extra_content: SIGNATURE }]);
    assert.equal(got.finishReason, "tool_calls");
    assert.equal(got.usage.total_tokens, 12);
  } finally { globalThis.fetch = real; }
});

test("one retry after 429 or 503, after the wait the provider asks for, never more than 15 s", async () => {
  for (const [status, header, wait] of [[429, "3", 3000], [503, null, 8000], [429, "600", 15000], [503, "soon", 8000], [429, "0", 0]]) {
    const p = proxy({ replies: [() => new Response("busy", { status, headers: header === null ? {} : { "retry-after": header } }), () => answer()] });
    const r = await p.ask();
    assert.equal(r.status, 200, `${status} ${header}`);
    assert.deepEqual(p.waits, [wait]);
    assert.equal(p.sent.length, 2);
    assert.equal(p.sent[0].body, p.sent[1].body);
    assert.equal(p.calls().length, 1, "one call, one hold");
    assert.equal(p.lines.at(-1).waited_ms, wait);
  }
});

test("busy twice: the visitor is told so, with no second retry; another failure is not repeated", async () => {
  for (const [status, says, tries] of [[429, /busy right now/, 2], [503, /busy right now/, 2], [400, /could not answer/, 1], [401, /could not answer/, 1], [402, /could not answer/, 1], [500, /could not answer/, 1]]) {
    const p = proxy({ replies: [() => new Response("x", { status })] }), r = await p.ask();
    assert.equal(r.status, tries === 2 ? 503 : 502, String(status));
    assert.match(r.text, says);
    assert.match(r.text, /your own key in ⚙ AI model settings/);
    assert.equal(p.sent.length, tries);
    assert.equal(p.spent(), 0);
    assert.equal(p.lines.at(-1).provider, status, "the log says what the provider answered");
  }
});

test("the provider's error text, headers and ids reach neither the visitor nor the log", async () => {
  const error = JSON.stringify({ error: { message: `Quota exceeded for ${PROJECT}` } }), headers = { "x-goog-project": PROJECT, "content-type": "application/json" };
  const replies = [
    () => new Response(error, { status: 429, headers }), () => new Response(error, { status: 403, headers }), () => new Response(error, { status: 200, headers }),
    () => stream(`data: ${error}\n\n`, { headers: { "content-type": "text/event-stream", "x-goog-project": PROJECT } }),
    () => stream(`: ${PROJECT}\nevent: ${PROJECT}\ndata: ${PROJECT}\n\ndata: {"note":"${PROJECT}"}\n\ndata: ${JSON.stringify({ id: PROJECT, system_fingerprint: PROJECT, choices: [{ index: 0, delta: { content: "ok" }, logprobs: PROJECT }] })}\n\n`),
    () => { throw new Error(PROJECT); }];
  for (const [i, reply] of replies.entries()) {
    const p = proxy({ replies: [reply] }), r = await p.ask(), said = JSON.stringify([r.text, [...r.headers], p.lines]);
    assert.ok(!said.includes(PROJECT), `case ${i}: ${said}`);
    assert.ok(!said.includes(PROVIDER_KEY), `case ${i}`);
  }
});

test("an error in the middle of an answer breaks the answer off, so the chat reports a failure and not half a reply", async () => {
  const p = proxy({ replies: [() => stream('data: {"choices":[{"index":0,"delta":{"content":"The price is"}}]}\n\ndata: {"error":{"message":"x"}}\n\n')] });
  assert.match((await p.ask()).text, /^\(cut: /);
});

test("every answer may be read by Oja and by nobody else, and is never stored", async () => {
  for (const reply of [() => answer(), () => new Response("x", { status: 500 })]) {
    const r = await proxy({ replies: [reply] }).ask();
    assert.equal(r.headers.get("access-control-allow-origin"), SITE);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
});

test("the log says what a call cost, and holds no message, answer, address or key", async () => {
  const p = proxy({ replies: [() => answer("SECRET-ANSWER")] });
  await p.ask(ask({ body: { ...BODY, messages: [{ role: "user", content: "SECRET-MAXIMUM 170000" }] } }));
  assert.equal(p.lines.length, 1);
  const { ts, ms, ...line } = p.lines[0];
  assert.deepEqual(line, { env: "staging", git: "0".repeat(40), status: 200, code: "ok", provider: 200, tokens_in: 1000, tokens_out: 100, tokens_unlisted: 0, usd: 0.00055, waited_ms: 0 });
  for (const never of ["SECRET", "203.0.113.7", PROVIDER_KEY, p.calls()[0].who]) assert.ok(!JSON.stringify(p.lines).includes(never), never);
});

test("/health says which commit runs and whether the switch is on, and nothing about money or visitors", async () => {
  for (const [DAILY_USD, open] of [["2", true], ["0", false]]) {
    const r = await proxy({ env: { DAILY_USD } }).ask(ask({ method: "GET", path: "/health", origin: null }));
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.text), { service: "oja-llm", environment: "staging", git: "0".repeat(40), open });
  }
});

test("the model is the one that Oja's network names", () => {
  const net = JSON.parse(readFileSync(new URL("../../sites/oja/oja_market.network.json", import.meta.url), "utf8"));
  assert.equal(net.llm_config.model_name, BODY.model);
});
