// The two daily caps, held by the database (docs/rpi/llm-proxy/plan.md, 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, ask, database, proxy, stream, BODY, NOON } from "./fakes.mjs";
import { addressOf, costOf, highestCost, MAX_OUTPUT_TOKENS, nano } from "../src/money.js";

const DOLLAR = 1_000_000_000; // in nano-dollars, the unit of the database

test("amounts are whole nano-dollars; anything but a plain amount up to 99.99 is 0", () => {
  assert.equal(nano("2"), 2 * DOLLAR);
  assert.equal(nano("0.20"), DOLLAR / 5);
  assert.equal(nano("0.2"), DOLLAR / 5);
  assert.equal(nano("0.29"), 290_000_000, "no rounding through floating point");
  for (const bad of ["", "x", "1e3", "-1", "100", "1.234", ".5", 2, null, undefined]) assert.equal(nano(bad), 0, String(bad));
});

test("prices: $0.30 per million tokens in, $2.50 per million out", () => {
  assert.equal(costOf({ prompt_tokens: 1_000_000, completion_tokens: 0, total_tokens: 1_000_000 }), 0.3 * DOLLAR);
  assert.equal(costOf({ prompt_tokens: 0, completion_tokens: 1_000_000, total_tokens: 1_000_000 }), 2.5 * DOLLAR);
});

test("thinking counts as output, also when completion_tokens leaves it out", () => {
  const hidden = costOf({ prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1500 });
  assert.equal(hidden, costOf({ prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 }));
  assert.equal(costOf({ prompt_tokens: 10, completion_tokens: 5 }), 10 * 300 + 5 * 2500, "without a total");
});

test("a report that isn't whole counts has no cost, so the hold stands", () => {
  for (const u of [null, undefined, {}, { prompt_tokens: 5 }, { prompt_tokens: -1, completion_tokens: 1 }, { prompt_tokens: 1.5, completion_tokens: 1 }, { prompt_tokens: "9", completion_tokens: 1 }]) assert.equal(costOf(u), null, JSON.stringify(u));
});

test("the hold is an upper bound: every byte a token, and the whole output length", () => {
  assert.equal(highestCost(1000), 1000 * 300 + MAX_OUTPUT_TOKENS * 2500);
});

test("a call holds its highest cost, then costs what the provider reports", async () => {
  let held;
  const p = proxy({ replies: [() => { held = p.spent(); return answer(); }] });
  assert.equal((await p.ask()).status, 200);
  assert.equal(held, highestCost(new TextEncoder().encode(p.sent[0].body).length), "held before the provider is called");
  assert.equal(p.spent(), 1000 * 300 + 100 * 2500);
  const [call] = p.calls();
  assert.equal(p.spent(call.who), p.spent(), "the address and the site");
});

test("without a report the hold stands; an answer cut short too", async () => {
  for (const reply of [() => answer("x", null), () => stream(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\ndata: {"error":{"message":"x"}}\n\n`)]) {
    const p = proxy({ replies: [reply] });
    await p.ask();
    assert.equal(p.spent(), p.calls()[0].held_nusd);
    assert.equal(p.calls()[0].cost_nusd, null);
  }
});

test("a visitor who leaves in the middle of an answer still costs the hold", async () => {
  let closed = false;
  const endless = () => new Response(new ReadableStream({ pull(c) { c.enqueue(new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{"content":"a"}}]}\n\n')); }, cancel() { closed = true; } }), { headers: { "content-type": "text/event-stream" } });
  const p = proxy({ replies: [endless] }), r = await p.send(ask()), reader = r.body.getReader();
  await reader.read();
  await reader.cancel();
  assert.ok(closed, "the provider goes on writing, and billing");
  assert.equal(p.spent(), p.calls()[0].held_nusd);
});

test("[DONE] is what makes an answer complete: a visitor who leaves after it pays what was reported, an answer that stops before it costs the hold", async () => {
  const usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 }, text = await answer("x", usage).text();
  const open = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); } }), { headers: { "content-type": "text/event-stream" } }); // the connection stays open
  const p = proxy({ replies: [open] }), reader = (await p.send(ask())).body.getReader();
  await reader.read();
  await reader.cancel();
  await new Promise((r) => { setImmediate(r); });
  assert.equal(p.spent(), 1000 * 300 + 100 * 2500);
  const q = proxy({ replies: [() => stream(text.replace("data: [DONE]\n\n", ""))] });
  await q.ask();
  assert.equal(q.spent(), q.calls()[0].held_nusd, "the count may have been an interim one");
});

test("a refusal by the provider costs nothing; a connection that broke may have cost the whole hold", async () => {
  const p = proxy({ replies: [() => new Response("no", { status: 400 })] });
  await p.ask();
  assert.equal(p.spent(), 0);
  const q = proxy({ replies: [() => { throw new TypeError("network"); }] });
  await q.ask();
  assert.equal(q.spent(), q.calls()[0].held_nusd);
});

test("50 calls at once never pass the site's cap, and each one that was refused sent nothing", async () => {
  const p = proxy({ env: { DAILY_USD: "0.05", ADDRESS_DAILY_USD: "0.05" }, replies: [() => answer("x", null)] }); // every hold stands
  const all = await Promise.all(Array.from({ length: 50 }, (_, i) => p.ask(ask({ ip: `198.51.100.${i}` }))));
  const ok = all.filter((r) => r.status === 200).length;
  assert.equal(all.filter((r) => r.status === 429).length, 50 - ok);
  assert.equal(p.sent.length, ok);
  assert.ok(ok >= 10, `${ok}`);
  assert.ok(p.spent() <= 0.05 * DOLLAR, `${p.spent()}`);
  assert.ok(p.spent() + p.calls()[0].held_nusd > 0.05 * DOLLAR, "the cap stopped them, nothing else");
});

test("50 calls at once from one address never pass its cap, and another address goes on", async () => {
  const p = proxy({ env: { ADDRESS_DAILY_USD: "0.02" }, replies: [() => answer("x", null)] });
  const all = await Promise.all(Array.from({ length: 50 }, () => p.ask())), no = all.find((r) => r.status === 429);
  assert.ok(p.spent() <= 0.02 * DOLLAR && p.sent.length >= 5);
  assert.match(no.text, /free allowance is used up/);
  assert.match(no.text, /00:00 UTC/);
  assert.match(no.text, /your own key in ⚙ AI model settings/);
  assert.equal((await p.ask(ask({ ip: "198.51.100.9" }))).status, 200);
});

test("a new day (UTC) starts from nothing, and an answer that ends after midnight is settled on the day it began", async () => {
  let at = Date.parse("2027-01-12T23:59:59Z");
  const p = proxy({ now: () => at, env: { ADDRESS_DAILY_USD: "0.01" }, replies: [() => { at += 2000; return answer(); }] });
  await p.ask();
  assert.equal(p.spent(), 1000 * 300 + 100 * 2500);
  assert.equal(p.db.raw.prepare("SELECT count(*) n FROM spend WHERE day = '2027-01-13'").get().n, 0);
  assert.equal((await p.ask()).status, 200);
});

test("a call is settled once: a second settlement changes nothing", async () => {
  const { hold, settle } = await import("../src/money.js"), db = database();
  const id = await hold(db, { day: "2027-01-12", who: "a", nusd: 1000, site: 5000, address: 5000 });
  await settle(db, id, 400);
  await settle(db, id, 0);
  assert.deepEqual(db.raw.prepare("SELECT who, nusd FROM spend ORDER BY who").all().map((r) => [r.who, r.nusd]), [["a", 400], ["site", 400]]);
  assert.equal(await hold(db, { day: "2027-01-12", who: "a", nusd: 4601, site: 5000, address: 9000 }), null, "the site's cap");
  assert.equal(await hold(db, { day: "2027-01-12", who: "a", nusd: 4601, site: 9000, address: 5000 }), null, "the address's cap");
  assert.ok(await hold(db, { day: "2027-01-12", who: "a", nusd: 4600, site: 5000, address: 5000 }), "exactly the cap");
});

test("if the database fails before the call, nothing is sent; if it fails after, the visitor still gets the answer and the hold stands", async () => {
  const p = proxy();
  p.db.setFault(() => true);
  const r = await p.ask();
  assert.equal(r.status, 503);
  assert.equal(p.sent.length, 0);
  p.db.setFault((sql) => /^UPDATE/.test(sql.trim()));
  const s = await p.ask();
  assert.match(s.text, /Hello/);
  assert.equal(p.spent(), p.calls()[0].held_nusd);
});

test("one address: an IPv6 household is one, two IPv4 addresses are two, and tomorrow's hash is another", async () => {
  const at = (ip, now = NOON) => addressOf(ask({ ip }), { IP_SALT: "salt" }, now);
  assert.equal(await at("2001:db8:1:2::1"), await at("2001:db8:1:2:ffff:1:2:3"));
  assert.equal(await at("2001:db8:1:2::1"), await at("2001:0DB8:0001:0002::9"));
  assert.notEqual(await at("2001:db8:1:2::1"), await at("2001:db8:1:3::1"));
  assert.equal(await at("2001:db8::1"), await at("2001:db8:0:0:1::"));
  assert.notEqual(await at("203.0.113.7"), await at("203.0.113.8"));
  assert.notEqual(await at("203.0.113.7"), await at("203.0.113.7", NOON + 86_400_000));
  assert.match(await at("203.0.113.7"), /^[0-9a-f]{64}$/);
  // Cloudflare sets cf-connecting-ip and a visitor can't; other headers are the visitor's own.
  assert.equal(await at("203.0.113.7"), await addressOf(ask({ headers: { "x-forwarded-for": "9.9.9.9" } }), { IP_SALT: "salt" }, NOON));
});
