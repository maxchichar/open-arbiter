// What the proxy refuses, and that a refusal sends nothing to the provider and takes no money (docs/rpi/llm-proxy/plan.md, 1 to 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ask, proxy, BODY, PROVIDER_KEY, SITE } from "./fakes.mjs";

async function refused(p, request, status, says) {
  const r = await p.ask(request);
  assert.equal(r.status, status, r.text);
  assert.match(r.headers.get("content-type"), /^text\/plain/, "the runtime shows only text/plain as written");
  assert.ok(r.text.length <= 300, `${r.text.length} characters; the runtime cuts at 300`);
  assert.match(r.text, says);
  assert.equal(p.sent.length, 0, "the provider was called");
  assert.equal(p.calls().length, 0, "money was held");
  return r;
}
const message = (fields) => ({ ...BODY, messages: [...BODY.messages, fields] });

test("the kill switch: 0, nothing, or anything but a plain amount is off, before the database is asked", async () => {
  for (const DAILY_USD of ["0", "0.00", "", undefined, "two", "-1", "1e3", "2 ", " 2", "200", "2.005", 2]) {
    const p = proxy({ env: { DAILY_USD } });
    p.db.setFault(() => true);
    const r = await refused(p, ask(), 503, /free model is off/i);
    assert.match(r.text, /your own key in ⚙ AI model settings/);
    assert.equal(r.headers.get("access-control-allow-origin"), SITE, "without it the chat can't show the reason");
  }
});

test("an address cap that is missing or malformed is off too", async () => {
  for (const ADDRESS_DAILY_USD of [undefined, "", "0", "x"]) await refused(proxy({ env: { ADDRESS_DAILY_USD } }), ask(), 503, /off/);
});

test("a Worker without its key, salt, database, site or rate limit refuses instead of running open", async () => {
  for (const missing of ["PROVIDER_KEY", "IP_SALT", "DB", "SITE_ORIGIN", "CALLS"]) {
    const p = proxy();
    delete p.env[missing];
    const r = await p.ask();
    assert.equal(r.status, 503, missing);
    assert.equal(p.sent.length, 0, missing);
  }
});

test("only this environment's Oja: another origin, a look-alike or none is refused, and gets no permission header", async () => {
  for (const origin of ["https://evil.example", `${SITE}.evil.example`, "http://oja.example", "null", null]) {
    const r = await refused(proxy(), ask({ origin }), 403, /only for Oja/);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  }
});

test("a request with a key is refused: the visitor's key goes to their own provider only", async () => {
  const key = "visitor-key-0123456789";
  for (const name of ["authorization", "x-api-key", "x-goog-api-key"]) {
    const p = proxy(), r = await refused(p, ask({ headers: { [name]: `Bearer ${key}` } }), 400, /takes no key/);
    assert.ok(!JSON.stringify([r.text, ...p.lines]).includes(key));
  }
});

test("the preflight allows Content-Type and nothing else, so a browser can't even send a key", async () => {
  const r = await proxy().ask(ask({ method: "OPTIONS" }));
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), SITE);
  assert.equal(r.headers.get("access-control-allow-headers"), "content-type");
  assert.equal(r.headers.get("access-control-allow-methods"), "POST");
  assert.match(r.headers.get("vary"), /origin/i);
});

test("another address or method is refused", async () => {
  await refused(proxy(), ask({ path: "/v1/models" }), 404, /no such address/i);
  await refused(proxy(), ask({ method: "GET" }), 405, /POST/);
});

test("the rate limit counts by salted address, before the body is read", async () => {
  const keys = [], p = proxy({ env: { CALLS: { limit: async ({ key }) => { keys.push(key); return { success: false }; } } } });
  const r = await refused(p, ask({ body: "not json" }), 429, /too many messages/i);
  assert.equal(r.headers.get("retry-after"), "60");
  assert.match(keys[0], /^[0-9a-f]{64}$/);
});

test("a rate limit that fails doesn't stop the visitor: the caps still hold", async () => {
  const p = proxy({ env: { CALLS: { limit: async () => { throw new Error("x"); } } } });
  assert.equal((await p.ask()).status, 200);
  assert.equal(p.calls().length, 1);
});

test("a body that isn't the runtime's is refused", async () => {
  const bad = ["not json", "[]", "null", { ...BODY, messages: [] }, { ...BODY, messages: "hi" }, { ...BODY, stream: false }, { ...BODY, model: "gemini-4-pro" }, { ...BODY, model: undefined },
    message({ role: "developer", content: "x" }), message({ role: "user", content: 5 }), message(null),
    // A picture's address is a few bytes, its tokens are not: the cost would pass what was held.
    message({ role: "user", content: [{ type: "image_url", image_url: { url: "https://x.example/a.png" } }] }),
    // Google's own tools, such as search, are billed apart from tokens.
    { ...BODY, tools: [{ google_search: {} }] }, { ...BODY, tools: [{ type: "google_search" }] }, { ...BODY, tools: {} },
    message({ role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "x" } }] })];
  for (const body of bad) await refused(proxy(), ask({ body }), 400, /can't take this request/);
});

test("a chat that has grown past 64 KB is told to start again, whether or not it says how long it is", async () => {
  const long = message({ role: "user", content: "é".repeat(33_000) });
  await refused(proxy(), ask({ body: long }), 413, /New chat/);
  await refused(proxy(), ask({ body: long, headers: { "content-length": "10" } }), 413, /New chat/);
});

test("no refusal names the provider's key", async () => {
  const p = proxy({ env: { DAILY_USD: "0" } }), r = await p.ask();
  assert.ok(!JSON.stringify([r.text, [...r.headers], p.lines]).includes(PROVIDER_KEY));
});
