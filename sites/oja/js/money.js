// Amounts in each item's own currency (multi-currency, ADR 0007). The arbiter keeps integer minor units
// (kobo, cents, USDC micro-units) and gives agents major units with `currency_decimals`; this module is
// the one place Oja's pages, actions and bridge show amounts or turn a visitor's figure into minor units.
// There are no exchange rates anywhere: an amount is only ever shown or compared in its own currency.

/** The arbiter's currency table (mechanism 4.0.0): decimals and the signed standard id. */
export const CURRENCY_DECIMALS = Object.freeze({ NGN: 2, USD: 2, EUR: 2, USDC: 6 });
const CURRENCY_IDS = Object.freeze({
  NGN: "iso4217:NGN", USD: "iso4217:USD", EUR: "iso4217:EUR",
  USDC: "eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // native USDC on Base (MC2)
});
/** A missing currency means NGN: what every amount was before mechanism 4.0.0 (MC5). */
const codeOf = (currency) => (currency === undefined || currency === null ? "NGN" : currency);
export const isCurrency = (c) => Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, c);

const FORMATS = {
  NGN: { locales: "en-NG", format: { maximumFractionDigits: 2 }, numberPrefix: "₦" },
  USD: { locales: "en-US", format: { style: "currency", currency: "USD" } },
  EUR: { locales: "en-IE", format: { style: "currency", currency: "EUR" } },
  USDC: { locales: "en-US", format: { minimumFractionDigits: 2, maximumFractionDigits: 6 }, numberSuffix: " USDC" },
};
const FORMATTERS = Object.fromEntries(Object.entries(FORMATS).map(([c, f]) => [c, new Intl.NumberFormat(f.locales, f.format)]));

/** How formatAmount writes a currency, for the counting number (price-count.js), which must write the same. */
export const amountFormat = (currency) => ({ numberPrefix: undefined, numberSuffix: undefined, ...FORMATS[codeOf(currency)] });

/**
 * Show an amount given in major units. NGN as Oja always has ("₦94,400", kobo only when there are
 * some); USD and EUR with their sign and 2 decimals; USDC as "12.50 USDC", at least 2 and at most 6
 * decimals.
 */
export function formatAmount(major, currency) {
  const c = codeOf(currency);
  const n = Number(major);
  if (!isCurrency(c)) return `${n} ${c}`;
  return `${FORMATS[c].numberPrefix ?? ""}${FORMATTERS[c].format(n)}${FORMATS[c].numberSuffix ?? ""}`;
}

/**
 * A visitor's figure in major units to integer minor units, exactly: through its decimal digits, never
 * `x × 10^d` in floating point (0.29 USD is 29 cents, not 28.999…). Returns null for anything that is
 * not a plain positive amount with at most the currency's decimals, or for an unknown currency.
 */
export function toMinor(major, currency) {
  const c = codeOf(currency);
  if (!isCurrency(c)) return null;
  const d = CURRENCY_DECIMALS[c];
  const s = typeof major === "number" && Number.isFinite(major) ? String(major) : typeof major === "string" ? major.trim() : "";
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m || (m[2] ?? "").length > d) return null;
  const v = BigInt(m[1]) * 10n ** BigInt(d) + BigInt((m[2] ?? "").padEnd(d, "0") || "0");
  return v > 0n && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : null;
}

/** Integer minor units to major units (exact for every amount the mechanism allows). */
export const fromMinor = (minor, currency) => minor / 10 ** (CURRENCY_DECIMALS[codeOf(currency)] ?? 2);

/**
 * A receipt's amount in minor units, by the receipt's version: version 1 (or none) calls it <name>_cents,
 * version 2 <name>_minor. The version 2 receipts staging issued before that name (24 Dec 2026) say
 * <name>_cents; they are signed, so they stay as they are and are still read.
 */
const receiptMinor = (receipt, name) =>
  receipt.version >= 2 ? receipt[`${name}_minor`] ?? receipt[`${name}_cents`] : receipt[`${name}_cents`];

/**
 * A receipt's money: a version 2 receipt signs its currency, standard id and decimals; a version 1
 * receipt names NGN (or, before that field, nothing) and is NGN with 2 decimals.
 */
export function receiptMoney(receipt) {
  const currency = codeOf(receipt.currency);
  const decimals = Number.isInteger(receipt.currency_decimals) ? receipt.currency_decimals : CURRENCY_DECIMALS[currency] ?? 2;
  const scale = 10 ** decimals;
  return {
    currency,
    currency_id: typeof receipt.currency_id === "string" ? receipt.currency_id : CURRENCY_IDS[currency],
    decimals,
    total: receiptMinor(receipt, "total") / scale,
    list_total: receiptMinor(receipt, "list_total") / scale,
  };
}
