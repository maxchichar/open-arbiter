# Version 2 receipts name their amounts in minor units (critical tier)

Owner, 24 Dec 2026: "in receipt v2, rename total_cents to total_minor (it's micro-units for USDC, so 'cents' misleads anyone reading a receipt). v1 receipts keep total_cents; the verifier reads each by version. Red test first." To be done before any production list.

## Research

- **Writer:** one place, `acceptOffer` in `arbiter/src/core.js`. The receipt signs four amounts: `total_cents`, `list_total_cents`, `unit_step_cents`, `grid_step_cents`.
- **Reader:** one place, `receiptMoney` in `sites/oja/js/money.js`, used by the page, the actions and the bridge. The storefront gets a receipt's amount only through Oja's bridge.
- **Verification** is a signature over the receipt's own canonical JSON, so field names don't affect it, and no issued receipt can be renamed.
- **Version 2 exists only on staging**, since 24 Dec 18:49 UTC (arbiter `243b99c`). Production (`v0.1`) issues version 1. So version 2 can still change, and no version 3 is needed.
- **Receipts already issued on staging as version 2 with `total_cents`:** four from the N15 run, plus any made there before the next arbiter deploy.

## Decision

- Version 2 signs `total_minor`, `list_total_minor`, `unit_step_minor` and `grid_step_minor`: minor units of the receipt's `currency`, `currency_decimals` of them. **All four are renamed, not only the total:** the other three are micro-units for USDC too, and a receipt mixing `total_minor` with `list_total_cents` would mislead more.
- `receiptMoney` reads by version: version 1 (or none) reads only `*_cents`; version 2 reads `*_minor`.
- **One exception, for staging's early receipts:** a version 2 receipt without `*_minor` is read from its `*_cents`. They are validly signed and can't change. It also keeps Oja right in the window between its deploy and the arbiter's, and after an arbiter rollback.
- Not renamed: REST input and outcomes, the `OFFER_ACCEPTED` event and database columns. They keep `_cents`, documented in the README. Renaming those would break clients and the previous Worker.

## Compatibility

| Oja | Arbiter | Result |
| --- | --- | --- |
| new | `v0.1` (production now), version 1 receipts | reads `*_cents`; `evidence/window-new-oja-old-arbiter-v0.1.txt` |
| new | `243b99c` (staging now), early version 2 | reads `*_cents` by the exception; `evidence/window-new-oja-old-arbiter-243b99c.txt` |
| new | new | reads `*_minor`; `evidence/browser-local.txt` |
| old | new | **amounts show as NaN** (signatures still verify): so Oja deploys first and is undone last |

No migration, key, secret or mechanism change. `MECHANISM` stays 4.0.0: prices are the same.

## Risks

- **A forged amount.** An attacker adding `total_minor` to a version 1 receipt, or changing either name, breaks the signature (tested on a real receipt). The version field is signed too.
- **Outside readers of version 2.** None on production. The README says to read by `version`.

## Verification (`evidence/`)

- `red.txt`: 5 of 38 fail on the new names. The tests on real issued receipts already pass and must keep passing.
- `green.txt`: 39 of 39. `sites/oja/tests/receipt-versions.test.mjs` uses six real staging receipts, checked against staging's pinned keys: three version 1 (one signed by the retired key) and three early version 2 (NGN, USD, USDC).
- `npm-test.txt` 496 of 496, `test-m2.txt` 23 of 23, `test-worker.txt` (seed, e2e, concurrency; e2e now asserts that no field of a version 2 receipt is called cents).
- `browser-local.txt`: NGN, USD ($42.24) and USDC (11.68 USDC) deals, 0 CSP violations.
- New `scripts/check-receipts.mjs`: reads receipts by id from an environment's arbiter, read-only, and checks fields, amounts and signature against the pinned keys. Both deploy lists use it.

## Release

`staging-commands.md` (needs approval). Production follows its own list.
