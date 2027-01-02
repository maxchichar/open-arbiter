// One made-up deal and one nightly check, run once while a Worker instance starts. The first run of a function costs the
// engine several times a later one, because it compiles it then, and a quiet arbiter serves mostly first runs: on production an
// accept took 9.7 ms of the Free plan's 10 (docs/rpi/arbiter-cpu). Start-up has its own time limit and isn't part of any request.
//
// Nothing here is real: the database and the store are the constants below, the key is a published example without its
// private part, so it can't sign, and ids and signatures are fixed letters. The real database, keys and settings aren't
// passed in, nothing is logged when it works, and if it fails the arbiter serves requests as it would without it. The runtime allows no random values,
// timers, network, or responses with a body here, so a request's run ends where its answer would be built. Every step that is
// added here costs start-up time and memory: one for MCP made no call faster and the nightly check slower.
import { Arbiter, REQUIRED_MIGRATIONS } from "./core.js";
import { runAuditCron } from "./audit.js";
import { b64url, CHECKPOINT_TYPE, keyId, sha256Hex } from "./crypto.js";
import { canonicalJson } from "./mechanism.js";
import { logLine, requestIdFor, routeOf, errorFingerprint } from "./log.js";
import { instanceLimiter } from "./quota.js";

/** What the start-up run did, for the tests. `failed` is never sent or logged. */
export const rehearsal = { done: [], failed: null };

const SECRET = "rehearsal", SIGNATURE = "AQEB".repeat(21) + "AQ";
// The public key of RFC 7515, appendix A.3.
const KEY = Object.freeze({ kty: "EC", crv: "P-256", x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" });

/** The arbiter's own code with nothing made up. It tries to sign and to check for real, which the example key can't pass, and plays on. */
class Rehearsed extends Arbiter {
  id(prefix) { return `${prefix}_${b64url(new Uint8Array(12))}`; }
  async sign(...record) { try { await super.sign(...record); } catch { /* no private part */ } return SIGNATURE; }
  async verifyRecord(...record) { await super.verifyRecord(...record); return true; }
}

/** A D1 look-alike that answers each of the arbiter's reads with fixed rows and takes every write. */
function standIn(answers) {
  const db = {
    writes: "",
    prepare(sql) {
      const write = /^\s*(INSERT|UPDATE|DELETE)/.test(sql);
      const run = async () => {
        if (write) { db.writes += sql; return { results: [], meta: { changes: 1 } }; }
        const found = answers.find(([table]) => sql.includes(table));
        if (!found) throw new Error(`rehearsal: no answer for ${sql}`);
        return { results: found[1].map((row) => ({ ...row })), meta: {} };
      };
      const statement = { run, all: run, first: async () => (await run()).results[0] ?? null, bind: () => statement };
      return statement;
    },
    batch: (list) => Promise.all(list.map((s) => s.run())),
  };
  return db;
}

/** @param route, arbiterFor the Worker's own (index.js) */
export async function rehearse({ route, arbiterFor }) {
  try {
    const key = { kid: await keyId(KEY), ...KEY }, ID = b64url(new Uint8Array(12));
    const now = Math.floor(Date.now() / 1000), hash = await sha256Hex("the chain's head");
    const item = { sku: "rice-50kg", title: "Rice", unit: "bag", currency: "NGN", delivery_hours: 24 }, terms = { sku: item.sku, quantity: 2, deliver_within_hours: 48 };
    const mandate = { id: `man_${ID}`, token_hash: await sha256Hex(SECRET), state: "OPEN", currency: "NGN", max_total_cents: 18_000_000, vendor_ids: null, caller_origin: null, created_at: now, chain_head: hash, ...terms };
    const offer = { id: `off_${ID}`, offer_id: `off_${ID}`, mandate_id: mandate.id, vendor_id: "ven_1", vendor_name: "A seller", vendor_origin: null, quantity: 2, total_cents: 17_600_000, list_total_cents: 18_000_000, saving_cents: 400_000, expires_at: now + 900, state: "OPEN", mandate_state: "RESOLVED", token_hash: mandate.token_hash, caller_origin: null, chain_head: hash, ...item };
    const listings = ["ven_1", "ven_2"].map((vendor_id) => ({ vendor_id, ask_cents: 9_000_000, floor_cents: 8_000_000, stock: 9, chain_head: hash, ...item }));
    const event = { seq: 2, mandate_id: null, kind: "REHEARSED", payload: '{"a":1}', prev_hash: hash, created_at: now, head_seq: 2 };
    event.hash = await sha256Hex(canonicalJson({ at: now, kind: event.kind, mandate_id: null, payload: { a: 1 }, prev: hash }));
    const payload = { type: CHECKPOINT_TYPE, v: 1, env: "rehearsal", head_hash: hash, event_count: 1, last_seq: 1, at: new Date(0).toISOString(), prev_checkpoint_hash: "genesis" }, text = canonicalJson(payload);
    const checkpoint = { last_seq: 1, event_count: 1, head_hash: hash, hash: await sha256Hex(text), payload: text, signature: SIGNATURE, key_id: key.kid, event_hash: hash };
    const db = standIn([
      ["FROM d1_migrations", REQUIRED_MIGRATIONS.map((name) => ({ name }))], ["WHERE token_hash = ?", []], ["FROM receipts", []], ["FROM offers", [offer]],
      ["FROM audit_public", [{ rewound: null, verify_cursor: null }]], ["FROM checkpoints", [checkpoint]], ["FROM events WHERE seq > ?", [event]], ["FROM events WHERE seq = ?", [{ hash }]],
      ["FROM listings", listings], ["FROM mandates", [mandate]],
    ]);
    const env = { DB: db, BUYER_SALT: "rehearsal", ENVIRONMENT: "rehearsal", MANDATES_PER_ITEM_PER_DAY: "5", MAX_QUANTITY_PER_MANDATE: "10", ARBITER_SIGNING_JWK: JSON.stringify({ ...KEY, d: "none" }), ARBITER_VERIFY_KEYS: JSON.stringify([key]) };
    const arbiter = () => arbiterFor(env, Rehearsed);

    const play = async (name, wrote, path, body) => {
      const headers = new Headers({ "cf-connecting-ip": "2001:db8::1", "cf-ray": "0123456789abcdef-AAA", origin: "https://rehearsal.example", authorization: `Bearer ${SECRET}` });
      const req = { method: "POST", url: `https://rehearsal.example${path}`, headers, arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body ?? null)).buffer };
      let stopped;
      db.writes = "";
      try { await route(req, env, {}, arbiter); } catch (e) { stopped = e; } // expected once everything is written: the answer can't be built here
      if (!wrote.every((t) => db.writes.includes(t))) throw stopped ?? new Error(`rehearsal: ${name} wrote too little`);
      logLine({ requestId: requestIdFor(req), env, method: req.method, route: routeOf(req), status: 200, code: null, started: 0 });
      rehearsal.done.push(name);
    };
    await play("bid", ["INTO mandates", "INTO events"], "/v1/mandates", { ...terms, max_total_cents: mandate.max_total_cents, buyer_token_hash: hash });
    await play("resolve", ["INTO offers", "INTO events"], `/v1/mandates/${mandate.id}/resolve`);
    await play("accept", ["INTO receipts", "INTO events"], `/v1/offers/${offer.id}/accept`);

    const anchor = JSON.stringify({ payload, signature: SIGNATURE, key_id: key.kid });
    const night = await runAuditCron(arbiter(), { ...env, AUDIT_ANCHOR: { get: async () => anchor, put: async () => {} } });
    if (night.outcome !== "checkpoint") throw new Error(`rehearsal: the nightly check was ${night.outcome}`);
    rehearsal.done.push("nightly");
  } catch (e) {
    rehearsal.failed = String(e?.stack ?? e);
    try { console.warn({ event: "rehearsal_failed", level: "warn", error_class: e?.constructor?.name, error_fingerprint: await errorFingerprint(e) }); } catch { /* it only saves time */ }
  }
  instanceLimiter.clear(); // nobody has called yet
}
