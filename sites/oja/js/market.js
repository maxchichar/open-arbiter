// Oja market page: state and operations. The page's own buttons and the assistant's
// website_* tools call the same methods, so both follow one set of rules.
import { ArbiterClient } from "./arbiter-client.js";
import { arbiterUrl, ARBITER_KEYS, NEGOTIATIONS_PER_ITEM_PER_DAY } from "./config.js";
import { formatAmount, toMinor, receiptMoney, isCurrency, CURRENCY_DECIMALS } from "./money.js";

export { formatAmount };
const KEY_SOURCES = { pinned: "pinned key", "dev-jwks": "dev JWKS (unpinned)", none: "no pinned key" };
const hours = (h) => (h < 24 ? `${h} h` : h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} h`);

export class Market {
  constructor(client) {
    this.client = client;
    this.catalog = [];
    this.catalogError = null;
    this.negotiations = []; // newest first
    this.receipts = [];
    this.listeners = new Set();
    this.unknownOffers = new Set(); // accepts sent with no answer: outcome unknown until a read
  }

  onChange(fn) { this.listeners.add(fn); }
  emit() { for (const fn of this.listeners) fn(this); }

  /**
   * Items grouped by sku and currency, with the lowest list price and fastest delivery. Prices in two
   * currencies are never compared: the same sku in USD and EUR is two items.
   */
  items() {
    const by = new Map();
    for (const r of this.catalog) {
      const k = `${r.sku}\u0000${r.currency}`;
      const g = by.get(k) || { sku: r.sku, unit: r.unit, currency: r.currency, sellers: [] };
      g.sellers.push(r);
      by.set(k, g);
    }
    return [...by.values()].map((g) => ({
      sku: g.sku,
      name: g.sellers[0].item,
      unit: g.unit,
      currency: g.currency,
      sellers: g.sellers.length,
      lowest_list_price: Math.min(...g.sellers.map((s) => s.list_price)),
      fastest_delivery_hours: Math.min(...g.sellers.map((s) => s.delivery_hours)),
    }));
  }

  /** The page should ask the arbiter again: the market didn't load, or a purchase got no answer. */
  unsettled() { return this.catalogError !== null || this.unknownOffers.size > 0; }

  skus() { return [...new Set(this.catalog.map((r) => r.sku))]; }

  async refreshCatalog() {
    const r = await this.client.catalog();
    if (r.ok) { this.catalog = r.items; this.catalogError = null; } else { this.catalogError = r.reason; }
    await this.#settleUnknown();
    this.emit();
    return r.ok ? { ok: true, items: this.catalog.length } : r;
  }

  /**
   * Find out what happened to accepts whose answer was lost: read each negotiation again (a read,
   * not a retry), pick up and verify any receipt, and clear the unknown mark once the arbiter has
   * answered.
   */
  async #settleUnknown() {
    for (const n of this.negotiations) {
      const marked = n.outcome.offers.filter((o) => this.unknownOffers.has(o.offer_id));
      if (!marked.length) continue;
      const fresh = await this.client.outcome(n.mandate_id);
      if (!fresh.ok) continue; // still unknown; keep the mark
      n.outcome = fresh.outcome;
      const have = () => this.receipts.some((x) => x.receipt.receipt_id === n.outcome.receipt_id);
      if (n.outcome.receipt_id && !have()) {
        const r = await this.client.receipt(n.outcome.receipt_id);
        if (!r.ok) continue;
        const v = await this.client.verify(r);
        if (!have()) this.receipts.unshift({ receipt: r.receipt, signature: r.signature, key_id: r.key_id, verified: v.ok && v.valid, key_source: v.key_source });
      }
      for (const o of marked) this.unknownOffers.delete(o.offer_id);
    }
  }

  /** Everything the assistant may read. Buyer tokens and the visitor's budgets are not here. */
  getState() {
    return {
      arbiter: this.client.baseUrl,
      how_prices_work: `The arbiter (deterministic code, not an AI) offers the midpoint of the two sealed limits, on a price step, or reports no agreement; neither limit is shown. Each set of terms (item, quantity, deadline, sellers) can be negotiated once, and one connection can negotiate at most ${NEGOTIATIONS_PER_ITEM_PER_DAY} times per item per day. Offers last 15 minutes.`,
      catalog_error: this.catalogError,
      catalog: this.catalog.map((r) => ({
        sku: r.sku, item: r.item, unit: r.unit, seller_id: r.vendor_id, seller: r.vendor_name, seller_page: r.vendor_origin,
        list_price: r.list_price, currency: r.currency, currency_decimals: r.currency_decimals ?? CURRENCY_DECIMALS[r.currency], delivery_hours: r.delivery_hours, in_stock: r.in_stock,
      })),
      negotiations: this.negotiations.map((n) => this.#publicNegotiation(n)),
      receipts: this.receipts.map((r) => this.#publicReceipt(r)),
    };
  }

  #publicNegotiation(n) {
    const now = Date.now();
    return {
      mandate_id: n.mandate_id,
      terms: { sku: n.terms.sku, quantity: n.terms.quantity, currency: n.terms.currency, deliver_within_hours: n.terms.deliverWithinHours, sellers: n.terms.vendorIds || "all" },
      state: n.outcome.state,
      agreement: n.outcome.agreement,
      message: n.outcome.message,
      offers: n.outcome.offers.map((o) => ({
        offer_id: o.offer_id, seller: o.vendor_name, seller_page: o.vendor_origin, item: o.item, quantity: o.quantity,
        currency: o.currency, total: o.total, list_total: o.list_total, saving: o.saving, delivery_hours: o.delivery_hours,
        state: this.unknownOffers.has(o.offer_id) ? "UNKNOWN" : o.state === "OPEN" && Date.parse(o.expires_at) <= now ? "EXPIRED" : o.state, expires_at: o.expires_at,
      })),
      receipt_id: n.outcome.receipt_id,
    };
  }

  #publicReceipt(r) {
    const money = receiptMoney(r.receipt);
    return {
      receipt_id: r.receipt.receipt_id, seller: r.receipt.vendor.name, item: r.receipt.item.title, quantity: r.receipt.item.quantity,
      currency: money.currency, currency_decimals: money.decimals,
      total: money.total, list_total: money.list_total, delivery_hours: r.receipt.delivery_hours,
      settlement: r.receipt.settlement, signature_verified_in_browser: r.verified, verified_with: KEY_SOURCES[r.key_source] ?? "not checked",
    };
  }

  // ---------- negotiate ----------
  /**
   * The negotiation's currency: the one named, or the item's when it is listed in only one. An sku
   * listed in several currencies needs the visitor to choose (there are no exchange rates).
   */
  #currencyFor(sku, currency) {
    const listed = [...new Set(this.catalog.filter((r) => r.sku === sku).map((r) => r.currency))].sort();
    if (currency !== undefined) {
      if (!isCurrency(currency) || !listed.includes(currency)) return { ok: false, reason: `"${sku}" is listed in ${listed.join(" and ")}, not ${currency}.`, field: "currency" };
      return { ok: true, currency };
    }
    if (listed.length > 1) return { ok: false, reason: `"${sku}" is listed in ${listed.join(" and ")}. Ask the visitor which currency to negotiate in: prices in different currencies are never compared or converted.`, field: "currency" };
    return { ok: true, currency: listed[0] };
  }

  checkNegotiation({ sku, quantity, max_total, deliver_within_hours, seller_ids, currency: named }) {
    const listed = this.catalog.filter((r) => r.sku === sku);
    if (!listed.length) return { ok: false, reason: `No seller lists "${sku}". Pick an item from the catalogue.`, field: "sku" };
    const cur = this.#currencyFor(sku, named);
    if (!cur.ok) return cur;
    const { currency } = cur;
    const rows = listed.filter((r) => r.currency === currency);
    if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, reason: "Quantity must be a whole number of at least 1.", field: "quantity" };
    if (!(max_total > 0)) return { ok: false, reason: `Give the most you will pay in total, in ${currency}.`, field: "max_total" };
    if (toMinor(max_total, currency) === null) return { ok: false, reason: `Give the maximum in ${currency} with at most ${CURRENCY_DECIMALS[currency]} decimal places.`, field: "max_total" };
    if (!Number.isInteger(deliver_within_hours) || deliver_within_hours < 0) return { ok: false, reason: "Give a delivery deadline in whole hours.", field: "deliver_within_hours" };
    if (seller_ids && seller_ids.some((id) => !rows.some((r) => r.vendor_id === id))) return { ok: false, reason: `One of the chosen sellers does not list this item in ${currency}.`, field: "seller_ids" };
    const pool = seller_ids && seller_ids.length ? rows.filter((r) => seller_ids.includes(r.vendor_id)) : rows;
    // Sellers of one item can sell different goods (ofada, long-grain): the bid covers all of them, so the box names them all.
    const kinds = [...new Set(pool.map((r) => r.item.split(",")[0].toLowerCase()))], last = kinds.pop();
    const cheapestList = Math.min(...pool.map((r) => r.list_price)) * quantity;
    return {
      ok: true,
      currency,
      details: {
        Item: `${quantity} × ${rows[0].unit} of ${kinds.length ? `${kinds.join(", ")} or ${last}` : last} (${sku})`,
        "Your sealed maximum": `${formatAmount(max_total, currency)} in total (sellers never see it)`,
        "Deliver within": hours(deliver_within_hours),
        Sellers: pool.map((r) => r.vendor_name).join(", "),
        "Lowest list price": formatAmount(cheapestList, currency),
        Note: "These terms can be negotiated once. Asking again with only a different maximum is refused.",
      },
    };
  }

  async negotiate(args, { signal } = {}) {
    const check = this.checkNegotiation(args);
    if (!check.ok) return check;
    const terms = { sku: args.sku, quantity: args.quantity, currency: check.currency, maxTotal: args.max_total, deliverWithinHours: args.deliver_within_hours, vendorIds: args.seller_ids };
    const r = await this.client.negotiate(terms, { signal });
    if (!r.ok) return Object.hasOwn(REFUSALS, r.code ?? "") ? { ok: false, code: r.code, reason: REFUSALS[r.code] } : r;
    const { maxTotal, ...kept } = terms; // the budget is not kept on the page
    this.negotiations.unshift({ mandate_id: r.outcome.mandate_id, terms: kept, outcome: r.outcome });
    this.emit();
    return { ok: true, ...this.#publicNegotiation(this.negotiations[0]) };
  }

  // ---------- accept ----------
  #findOffer(offerId) {
    for (const n of this.negotiations) {
      const o = n.outcome.offers.find((x) => x.offer_id === offerId);
      if (o) return { n, o };
    }
    return null;
  }

  checkAccept({ offer_id }) {
    const hit = this.#findOffer(offer_id);
    if (!hit) return { ok: false, reason: "No offer with that id on this page. Read the market state again." };
    const { n, o } = hit;
    if (this.unknownOffers.has(offer_id)) return { ok: false, reason: "The last attempt to accept this offer got no answer, so its outcome is unknown. Read the market state to see what happened before trying again." };
    if (n.outcome.state === "SETTLED") return { ok: false, reason: "This negotiation already has an accepted offer." };
    if (o.state !== "OPEN") return { ok: false, reason: "This offer is no longer open." };
    if (Date.parse(o.expires_at) <= Date.now()) return { ok: false, reason: "This offer expired (offers last 15 minutes). Negotiate again with different terms." };
    return {
      ok: true,
      details: {
        Seller: o.vendor_name,
        Item: `${o.quantity} × ${o.item}`,
        Price: `${formatAmount(o.total, o.currency)} (list ${formatAmount(o.list_total, o.currency)}, you save ${formatAmount(o.saving, o.currency)})`,
        Delivery: `within ${hours(o.delivery_hours)}`,
        Settlement: "Simulated in this demo: no money moves.",
      },
    };
  }

  /**
   * Accept an offer. When the arbiter's answer is lost the outcome is unknown: this throws (the
   * runtime then records the action as "unknown" and never retries it) and marks the offer so no
   * second accept is sent until a read shows what happened.
   */
  async acceptOffer({ offer_id }, { signal } = {}) {
    const check = this.checkAccept({ offer_id });
    if (!check.ok) return check;
    const { n } = this.#findOffer(offer_id);
    const r = await this.client.accept(offer_id, { signal });
    if (r.unknown) {
      this.unknownOffers.add(offer_id);
      this.emit();
      throw new Error(r.reason);
    }
    if (!r.ok) {
      const fresh = await this.client.outcome(n.mandate_id);
      if (fresh.ok) n.outcome = fresh.outcome;
      this.emit();
      return r;
    }
    const v = await this.client.verify(r);
    const entry = { receipt: r.receipt, signature: r.signature, key_id: r.key_id, verified: v.ok && v.valid, key_source: v.key_source };
    this.receipts.unshift(entry);
    const fresh = await this.client.outcome(n.mandate_id);
    if (fresh.ok) n.outcome = fresh.outcome;
    this.emit();
    return { ok: true, ...this.#publicReceipt(entry) };
  }

  // ---------- verify ----------
  async verifyReceipt({ receipt_id }) {
    const r = await this.client.receipt(receipt_id);
    if (!r.ok) return r;
    const v = await this.client.verify(r);
    if (!v.ok) return v;
    const money = receiptMoney(r.receipt);
    return {
      ok: true, receipt_id, valid: v.valid, verified_with: KEY_SOURCES[v.key_source], seller: r.receipt.vendor.name,
      currency: money.currency, currency_id: money.currency_id, currency_decimals: money.decimals, total: money.total,
      item: r.receipt.item.title, quantity: r.receipt.item.quantity, issued_at: new Date(r.receipt.issued_at * 1000).toISOString(),
    };
  }
}

/** The one market object the page, the actions and site.js share. */
/**
 * Oja's own words for the arbiter's up-front refusals, shown on the page and given to the agent. They
 * say what the buyer can do and nothing about sellers, listings or amounts; for these codes the
 * arbiter's own message (text from another server) never reaches the page or the agent's context.
 */
export const REFUSALS = Object.freeze({
  identical_terms: "You have already negotiated these exact terms (item, quantity, deadline and sellers). To negotiate again, change the quantity, the deadline or the sellers. A different maximum alone is refused, so repeated bids cannot be used to probe prices.",
  rate_limited: "Limit reached for this item today: this connection has made as many negotiations for it as the arbiter allows in a day. Try again later, or choose another item.",
});

export const App = { page: new Market(new ArbiterClient(arbiterUrl(), { pinnedKeys: ARBITER_KEYS })) };
