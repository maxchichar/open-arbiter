// Key rotation A -> B: a retired public key still verifies records issued before its retired_at, and
// nothing issued at or after it; the cron does not mistake a rotation for a rewind.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { Arbiter } from "../src/core.js";
import { runAuditCron } from "../src/audit.js";
import { generateSigningKey, publicFromPrivate, keyId, signPayload, CHECKPOINT_TYPE } from "../src/crypto.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";
import { ArbiterClient } from "../../sites/oja/js/arbiter-client.js";

const T0 = 1_800_000_000; // seconds
const RETIRED = T0 + 1000;
const iso = (s) => new Date(s * 1000).toISOString().replace(".000Z", "Z");

async function pair() {
  const { privateJwk } = await generateSigningKey();
  const { kty, crv, x, y } = publicFromPrivate(privateJwk);
  return { jwk: privateJwk, pub: { kid: await keyId({ kty, crv, x, y }), kty, crv, x, y } };
}
/** One database and KV, with arbiters before (A) and after (B, A retired) the rotation. */
async function rotated() {
  const A = await pair(), B = await pair();
  const DB = memoryD1(), store = new Map();
  const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
  const env = { DB, AUDIT_ANCHOR: kv, ENVIRONMENT: "staging" };
  let now = T0;
  const clock = () => now;
  const retired = [{ ...A.pub, retired_at: iso(RETIRED) }];
  return { A, B, DB, store, env, retired, at: (t) => { now = t; },
    before: new Arbiter(DB, { signingJwk: A.jwk, clock }),
    after: new Arbiter(DB, { signingJwk: B.jwk, clock, verifyKeys: [...retired, B.pub] }) };
}
let n = 0;
async function deal(arb) {
  const { api_key } = await arb.createVendor({ name: `Seller ${++n}` });
  await arb.upsertListing(await arb.vendorByKey(api_key), { sku: `rice-${n}`, title: "Rice", unit: "bag", ask_cents: 100000, floor_cents: 50000, stock: 5, delivery_hours: 1 });
  const m = await arb.createMandate({ sku: `rice-${n}`, quantity: 1, max_total_cents: 100000, deliver_within_hours: 2 }, { buyerKey: "b" });
  const { offers } = await arb.resolveMandate(m.mandate_id, m.buyer_token);
  return arb.acceptOffer(offers[0].offer_id, m.buyer_token);
}
const cron = (r, arb, t) => { r.at(t); return runAuditCron(arb, r.env, t * 1000); };
const browser = (r) => new ArbiterClient("https://arb.test", { fetchImpl: async () => new Response("{}"), pinnedKeys: [...r.retired, r.B.pub] });

test("an old receipt verifies after rotation, at the arbiter and in the browser; new ones use the new key", async () => {
  const r = await rotated();
  const old = await deal(r.before);
  assert.equal(old.key_id, r.A.pub.kid);
  r.at(RETIRED + 50);
  assert.equal((await r.after.verifyReceipt(old)).valid, true);
  assert.equal((await r.after.verifyReceipt({ receipt: old.receipt, signature: old.signature })).valid, true, "key_id stays optional");
  assert.equal((await browser(r).verify(old)).valid, true);
  const fresh = await deal(r.after);
  assert.equal(fresh.key_id, r.B.pub.kid);
  assert.equal((await r.after.verifyReceipt(fresh)).valid, true);
  assert.equal((await browser(r).verify(fresh)).valid, true);
});

test("a receipt signed by a retired key at or after retired_at, or with no issue time, is refused", async () => {
  const r = await rotated();
  const { receipt } = await deal(r.before);
  for (const [issued_at, want] of [[RETIRED - 1, true], [RETIRED, false], [RETIRED + 1, false], [undefined, false], ["soon", false]]) {
    const forged = { ...receipt, issued_at };
    if (issued_at === undefined) delete forged.issued_at;
    const rec = { receipt: forged, signature: await signPayload(r.A.jwk, forged), key_id: r.A.pub.kid };
    assert.equal((await r.after.verifyReceipt(rec)).valid, want, `arbiter, issued_at ${issued_at}`);
    assert.equal((await r.after.verifyReceipt({ receipt: forged, signature: rec.signature })).valid, want, `arbiter without key_id, ${issued_at}`);
    assert.equal((await browser(r).verify(rec)).valid, want, `browser, issued_at ${issued_at}`);
  }
});

test("the key named by kid decides: a genuine signature under another kid is refused", async () => {
  const r = await rotated();
  const old = await deal(r.before);
  assert.equal((await r.after.verifyReceipt({ ...old, key_id: r.B.pub.kid })).valid, false);
  assert.equal((await r.after.verifyReceipt({ ...old, key_id: "unknown" })).valid, false);
});

test("no false rewind after rotation: the cron accepts the old checkpoint and publishes the next with the new key", async () => {
  const r = await rotated();
  await deal(r.before);
  assert.equal((await cron(r, r.before, T0 + 10)).outcome, "checkpoint");
  assert.equal((await cron(r, r.after, RETIRED + 10)).outcome, "unchanged");
  await deal(r.after);
  assert.equal((await cron(r, r.after, RETIRED + 20)).outcome, "checkpoint");
  assert.equal(JSON.parse(r.store.get("checkpoint:latest")).key_id, r.B.pub.kid);
  assert.equal((await cron(r, r.after, RETIRED + 30)).outcome, "unchanged");
});

test("an anchor signed by a retired key at or after retired_at, or by an unknown key, is still a rewind alarm", async () => {
  for (const who of ["retired", "unknown"]) {
    const r = await rotated();
    await deal(r.before);
    await cron(r, r.before, T0 + 10);
    const anchor = JSON.parse(r.store.get("checkpoint:latest"));
    const signer = who === "retired" ? r.A : await pair();
    const payload = { ...anchor.payload, at: who === "retired" ? iso(RETIRED) : anchor.payload.at };
    assert.equal(payload.type, CHECKPOINT_TYPE);
    r.store.set("checkpoint:latest", JSON.stringify({ payload, signature: await signPayload(signer.jwk, payload), key_id: signer.pub.kid }));
    const out = await cron(r, r.after, RETIRED + 10);
    assert.deepEqual([out.outcome, out.reason], ["rewound", "anchor_signature_invalid"], who);
  }
});

test("a signing key past its own retired_at signs nothing: accept and cron refuse, and nothing is written", async () => {
  const r = await rotated();
  const stale = new Arbiter(r.DB, { signingJwk: r.A.jwk, clock: () => RETIRED, verifyKeys: r.retired });
  await assert.rejects(() => deal(stale), (e) => e.code === "misconfigured" && e.reason === "signing_key_retired");
  assert.equal(r.DB.raw.prepare("SELECT COUNT(*) AS n FROM receipts").get().n, 0);
  assert.deepEqual(await runAuditCron(stale, r.env, RETIRED * 1000), { outcome: "misconfigured", reason: "signing_key_retired" });
  const early = new Arbiter(r.DB, { signingJwk: r.A.jwk, clock: () => RETIRED - 1, verifyKeys: r.retired });
  assert.equal((await deal(early)).key_id, r.A.pub.kid, "until then it still signs, so the list can ship before the switch");
});

test("over HTTP: the JWKS lists both keys, /health names a retired signing key, and a malformed list fails closed", async () => {
  const A = await pair(), B = await pair();
  const past = { ...A.pub, retired_at: "2026-01-01T00:00:00Z" };
  const call = async (path, over) => {
    const env = { DB: memoryD1(), ADMIN_TOKEN: "adm", BUYER_SALT: "s", ENVIRONMENT: "staging", IP_LIMIT_PER_60S: "1000", ARBITER_SIGNING_JWK: JSON.stringify(B.jwk), ARBITER_VERIFY_KEYS: JSON.stringify([past]), ...over };
    let res;
    await captureLogs(async () => { res = await worker.fetch(new Request(`https://arb.test${path}`, { headers: { "cf-connecting-ip": "198.51.100.9" } }), env); });
    return { status: res.status, data: await res.json() };
  };
  const jwks = (await call("/.well-known/jwks.json")).data.keys;
  assert.deepEqual(jwks.map((k) => [k.kid, k.retired_at]), [[B.pub.kid, undefined], [A.pub.kid, past.retired_at]]);
  assert.equal((await call("/health")).status, 200);
  const stale = await call("/health", { ARBITER_SIGNING_JWK: JSON.stringify(A.jwk) });
  assert.deepEqual([stale.status, stale.data.error], [503, "key_retired"]);
  for (const bad of ["{", "{}", JSON.stringify([{ ...past, retired_at: "yesterday" }]), JSON.stringify([{ ...past, retired_at: null }]), JSON.stringify([{ ...past, d: "x" }])]) {
    assert.equal((await call("/.well-known/jwks.json", { ARBITER_VERIFY_KEYS: bad })).data.error, "misconfigured", bad.slice(0, 20));
    assert.equal((await call("/health", { ARBITER_VERIFY_KEYS: bad })).data.error, "key_invalid");
  }
});

test("AC-4.12: switching to B before A has a retired_at leaves no gap; setting it later only adds the time limit", async () => {
  const r = await rotated();
  const old = await deal(r.before);
  assert.equal((await cron(r, r.before, T0 + 10)).outcome, "checkpoint");
  const gap = new Arbiter(r.DB, { signingJwk: r.B.jwk, clock: () => T0 + 20, verifyKeys: [r.A.pub, r.B.pub] });
  assert.equal((await gap.verifyReceipt(old)).valid, true);
  assert.equal((await cron(r, gap, T0 + 20)).outcome, "unchanged", "no false rewind");
  assert.equal((await deal(gap)).key_id, r.B.pub.kid);
  assert.equal((await cron(r, gap, T0 + 30)).outcome, "checkpoint");
  assert.deepEqual((await gap.jwks()).keys.map((k) => k.kid), [r.B.pub.kid, r.A.pub.kid]);
  // Then A gets its retired_at: the old receipt still verifies, a later one by A does not.
  assert.equal((await r.after.verifyReceipt(old)).valid, true);
  const late = { ...old.receipt, issued_at: RETIRED };
  const forged = { receipt: late, signature: await signPayload(r.A.jwk, late), key_id: r.A.pub.kid };
  assert.equal((await r.after.verifyReceipt(forged)).valid, false);
});

test("AC-4.12: B can be listed before it signs, and a key in no list verifies nothing", async () => {
  const r = await rotated();
  const ready = new Arbiter(r.DB, { signingJwk: r.A.jwk, clock: () => T0, verifyKeys: [r.A.pub, r.B.pub] });
  assert.equal((await deal(ready)).key_id, r.A.pub.kid);
  const { receipt } = await deal(ready);
  const sign = async (k) => ({ receipt, signature: await signPayload(k.jwk, receipt), key_id: k.pub.kid });
  assert.equal((await ready.verifyReceipt(await sign(r.B))).valid, true);
  assert.equal((await ready.verifyReceipt(await sign(await pair()))).valid, false);
});
