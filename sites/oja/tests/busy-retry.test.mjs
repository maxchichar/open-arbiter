// P7.8: when the arbiter answers 503 "busy" (too many wrote at once; nothing of this request was written), the client
// asks once more by itself after a short random wait. Only then: every other refusal and every unknown outcome stays as
// it was (binding-5xx, accept-unknown and negotiate-retry tests). The arbiter here is the real one on a database in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../../../arbiter/src/index.js";
import { memoryD1 } from "../../../arbiter/test/sqlite-d1.mjs";
import { generateSigningKey, keyId } from "../../../arbiter/src/crypto.js";
import { ArbiterClient } from "../js/arbiter-client.js";
import { Market } from "../js/market.js";

const LIMIT = { timeout: 8000 };
const BUSY = "The arbiter's audit log is busy. Try again in a moment.";
const answers = {
  busy: () => Response.json({ error: "busy", message: BUSY }, { status: 503 }),
  "out of stock": () => Response.json({ error: "out_of_stock", message: "The seller no longer has the stock for this offer." }, { status: 409 }),
  "address limit": () => Response.json({ error: "rate_limited_ip", message: "Too many requests from this address." }, { status: 429, headers: { "retry-after": "60" } }),
  "a platform 503 page": () => new Response("<html>503</html>", { status: 503, headers: { "content-type": "text/html" } }),
  "a 503 that only says busy in its text": () => Response.json({ error: "Service busy" }, { status: 503 }),
};
const PATH = { create: /^\/v1\/mandates$/, resolve: /^\/v1\/mandates\/[^/]+\/resolve$/, accept: /^\/v1\/offers\/[^/]+\/accept$/ };

/** `script[step]` lists what the first requests of that step get instead of the arbiter; "lost" runs the request and drops its answer. */
async function setup(script, options = { busyWaitMs: [1, 5] }) {
  const { privateJwk, publicJwk } = await generateSigningKey();
  const pub = { kid: await keyId(publicJwk), kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x, y: publicJwk.y };
  const env = { DB: memoryD1(), ADMIN_TOKEN: "admin", IP_LIMIT_PER_60S: "1000", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk) };
  const sent = { create: [], resolve: [], accept: [] };
  const fetchImpl = async (url, init = {}) => {
    const step = init.method === "POST" && Object.keys(PATH).find((k) => PATH[k].test(new URL(url).pathname));
    if (!step) return worker.fetch(new Request(url, init), env);
    sent[step].push({ at: performance.now(), url: String(url), body: init.body, authorization: init.headers.authorization });
    const instead = script[step]?.[sent[step].length - 1];
    if (instead && instead !== "lost") return answers[instead]();
    const res = await worker.fetch(new Request(url, init), env);
    if (instead === "lost") throw new TypeError("fetch failed");
    return res;
  };
  const f = (path, init) => worker.fetch(new Request(`https://arb.test${path}`, init), env);
  const reg = await (await f("/v1/vendors", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ name: "Iya Basira" }) })).json();
  await f("/v1/listings", { method: "PUT", headers: { authorization: `Bearer ${reg.api_key}`, "content-type": "application/json" }, body: JSON.stringify({ sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_200_000, floor_cents: 8_100_000, delivery_hours: 24, stock: 9 }) });
  const client = new ArbiterClient("https://arb.test", { fetchImpl, pinnedKeys: [pub], ...options });
  const market = new Market(client);
  await market.refreshCatalog();
  const count = async (table) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n;
  return { client, market, sent, count, stock: async () => (await env.DB.prepare("SELECT stock FROM listings").first()).stock };
}
const ARGS = { sku: "rice-50kg", quantity: 2, max_total: 170_000, deliver_within_hours: 48 };
const bid = async (s) => { const r = await s.market.negotiate(ARGS); assert.equal(r.ok, true, JSON.stringify(r)); return r.offers[0].offer_id; };
const same = ([a, b]) => assert.deepEqual({ ...a, at: 0 }, { ...b, at: 0 }, "the second request is the first one again");

test("a purchase answered busy once goes through by itself: one deal, one receipt, the stock taken once", LIMIT, async () => {
  const s = await setup({ accept: ["busy"] });
  const r = await s.market.acceptOffer({ offer_id: await bid(s) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.signature_verified_in_browser, true);
  assert.equal(s.sent.accept.length, 2);
  same(s.sent.accept);
  assert.equal(await s.count("receipts"), 1);
  assert.equal(await s.stock(), 7);
  assert.equal(s.market.getState().receipts.length, 1);
});

test("a purchase answered busy twice: the arbiter's message as before, nothing bought, and the visitor can try again", LIMIT, async () => {
  const s = await setup({ accept: ["busy", "busy"] }), offer_id = await bid(s);
  const r = await s.market.acceptOffer({ offer_id });
  assert.deepEqual(r, { ok: false, reason: BUSY, code: "busy" });
  assert.equal(s.sent.accept.length, 2, "never a third time by itself");
  assert.equal(await s.count("receipts"), 0);
  assert.equal(s.market.getState().negotiations[0].offers[0].state, "OPEN");
  assert.equal((await s.market.acceptOffer({ offer_id })).ok, true);
  assert.equal(await s.count("receipts"), 1);
});

test("a purchase answered busy, then the second answer is lost: unknown, not sent a third time", LIMIT, async () => {
  const s = await setup({ accept: ["busy", "lost"] }), offer_id = await bid(s);
  await assert.rejects(s.market.acceptOffer({ offer_id }), /unknown/i);
  assert.equal(s.sent.accept.length, 2);
  assert.equal(s.market.getState().negotiations[0].offers[0].state, "UNKNOWN");
  assert.equal(s.market.checkAccept({ offer_id }).ok, false, "blocked until a read");
  await s.market.refreshCatalog();
  assert.equal(s.market.getState().receipts.length, 1, "the read finds the deal");
});

for (const step of ["create", "resolve"]) {
  test(`a bid whose ${step} is answered busy once goes through by itself: one negotiation, the same request`, LIMIT, async () => {
    const s = await setup({ [step]: ["busy"] });
    await bid(s);
    assert.equal(s.sent[step].length, 2);
    same(s.sent[step]);
    assert.equal(await s.count("mandates"), 1);
    assert.equal(s.market.getState().negotiations.length, 1);
  });

  test(`a bid whose ${step} is answered busy twice: the arbiter's message, and the same bid again works`, LIMIT, async () => {
    const s = await setup({ [step]: ["busy", "busy"] });
    const r = await s.market.negotiate(ARGS);
    assert.equal(r.ok, false);
    assert.equal(r.code, "busy");
    assert.equal(r.reason, BUSY);
    assert.equal(s.sent[step].length, 2);
    await bid(s);
    assert.equal(await s.count("mandates"), 1, "no second negotiation, no extra daily attempt");
  });
}

test("a bid whose first answer is lost and whose second is busy keeps its secret: asking again finds the same negotiation", LIMIT, async () => {
  const s = await setup({ create: ["lost", "busy"] });
  const r = await s.market.negotiate(ARGS);
  assert.equal(r.code, "busy", JSON.stringify(r));
  assert.equal(s.sent.create.length, 2, "one repeat in all, whatever the reason");
  await bid(s);
  assert.equal(await s.count("mandates"), 1);
});

test("a bid answered busy, then the second answer is lost: unknown, two requests in all, and asking again finds the same negotiation", LIMIT, async () => {
  const s = await setup({ create: ["busy", "lost"] });
  const r = await s.market.negotiate(ARGS);
  assert.equal(r.unknown, true, JSON.stringify(r));
  assert.equal(s.sent.create.length, 2);
  await bid(s);
  assert.equal(await s.count("mandates"), 1);
});

for (const [name, unknown] of [["out of stock", false], ["address limit", false], ["a platform 503 page", true], ["a 503 that only says busy in its text", true]]) {
  test(`no other answer to a purchase is repeated: ${name}`, LIMIT, async () => {
    const s = await setup({ accept: [name] }), offer_id = await bid(s);
    if (unknown) await assert.rejects(s.market.acceptOffer({ offer_id }), /unknown/i);
    else assert.equal((await s.market.acceptOffer({ offer_id })).ok, false);
    assert.equal(s.sent.accept.length, 1);
    assert.equal(await s.count("receipts"), 0);
  });
}

for (const [what, step, act] of [["purchase", "accept", (s, id, signal) => s.market.acceptOffer({ offer_id: id }, { signal })], ["bid", "create", (s, id, signal) => s.market.negotiate({ ...ARGS, quantity: 1 }, { signal })]]) {
  test(`stopped during the wait, a ${what} isn't sent again, and the answer is the definite "busy"`, LIMIT, async () => {
    const s = await setup({ [step]: step === "accept" ? ["busy"] : [undefined, "busy"] }, { busyWaitMs: [5000, 5000] });
    const id = await bid(s), stop = new AbortController(), before = s.sent[step].length, t = performance.now();
    setTimeout(() => stop.abort(), 50);
    const r = await act(s, id, stop.signal);
    assert.equal(r.code, "busy", JSON.stringify(r));
    assert.equal(s.sent[step].length, before + 1);
    assert.ok(performance.now() - t < 2000, "the wait ends at once");
  });
}

test("the wait is random and short: 250 to 750 ms unless set otherwise", LIMIT, async () => {
  const waits = await Promise.all(Array.from({ length: 12 }, async () => {
    const s = await setup({ accept: ["busy"] }, {});
    await s.market.acceptOffer({ offer_id: await bid(s) });
    return s.sent.accept[1].at - s.sent.accept[0].at;
  }));
  for (const w of waits) assert.ok(w >= 245 && w < 1500, `${w} ms`); // the upper edge leaves room for a busy machine
  assert.ok(Math.max(...waits) - Math.min(...waits) > 30, "not all the same");
});
