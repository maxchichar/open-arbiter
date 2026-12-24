// Finds a seller's sealed floor in text the seed or the arbiter wrote (invariant 1). Used by seed.test.mjs.
//
// Every number in the text is read by its value, however it is written: 8600000, 86000, "₦86,000",
// "$38.40", "10.00 USDC". A floor is given away by
//  - its minor units, or
//  - its major units, unless the number is a bare whole number under 1,000 with nothing to say it is an
//    amount: no currency, no decimals, not the value of a JSON field, not after a word like "floor".
// Two kinds of number are never a floor: the seed's and the chain's own counters (COUNTERS), and digits
// inside ids, keys, hashes and stack positions. Until 24 Dec 2026 the rule looked for the bare digits
// only: a USDC floor of 10 matched an event's "seq":10, and "₦86,000" was missed.
import { CURRENCIES } from "../src/mechanism.js";

/** JSON fields that count things: the audit chain's seq, and the seed's summary. */
const COUNTERS = new Set(["seq", "created", "updated", "unchanged"]);
/** Random or positional digits: sha-256 hex, seller ids, seller keys, and the line:column of a stack frame. */
const NOISE = /\b[0-9a-f]{64}\b|\bven_[\w-]{16}(?![\w-])|\bvk_[\w-]{32}(?![\w-])|:\d+:\d+(?=\)?$)/gm;
const GROUPED = /(?<![\d.,])\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?/g; // 86,000 or 1,234.50
const PLAIN = /\d+(?:\.\d+)?/g;
const MONEY_BEFORE = /(?:[₦€$]|\b(?:NGN|USD|EUR|USDC))\s?$/i;
const MONEY_AFTER = /^\s?(?:[₦€$]|(?:NGN|USD|EUR|USDC|naira|kobo|dollars?|cents?|euros?)\b)/i;
const NAMED = /(?:floor|lowest|minimum|reserve|limit)\W{0,3}$/i;
const FIELD = /"(\w+)\\*"\s*:\s*(?:\\*")?$/; // also inside a payload that is itself a JSON string
const FIELD_END = /^\\*"?\s*(?:[,}\]]|$)/;

/** Each number in the text: its value, whether it can only be an amount, and the text around it. */
function numbers(raw) {
  const text = raw.replace(NOISE, "#");
  const out = [];
  for (const [re, grouped] of [[GROUPED, true], [PLAIN, false]]) {
    for (const m of text.matchAll(re)) {
      const before = text.slice(Math.max(0, m.index - 40), m.index), after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
      const field = FIELD_END.test(after) ? FIELD.exec(before)?.[1] : undefined;
      if (COUNTERS.has(field)) continue;
      const value = Number(m[0].replaceAll(",", ""));
      // The "86" of "₦86,000" is part of a longer amount, which GROUPED reads.
      const partial = !grouped && (/^,\d{3}(?!\d)/.test(after) || /\d,$/.test(before));
      const amount = value >= 1000 || m[0].includes(".") || field !== undefined || NAMED.test(before)
        || (!partial && (MONEY_BEFORE.test(before) || MONEY_AFTER.test(after)));
      out.push({ value, amount, found: `${before}${m[0]}${after}` });
    }
  }
  return out;
}

/** The floors (rows of { id, currency, floor_cents }) that `text` gives away: [{ id, found }]. */
export function floorLeaks(text, rows) {
  const byValue = new Map();
  for (const n of numbers(text)) {
    const kept = byValue.get(n.value);
    if (!kept || (n.amount && !kept.amount)) byValue.set(n.value, n);
  }
  return rows.flatMap(({ id, currency, floor_cents }) => {
    const major = byValue.get(floor_cents / 10 ** CURRENCIES[currency].decimals);
    const hit = byValue.get(floor_cents) ?? (major?.amount ? major : undefined);
    return hit ? [{ id, found: hit.found }] : [];
  });
}
