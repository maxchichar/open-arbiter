// Sprint 3, slice 1 (docs/rpi/sprint-3/plan.md §4, V1 to V6): the one verifier that the arbiter's public page
// and the offline command share. A wrong "valid" is the worst thing it can do, so most tests are refusals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyReceipt, verifyCheckpoint, checkKeys, parseRecord, canonicalJson, decimalAmount, visible, CURRENCIES } from "../public/ui/verify.js";
import { canonicalJson as arbiterJson, MECHANISM } from "../src/mechanism.js";
import { signPayload, CHECKPOINT_TYPE } from "../src/crypto.js";
import { ArbiterClient } from "../../sites/oja/js/arbiter-client.js";
import { pair, sign, deals, v1, iso, T0 } from "./signed-receipts.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const ENVS = read("../../sites/oja/environments.json");
const REAL = read("../../sites/oja/tests/fixtures/staging-receipts.json"), REAL_V2 = read("./fixtures/staging-receipts-v2.json").receipts;
const A = await pair(), B = await pair();
const DEALS = await deals(A);
const deal = (c) => structuredClone(DEALS.find((d) => d.currency === c).record);
/** `record` with its receipt changed and signed again by the same key: well signed, but it says something odd. */
const resigned = (change, record = deal("USD")) => { change(record.receipt); return sign(A, record.receipt); };
const refused = async (record, code, keys = [A.pub], why = code) => {
  const v = await verifyReceipt(record, keys);
  assert.deepEqual([v.valid, v.code], [false, code], `${why}: ${JSON.stringify(v)}`);
  assert.equal(v.facts, undefined, `${why}: a refused receipt shows none of its contents`);
  assert.ok(v.reason.length > 10 && !/undefined|\[object/.test(v.reason), v.reason);
  return v;
};

// ---------- V1: what must verify ----------
test("deals made by the arbiter in all four currencies verify, with exact amounts", async () => {
  const got = {};
  for (const { currency, record, accepted } of DEALS) {
    const v = await verifyReceipt(record, [A.pub]);
    assert.equal(v.valid, true, `${currency}: ${v.reason}`);
    assert.deepEqual(await verifyReceipt(accepted, { keys: [A.pub] }), v, "the answer to accept is the same record");
    got[currency] = [v.facts.version, v.facts.currency, v.facts.currency_id, v.facts.list_total, v.facts.item.quantity, v.key.kid === A.pub.kid];
  }
  assert.deepEqual(got, {
    NGN: [2, "NGN", "iso4217:NGN", "180,000.00", 2, true],
    USD: [2, "USD", "iso4217:USD", "90.00", 2, true],
    EUR: [2, "EUR", "iso4217:EUR", "90.00", 2, true],
    USDC: [2, "USDC", "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "25.00", 2, true],
  });
});

test("a version 1 receipt verifies: naira, amounts named *_cents", async () => {
  const v = await verifyReceipt(await sign(A, v1()), [B.pub, A.pub]);
  assert.equal(v.valid, true, v.reason);
  assert.deepEqual([v.facts.version, v.facts.currency, v.facts.currency_id, v.facts.total, v.facts.list_total], [1, "NGN", "iso4217:NGN", "94,400.00", "100,000.00"]);
});

test("real staging receipts verify with staging's pinned keys: version 1 (one by the retired key), early and current version 2", async () => {
  const got = [];
  for (const r of [...REAL.v1, ...REAL.v2_early, ...REAL_V2]) {
    const v = await verifyReceipt(r, ENVS.staging.keys);
    assert.equal(v.valid, true, `${r.receipt.receipt_id}: ${v.reason}`);
    got.push(`${v.facts.version} ${v.facts.total} ${v.facts.currency}${v.key.retired_at ? " (key retired)" : ""}`);
    await refused(r, "unknown_key", ENVS.production.keys, "production's keys don't vouch for staging");
  }
  assert.deepEqual(got, ["1 94,400.00 NGN (key retired)", "1 169,600.00 NGN", "1 163,200.00 NGN", "2 163,200.00 NGN", "2 42.24 USD", "2 11.68 USDC", "2 42.24 USD", "2 11.68 USDC"]);
});

// ---------- V2: what must not ----------
test("changing any one value of a signed receipt is caught", async () => {
  for (const c of ["NGN", "USD", "EUR", "USDC"]) {
    const paths = [];
    const walk = (o, p) => { for (const k of Object.keys(o)) o[k] && typeof o[k] === "object" ? walk(o[k], [...p, k]) : paths.push([...p, k]); };
    walk(deal(c).receipt, []);
    assert.ok(paths.length > 30, `${paths.length} values`);
    for (const path of paths) {
      const r = deal(c);
      const at = path.slice(0, -1).reduce((o, k) => o[k], r.receipt), k = path.at(-1);
      at[k] = typeof at[k] === "number" ? at[k] + 1 : `${at[k]}x`;
      await refused(r, path.join() === "type" ? "wrong_type" : "bad_signature", [A.pub], `${c} ${path.join(".")}`);
    }
    const more = deal(c); more.receipt.note = "paid";
    await refused(more, "bad_signature", [A.pub], "an added field");
    const less = deal(c); delete less.receipt.settlement;
    await refused(less, "bad_signature", [A.pub], "a removed field");
  }
});

test("another key, an unknown key id, and a key id that points at the wrong key", async () => {
  await refused({ ...deal("USD"), key_id: B.pub.kid }, "bad_signature", [A.pub, B.pub]);
  await refused(deal("USD"), "unknown_key", [B.pub]);
  await refused(deal("USD"), "unknown_key", []);
  await refused({ ...deal("USD"), key_id: "constructor" }, "unknown_key");
});

test("a retired key counts only for receipts issued before it retired", async () => {
  const at = (s) => [{ ...A.pub, retired_at: iso(s) }];
  const ok = await verifyReceipt(deal("NGN"), at(T0 + 1));
  assert.deepEqual([ok.valid, ok.key.retired_at], [true, iso(T0 + 1)]);
  await refused(deal("NGN"), "retired_key", at(T0), "issued at the very second");
  await refused(deal("NGN"), "retired_key", at(T0 - 1));
  await refused(await resigned((r) => { delete r.issued_at; }), "retired_key", at(T0 + 1), "no issue time");
  await refused(await resigned((r) => { r.issued_at = String(T0 - 10); }), "retired_key", at(T0 + 1), "issue time as text");
});

test("something else the arbiter signed is not a receipt", async () => {
  const payload = { type: CHECKPOINT_TYPE, v: 1, env: "test", head_hash: "a", event_count: 1, last_seq: 1, at: iso(T0), prev_checkpoint_hash: "genesis" };
  await refused(await sign(A, payload), "wrong_type");
  await refused(await resigned((r) => { r.type = "open-arbiter/receipt "; }), "wrong_type");
  const inherited = deal("USD"); const { type, ...rest } = inherited.receipt;
  await refused({ ...inherited, receipt: Object.assign(Object.create({ type }), rest) }, "wrong_type", [A.pub], "a type it only inherits");
});

test("a well-signed receipt that this verifier can't read is refused, not guessed at", async () => {
  await refused(await resigned((r) => { r.version = 3; }), "unknown_version");
  await refused(await resigned((r) => { delete r.version; }), "unknown_version");
  await refused(await resigned((r) => { r.version = "2"; }), "unknown_version");
  await refused(await sign(A, v1({ currency: "USD" })), "bad_currency", [A.pub], "version 1 is naira only");
  await refused(await resigned((r) => { r.currency = "GBP"; }), "bad_currency");
  await refused(await resigned((r) => { r.currency = "constructor"; }), "bad_currency");
  await refused(await resigned((r) => { r.currency_decimals = 6; }), "bad_currency", [A.pub], "decimals that differ from its own table: 42.24 would read 0.004224");
  await refused(await resigned((r) => { r.currency_id = "iso4217:EUR"; }), "bad_currency");
  await refused(await resigned((r) => { r.mechanism.currencies.USD.decimals = 0; r.currency_decimals = 0; }), "bad_currency", [A.pub], "its own table is wrong about dollars");
  await refused(await resigned((r) => { r.mechanism.currencies.USD.decimals = 0; }), "bad_currency", [A.pub], "the receipt and its own table disagree");
  await refused(await resigned((r) => { r.mechanism.currencies.USD.id = "iso4217:EUR"; }), "bad_currency");
  await refused(await resigned((r) => { delete r.mechanism.currencies; }), "bad_currency");
  await refused(await resigned((r) => { r.currency = "constructor"; delete r.currency_id; delete r.currency_decimals; }), "bad_currency", [A.pub], "a name every object has");
  await refused(await sign(A, Object.fromEntries(Object.entries(v1()).map(([k, x]) => [k.replace(/_cents$/, "_minor"), x]))), "bad_amounts", [A.pub], "version 1 never said *_minor");
  await refused(await resigned((r) => { r.total_cents = 1; }), "bad_amounts", [A.pub], "both names: which is it?");
  await refused(await sign(A, v1({ total_minor: 1 })), "bad_amounts");
  await refused(await resigned((r) => { delete r.list_total_minor; }), "bad_amounts");
  await refused(await resigned((r) => { r.total_minor = "4224"; }), "bad_amounts");
  await refused(await resigned((r) => { r.total_minor = -4224; }), "bad_amounts");
  await refused(await resigned((r) => { r.total_minor = 42.24; }), "bad_amounts");
  await refused(await resigned((r) => { r.issued_at = "yesterday"; }), "bad_fields");
  await refused(await resigned((r) => { r.issued_at = 1e15; }), "bad_fields");
  await refused(await resigned((r) => { delete r.vendor; }), "bad_fields");
  await refused(await resigned((r) => { r.item.quantity = 0; }), "bad_fields");
});

test("things that are not a signed receipt at all", async () => {
  const r = deal("USD");
  for (const bad of [null, undefined, 5, "x", [], {}, [r], { receipt: r.receipt }, { ...r, receipt: null }, { ...r, receipt: [r.receipt] }, { ...r, receipt: "x" }, { ...r, signature: 5 }, { ...r, key_id: undefined }, { ...r, key_id: 7 }]) {
    await refused(bad, "not_a_receipt", [A.pub], JSON.stringify(bad)?.slice(0, 60));
  }
  for (const signature of ["", "AAAA", r.signature.slice(0, -1), `${r.signature}A`, ` ${r.signature}`, `${r.signature}==`, r.signature.replace(/^./, "+"), "é".repeat(86)]) await refused({ ...r, signature }, "bad_signature", [A.pub], signature);
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", last = B64[B64.indexOf(r.signature.at(-1)) + 1];
  assert.deepEqual(Buffer.from(r.signature.slice(0, -1) + last, "base64url"), Buffer.from(r.signature, "base64url"), "the same 64 bytes, written differently");
  await refused({ ...r, signature: r.signature.slice(0, -1) + last }, "bad_signature", [A.pub], "any changed character is a refusal, spare bits included");
  let deep = {}; for (let i = 0; i < 60_000; i++) deep = { a: deep };
  await refused({ ...r, receipt: { ...r.receipt, deep } }, "not_a_receipt", [A.pub], "nested until the stack runs out");
});

// ---------- V3: the key set ----------
test("a key is used only if its id is the hash of that key, once, with a readable retirement time", async () => {
  const bad = [
    [{ ...B.pub, kid: A.pub.kid }], [A.pub, A.pub], [A.pub, { ...B.pub, kid: A.pub.kid }], [{ ...A.pub, retired_at: "soon" }], [{ ...A.pub, retired_at: null }], [{ ...A.pub, retired_at: "2099-01-01" }],
    [{ ...A.pub, retired_at: "2099-02-31T00:00:00Z" }], [{ ...A.pub, kty: "RSA" }], [{ ...A.pub, crv: "P-384" }], [{ ...A.pub, x: undefined }], [{ ...A.pub, y: A.pub.x }],
  ];
  for (const keys of bad) await refused(deal("USD"), "bad_key", keys, JSON.stringify(keys.map((k) => ({ ...k, x: undefined, y: undefined }))));
  for (const keys of [null, undefined, "x", 7, {}, { keys: "x" }, { keys: null }]) assert.equal((await verifyReceipt(deal("USD"), keys)).code, "unknown_key", String(JSON.stringify(keys)));
  assert.equal((await verifyReceipt(deal("USD"), [null, 5, { kid: "x" }, B.pub, A.pub])).valid, true, "a broken key beside the right one doesn't matter");
  assert.equal((await verifyReceipt(deal("USD"), { keys: [{ ...A.pub, alg: "ES256", use: "sig" }] })).valid, true, "as /.well-known/jwks.json serves it");
});

test("checkKeys says for each key what it is good for; the pinned keys of both environments are sound", async () => {
  const list = await checkKeys({ keys: [A.pub, { ...B.pub, retired_at: iso(T0) }, { ...B.pub, kid: "0000000000000000" }] }, T0 * 1000);
  assert.deepEqual(list.map((k) => [k.kid, k.ok, k.state]), [[A.pub.kid, true, "active"], [B.pub.kid, true, "retired"], ["0000000000000000", false, "unusable"]]);
  assert.equal((await checkKeys([{ ...A.pub, retired_at: iso(T0 + 60) }], T0 * 1000))[0].state, "retiring");
  for (const env of ["staging", "production"]) assert.ok((await checkKeys(ENVS[env].keys)).every((k) => k.ok), env);
  assert.deepEqual(await checkKeys("nonsense"), []);
});

// ---------- V4: exact amounts ----------
test("amounts are written from their digits, never through floating point", () => {
  const cases = [[1, 2, "0.01"], [4_224, 2, "42.24"], [100, 2, "1.00"], [11_680_000, 6, "11.68"], [12_500_000, 6, "12.50"], [1, 6, "0.000001"], [1_234_567, 6, "1.234567"], [9_440_000, 2, "94,400.00"], [99_999, 2, "999.99"], [100_000, 2, "1,000.00"],
    [10_000_000_000_000, 6, "10,000,000.00"], [9_007_199_254_740_991, 6, "9,007,199,254.740991"], [9_007_199_254_740_991, 2, "90,071,992,547,409.91"], [5, 0, "5"]];
  for (const [minor, decimals, text] of cases) assert.equal(decimalAmount(minor, decimals), text);
});

// ---------- V5: text that attacks its reader ----------
test("what a person can't see is shown as a code, and nothing about the mandate or the caller is shown", async () => {
  const esc = String.fromCharCode(27), rlo = String.fromCodePoint(0x202e), zwsp = String.fromCodePoint(0x200b);
  assert.equal(visible(`Rice${esc}[2J${rlo}gab${zwsp}\n`), "Rice⟨U+001B⟩[2J⟨U+202E⟩gab⟨U+200B⟩⟨U+000A⟩");
  for (const plain of ["Ẹ̀wà Olóyin, àpò 50 kg", "أرز طويل الحبة", "米 50公斤 🌾 ₦"]) assert.equal(visible(plain), plain);
  const v = await verifyReceipt(await sign(A, v1({ item: { sku: "rice-50kg", title: `Rice${esc}[2J`, unit: "bag\r", quantity: 1 }, vendor: { id: "v", name: `Iya${rlo}`, origin: null } })), [A.pub]);
  assert.equal(v.valid, true, v.reason);
  assert.deepEqual([v.facts.item.title, v.facts.item.unit, v.facts.seller.name, v.facts.seller.origin], ["Rice⟨U+001B⟩[2J", "bag⟨U+000D⟩", "Iya⟨U+202E⟩", null]);
  const all = JSON.stringify(v);
  assert.ok(!/SECRET|caller\.example/.test(all), `a mandate id, an offer id or the caller: ${all}`);
  const evil = await refused({ ...deal("USD"), key_id: `${esc}[2J${rlo}` }, "unknown_key");
  assert.ok(!evil.reason.includes(esc) && !evil.reason.includes(rlo), "a reason must not carry it either");
});

// ---------- pasted text ----------
test("parseRecord reads a pasted record and says plainly what is wrong with anything else", async () => {
  const r = deal("EUR");
  for (const text of [JSON.stringify(r), JSON.stringify(r, null, 2), `\uFEFF  ${JSON.stringify(r)}\n`]) assert.deepEqual(parseRecord(text), { record: r });
  for (const [text, why] of [["", /empty/i], ["   ", /empty/i], ["{", /JSON/], ["rct_AAAAAAAAAAAAAAAA", /JSON/], [`{"a":"${"x".repeat(64_001)}"}`, /64 KB/], [7, /text/]]) assert.match(parseRecord(text).problem, why);
});

// ---------- checkpoints ----------
test("a checkpoint verifies, and an altered one, a retired key's late one or a receipt doesn't", async () => {
  const payload = { type: CHECKPOINT_TYPE, v: 1, env: "production", head_hash: "9f".repeat(32), event_count: 38, last_seq: 38, at: "2026-12-25T02:00:29.000Z", prev_checkpoint_hash: "genesis" };
  const ck = { payload, signature: await signPayload(A.jwk, payload), key_id: A.pub.kid };
  const v = await verifyCheckpoint(ck, [A.pub]);
  assert.deepEqual([v.valid, v.facts], [true, { env: "production", at: payload.at, event_count: 38, last_seq: 38, head_hash: payload.head_hash }]);
  const code = async (c, keys = [A.pub]) => { const x = await verifyCheckpoint(c, keys); assert.equal(x.facts, undefined); return [x.valid, x.code]; };
  assert.deepEqual(await code({ ...ck, payload: { ...payload, event_count: 39 } }), [false, "bad_signature"]);
  assert.deepEqual(await code(ck, [{ ...A.pub, retired_at: "2026-12-25T02:00:29Z" }]), [false, "retired_key"]);
  assert.equal((await verifyCheckpoint(ck, [{ ...A.pub, retired_at: "2026-12-25T02:00:30Z" }])).valid, true, "made a second before");
  const r = deal("USD");
  assert.deepEqual(await code({ payload: r.receipt, signature: r.signature, key_id: r.key_id }), [false, "wrong_type"]);
  assert.deepEqual(await code(null), [false, "not_a_checkpoint"]);
  for (const odd of [{ event_count: "38" }, { last_seq: 0 }, { at: "soon" }, { at: 5 }, { env: "" }, { head_hash: "9f" }, { head_hash: null }]) {
    const p = { ...payload, ...odd };
    assert.deepEqual(await code({ payload: p, signature: await signPayload(A.jwk, p), key_id: A.pub.kid }), [false, "bad_fields"], JSON.stringify(odd));
  }
});

// ---------- V6 and the shared rules ----------
test("the same verdict as Oja's own client on every receipt and tampering both can judge", async () => {
  const oja = async (record, keys) => { const v = await new ArbiterClient("https://arbiter.example", { pinnedKeys: keys, fetchImpl: () => assert.fail("network") }).verify(record); return v.ok && v.valid === true; };
  const old = [{ ...A.pub, retired_at: iso(T0) }, B.pub], late = [{ ...A.pub, retired_at: iso(T0 + 1) }, B.pub];
  const cases = [];
  for (const { record } of DEALS) {
    const altered = structuredClone(record); altered.receipt.total_minor -= 1;
    for (const keys of [[A.pub], [B.pub], old, late]) cases.push([record, keys], [altered, keys], [{ ...record, key_id: B.pub.kid }, keys]);
  }
  for (const r of [...REAL.v1, ...REAL.v2_early, ...REAL_V2]) cases.push([r, ENVS.staging.keys], [r, ENVS.production.keys]);
  let yes = 0;
  for (const [record, keys] of cases) {
    const ours = (await verifyReceipt(record, keys)).valid;
    assert.equal(ours, await oja(record, keys), JSON.stringify([record.receipt.receipt_id, record.key_id, keys]));
    yes += ours;
  }
  assert.ok(yes >= 16 && yes < cases.length / 2, `${yes} valid of ${cases.length}: both answers must occur`);
});

test("it writes canonical JSON exactly as the arbiter signs it", () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const value = (d) => [() => rnd(1e6) - 5e5, () => rnd(1000) / 8, () => String.fromCodePoint(32 + rnd(0x2ff)).repeat(rnd(4)), () => null, () => rnd(2) === 1, () => Array.from({ length: rnd(4) }, () => value(d - 1)),
    () => Object.fromEntries(Array.from({ length: rnd(5) }, () => [["b", "a", "é", "10", "9", "__proto__x", ""][rnd(7)], value(d - 1)]))][rnd(d > 0 ? 7 : 5)]();
  for (let i = 0; i < 2000; i++) { const v = value(4); assert.equal(canonicalJson(v), arbiterJson(v)); }
});

test("its currency table is the arbiter's", () => {
  assert.deepEqual(CURRENCIES, Object.fromEntries(Object.entries(MECHANISM.currencies).map(([k, { id, decimals }]) => [k, { id, decimals }])));
});

test("the module needs nothing: no import, no network, no page, no storage, no clock hidden in a verdict", () => {
  const code = readFileSync(new URL("../public/ui/verify.js", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\bimport\b|\bfetch\b|XMLHttpRequest|WebSocket|\bdocument\b|\bwindow\b|localStorage|\bprocess\b|\brequire\b|eval\(|new Function/);
});
