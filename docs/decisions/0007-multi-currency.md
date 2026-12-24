# ADR 0007: Multi-currency (NGN, USD, EUR, USDC), mechanism 4.0.0

- **Status:** accepted, 2026-12-24 (owner's decisions MC1 to MC6 on `docs/rpi/multi-currency/research-plan.md`). Slice 1 (the mechanism), slice 2 (migration 0005, the database rules, the rollback test), 3a (the API: mandate currency, receipts version 2) and 3b (Oja, the bridge, the network, the demo listings) are implemented; the staging and production lists are planned there.
- **Code:** `arbiter/src/mechanism.js` (`MECHANISM.currencies`, `currencyOf`, `unitStep(ask, { currency })`, `maxFloor(ask, { currency })`, `checkListing`, `checkMandate`, `termsKey`, `resolve`)
- **Database:** `arbiter/migrations/0005_currency.sql` (triggers `listings_currency_known`, `listings_currency_fixed`, `mandates_currency_known`, `mandates_currency_fixed`, `offers_currency_matches`, `offers_currency_fixed`).
- **Tests:** `arbiter/test/mechanism-currency.test.mjs`, `arbiter/test/cross-currency.test.mjs`, `arbiter/test/migration-0005.test.mjs`, `arbiter/test/m2/rollback-0005.test.mjs`; the 3.0.0 oracle is `arbiter/test/fixtures/mechanism-3.0.0.mjs`.

## Context

Until 3.0.0 every price was NGN in effect. The grid base was ₦100 for any currency. Mandates had no currency, and `resolve` priced a mandate against every listing of its sku, whatever its currency: the cross-currency bug, reproduced in `docs/rpi/multi-currency/evidence/mc1-red-api.txt`. Listings took any three capital letters, and anything else, `USDC` included, was silently stored as NGN.

For the submission, items, mandates and receipts must carry one of four currencies, with integer minor units throughout.

## Decision

**1. The currency table is part of the mechanism and of every signed receipt.**

| code | id | decimals | grid base (minor units) | max per unit, floor or maximum |
| --- | --- | --- | --- | --- |
| NGN | `iso4217:NGN` | 2 | 10,000 (₦100, as 3.0.0) | 1e9 (₦10M) |
| USD | `iso4217:USD` | 2 | 1 (1 cent, MC1) | 1e9 ($10M) |
| EUR | `iso4217:EUR` | 2 | 1 (1 cent, MC1) | 1e9 (€10M) |
| USDC | `eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (native USDC on Base, MC2; address from Circle's USDC contract-address page, read 2026-12-24) | 6 | 10,000 (1 cent) | 1e13 (10M USDC) |

Settlement is simulated, so the CAIP-19 id is a label, but it is the real token's, because receipts sign it. A missing currency means NGN, for rows and clients from before 4.0.0 (MC5). Any other value is refused: `currency must be one of NGN, USD, EUR, USDC`.

**2. No cross-currency pricing.** `resolve` considers only listings in the mandate's currency; there are no exchange rates anywhere. Each offer names its currency. Until mandates carry a currency (slice 3, after migration 0005), every mandate is NGN, so an NGN buyer can no longer get an offer from a USD listing.

**3. The grid per currency.** `unitStep(ask, c)` is the largest `base_c × 2^k` not above round_half_up(2.5% × ask), else `base_c`. The leakage bound of ADR 0001 holds per currency. A currency is fixed for a listing's life (MC3), so a floor is only ever observed on one currency's grids. ADR 0001, "Per currency", has the argument.

**4. Exact integers.** D1 stores int64; a JS Number is exact to 2^53 − 1.
- `unitStep` and `resolve` compute in BigInt. Every amount they return is at most a list total ≤ 2^53 − 1, so it is exact as a Number and as a JSON integer.
- A listing whose `ask × quantity` would pass 2^53 − 1 is considered but not offered. Such a deal was impossible anyway: a maximum is at most the currency's cap, and one step at that quantity already exceeds it.
- NGN prices equal 3.0.0's for every input, which the oracle test checks.

**5. Terms keys.** NGN keeps the 3.0.0 format, so stored `UNIQUE (buyer_key, terms_key)` rows still block identical NGN terms. Other currencies append `|<code>`, since they are negotiations against other listings.

## Consequences

- Receipts and `BARGAINING_RESOLVED` events sign `MECHANISM` 4.0.0, with the currency table. Receipts signed under 3.0.0 verify exactly as before: verification is the signature over their own canonical JSON.
- A version 2 receipt names its amounts `*_minor` (`total_minor`, `list_total_minor`, `unit_step_minor`, `grid_step_minor`), because "cents" would mislead a reader of a USDC receipt (micro-units). Version 1 receipts keep `*_cents`; readers choose by `version` (owner, 24 Dec; `docs/rpi/receipt-minor/`). The API's inputs, outcomes, events and columns keep `_cents`.
- The deploy that ships 4.0.0 is a full `wrangler deploy` (M3; `ci-guards.mjs m3` checks it). It needs no migration by itself. Migration 0005 (slice 2) adds the currency columns and the database-enforced rules: known currencies only, a listing's currency fixed, an offer's currency equal to its mandate's and its listing's.
- `unitStep` and `maxFloor` take the currency by name, `unitStep(ask, { currency })`: required, validated, no default (slice 2, the owner's suggestion after `[...].map(unitStep)` passed an index as the currency). `resolve` refuses an unknown currency by throwing.
- Migration 0005's triggers make the currency rules hold for simultaneous writes and for a Worker rolled back to 3.0.0: v0.1's cross-currency offer and its NGN-defaulting upsert of a USD listing are both refused by the database (`test/m2/rollback-0005.test.mjs`). A later rebuild of `mandates` or `listings` must recreate their triggers and drop `offers_currency_matches` around the drop (runbook R2).
- ETH and BTC stay post-submission.

## Alternatives

- One grid base in value terms (₦100 ≈ 5 cents) for every currency. The owner chose 1 cent (MC1): finer steps on cheap items, and the same relative bound from 40 cents up.
- Number arithmetic with tighter USDC caps (about 9e11 per unit). This limits USDC to 900k per unit for no benefit over BigInt.
- Converting at a rate. A rate is an external input to a pure mechanism, and a cross-currency observation would weaken the per-currency bound. Refused.
