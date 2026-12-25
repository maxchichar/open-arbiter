// Signed receipts for the verifier's tests: deals made by the arbiter's own code in each currency, and
// hand-made records signed with a throwaway key for the shapes it no longer issues.
import { Arbiter } from "../src/core.js";
import { generateSigningKey, publicFromPrivate, keyId, signPayload } from "../src/crypto.js";
import { memoryD1 } from "./sqlite-d1.mjs";

export const T0 = 1_800_000_000; // seconds: 2027-01-15T08:00:00Z
export const iso = (s) => new Date(s * 1000).toISOString().replace(".000Z", "Z");

/** A throwaway key: { jwk (private), pub (as pinned or published, with its kid) }. */
export async function pair() {
  const { privateJwk } = await generateSigningKey();
  const { kty, crv, x, y } = publicFromPrivate(privateJwk);
  return { jwk: privateJwk, pub: { kid: await keyId({ kty, crv, x, y }), kty, crv, x, y } };
}
export const sign = async (key, payload) => ({ receipt: payload, signature: await signPayload(key.jwk, payload), key_id: key.pub.kid });

/** ask per unit, in minor units: ₦90,000, $45, €45 and 12.5 USDC */
export const ASK = { NGN: 9_000_000, USD: 4_500, EUR: 4_500, USDC: 12_500_000 };

/** One real deal per currency, through createMandate, resolve and accept. Returns [{ currency, record, accepted }]. */
export async function deals(key, { title = "Rice, 50 kg bag" } = {}) {
  const arb = new Arbiter(memoryD1(), { signingJwk: key.jwk, clock: () => T0 });
  const { api_key } = await arb.createVendor({ name: "Iya Basira", origin: "https://seller.example" });
  const vendor = await arb.vendorByKey(api_key);
  const out = [];
  for (const [currency, ask] of Object.entries(ASK)) {
    const sku = `item-${currency.toLowerCase()}`;
    await arb.upsertListing(vendor, { sku, title, unit: "bag", currency, ask_cents: ask, floor_cents: Math.floor(ask / 2), delivery_hours: 24, stock: 5 });
    const m = await arb.createMandate({ sku, quantity: 2, currency, max_total_cents: ask * 2, deliver_within_hours: 48 }, { buyerKey: "b" });
    const { offers } = await arb.resolveMandate(m.mandate_id, m.buyer_token);
    const accepted = await arb.acceptOffer(offers[0].offer_id, m.buyer_token);
    out.push({ currency, accepted, record: await arb.getReceipt(accepted.receipt.receipt_id) });
  }
  return out;
}

/** A version 1 receipt as mechanism 3.0.0 issued it (NGN, amounts named *_cents). */
export const v1 = (over = {}) => ({
  type: "open-arbiter/receipt", version: 1, receipt_id: "rct_AAAAAAAAAAAAAAAA", mandate_id: "man_SECRETSECRETSECR", offer_id: "off_SECRETSECRETSECR", issued_at: T0,
  mechanism: { name: "open-arbiter/nash-midpoint-grid", version: "3.0.0", grid_bps: 250, grid_min_unit_cents: 10_000, grid_rule: "pow2", tie: "buyer", buyer_weight: "1/2", seller_weight: "1/2" },
  vendor: { id: "ven_AAAAAAAAAAAAAAAA", name: "Iya Basira", origin: "https://seller.example" },
  item: { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", quantity: 2 },
  currency: "NGN", total_cents: 9_440_000, list_total_cents: 10_000_000, unit_step_cents: 80_000, grid_step_cents: 160_000,
  delivery_hours: 48, caller_origin: "https://caller.example", audit_hash: "0".repeat(64), settlement: "simulated", ...over,
});
