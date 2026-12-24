# Oja's assistant text: the daily cap; README: who may call verify_receipt

Tier: standard. Owner's request, 24 Dec 2026. Page text, the build and docs only; no arbiter, network or CSP change.

- **Found:** `getState().how_prices_work` in `sites/oja/js/market.js` told the assistant "at most 3 times per item per day". The cap has been 20 since 27 Nov (`MANDATES_PER_ITEM_PER_DAY`). The README said the bridge shares `verify_receipt` with every origin; since Sprint 1 it is shared only with the exact origins in `bridge_callers`.
- **Change:** `js/config.js` has `NEGOTIATIONS_PER_ITEM_PER_DAY`. `npm run build:oja` sets it from the environment's `vars` in `arbiter/wrangler.toml`, read by wrangler's own reader and the arbiter's own `mandateCap`, and the build's tripwire checks it. The text takes the number from there. The README names `bridge_callers`.
- **Not chosen:** asking the arbiter at run time (`GET /` has the number). That is one more request per page load, against a per-IP limit, for a sentence.
- **Limit:** changing the cap needs an Oja deploy as well as an arbiter deploy. Until then the text is out of date, and the arbiter still enforces its own number.

| Acceptance | Check |
| --- | --- |
| Local text says the local arbiter's cap | `sites/oja/tests/daily-cap.test.mjs` |
| Each environment's built page says that environment's cap | same, on the built `js/market.js` |
| Another cap (7) in the configuration changes the built text; a mismatch fails the tripwire | same |
| No shipped text hard-codes the cap; the README matches the bridge | `sites/oja/tests/copy.test.mjs` |

Evidence: `evidence/red.txt` (5 of 8 failed), `evidence/green.txt`, `evidence/npm-test.txt`. Undo: revert the PR.
