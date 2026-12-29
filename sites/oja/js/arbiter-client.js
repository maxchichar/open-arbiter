// Open Arbiter browser client. A reusable component: any agentic website can copy this
// one file to negotiate through an Open Arbiter and verify its receipts.
//
// Buyer tokens stay inside this object (never in the page state, the agent's context
// or tool results), so a model or a peer network cannot accept an offer by itself.
// The buyer secret is made here; the arbiter receives only its SHA-256 when a negotiation starts.

const enc = new TextEncoder();

/** Canonical JSON (keys sorted at every level), exactly as the arbiter signs it. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromB64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Decimals per currency (the arbiter's mechanism 4.0.0 table; test/currency.test.mjs checks it). */
export const DECIMALS = Object.freeze({ NGN: 2, USD: 2, EUR: 2, USDC: 6 });

/**
 * Major units to integer minor units, exactly: through the figure's decimal digits, never
 * `x × 10^d` in floating point. Null for anything but a positive amount with at most the currency's
 * decimals. Kept in this file so the client stays one file to copy.
 */
function toMinor(major, currency = "NGN") {
  const d = DECIMALS[currency];
  if (d === undefined) return null;
  const s = typeof major === "number" && Number.isFinite(major) ? String(major) : typeof major === "string" ? major.trim() : "";
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m || (m[2] ?? "").length > d) return null;
  const v = BigInt(m[1]) * 10n ** BigInt(d) + BigInt((m[2] ?? "").padEnd(d, "0") || "0");
  return v > 0n && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : null;
}

export class ArbiterClient {
  #tokens = new Map(); // mandate_id -> buyer token
  #offerToMandate = new Map();
  #pending = new Map(); // terms (budget included) -> secret of a create whose answer was lost
  #pinned;
  #jwks = null;

  /**
   * @param baseUrl the arbiter's origin, such as https://arbiter.example
   * @param opts.timeoutMs how long to wait for an answer (default 20 s, under the runtime's own limit)
   * @param opts.busyWaitMs the shortest and longest wait before asking once more after a "busy" answer
   * @param opts.pinnedKeys public JWKs (with kid) receipts must be signed with. Required for an
   *   arbiter that is not on this machine; without them its receipts are reported as not verified.
   */
  constructor(baseUrl, { fetchImpl, timeoutMs = 20_000, busyWaitMs = [250, 750], pinnedKeys = [] } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetch = fetchImpl || globalThis.fetch.bind(globalThis);
    this.timeoutMs = timeoutMs;
    this.busyWaitMs = busyWaitMs;
    this.#pinned = pinnedKeys.map((k) => ({ ...k }));
  }

  /**
   * One request, never retried here. With `binding: true` (accepting an offer), a request that may have
   * reached the arbiter but got no answer (timeout, network error, unreadable reply) has an UNKNOWN
   * outcome: it returns { ok: false, unknown: true }, never a "nothing changed" refusal.
   */
  async #call(method, path, { body, token, binding = false, signal } = {}) {
    const host = new URL(this.baseUrl).host;
    const unknownBecause = (cause) => ({ ok: false, unknown: true, cause, reason: `${cause}, so the outcome is unknown: it may have gone through. Check the market state before trying again.` });
    const unknown = unknownBecause(`No answer from the arbiter at ${host}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    let res;
    try {
      res = await this.fetch(this.baseUrl + path, {
        method,
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      return binding ? unknown : { ok: false, reason: `The arbiter at ${host} could not be reached.` };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
    let data;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      // On a binding call only the arbiter's own refusal ({error, message}, thrown before anything
      // commits or rolled back) is definite. A platform error page or the arbiter's catch-all
      // "internal" can follow a committed write, so the outcome is unknown.
      const refusal = typeof data?.error === "string" && typeof data?.message === "string" && data.error !== "internal";
      if (binding && !refusal) return unknownBecause(`The arbiter at ${host} answered ${res.status} without saying whether it went through`);
      return { ok: false, reason: data?.message || `The arbiter answered ${res.status}.`, code: data?.error };
    }
    if (data === null) return binding ? unknown : { ok: false, reason: `The arbiter at ${host} sent an unreadable answer.` };
    return { ok: true, data };
  }

  /**
   * The arbiter answers "busy" (503) when too many wrote at once: nothing of this request was written, so it may be sent
   * once more. The wait is random, so that callers who collided don't collide again. False if `signal` ended it.
   */
  #busyWait(signal) {
    const [min, max] = this.busyWaitMs;
    return new Promise((done) => {
      if (signal?.aborted) return done(false);
      const stop = () => { clearTimeout(timer); done(false); };
      const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); done(true); }, min + Math.random() * (max - min));
      signal?.addEventListener("abort", stop, { once: true });
    });
  }

  /** Public catalogue in major units. */
  async catalog(sku) {
    const r = await this.#call("GET", `/v1/catalog${sku ? `?sku=${encodeURIComponent(sku)}` : ""}`);
    return r.ok ? { ok: true, items: r.data.items } : r;
  }

  /**
   * Seal a mandate and resolve it in one step. `maxTotal` is in major units of `currency` (NGN when
   * left out), converted to minor units exactly. NGN is not sent, so an NGN request is what it was
   * before mechanism 4.0.0 (and an older arbiter, which reads no currency, sees the same request).
   * Returns ranked offers or no agreement; the buyer token is kept here.
   *
   * The secret is made here and only its hash is sent, so creating the mandate can be retried
   * safely: the arbiter answers a repeat with the mandate it already made. A create whose answer
   * is lost or "busy" is sent once more; if that fails the same way, the secret is kept for these
   * exact terms and budget, so asking again later recovers the same negotiation instead of using
   * another attempt. `signal` ends the wait after "busy", never a request.
   */
  async negotiate({ sku, quantity, currency, maxTotal, deliverWithinHours, vendorIds }, { signal } = {}) {
    const maxTotalCents = toMinor(maxTotal, currency);
    if (maxTotalCents === null) return { ok: false, reason: `The maximum must be a positive amount in ${currency ?? "NGN"} with at most its decimal places.`, field: "max_total" };
    const body = {
      sku, quantity, ...(currency && currency !== "NGN" ? { currency } : {}), max_total_cents: maxTotalCents, deliver_within_hours: deliverWithinHours,
      ...(vendorIds && vendorIds.length ? { vendor_ids: [...vendorIds].sort() } : {}),
    };
    const key = canonicalJson(body);
    let token = this.#pending.get(key);
    if (!token) {
      token = `bt_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
      this.#pending.set(key, token);
    }
    const request = { ...body, buyer_token_hash: await sha256Hex(token) };
    let created;
    for (let attempt = 0; attempt < 2; attempt++) {
      created = await this.#call("POST", "/v1/mandates", { body: request, binding: true });
      const again = created.unknown || (created.code === "busy" && attempt === 0 && await this.#busyWait(signal));
      if (!again) break;
    }
    if (created.unknown) {
      return { ok: false, unknown: true, reason: `${created.cause}. Nothing is lost: asking again with the same terms and maximum picks up the same negotiation without using another attempt.` };
    }
    if (!created.ok) {
      if (created.code !== "busy") this.#pending.delete(key); // refused: nothing was made with this secret
      return created;
    }
    const { mandate_id } = created.data;
    this.#tokens.set(mandate_id, token);
    let resolved;
    for (let attempt = 0; attempt < 2; attempt++) { // resolve is idempotent: a repeat returns the stored outcome
      resolved = await this.#call("POST", `/v1/mandates/${mandate_id}/resolve`, { token });
      const again = resolved.code ? resolved.code === "busy" && attempt === 0 && await this.#busyWait(signal) : !resolved.ok;
      if (!again) break;
    }
    if (!resolved.ok) return resolved; // the secret stays pending: asking again resumes this mandate
    this.#pending.delete(key);
    for (const o of resolved.data.offers) this.#offerToMandate.set(o.offer_id, mandate_id);
    return { ok: true, outcome: resolved.data };
  }

  /** Refresh a negotiation's state (offers expire after 15 minutes). */
  async outcome(mandateId) {
    const token = this.#tokens.get(mandateId);
    if (!token) return { ok: false, reason: "That negotiation was not started on this page." };
    const r = await this.#call("GET", `/v1/mandates/${mandateId}`, { token });
    return r.ok ? { ok: true, outcome: r.data } : r;
  }

  /**
   * Accept one offer. Binding: reserves stock and returns a signed receipt. Sent once; only after a
   * "busy" answer, which means that nothing was written, once more. A lost answer is never retried:
   * it is { ok: false, unknown: true }.
   */
  async accept(offerId, { signal } = {}) {
    const mandateId = this.#offerToMandate.get(offerId);
    const token = mandateId && this.#tokens.get(mandateId);
    if (!token) return { ok: false, reason: "That offer did not come from a negotiation on this page." };
    const send = () => this.#call("POST", `/v1/offers/${offerId}/accept`, { token, binding: true, signal });
    let r = await send();
    if (r.code === "busy" && await this.#busyWait(signal)) r = await send();
    return r.ok ? { ok: true, ...r.data } : r;
  }

  async receipt(receiptId) {
    const r = await this.#call("GET", `/v1/receipts/${encodeURIComponent(receiptId)}`);
    return r.ok ? { ok: true, ...r.data } : r;
  }

  /**
   * Verify a receipt in the browser. With pinned keys (the normal case), the receipt must be signed
   * by the pinned key whose kid equals its key_id; nothing the arbiter serves is trusted. Without
   * pinned keys this works only for an arbiter on this machine (development), using its JWKS, and
   * says so in `key_source`. Any other arbiter's receipts are reported as not verified.
   */
  async verify({ receipt, signature, key_id }) {
    return this.#verifySigned(receipt, signature, key_id, "open-arbiter/receipt");
  }

  async verifyCheckpoint() {
    const r = await this.#call("GET", "/v1/audit/checkpoint");
    if (!r.ok) return r;
    const { status, checkpoint } = r.data;
    if (!checkpoint) return { ok: true, status, checkpoint: null };
    const { payload, signature, key_id } = checkpoint;
    const result = await this.#verifySigned(payload, signature, key_id, "open-arbiter/checkpoint");
    return { ...result, status, ...(result.valid ? { at: payload.at, event_count: payload.event_count } : {}) };
  }

  async #verifySigned(payload, signature, key_id, expectedType) {
    if (!payload || Array.isArray(payload) || !Object.prototype.propertyIsEnumerable.call(payload, "type") || payload.type !== expectedType) {
      return { ok: true, valid: false, reason: `This payload is not a ${expectedType.split("/")[1]}.` };
    }
    let jwk, source;
    if (this.#pinned.length) {
      jwk = this.#pinned.find((k) => k.kid === key_id);
      source = "pinned";
      if (!jwk) return { ok: true, valid: false, key_source: source, reason: "This record is not signed with the arbiter key pinned in this site." };
    } else if (LOOPBACK.has(new URL(this.baseUrl).hostname)) {
      if (!this.#jwks) {
        const r = await this.#call("GET", "/.well-known/jwks.json");
        if (!r.ok) return { ok: false, reason: r.reason };
        this.#jwks = r.data.keys || [];
      }
      jwk = this.#jwks.find((k) => k.kid === key_id);
      source = "dev-jwks";
      if (!jwk) return { ok: true, valid: false, key_source: source, reason: "No published key matches this record." };
    } else {
      return { ok: true, valid: false, key_source: "none", reason: "No arbiter key is pinned in this site, so signatures cannot be verified." };
    }
    if (jwk.retired_at !== undefined) {
      // A retired key counts only for records issued before it was retired.
      const issued = expectedType === "open-arbiter/receipt" ? (Number.isSafeInteger(payload.issued_at) ? payload.issued_at * 1000 : NaN) : Date.parse(payload.at);
      if (!(issued < Date.parse(jwk.retired_at))) return { ok: true, valid: false, key_source: source, reason: "This record is signed with a key that was already retired when it was issued." };
    }
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, key_ops: ["verify"] },
      { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    let valid = false;
    try {
      valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64url(signature), enc.encode(canonicalJson(payload)));
    } catch { valid = false; }
    return { ok: true, valid, key_id: jwk.kid, key_source: source };
  }
}
