// The Workers Free plan gives a request 10 ms of CPU. On production (26 Dec 2026 to 2 Jan 2027) an accept took 9.7 ms in the
// median, a resolve 8.8 and the nightly check 12.1, mostly for first-time work in a quiet instance and for trips to the
// database. Milliseconds can't be tested here without flaking, so these tests count the work: trips, key imports, signature
// checks, hashes, and whether the start-up rehearsal runs to its end. arbiter/scripts/cpu-profile.mjs measures the time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import { Arbiter } from "../src/core.js";
import { runAuditCron } from "../src/audit.js";
import { signingJwkOf, verifyKeysOf } from "../src/health.js";
import { canonicalJson } from "../src/mechanism.js";
import { generateSigningKey, publicFromPrivate, keyId, sha256Hex } from "../src/crypto.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";

/** Counts the trips to a database: a first(), all(), run() or batch() is one each. */
function counted(db) {
  const c = { trips: 0 }; const prepare = db.prepare.bind(db), batch = db.batch.bind(db);
  db.prepare = (sql) => { const s = prepare(sql); for (const k of ["first", "all", "run"]) { const f = s[k]; s[k] = () => { c.trips++; return f(); }; } return s; };
  db.batch = (list) => { c.trips++; return batch(list); };
  return c;
}
/** Runs fn and returns how often each Web Crypto call was made. */
async function cryptoCalls(fn) {
  const names = ["importKey", "sign", "verify", "digest"], n = Object.fromEntries(names.map((k) => [k, 0]));
  for (const k of names) { const f = crypto.subtle[k]; crypto.subtle[k] = function (...a) { n[k]++; return f.apply(crypto.subtle, a); }; }
  try { n.out = await fn(); } finally { for (const k of names) delete crypto.subtle[k]; }
  return n;
}
const fakeKv = () => { const store = new Map(); return { store, get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) }; };
const key = async () => { const { privateJwk } = await generateSigningKey(); const { kty, crv, x, y } = publicFromPrivate(privateJwk); return { jwk: privateJwk, pub: { kid: await keyId({ kty, crv, x, y }), kty, crv, x, y } }; };

const secretOf = () => `s-${Math.random()}`;

async function market() {
  const A = await key(), DB = memoryD1(), KV = fakeKv();
  const env = { DB, AUDIT_ANCHOR: KV, ADMIN_TOKEN: "adm", BUYER_SALT: "s", ENVIRONMENT: "staging", ARBITER_SIGNING_JWK: JSON.stringify(A.jwk), ARBITER_VERIFY_KEYS: JSON.stringify([A.pub]) };
  const fresh = (opts = {}) => new Arbiter(DB, { signingJwk: A.jwk, verifyKeys: [A.pub], ...opts }); // as in a new instance: nothing checked yet
  for (const name of ["A", "B", "C"]) { const v = await fresh().createVendor({ name }); await fresh().upsertListing({ id: v.vendor_id }, { sku: "rice", title: "Rice", ask_cents: 9_000_000, floor_cents: 8_000_000, delivery_hours: 24, stock: 500 }); }
  let n = 0;
  const http = async (method, path, body, token) => { let r; await captureLogs(async () => { r = await worker.fetch(new Request(`https://arb.test${path}`, { method, headers: { "cf-connecting-ip": "192.0.2.1", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), env); }); const data = await r.json(); assert.ok(r.status < 300, JSON.stringify(data)); return data; };
  const terms = async (secret) => ({ sku: "rice", quantity: 1, max_total_cents: 9_000_000, deliver_within_hours: 48 + ++n, buyer_token_hash: await sha256Hex(secret) });
  const deal = async () => { const s = secretOf(), m = await http("POST", "/v1/mandates", await terms(s)), o = await http("POST", `/v1/mandates/${m.mandate_id}/resolve`, undefined, s); return http("POST", `/v1/offers/${o.offers[0].offer_id}/accept`, undefined, s); };
  return { A, DB, KV, env, fresh, http, terms, deal, trips: counted(DB) };
}

test("a bid, its answer and its acceptance each read in one trip and write in one, also first in an instance", async () => {
  const m = await market(), s = secretOf(), trips = async (f) => { m.trips.trips = 0; const out = await f(); return [m.trips.trips, out]; };
  const [bid, made] = await trips(async () => m.fresh().createMandate(await m.terms(s), { buyerKey: "b" }));
  const [resolve, out] = await trips(() => m.fresh().resolveMandate(made.mandate_id, s));
  const [accept, done] = await trips(() => m.fresh().acceptOffer(out.offers[0].offer_id, s));
  assert.ok(out.offers.length === 3 && done.receipt && m.DB.raw.prepare("SELECT COUNT(*) AS n FROM receipts").get().n === 1);
  assert.deepEqual({ bid, resolve, accept }, { bid: 2, resolve: 2, accept: 2 });
  const [again] = await trips(() => m.fresh().resolveMandate(made.mandate_id, s));
  assert.ok(again <= 2, `a stored answer takes ${again} trips`);
});

test("the nightly check takes at most three trips, and two when nothing is new", async () => {
  const m = await market(); await m.deal(); assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "checkpoint"); await m.deal();
  m.trips.trips = 0; assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "checkpoint"); const busy = m.trips.trips;
  m.trips.trips = 0; assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "unchanged"); const quiet = m.trips.trips;
  assert.ok(busy <= 3 && quiet <= 2, `with new events ${busy}, with none ${quiet}`);
});

test("an instance imports its signing key once and reads the key settings once", async () => {
  const m = await market(); await m.deal();
  const second = await cryptoCalls(() => m.deal());
  assert.equal(second.sign, 1); assert.equal(second.importKey, 0, "the second deal imports the key again");
  assert.equal(signingJwkOf(m.env), signingJwkOf({ ...m.env }), "the key's text is parsed again"); assert.equal(verifyKeysOf(m.env), verifyKeysOf({ ...m.env }));
});

test("keeping keys never mixes them up: another key, a broken one, and a retirement are all seen at once", async () => {
  const m = await market(), B = await key(); const a = await m.deal();
  const env = { ...m.env, ARBITER_SIGNING_JWK: JSON.stringify(B.jwk), ARBITER_VERIFY_KEYS: JSON.stringify([m.A.pub, B.pub]) };
  const other = { ...m, env }; const call = async (e, path, body) => { let r; await captureLogs(async () => { r = await worker.fetch(new Request(`https://arb.test${path}`, { method: body ? "POST" : "GET", headers: { "cf-connecting-ip": "192.0.2.9" }, body: body && JSON.stringify(body) }), e); }); return { status: r.status, ...(await r.json()) }; };
  assert.equal((await call(m.env, "/.well-known/jwks.json")).keys[0].kid, m.A.pub.kid); assert.equal((await call(env, "/.well-known/jwks.json")).keys[0].kid, B.pub.kid);
  assert.equal((await call(other.env, "/v1/receipts/verify", a)).valid, true, "A's receipt, with A listed");
  assert.equal((await call({ ...env, ARBITER_VERIFY_KEYS: JSON.stringify([B.pub]) }, "/v1/receipts/verify", a)).valid, false, "A's receipt, with A no longer listed");
  assert.equal((await call({ ...env, ARBITER_VERIFY_KEYS: JSON.stringify([{ ...m.A.pub, retired_at: "2020-01-01T00:00:00Z" }, B.pub]) }, "/v1/receipts/verify", a)).valid, false, "A retired before the receipt");
  assert.equal((await call({ ...env, ARBITER_VERIFY_KEYS: JSON.stringify([{ ...B.pub, kid: m.A.pub.kid }]) }, "/v1/receipts/verify", a)).valid, false, "another key under A's id");
  for (let i = 0; i < 2; i++) { assert.equal((await call({ ...m.env, ARBITER_SIGNING_JWK: "{" }, "/.well-known/jwks.json")).status, 500); assert.equal((await call({ ...m.env, ARBITER_VERIFY_KEYS: "[{}]" }, "/.well-known/jwks.json")).status, 500); }
  assert.equal((await call(m.env, "/.well-known/jwks.json")).status, 200);
});

test("the nightly check verifies one signature when the anchor is the latest checkpoint, and both when they differ", async () => {
  const m = await market(); await m.deal(); await runAuditCron(m.fresh(), m.env); const older = m.KV.store.get("checkpoint:latest");
  const same = await cryptoCalls(() => runAuditCron(m.fresh(), m.env)); assert.equal(same.out.outcome, "unchanged"); assert.equal(same.verify, 1);
  await m.deal(); await runAuditCron(m.fresh(), m.env); m.KV.store.set("checkpoint:latest", older); // KV can be behind
  const differ = await cryptoCalls(() => runAuditCron(m.fresh(), m.env)); assert.equal(differ.out.outcome, "checkpoint"); assert.equal(differ.verify, 2);
});

test("a checkpoint is only taken as verified when it is the anchor's own record: any change to it is still broken", async () => {
  const m = await market(); await m.deal(); await runAuditCron(m.fresh(), m.env);
  const raw = m.DB.raw, good = raw.prepare("SELECT payload, signature, key_id, hash, event_count FROM checkpoints").get();
  raw.exec("DROP TRIGGER IF EXISTS checkpoints_no_update");
  const put = (c) => raw.prepare("UPDATE checkpoints SET payload = ?, signature = ?, key_id = ?, hash = ?, event_count = ?").run(c.payload, c.signature, c.key_id, c.hash, c.event_count);
  const count = { ...JSON.parse(good.payload), event_count: good.event_count + 1 };
  for (const [what, c] of Object.entries({
    "another count, rehashed": { ...good, payload: canonicalJson(count), hash: await sha256Hex(canonicalJson(count)), event_count: count.event_count },
    "another signature": { ...good, signature: good.signature.slice(0, -4) + (good.signature.endsWith("AAAA") ? "BBBB" : "AAAA") }, "another key id": { ...good, key_id: "0000000000000000" }, "another hash": { ...good, hash: "0".repeat(64) },
  })) { put(c); assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "broken", what); }
  put(good); assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "unchanged");
});

test("two nightly checks at once: the slower one never takes the faster one's newer anchor for a rewind", async () => {
  for (const point of ["batch", "get"]) { // the other run finishes right after this one's first database trip, or its KV read
    const m = await market(); await m.deal(); await runAuditCron(m.fresh(), m.env); await m.deal();
    const owner = point === "batch" ? m.DB : m.KV, real = owner[point]; let others = 0;
    owner[point] = async (...a) => { const r = await real.apply(owner, a); if (!others++) { owner[point] = real; assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "checkpoint"); } return r; };
    assert.match((await runAuditCron(m.fresh(), m.env)).outcome, /^(raced|unchanged|checkpoint)$/, `the other run came after the first ${point}`); // "checkpoint": the same anchor, published again
    assert.equal(m.DB.raw.prepare("SELECT rewound FROM audit_public").get().rewound, null); assert.equal((await runAuditCron(m.fresh(), m.env)).outcome, "unchanged");
  }
});

test("a request hashes its caller's address once, and an accept hashes nothing twice", async () => {
  const m = await market(); await m.deal(); const body = await m.terms("s"); // warm: the key's id is known
  const bid = await cryptoCalls(() => m.http("POST", "/v1/mandates", body)); assert.equal(bid.digest, 2, "the address and the event");
  const resolve = await cryptoCalls(() => m.http("POST", `/v1/mandates/${bid.out.mandate_id}/resolve`, undefined, "s")); assert.equal(resolve.digest, 3, "the address, the secret and the event");
  const accept = await cryptoCalls(() => m.http("POST", `/v1/offers/${resolve.out.offers[0].offer_id}/accept`, undefined, "s")); assert.equal(accept.digest, 4, "the address, the secret and two events");
});

test("a stale chain head is only ever a retry: a write that lands between the read and the write keeps one chain", async () => {
  const m = await market(), s = secretOf(); const made = await m.fresh().createMandate(await m.terms(s), { buyerKey: "b" }); const out = await m.fresh().resolveMandate(made.mandate_id, s);
  const batch = m.DB.batch; let between = 0;
  m.DB.batch = async (list) => { const r = await batch(list); return r; };
  const slow = m.fresh(); const sign = crypto.subtle.sign;
  crypto.subtle.sign = async function (...a) { const r = await sign.apply(crypto.subtle, a); if (!between++) await m.fresh().createVendor({ name: "Between" }); return r; }; // someone else writes while the receipt is signed
  let done; try { done = await slow.acceptOffer(out.offers[0].offer_id, s); } finally { delete crypto.subtle.sign; }
  assert.equal(between, 2, "signed again for the new head"); assert.equal((await m.fresh().verifyChain()).ok, true);
  assert.equal(m.DB.raw.prepare("SELECT hash FROM events WHERE kind = 'OFFER_ACCEPTED'").get().hash, done.receipt.audit_hash);
});

test("an outdated database is refused by every call that reads the migration list on the way, and nothing is written", async () => {
  for (const [how, sql] of Object.entries({ "one migration missing": "DELETE FROM d1_migrations WHERE name = '0004_seller_keys.sql'", "never migrated": "DROP TABLE d1_migrations" })) {
    const m = await market(), s = secretOf(), open = await m.fresh().createMandate(await m.terms(s), { buyerKey: "b" });
    const s2 = secretOf(), { offers } = await m.fresh().resolveMandate((await m.fresh().createMandate(await m.terms(s2), { buyerKey: "b" })).mandate_id, s2);
    m.DB.raw.exec(sql); const state = () => JSON.stringify(["events", "mandates", "offers", "receipts", "checkpoints", "listings"].map((t) => m.DB.raw.prepare(`SELECT * FROM ${t}`).all())), before = state();
    const arb = m.fresh(), refused = (e) => e.code === "misconfigured" && e.reason === "migrations_missing"; // one instance, so a wrong "checked" would stick
    for (let i = 0; i < 2; i++) {
      await assert.rejects(async () => arb.createMandate(await m.terms(secretOf()), { buyerKey: "b" }), refused, `${how}: bid`);
      await assert.rejects(() => arb.resolveMandate(open.mandate_id, s), refused, `${how}: resolve`); await assert.rejects(() => arb.acceptOffer(offers[0].offer_id, s2), refused, `${how}: accept`);
      const night = await runAuditCron(arb, m.env); assert.deepEqual([night.outcome, night.reason], ["misconfigured", "migrations_missing"], `${how}: nightly`);
    }
    assert.equal(state(), before); assert.equal(m.KV.store.size, 0);
  }
});

// Under workerd's start-up rules: no random values, no timer, no fetch, and no request or response with a body.
const startup = (after, before = "") => spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", `
  const no = (what) => () => { used.push(what); throw new Error("Disallowed operation called within global scope: " + what); }; const used = [], said = [];
  const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, Response: globalThis.Response, Request: globalThis.Request, random: crypto.getRandomValues, log: console.log };
  globalThis.fetch = no("fetch"); globalThis.setTimeout = no("setTimeout"); globalThis.Response = class { constructor() { no("Response")(); } }; globalThis.Request = class { constructor() { no("Request")(); } };
  Object.defineProperty(crypto, "getRandomValues", { configurable: true, writable: true, value: no("random") }); for (const k of ["log", "warn", "error"]) console[k] = (...a) => said.push(a);
  ${before}
  const worker = (await import(${JSON.stringify(new URL("../src/index.js", import.meta.url).href)})).default;
  const { rehearsal } = await import(${JSON.stringify(new URL("../src/rehearse.js", import.meta.url).href)});
  Object.assign(globalThis, { fetch: real.fetch, setTimeout: real.setTimeout, Response: real.Response, Request: real.Request }); Object.defineProperty(crypto, "getRandomValues", { configurable: true, writable: true, value: real.random }); console.log = real.log;
  ${after}`], { encoding: "utf8", cwd: fileURLToPath(new URL("../..", import.meta.url)) });

test("start-up rehearses a whole deal and a nightly check under the runtime's rules, and says nothing when it works", () => {
  const r = startup(`const quota = await import(${JSON.stringify(new URL("../src/quota.js", import.meta.url).href)}); console.log(JSON.stringify({ rehearsal, used: [...new Set(used)], said, callers: quota.instanceLimiter.size }));`);
  assert.equal(r.status, 0, r.stderr); const got = JSON.parse(r.stdout);
  assert.deepEqual(got.rehearsal, { done: ["bid", "resolve", "accept", "nightly"], failed: null });
  assert.deepEqual(got.used.filter((u) => u !== "Response"), [], "only the answer itself can't be built at start-up");
  assert.deepEqual(got.said, []); assert.equal(got.callers, 0, "the rehearsal counts as nobody's request");
});

test("the rehearsal also runs to its end when the clock reads 0, as it can while a Worker starts on Cloudflare", () => {
  const r = startup(`console.log(JSON.stringify(rehearsal));`, `const Real = Date; globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(0); } static now() { return 0; } };`);
  assert.equal(r.status, 0, r.stderr); assert.deepEqual(JSON.parse(r.stdout), { done: ["bid", "resolve", "accept", "nightly"], failed: null });
});

test("a rehearsal that fails changes nothing: the Worker answers as usual, and the log names the failure without its message", () => {
  const r = startup(`const answer = await worker.fetch(new Request("https://arb.test/"), { ENVIRONMENT: "local" }); console.log(JSON.stringify({ failed: rehearsal.failed, said, status: answer.status, name: (await answer.json()).name }));`,
    `const digest = crypto.subtle.digest; let n = 0; crypto.subtle.digest = function (...a) { if (++n === 3) { crypto.subtle.digest = digest; throw new TypeError("SECRET WORDS"); } return digest.apply(crypto.subtle, a); };`);
  assert.equal(r.status, 0, r.stderr); const got = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.match(got.failed, /SECRET WORDS/); assert.deepEqual([got.status, got.name], [200, "Open Arbiter"]);
  assert.equal(got.said.length, 1); const line = got.said[0][0];
  assert.deepEqual([line.event, line.level, line.error_class], ["rehearsal_failed", "warn", "TypeError"]); assert.match(line.error_fingerprint, /^[0-9a-f]{12}$/); assert.doesNotMatch(JSON.stringify(got.said), /SECRET/);
});
