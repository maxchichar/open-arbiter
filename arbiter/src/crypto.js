// Web Crypto helpers. Work unchanged in Cloudflare Workers, browsers and Node 20+.
import { canonicalJson } from "./mechanism.js";

const enc = new TextEncoder();
const ALG = { name: "ECDSA", namedCurve: "P-256" };
const SIGN = { name: "ECDSA", hash: "SHA-256" };

export function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** An unguessable bearer token (256 bits). */
export function newToken(prefix) {
  return `${prefix}_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

/** A short public id (96 bits). */
export function newId(prefix) {
  return `${prefix}_${b64url(crypto.getRandomValues(new Uint8Array(12)))}`;
}

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function generateSigningKey() {
  const pair = await crypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { privateJwk, publicJwk: publicFromPrivate(privateJwk) };
}

export function publicFromPrivate(jwk) {
  const { kty, crv, x, y } = jwk;
  return { kty, crv, x, y, alg: "ES256", use: "sig" };
}

/** Key id = first 16 hex chars of SHA-256 over the canonical public key. */
export async function keyId(publicJwk) {
  const { kty, crv, x, y } = publicJwk;
  return (await sha256Hex(canonicalJson({ crv, kty, x, y }))).slice(0, 16);
}

export const RECEIPT_TYPE = "open-arbiter/receipt";
export const CHECKPOINT_TYPE = "open-arbiter/checkpoint";

/** A retired key's retired_at ("2026-12-20T18:00:00Z", exactly) in ms, or NaN. */
export function retiredAtMs(text) {
  return typeof text === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(text) ? Date.parse(text) : NaN;
}

/** When a signed record says it was issued, in ms: a receipt's issued_at (seconds), a checkpoint's at (ISO). Else NaN. */
export function issuedAtMs(payload) {
  if (payload?.type === RECEIPT_TYPE) return Number.isSafeInteger(payload.issued_at) ? payload.issued_at * 1000 : NaN;
  if (payload?.type === CHECKPOINT_TYPE) return typeof payload.at === "string" ? Date.parse(payload.at) : NaN;
  return NaN;
}

function hasSignedType(payload) {
  return payload && typeof payload === "object" && !Array.isArray(payload)
    && Object.prototype.propertyIsEnumerable.call(payload, "type")
    && typeof payload.type === "string" && payload.type.trim().length > 0;
}

/**
 * Keys already imported, and ids already worked out, for the life of the Worker instance. Both are kept by the JWK object
 * itself, never by a kid or a text, so one key can't stand in for another; health.js hands out the same frozen object
 * as long as the setting's text is the same. A failed import is not kept.
 */
const signers = new WeakMap(), verifiers = new WeakMap(), identities = new WeakMap();
async function kept(map, jwk, make) {
  let v = map.get(jwk);
  if (v === undefined) { v = await make(); map.set(jwk, v); }
  return v;
}

/** What a private JWK signs as: { privateJwk, publicJwk (with its kid), kid }. */
export const identityOf = (privateJwk) => kept(identities, privateJwk, async () => {
  const pub = publicFromPrivate(privateJwk), kid = await keyId(pub);
  return Object.freeze({ privateJwk, publicJwk: Object.freeze({ ...pub, kid }), kid });
});

/** `text` is the payload's canonical JSON, for a caller that needs it too. */
export async function signPayload(privateJwk, payload, text = canonicalJson(payload)) {
  if (!hasSignedType(payload)) throw new TypeError("A signed payload requires a type.");
  const key = await kept(signers, privateJwk, () => crypto.subtle.importKey("jwk", { ...privateJwk, key_ops: ["sign"] }, ALG, false, ["sign"]));
  return b64url(await crypto.subtle.sign(SIGN, key, enc.encode(text)));
}

export async function verifyPayload(publicJwk, payload, signature, expectedType) {
  if (!hasSignedType(payload) || payload.type !== expectedType) return false;
  const { kty, crv, x, y } = publicJwk;
  const key = await kept(verifiers, publicJwk, () => crypto.subtle.importKey("jwk", { kty, crv, x, y, key_ops: ["verify"] }, ALG, false, ["verify"]));
  return crypto.subtle.verify(SIGN, key, fromB64url(signature), enc.encode(canonicalJson(payload)));
}
