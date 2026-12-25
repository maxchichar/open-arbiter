// Verifies what an Open Arbiter signed: receipts and log checkpoints. The arbiter's public page and the
// offline command (arbiter/scripts/verify-receipt.mjs) both use this file and nothing else, so they can't
// disagree. It has no dependency and does no input or output: the caller brings the record and the keys.
//
// "valid" means exactly this: the holder of that key signed this record, unchanged, while the key was in use.
// It doesn't mean that anyone paid or delivered. A verdict is only as good as the keys the caller trusts.
//
// Anything unclear is refused. A refused record shows none of its contents, because nobody vouches for them.

export const RECEIPT_TYPE = "open-arbiter/receipt";
export const CHECKPOINT_TYPE = "open-arbiter/checkpoint";

/** The currencies a receipt can be in (mechanism 4.0.0, ADR 0007; a test compares them with the arbiter's). */
export const CURRENCIES = Object.freeze({
  NGN: { id: "iso4217:NGN", decimals: 2 },
  USD: { id: "iso4217:USD", decimals: 2 },
  EUR: { id: "iso4217:EUR", decimals: 2 },
  USDC: { id: "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
});
const AMOUNTS = ["total", "list_total", "unit_step", "grid_step"];
const MAX_TEXT = 64_000;

const enc = new TextEncoder();
const ALG = { name: "ECDSA", namedCurve: "P-256" };
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isText = (v) => typeof v === "string" && v.length > 0;
const isCount = (v) => Number.isSafeInteger(v) && v > 0;

/** Canonical JSON (keys sorted at every level), exactly as the arbiter signs it. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

/** Characters a reader doesn't see, or that move text or a terminal's cursor (as in the arbiter's plain-text.js). */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;
/** `text` with each of those characters written as its code, such as ⟨U+202E⟩. */
export const visible = (text) => String(text).replace(HIDDEN, (c) => `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`);

/** Minor units as a figure in major units, from its digits (never floating point): at least 2 decimals, thousands grouped. */
export function decimalAmount(minor, decimals) {
  const digits = String(minor).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+$)/g, ",");
  if (decimals === 0) return whole;
  return `${whole}.${digits.slice(-decimals).replace(/0+$/, "").padEnd(Math.min(2, decimals), "0")}`;
}

/** A pasted or saved record: { record } or { problem }. */
export function parseRecord(text) {
  if (typeof text !== "string") return { problem: "This is not text." };
  const t = text.replace(/^\uFEFF/, "").trim();
  if (!t) return { problem: "This is empty. Give the whole signed receipt, as JSON." };
  if (t.length > MAX_TEXT) return { problem: "This is over 64 KB. A signed receipt is about 2 KB." };
  try { return { record: JSON.parse(t) }; } catch { return { problem: "This is not JSON. Give the whole signed receipt: { \"receipt\": …, \"signature\": …, \"key_id\": … }." }; }
}

// ---------- keys ----------
/** The list in a key set: { keys: [...] } as /.well-known/jwks.json serves it, or the list itself. */
const listOf = (keys) => (Array.isArray(keys) ? keys : Array.isArray(keys?.keys) ? keys.keys : []);

async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** "2026-12-20T18:00:00Z", exactly, in ms; else NaN. */
function retiredAtMs(text) {
  if (typeof text !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(text)) return NaN;
  const ms = Date.parse(text);
  return Number.isFinite(ms) && new Date(ms).toISOString() === text.replace("Z", ".000Z") ? ms : NaN; // no 31 February
}

/** The key ready for use, or null: a P-256 key whose id is its own hash, with a readable retired_at if it has one. */
async function usable(jwk) {
  if (!isObject(jwk) || jwk.kty !== "EC" || jwk.crv !== "P-256" || !isText(jwk.x) || !isText(jwk.y) || !isText(jwk.kid)) return null;
  const { kty, crv, x, y } = jwk;
  if (jwk.retired_at !== undefined && Number.isNaN(retiredAtMs(jwk.retired_at))) return null;
  if (jwk.kid !== (await sha256Hex(canonicalJson({ crv, kty, x, y }))).slice(0, 16)) return null;
  try { return await crypto.subtle.importKey("jwk", { kty, crv, x, y, key_ops: ["verify"] }, ALG, false, ["verify"]); } catch { return null; }
}

/** Each key of a set, and what it is good for: active, retiring (a date ahead), retired, or unusable. */
export async function checkKeys(keys, nowMs = Date.now()) {
  const list = listOf(keys).filter(isObject);
  return Promise.all(list.map(async (k) => {
    const ok = list.filter((o) => o.kid === k.kid).length === 1 && (await usable(k)) !== null;
    const state = !ok ? "unusable" : k.retired_at === undefined ? "active" : retiredAtMs(k.retired_at) > nowMs ? "retiring" : "retired";
    return { kid: visible(k.kid).slice(0, 80), ok, state, ...(ok && k.retired_at !== undefined ? { retired_at: k.retired_at } : {}), ...(ok ? { x: k.x, y: k.y } : {}) };
  }));
}

// ---------- the signature ----------
const no = (code, reason) => ({ valid: false, code, reason });

/** Everything up to and including the signature. `issuedAt(payload)` in ms, or NaN. Returns a refusal or { key }. */
async function checkSigned(payload, signature, keyId, type, issuedAt, keys, shape) {
  const what = type === RECEIPT_TYPE ? "receipt" : "checkpoint";
  if (!isObject(payload) || typeof signature !== "string" || typeof keyId !== "string") return no(`not_a_${what}`, `This is not a signed ${what}. It needs ${shape}.`);
  if (!own(payload, "type") || payload.type !== type) return no("wrong_type", `This record doesn't say it is an arbiter's ${what}.`);
  let bytes;
  try { bytes = enc.encode(canonicalJson(payload)); } catch { return no(`not_a_${what}`, `This is not a signed ${what}: it is nested too deeply to read.`); }

  const named = listOf(keys).filter((k) => isObject(k) && k.kid === keyId);
  if (!named.length) return no("unknown_key", `It names the key ${visible(keyId).slice(0, 80) || "(empty)"}, which is not one of the trusted keys.`);
  const key = named.length === 1 ? await usable(named[0]) : null;
  if (!key) return no("bad_key", "The trusted key with that id can't be used: its id isn't its own hash, it is listed twice, or its fields can't be read.");
  const { kid, retired_at } = named[0];
  if (retired_at !== undefined && !(issuedAt(payload) < retiredAtMs(retired_at))) return no("retired_key", `Its key was retired at ${retired_at}, and the ${what} doesn't say it was issued before that.`);

  // 64 bytes in base64url: 86 characters, the last one with its four spare bits zero.
  let good = false;
  if (/^[A-Za-z0-9_-]{85}[AQgw]$/.test(signature)) {
    const raw = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    good = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw, bytes);
  }
  if (good !== true) return no("bad_signature", `The signature doesn't match. The ${what} was changed after it was signed, or that key didn't sign it.`);
  return { key: { kid, ...(retired_at !== undefined ? { retired_at } : {}) } };
}

// ---------- receipts ----------
const receiptIssuedAt = (r) => (Number.isSafeInteger(r.issued_at) ? r.issued_at * 1000 : NaN);

/** A signed receipt's contents, ready to show, or a refusal if this file can't be sure what they mean. */
function receiptFacts(r) {
  if (r.version !== 1 && r.version !== 2) return no("unknown_version", "The signature is right, but this verifier only knows receipt versions 1 and 2, so it can't say what this one means.");

  const code = r.currency, known = typeof code === "string" && own(CURRENCIES, code) ? CURRENCIES[code] : null;
  const row = isObject(r.mechanism?.currencies) && typeof code === "string" && own(r.mechanism.currencies, code) ? r.mechanism.currencies[code] : null;
  const sameCurrency = r.version === 1
    ? code === "NGN"
    : known && r.currency_id === known.id && r.currency_decimals === known.decimals && row?.id === known.id && row?.decimals === known.decimals;
  if (!sameCurrency) return no("bad_currency", "The signature is right, but the receipt's currency, its id and its decimals don't agree, so its amounts can't be read safely.");

  // Version 1 names amounts *_cents, version 2 *_minor (the first ones on staging, 24 Dec 2026, still said *_cents).
  const all = (name) => AMOUNTS.every((a) => isCount(r[`${a}_${name}`])), none = (name) => AMOUNTS.every((a) => !own(r, `${a}_${name}`));
  const name = all("cents") && none("minor") ? "cents" : r.version === 2 && all("minor") && none("cents") ? "minor" : null;
  if (!name) return no("bad_amounts", "The signature is right, but the receipt's amounts are missing, not whole numbers, or named in a way its version doesn't allow.");

  const at = receiptIssuedAt(r), { vendor, item, mechanism } = r;
  if (!(at > 0 && at <= 8.64e15) || !isText(r.receipt_id) || !isText(r.settlement) || !isObject(vendor) || !isText(vendor.name) || !isObject(item) || !isText(item.title) || !isText(item.sku) || !isText(item.unit) || !isCount(item.quantity) || !isText(mechanism?.name) || !isText(mechanism?.version)) {
    return no("bad_fields", "The signature is right, but the receipt has no readable id, time, seller, item or mechanism.");
  }
  const amount = (a) => decimalAmount(r[`${a}_${name}`], known.decimals);
  return {
    facts: {
      receipt_id: visible(r.receipt_id), version: r.version, issued_at: new Date(at).toISOString(),
      seller: { name: visible(vendor.name), origin: typeof vendor.origin === "string" ? visible(vendor.origin) : null },
      item: { title: visible(item.title), sku: visible(item.sku), unit: visible(item.unit), quantity: item.quantity },
      currency: code, currency_id: known.id, total: amount("total"), list_total: amount("list_total"), price_step: amount("unit_step"),
      mechanism: visible(`${mechanism.name} ${mechanism.version}`), settlement: visible(r.settlement),
    },
  };
}

/**
 * Verify a receipt as the arbiter gives it: { receipt, signature, key_id }. `keys` are the ones the caller trusts.
 * Returns { valid: true, code: "valid", key, facts } or { valid: false, code, reason }. Never throws for bad input.
 */
export async function verifyReceipt(record, keys) {
  const { receipt, signature, key_id } = isObject(record) ? record : {};
  const s = await checkSigned(receipt, signature, key_id, RECEIPT_TYPE, receiptIssuedAt, keys, "receipt, signature and key_id");
  if (!s.key) return s;
  const { facts, ...refusal } = receiptFacts(receipt);
  return facts ? { valid: true, code: "valid", key: s.key, facts } : refusal;
}

/** Verify a log checkpoint: { payload, signature, key_id }. The same answers as verifyReceipt. */
export async function verifyCheckpoint(record, keys) {
  const { payload, signature, key_id } = isObject(record) ? record : {};
  const at = (p) => (typeof p.at === "string" ? Date.parse(p.at) : NaN);
  const s = await checkSigned(payload, signature, key_id, CHECKPOINT_TYPE, at, keys, "payload, signature and key_id");
  if (!s.key) return s;
  const { env, event_count, last_seq, head_hash } = payload;
  if (!(at(payload) > 0) || !isText(env) || !isCount(event_count) || !isCount(last_seq) || !/^[0-9a-f]{64}$/.test(head_hash)) {
    return no("bad_fields", "The signature is right, but the checkpoint has no readable time, event count or hash.");
  }
  return { valid: true, code: "valid", key: s.key, facts: { env: visible(env), at: new Date(at(payload)).toISOString(), event_count, last_seq, head_hash } };
}
