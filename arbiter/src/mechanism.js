// Deterministic negotiation mechanism for Open Arbiter.
// Pure functions only: no I/O, no clock, no randomness. Everything that
// decides a price lives here so it can be read, tested and audited on its own.

/**
 * The currencies a listing or a mandate may be in (4.0.0, owner's decisions MC1 to MC3, 24 Dec 2026).
 * Every amount is an integer count of the currency's minor units (kobo, cents, USDC micro-units).
 *  - id: ISO 4217 for national currencies; CAIP-19 for USDC (Circle's native USDC on Base).
 *  - decimals: minor units per major unit, as a power of ten.
 *  - grid_base: the smallest price step per unit, in minor units. NGN keeps 3.0.0's ₦100; USD, EUR and
 *    USDC use 1 cent (USDC: 10,000 micro-units).
 *  - max_amount: the largest list price per unit, floor or buyer's maximum: 10M major units each.
 * A floor or a maximum is sealed in one currency for its whole life, and nothing converts between
 * currencies, so the leakage bound (ADR 0001) is per currency: within one, every step is
 * grid_base × 2^k and the grids of any two list prices nest.
 */
const CURRENCY_TABLE = {
  NGN: { id: "iso4217:NGN", decimals: 2, grid_base: 10_000, max_amount: 1_000_000_000 },
  USD: { id: "iso4217:USD", decimals: 2, grid_base: 1, max_amount: 1_000_000_000 },
  EUR: { id: "iso4217:EUR", decimals: 2, grid_base: 1, max_amount: 1_000_000_000 },
  USDC: { id: "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, grid_base: 10_000, max_amount: 10_000_000_000_000 },
};

export const MECHANISM = Object.freeze({
  name: "open-arbiter/nash-midpoint-grid",
  version: "4.0.0",
  buyer_weight: "1/2",
  seller_weight: "1/2",
  grid_bps: 250, // price step per unit: at most 2.5% of the unit list price ...
  grid_rule: "pow2", // ... and always the currency's grid_base × 2^k, so the grids of different list prices nest
  tie: "buyer", // a midpoint exactly between two steps goes to the lower price
  currencies: Object.freeze(Object.fromEntries(Object.entries(CURRENCY_TABLE).map(([k, v]) => [k, Object.freeze(v)]))),
});

export const CURRENCIES = MECHANISM.currencies;
const CURRENCY_LIST = Object.keys(CURRENCY_TABLE).join(", ");
const CURRENCY_PROBLEM = `currency must be one of ${CURRENCY_LIST}`;

/** A listing's or a mandate's currency: absent means NGN (rows and clients from before 4.0.0). */
export const currencyOf = (x) => (x.currency === undefined ? "NGN" : x.currency);
const known = (c) => typeof c === "string" && Object.prototype.hasOwnProperty.call(CURRENCY_TABLE, c);

/** The currency named in a call's options, validated: unitStep(ask, { currency }) never defaults one. */
function currencyArg(fn, opts) {
  const c = opts !== null && typeof opts === "object" && !Array.isArray(opts) ? opts.currency : undefined;
  if (!known(c)) throw new Error(`${fn}(ask, { currency }): currency must be one of ${CURRENCY_LIST}`);
  return c;
}

/**
 * Price step per unit, in minor units: the largest grid_base × 2^k not above 2.5% of the unit list
 * price (rounded half up), and grid_base when 2.5% is below that (NGN: ₦100, ₦200, ₦400, …). So the
 * step is between 1.25% and 2.5% of the list price from 40 × grid_base up, and within a currency every
 * step divides every larger one: when a seller changes its list price, the old and new grids nest, and
 * deals on both still leave at least the smaller step of possible floors. BigInt inside, so it is
 * exact at every cap (USDC: ask ≤ 1e13). The currency is named and required: unitStep(ask, { currency }).
 */
export function unitStep(askCents, opts) {
  const currency = currencyArg("unitStep", opts);
  if (!Number.isSafeInteger(askCents)) throw new Error("ask must be a whole number of minor units");
  const target = (BigInt(askCents) * BigInt(MECHANISM.grid_bps) + 5_000n) / 10_000n;
  let step = BigInt(CURRENCY_TABLE[currency].grid_base);
  while (step * 2n <= target) step *= 2n;
  return Number(step);
}

/**
 * The highest floor a listing may seal: the top of the last whole step at or below the ask. A floor
 * above it sits in a step cut off by the ask, so it could never trade, and "no deal even at list
 * price" would reveal it to less than one step. 0 when the ask is below one step.
 */
export function maxFloor(askCents, opts) {
  const currency = currencyArg("maxFloor", opts);
  const u = unitStep(askCents, { currency });
  return Math.floor(askCents / u) * u;
}

export const LIMITS = Object.freeze({
  maxQuantity: 10_000,
  maxCents: 1_000_000_000, // 10M in major units; guards integer overflow and typos
  maxDeliveryHours: 24 * 90,
  offerTtlSeconds: 15 * 60,
});

const isInt = (v) => Number.isSafeInteger(v);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** Validate a vendor's sealed listing. Returns a list of problems (empty = valid). */
export function checkListing(l) {
  const p = [];
  const c = currencyOf(l);
  if (typeof l.sku !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(l.sku)) p.push("sku must be 1-64 chars of a-z, 0-9, _ or -");
  if (!known(c)) p.push(CURRENCY_PROBLEM);
  else {
    const { max_amount: max, grid_base: base } = CURRENCY_TABLE[c];
    if (!isInt(l.ask_cents) || l.ask_cents <= 0 || l.ask_cents > max) p.push("ask_cents must be a positive integer");
    if (!isInt(l.floor_cents) || l.floor_cents <= 0 || l.floor_cents > max) p.push("floor_cents must be a positive integer");
    if (isInt(l.ask_cents) && isInt(l.floor_cents) && l.floor_cents > l.ask_cents) p.push("floor_cents cannot exceed ask_cents");
    else if (isInt(l.ask_cents) && l.ask_cents > 0 && l.ask_cents <= max) {
      const top = maxFloor(l.ask_cents, { currency: c });
      if (top === 0) p.push(`ask_cents must be at least ${base}: prices move in steps of at least ${base}`);
      else if (isInt(l.floor_cents) && l.floor_cents > top) p.push(`floor_cents must be at most ${top} for this ask_cents: prices move in steps of ${unitStep(l.ask_cents, { currency: c })}, and a floor in the last, cut-off step could never be met`);
    }
  }
  if (!isInt(l.delivery_hours) || l.delivery_hours < 0 || l.delivery_hours > LIMITS.maxDeliveryHours) p.push("delivery_hours must be an integer between 0 and 2160");
  if (!isInt(l.stock) || l.stock < 0 || l.stock > LIMITS.maxQuantity * 100) p.push("stock must be a non-negative integer");
  return p;
}

/** Validate a buyer's mandate. Returns a list of problems (empty = valid). */
export function checkMandate(m) {
  const p = [];
  if (typeof m.sku !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(m.sku)) p.push("sku must be 1-64 chars of a-z, 0-9, _ or -");
  if (!isInt(m.quantity) || m.quantity < 1 || m.quantity > LIMITS.maxQuantity) p.push("quantity must be an integer between 1 and 10000");
  const c = currencyOf(m);
  if (!known(c)) p.push(CURRENCY_PROBLEM);
  const max = known(c) ? CURRENCY_TABLE[c].max_amount : LIMITS.maxCents;
  if (!isInt(m.max_total_cents) || m.max_total_cents <= 0 || m.max_total_cents > max) p.push("max_total_cents must be a positive integer");
  if (!isInt(m.deliver_within_hours) || m.deliver_within_hours < 0 || m.deliver_within_hours > LIMITS.maxDeliveryHours) p.push("deliver_within_hours must be an integer between 0 and 2160");
  if (m.vendor_ids !== undefined && (!Array.isArray(m.vendor_ids) || m.vendor_ids.length > 50 || m.vendor_ids.some((v) => typeof v !== "string"))) p.push("vendor_ids must be a list of up to 50 vendor ids");
  return p;
}

/**
 * Terms that identify a negotiation for anti-probing. Two mandates from the same
 * buyer with the same terms are the same negotiation, whatever the budget, so a
 * buyer cannot rerun it with a different budget to discover a seller's floor.
 * NGN keeps the 3.0.0 format, so stored keys still block identical terms; another
 * currency is another negotiation (against other listings), so its code is appended.
 */
export function termsKey(m) {
  const vendors = m.vendor_ids ? [...m.vendor_ids].sort().join(",") : "*";
  const c = currencyOf(m);
  return `${m.sku}|${m.quantity}|${m.deliver_within_hours}|${vendors}${c === "NGN" ? "" : `|${c}`}`;
}

/**
 * Resolve one mandate against sealed listings.
 *
 * For each eligible listing, with linear utilities and equal bargaining weight, the Nash
 * bargaining solution is the midpoint of the zone of possible agreement [lower, upper]:
 *   lower = floor_cents × quantity                     (seller's walk-away)
 *   upper = min(max_total_cents, ask_cents × quantity)  (buyer's walk-away, capped at list price)
 *
 * Prices are on a grid, so an agreed price reveals little about either limit:
 *   g  = unitStep(ask_cents) × quantity   (unitStep = ₦100 × 2^k, at most 2.5% of the unit list price)
 *   L' = ceil(lower / g) × g,  U' = floor(upper / g) × g   (the zone, snapped inwards to the grid)
 *   L' > U' → no agreement with this listing
 *   price = the grid point nearest (L' + U') / 2, ties toward the buyer
 * The price depends on the floor only through ceil(floor / unitStep), the same cells at every
 * quantity, so any number of deals narrows a floor to no less than one step (and the buyer's
 * maximum to no less than g). Steps of different list prices nest, and checkListing keeps a floor's
 * cell wholly at or below the ask, so this holds across list-price changes too, with the smallest
 * step used. The price stays within [lower, upper].
 *
 * Only listings in the mandate's currency are considered (absent means NGN); nothing converts.
 * A listing is eligible only if it has the stock and can deliver within the buyer's deadline, and
 * its list total (ask × quantity) is at most 2^53 - 1, so every amount out of here is exact. The
 * arithmetic is BigInt, exact at every cap; for NGN it equals 3.0.0's to the minor unit.
 * Offers are ranked by price, then delivery time, then vendor id, so the order is fully
 * deterministic. The result never contains a floor, a budget, or which side's limit failed.
 */
export function resolve(mandate, listings) {
  const offers = [];
  let considered = 0;
  const currency = currencyOf(mandate);
  for (const l of listings) {
    if (l.sku !== mandate.sku) continue;
    if (mandate.vendor_ids && !mandate.vendor_ids.includes(l.vendor_id)) continue;
    if (currencyOf(l) !== currency) continue;
    considered++;
    if (l.stock < mandate.quantity) continue;
    if (l.delivery_hours > mandate.deliver_within_hours) continue;
    const q = BigInt(mandate.quantity);
    const list = BigInt(l.ask_cents) * q;
    if (list > MAX_SAFE) continue;
    const unit = BigInt(unitStep(l.ask_cents, { currency }));
    const g = unit * q;
    const lo = (BigInt(l.floor_cents) * q + g - 1n) / g; // grid indexes: L' = lo·g, U' = hi·g
    const max = BigInt(mandate.max_total_cents);
    const hi = (max < list ? max : list) / g;
    if (lo > hi) continue;
    const total = ((lo + hi) / 2n) * g; // nearest to (L' + U') / 2; a tie rounds down
    offers.push({
      vendor_id: l.vendor_id,
      sku: l.sku,
      quantity: mandate.quantity,
      currency,
      total_cents: Number(total),
      list_total_cents: Number(list),
      saving_cents: Number(list - total),
      unit_step_cents: Number(unit),
      grid_step_cents: Number(g),
      delivery_hours: l.delivery_hours,
    });
  }
  offers.sort((a, b) => a.total_cents - b.total_cents || a.delivery_hours - b.delivery_hours || (a.vendor_id < b.vendor_id ? -1 : a.vendor_id > b.vendor_id ? 1 : 0));
  return { mechanism: MECHANISM, considered, agreement: offers.length > 0, offers };
}

/** Canonical JSON: keys sorted at every level, so a signature covers one exact byte string. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}
