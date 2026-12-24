# Oja explains up-front refusals (standard tier)

Owner's request (24 Dec 2026): "when the arbiter refuses up front, Oja tells the buyer why (identical terms → 'change quantity, maximum or deadline'; daily cap → 'limit reached for this item today'), revealing nothing about sellers. Red tests first." Not part of the staging run.

## Research

- `ArbiterClient` turns an arbiter refusal into `{ok: false, reason: <arbiter's message>, code}`. `Market.negotiate` returned it as-is, so the page (`flash`) and the agent (`website_negotiate`) showed the arbiter's own text.
- That text comes from another server. Where the arbiter is modified or hostile, it reaches the agent's context as a tool result.
- The two refusals that come before any write are `identical_terms` (409, `UNIQUE (buyer_key, terms_key)`) and `rate_limited` (429, the daily cap, `MANDATES_PER_ITEM_PER_DAY`).
- Terms are sku, quantity, deadline, sellers and (non-NGN) currency. **The budget is not part of the terms** (invariant 3), so changing only the maximum is refused.

## Decision

- `REFUSALS` in `sites/oja/js/market.js` holds Oja's fixed text for those two codes. `Market.negotiate` returns `{ok: false, code, reason: REFUSALS[code]}` for them, so the page and the agent get the same words.
- The arbiter's message for those codes is dropped.
- Every other refusal keeps the arbiter's reason. These are the page's own checks, `invalid`, `currency_unavailable` and `rate_limited_ip`.
- **Wording differs from the request.** Identical terms say "change the quantity, the deadline or the sellers", not "maximum": a new maximum alone is refused by design, so suggesting it would send the buyer into a second refusal. The text says so: "A different maximum alone is refused, so repeated bids cannot be used to probe prices."
- The daily cap text starts "Limit reached for this item today". It gives no number, since Oja doesn't know the environment's cap.

## Verification (`evidence/`)

- `refusal-messages.test.mjs`, five tests against the real arbiter core:
  - identical terms;
  - the daily cap (cap 2);
  - the agent's `negotiate` action getting the same text;
  - a hostile arbiter message on 409 and 429 never reaching the result;
  - other refusals kept.
  - The text is checked for no seller name, origin or id, and no digit.
- Red (`red.txt`): 4 of 5 fail, with the arbiter's text or the hostile text where Oja's was expected; the guard test passes.
- Green (`green.txt`, with `market.test.mjs` and `negotiate-retry.test.mjs`): 14 of 14.
- `npm test` 490 of 490; local browser check OK, 0 CSP violations.

## Release

- Oja only, no arbiter change.
- It goes out with the next Oja deploy, which needs a list the owner approves.
