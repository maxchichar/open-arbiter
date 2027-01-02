// What the arbiter writes and answers, byte for byte, in one fixed story: two sellers, three currencies' worth of rules, bids
// that agree, don't agree, are retried and are accepted, a seller out of stock, and two nightly checks. The expected text in
// fixtures/same-records.json was recorded from the code before the CPU work of Jan 2027 (commit 31a19db), so a change that is
// meant to save work can't change an event, a hash, a receipt, a checkpoint or an answer. Signatures have a random part, so
// they are checked with the public page's own verifier instead.
//   RECORD=1 node --test arbiter/test/same-records.test.mjs    records again: only for a wanted change of format
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import worker from "../src/index.js";
import { sha256Hex, generateSigningKey, publicFromPrivate, keyId } from "../src/crypto.js";
import { verifyReceipt, verifyCheckpoint } from "../public/ui/verify.js";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";
import { prng } from "./seeded.mjs";

const FILE = new URL("fixtures/same-records.json", import.meta.url);
const T0 = Date.parse("2027-01-15T08:00:00Z");

async function story() {
  const { privateJwk } = await generateSigningKey();
  const { kty, crv, x, y } = publicFromPrivate(privateJwk), pub = { kty, crv, x, y }; pub.kid = await keyId(pub);
  const DB = memoryD1(), kv = new Map(), answers = [], signed = [];
  const env = { DB, AUDIT_ANCHOR: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) }, ADMIN_TOKEN: "adm_STORY", BUYER_SALT: "story", ENVIRONMENT: "staging", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk), ARBITER_VERIFY_KEYS: JSON.stringify([pub]), MANDATES_PER_ITEM_PER_DAY: "4", MAX_QUANTITY_PER_MANDATE: "10" };
  const real = { random: crypto.getRandomValues, now: Date.now }; const next = prng(7); let t = T0;
  Object.defineProperty(crypto, "getRandomValues", { configurable: true, writable: true, value: (b) => { for (let i = 0; i < b.length; i++) b[i] = Math.floor(next() * 256); return b; } });
  Date.now = () => t;
  const call = async (name, method, path, body, token, ip = "192.0.2.1") => {
    const r = await worker.fetch(new Request(`https://arb.test${path}`, { method, headers: { "cf-connecting-ip": ip, "cf-ray": "0123456789abcdef-LOS", origin: "https://oja.example", ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
    const text = await r.text(), data = JSON.parse(text);
    if (data.signature) signed.push(data);
    answers.push({ name, status: r.status, text: data.signature ? text.replaceAll(data.signature, "<signature>").replaceAll(pub.kid, "<kid>") : text }); t += 1000; return data;
  };
  try {
    await captureLogs(async () => {
      const sellers = [];
      for (const [name, key] of [["Iya Basira", "iya"], ["Okapemi", "oka"]]) sellers.push({ ...(await call(`seller ${key}`, "POST", "/v1/vendors", { name, origin: `https://${key}.example`, seller_key: key, api_key_hash: await sha256Hex(`vk_${key}`) }, "adm_STORY")), key: `vk_${key}` });
      const list = (s, l) => call(`list ${l.sku} ${l.currency ?? "NGN"}`, "PUT", "/v1/listings", { unit: "bag", delivery_hours: 24, stock: 5, ...l }, s.key);
      await list(sellers[0], { sku: "rice-50kg", title: "Rice, 50 kg “long grain”", ask_cents: 9_000_000, floor_cents: 8_000_000 });
      await list(sellers[1], { sku: "rice-50kg", title: "Ọkà rice 50 kg", ask_cents: 8_850_000, floor_cents: 8_100_000, delivery_hours: 48, stock: 2 });
      await list(sellers[0], { sku: "shea-butter-1kg", title: "Shea butter", unit: "jar", currency: "USDC", ask_cents: 12_500_000, floor_cents: 9_000_000 });
      const bid = async (name, secret, terms, ip) => call(name, "POST", "/v1/mandates", { deliver_within_hours: 72, ...terms, buyer_token_hash: await sha256Hex(secret) }, null, ip);
      const a = await bid("bid A", "sA", { sku: "rice-50kg", quantity: 2, max_total_cents: 17_600_000 });
      await bid("bid A again", "sA", { sku: "rice-50kg", quantity: 2, max_total_cents: 17_600_000 });
      await bid("bid A, other terms", "sA", { sku: "rice-50kg", quantity: 1, max_total_cents: 17_600_000 });
      await bid("same terms, other secret", "sB", { sku: "rice-50kg", quantity: 2, max_total_cents: 18_000_000 });
      const ra = await call("resolve A", "POST", `/v1/mandates/${a.mandate_id}/resolve`, undefined, "sA");
      await call("resolve A again", "POST", `/v1/mandates/${a.mandate_id}/resolve`, undefined, "sA");
      await call("resolve A, wrong secret", "POST", `/v1/mandates/${a.mandate_id}/resolve`, undefined, "sZ");
      const b = await bid("bid B", "sC", { sku: "rice-50kg", quantity: 1, max_total_cents: 8_500_000, vendor_ids: [sellers[1].vendor_id] });
      const rb = await call("resolve B", "POST", `/v1/mandates/${b.mandate_id}/resolve`, undefined, "sC");
      const okapemi = ra.offers.find((o) => o.vendor_id === sellers[1].vendor_id);
      await call("accept A, wrong secret", "POST", `/v1/offers/${okapemi.offer_id}/accept`, undefined, "sZ");
      const receipt = await call("accept A", "POST", `/v1/offers/${okapemi.offer_id}/accept`, undefined, "sA");
      await call("accept A again", "POST", `/v1/offers/${okapemi.offer_id}/accept`, undefined, "sA");
      await call("accept B, out of stock", "POST", `/v1/offers/${rb.offers[0].offer_id}/accept`, undefined, "sC");
      await call("accept B again", "POST", `/v1/offers/${rb.offers[0].offer_id}/accept`, undefined, "sC");
      const low = await bid("bid C, too low", "sD", { sku: "rice-50kg", quantity: 1, max_total_cents: 1_000_000 });
      await call("resolve C", "POST", `/v1/mandates/${low.mandate_id}/resolve`, undefined, "sD");
      const night = async (name) => { answers.push({ name, kv: null }); await worker.scheduled({ cron: "0 2 * * *", scheduledTime: t }, env, { waitUntil() {} }); t += 86_400_000; };
      await night("first night");
      const u = await bid("bid in USDC", "sE", { sku: "shea-butter-1kg", quantity: 3, max_total_cents: 33_000_000, currency: "USDC" });
      const ru = await call("resolve in USDC", "POST", `/v1/mandates/${u.mandate_id}/resolve`, undefined, "sE");
      await call("accept in USDC", "POST", `/v1/offers/${ru.offers[0].offer_id}/accept`, undefined, "sE");
      await call("state after the deal", "GET", `/v1/mandates/${u.mandate_id}`, undefined, "sE");
      await call("the buyer's log", "GET", `/v1/mandates/${u.mandate_id}/audit`, undefined, "sE");
      await call("receipt read", "GET", `/v1/receipts/${receipt.receipt.receipt_id}`);
      await call("unknown offer", "POST", "/v1/offers/off_nobody/accept", undefined, "sE");
      await call("unknown item", "POST", "/v1/mandates", { sku: "moon-rock", quantity: 1, max_total_cents: 100, deliver_within_hours: 1 });
      await call("item in another currency", "POST", "/v1/mandates", { sku: "rice-50kg", quantity: 1, currency: "USD", max_total_cents: 100, deliver_within_hours: 1 });
      await call("too many units", "POST", "/v1/mandates", { sku: "rice-50kg", quantity: 11, max_total_cents: 100_000_000, deliver_within_hours: 1 });
      await call("negotiate over MCP", "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "negotiate", arguments: { sku: "rice-50kg", quantity: 3, max_total: 270_000, deliver_within_hours: 30 } } }, null, "192.0.2.2");
      await night("second night"); await night("a quiet night");
      await call("the public checkpoint", "GET", "/v1/audit/checkpoint");
      await call("full verify", "GET", "/v1/audit/verify?full=1", undefined, "adm_STORY");
    });
  } finally { Object.defineProperty(crypto, "getRandomValues", { configurable: true, writable: true, value: real.random }); Date.now = real.now; }
  const rows = (sql) => DB.raw.prepare(sql).all().map((r) => ({ ...r }));
  const tables = {
    events: rows("SELECT * FROM events ORDER BY seq"), receipts: rows("SELECT id, mandate_id, payload, created_at FROM receipts ORDER BY created_at, id"),
    mandates: rows("SELECT * FROM mandates ORDER BY created_at, id"), offers: rows("SELECT * FROM offers ORDER BY mandate_id, rank"), listings: rows("SELECT * FROM listings ORDER BY vendor_id, sku"),
    checkpoints: rows("SELECT id, last_seq, event_count, head_hash, payload, prev_checkpoint_hash, hash, created_at FROM checkpoints ORDER BY id"), audit_state: rows("SELECT * FROM audit_state"), audit_public: rows("SELECT id, rewound, payload FROM audit_public"),
    anchors: [...kv].map(([k, v]) => [k, JSON.parse(v).payload]),
  };
  const strip = (text) => text.replaceAll(pub.kid, "<kid>").replace(/"signature": "[\w-]{86}"/g, '"signature": "<signature>"');
  return { record: { answers: answers.map((a) => (a.text ? { ...a, text: strip(a.text) } : a)), tables }, signed, pub, checkpoints: [...kv.values()].map((v) => JSON.parse(v)), signatures: rows("SELECT payload, signature, key_id FROM receipts") };
}

test("the same story gives the same events, hashes, receipts, checkpoints and answers as before, byte for byte", async () => {
  const s = await story();
  if (process.env.RECORD === "1") writeFileSync(FILE, JSON.stringify(s.record, null, 1) + "\n");
  const expected = JSON.parse(readFileSync(FILE, "utf8"));
  for (const [i, a] of expected.answers.entries()) assert.deepEqual(s.record.answers[i], a, a.name);
  assert.equal(s.record.answers.length, expected.answers.length);
  for (const t of Object.keys(expected.tables)) assert.deepEqual(s.record.tables[t], expected.tables[t], t);
  // What was signed verifies with the page's own verifier, which shares no code with the arbiter.
  assert.ok(s.signed.length >= 3 && s.checkpoints.length >= 2);
  for (const r of s.signed) { const v = await verifyReceipt(r, [s.pub]); assert.equal(v.ok ?? v.valid, true, JSON.stringify(v)); }
  for (const r of s.signatures) { const v = await verifyReceipt({ receipt: JSON.parse(r.payload), signature: r.signature, key_id: r.key_id }, [s.pub]); assert.equal(v.ok ?? v.valid, true, JSON.stringify(v)); }
  for (const c of s.checkpoints) { const v = await verifyCheckpoint(c, [s.pub]); assert.equal(v.ok ?? v.valid, true, JSON.stringify(v)); }
});
