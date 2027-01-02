// Quota protection (P1.7 AC-7.3): a per-IP rate limit on every request but CORS preflight, checked
// before the Worker reads a body or the database. Two layers:
//   1. a fixed 60 s window per Worker instance (always on; costs no D1 or KV quota), and
//   2. where it is bound, the Workers rate-limiting binding IP_RATE_LIMIT (per Cloudflare location,
//      approximate and eventually consistent, per its docs, dateModified 2026-11-12).
// A limiter in D1 or KV is ruled out: it would spend the Free plan's 100,000 D1 rows written or
// 1,000 KV writes a day on every request it guards.
// The key is the salted hash of the caller's IP, never the IP. The docs advise against IP keys
// because addresses are shared (carrier-grade NAT is common on Nigerian mobile networks), so the
// limit is generous; it bounds a single client's burst, not a distributed one (README, Limits).
import { ArbiterError } from "./errors.js";
import { sha256Hex } from "./crypto.js";
import { DEPLOYED_ENVS } from "./health.js";
import { MANDATE_CAP_DEFAULT } from "./core.js";
import { LIMITS } from "./mechanism.js";

export const IP_LIMIT_DEFAULT = 100; // requests per IP per 60 s, unless IP_LIMIT_PER_60S says otherwise
export const IP_PERIOD_S = 60; // the binding allows 10 or 60
export const MCP_BATCH_MAX = 20; // messages in one JSON-RPC batch
export const INSTANCE_KEYS_MAX = 10_000; // keys one instance keeps (about 1 MB)

/**
 * The caller's address. Staging and production trust only cf-connecting-ip, which Cloudflare sets
 * and a client cannot; without it every request shares the "unknown" bucket. Local dev also takes
 * x-forwarded-for, for scripts that simulate several buyers.
 */
export function callerIp(req, env) {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  if (DEPLOYED_ENVS.has(env?.ENVIRONMENT)) return "unknown";
  return req.headers.get("x-forwarded-for") || "local";
}

/**
 * What counts as one caller: an IPv4 address, or an IPv6 /64. A home or a phone gets at least a whole
 * /64 and may use any address in it, so counting IPv6 by address would be no limit at all. IPv4 written
 * as IPv6 (::ffff:192.0.2.1) counts as that IPv4 address. Anything else ("unknown", "local") stays as it is.
 */
export function callerNetwork(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [left, right] = ip.toLowerCase().split("::").map((part) => part.split(":").filter(Boolean));
  const groups = right ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** The salted hash of the caller's network: the anti-probing buyer key, and (prefixed) the rate-limit key. */
export async function ipHash(req, env) {
  return sha256Hex(`${env.BUYER_SALT || "open-arbiter"}:${callerNetwork(callerIp(req, env))}`);
}

export function ipLimit(env) {
  const n = Number(env?.IP_LIMIT_PER_60S);
  return Number.isSafeInteger(n) && n >= 1 && n <= 1_000_000 ? n : IP_LIMIT_DEFAULT;
}

/** The daily negotiation cap per item per address: MANDATES_PER_ITEM_PER_DAY (1-1000), else 20. */
export function mandateCap(env) {
  const v = env?.MANDATES_PER_ITEM_PER_DAY;
  const n = typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : NaN;
  return n >= 1 && n <= 1000 ? n : MANDATE_CAP_DEFAULT;
}

export const QUANTITY_CAP_FALLBACK = 10;

/**
 * The most units one bid may ask for: MAX_QUANTITY_PER_MANDATE. Absent, it is the mechanism's own limit (no
 * extra cap). A value that can't be used gives 10, so a typing mistake never removes the cap.
 */
export function quantityCap(env) {
  const v = env?.MAX_QUANTITY_PER_MANDATE;
  if (v === undefined) return LIMITS.maxQuantity;
  const n = typeof v === "string" && /^\d{1,5}$/.test(v) ? Number(v) : NaN;
  return n >= 1 && n <= LIMITS.maxQuantity ? n : QUANTITY_CAP_FALLBACK;
}

/** A fixed window per key. Refuses when count + delta would pass the limit. */
class InstanceWindow {
  #map = new Map(); // key -> { w: window number, n: count }; insertion order = age
  get size() { return this.#map.size; }
  clear() { this.#map.clear(); }
  take(key, delta, limit, now) {
    const w = Math.floor(now / (IP_PERIOD_S * 1000));
    let e = this.#map.get(key);
    if (!e || e.w !== w) {
      e = { w, n: 0 };
      this.#map.delete(key);
      this.#map.set(key, e);
      if (this.#map.size > INSTANCE_KEYS_MAX) this.#prune(w);
    }
    if (e.n + delta > limit) return false;
    e.n += delta;
    return true;
  }
  #prune(w) {
    for (const [k, e] of this.#map) if (e.w !== w) this.#map.delete(k);
    // Still full in one window: drop the oldest keys. A flood of addresses can evict a counted key;
    // the binding (per location) is not affected.
    for (const k of this.#map.keys()) { if (this.#map.size <= INSTANCE_KEYS_MAX) break; this.#map.delete(k); }
  }
}
export const instanceLimiter = new InstanceWindow();

const refuse = (reason) => new ArbiterError("rate_limited_ip", `Too many requests from this address. Retry in ${IP_PERIOD_S} s.`, { reason, headers: { "retry-after": String(IP_PERIOD_S) } });

/** This request's caller, hashed once: `rec` lives as long as the request. */
export const callerOf = async (req, env, rec) => (rec ? (rec.caller ??= await ipHash(req, env)) : ipHash(req, env));

/**
 * Counts `delta` requests for this caller; throws 429 rate_limited_ip over the limit. A binding that
 * throws is noted in `rec` and skipped: the instance window still applies.
 */
export async function enforceIpLimit(req, env, rec, delta = 1) {
  const key = `ip:${await callerOf(req, env, rec)}`;
  if (!instanceLimiter.take(key, delta, ipLimit(env), Date.now())) throw refuse("ip_limit_instance");
  if (env?.IP_RATE_LIMIT?.limit) {
    let ok = true;
    try { ok = (await env.IP_RATE_LIMIT.limit({ key, delta })).success !== false; } catch { if (rec) rec.rateLimit = "binding_error"; }
    if (!ok) throw refuse("ip_limit_binding");
  }
}
