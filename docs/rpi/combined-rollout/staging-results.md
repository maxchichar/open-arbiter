# The arbiter's page and the caps together, on staging: done

30 Dec 2026, 03:37 to 04:30 UTC, **live now from `7735bf4`** (#91's head: the redesign's second round, the owner's notes on "One call away", and `main` with the caps of #89). It went out twice: first from `b7b6117`, then once more with one correction to the page ([below](#the-second-time-one-correction)). Approval: the owner's message for this night. **Staging's arbiter now has the new page and at most 10 units a bid.** Nothing was undone. Production wasn't touched. Outputs are kept outside the repository, in `~/oa-evidence/combined-staging/`.

| From | First step, files only | Second step, the page | Page's folder |
| --- | --- | --- | --- |
| before: `95318ab` | | `d048e2df-5e99-4882-abb0-5ceedccb037a` (the owner's undo target) | `/ui/v/67bc4c94fc3315f8/` |
| `b7b6117` | `ab633460-7d81-4e47-b58b-104d07eb2006` | `613dd8df-6b5a-42d2-afa9-d542e8289dc2` | `/ui/v/1528b78f39ff6d0a/` |
| **`7735bf4`, live** | `28935662-4b27-4163-86f9-1a22a603c31a` | **`96cefef2-f286-4447-8f96-601a4873c33e`** | `/ui/v/0da3fca65b61d81f/` |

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

## The second time: one correction

**Why.** After all checks had passed, a picture of the deployed page showed the top 4 px of every "Copy" button in "One call away" cut off, in WebKit only, so on every iPhone. It came from this night's own change to the code boxes. No check had looked at that; one does now, and it fails on the page as it was.

**Why not left for the morning:** the owner's test is on a phone. The step is the one that was allowed (#91's head to staging in two steps, once every suite is green), not an undo, and it made no second deal.

| Step | Result |
| --- | --- |
| Every suite on `7735bf4` | the same runs as above, all exit 0; now 62 of 62 breakages of the page in each browser; CI 15 of 15 |
| First step | 60 s later: the page of before byte for byte the same, 21 of 21 other files as built, every header rule served |
| Second step | 26 visits during the change, 15 with the page of before and 11 with the new: 0 files missing or of another version |
| T4, T5 and the log | as the first time; still 298 entries |
| The page as deployed, read only | 10 of 10 in WebKit, Chromium and Firefox; in a new picture from WebKit the buttons are whole |
| Load, emulated 3G from GitHub's runner | the arbiter 78.7 KB of 80, main content at 0.96 s, usable at 1.71 s (run 52678127958, from #91's branch). **1.3 KB is left** |

## What went wrong on the way

- **A CI job was cancelled:** `pages (oja)` of the push run spent its whole 20 minutes downloading the browsers. The same job had passed on the same commit in the pull request's run. It was started again and passed, and only then came the first deploy. It is the third time since 29 Dec.
- **Two reads of T1 failed on the connection** and were repeated: the stock and the list of deployments.
- **T7's receipt check** was first called without the amount. Repeated with it.

## Undo

Only with the owner's approval, in `arbiter/`: `npx wrangler rollback <version> --env staging -m "undo" -y`.

- **The page of before the correction, with the caps:** `28935662-4b27-4163-86f9-1a22a603c31a`.
- **Everything of this night:** first `28935662…`, a minute later `ab633460-7d81-4e47-b58b-104d07eb2006` (round 2's page with the caps), then `d048e2df-5e99-4882-abb0-5ceedccb037a`. One at a time, because each keeps the files of the page next to it only (runbook R8).

## Not shown

A real phone, real Safari, a real screen reader ([the owner's checklist](../deal-instrument/owner-check.md)), and a real model with the caps.
