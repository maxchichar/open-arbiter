# The arbiter's page and the caps together, on staging: done

30 Dec 2026, 03:37 to 04:05 UTC, from `b7b6117` (#91's head: the redesign's second round, the owner's notes on "One call away", and `main` with the caps of #89). Approval: the owner's message for this night. **Staging's arbiter now has the new page and at most 10 units a bid.** Nothing was undone. Production wasn't touched. Outputs are kept outside the repository, in `~/oa-evidence/combined-staging/`.

| Before | First step, files only | Second step, the page |
| --- | --- | --- |
| `d048e2df-5e99-4882-abb0-5ceedccb037a` (undo target) | `ab633460-7d81-4e47-b58b-104d07eb2006` | `613dd8df-6b5a-42d2-afa9-d542e8289dc2`, folder `/ui/v/1528b78f39ff6d0a/` |

This replaces T3 of the [caps' staging list](../quantity-cap/staging-commands.md), which counted on the page not changing. T0 to T2 were repeated, because the version from before round 2 was in their first outputs.

| Step | Result |
| --- | --- |
| Before: every suite on `b7b6117` | `npm test` (by the push) and 22 more runs, all exit 0: `test:m2`, `test:migrations-d1`, `test:worker`, upstream's linking and runtime tests, the runtime's diff, the guards, both networks, the design build; in browsers `page` with the rehearsal (49 of 49 in each of three), `browser`, `crosssite`, `interop`, `quickstart`, `oja` (22 of 22 in each) and `tundolari`; and the deliberate breakages of `page` (61 of 61 in each), `interop`, `quickstart`, `oja` and `tundolari` |
| T0 | clean, 0 vulnerabilities, wrangler 4.172.1; CI green, one job at its second try (below) |
| T1 | `d048e2df`, 294 log entries, all verified; palm oil at 200 |
| T2 | the bindings as before plus `MAX_QUANTITY_PER_MANDATE ("10")`; the new folder |
| First step | 60 s later: the old page byte for byte the same, 21 of 21 other files as built, every header rule served; the cap is live |
| Second step | 32 visits during the change, 20 with the old page and 12 with the new: 0 files missing or of another version |
| T4 | git `b7b6117`; 10 units, 20 bids per item a day (production will have 5); every file as built; every header rule served |
| T5 | 11 kegs of palm oil refused over HTTP (422 `quantity_over_limit`, at most 10) and over MCP (`isError`); still 294 entries |
| T6 | **one simulated deal**, 10 kegs for ₦560,000, receipt `rct_X5SSL8Yl6_Qu59jl` |
| T7 | 298 entries (`n + 4`), all verified; the receipt valid; palm oil at 190 |
| The page as deployed, read only | 10 of 10 in Chromium, WebKit and Firefox, run one after another because of the limit of 100 requests a minute; four receipts valid, in naira, dollars and USDC, and each altered copy refused |
| Load, emulated 3G from GitHub's runner | the arbiter 78.6 KB of 80, main content at 0.98 s, usable at 1.68 s (run 52674353046, from #91's branch). **1.4 KB is left.** Oja and the storefront as before |
| Added, not on the list, read only: the shop asks Oja on staging | run 52674357720 on `main`: the shop asks Oja in three browsers, 0 of 31 requests to Oja with the key; 13 of 13 checks of spec §6 (X5b is the known gap); the storefront passes the conformance check |

## What went wrong on the way

- **A CI job was cancelled:** `pages (oja)` of the push run spent its whole 20 minutes downloading the browsers. The same job had passed on the same commit in the pull request's run. It was started again and passed, and only then came the first deploy. It is the third time since 29 Dec.
- **Two reads of T1 failed on the connection** and were repeated: the stock and the list of deployments.
- **T7's receipt check** was first called without the amount. Repeated with it.

## Undo

Only with the owner's approval, in `arbiter/`: `npx wrangler rollback ab633460-7d81-4e47-b58b-104d07eb2006 --env staging -m "undo" -y` for the page of before with the caps, then, if the caps must go too, `d048e2df-5e99-4882-abb0-5ceedccb037a`. Not past the first step in one go (runbook R8).

## Not shown

A real phone, real Safari, a real screen reader ([the owner's checklist](../deal-instrument/owner-check.md)), and a real model with the caps.
