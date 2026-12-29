# Production run G0 to G21 ([the list](production-commands.md)): done

29 Dec 2026, 19:13 to 19:41 UTC, `C` = `fc8ad6b30948e51c73c0cab68b635b7b3c2b8da6`, approval A5. **All three production sites now run `C`.** Nothing was undone, and no deal was made. One check needed the owner's decision (below). Outputs are kept outside the repository, in `~/oa-evidence/production-sites/`.

## Live now

| Site | Files first | Then the page | Before the run |
| --- | --- | --- | --- |
| Arbiter | G4 `9f6cd485-f2f8-4646-8efe-12c9ee000746` | G6 `67af4037-f441-4344-97d2-7867b31667ac` | `af3841d8-5bea-4c60-a3e9-3661e69ae789` |
| Oja | G9 `7806b89e-850e-4812-a342-bc8c623d1f7b` | G11 `41273f1d-17f5-4544-96eb-80d6d143ce7b` | `4e7f81ca-cd9b-4cdf-a7bf-f27977f2e0f3` |
| Storefront | G14 `f9612968-b720-4064-a152-6a60b82ed44b` | G16 `8f391c44` | `35062da8-7d45-4af5-86b8-6648265d4a5a` |

## What the watcher saw

| Second deploy | Visits with the old page | With the new page | Files missing or of another version |
| --- | --- | --- | --- |
| G6, arbiter | 49 | 11 | **0** |
| G11, Oja (both pages) | 26 | 13 | **0** |
| G16, storefront | 23 | 16 | **0** |

Every visit finished. It is a sample from one place.

## The deviation: the headers check after a first step

**What happened.** G5's `check-headers.mjs` ended with 16 problems, and the run stopped there. All 16 were about four files that answered 404: `/ui/page.html`, `/ui/favicon.svg`, `/ui/openarbiter-seal.svg` and `/ui/openarbiter-seal-dark.svg`, four each (the 404 itself, and the three headers missing on it). None was about anything else.

**Why.** The first of the two deploys publishes only the new files in `/ui/v/<hash>/`. A fixed address that the live site doesn't have yet is left out until the page comes. `check-headers.mjs` didn't know that. Staging never showed it, because its arbiter already had a page when the list was tried there.

**The owner's decision (29 Dec):** G5 passes, provided all 16 problems are those four files and nothing else; this was confirmed from the saved output before G6 (`G5-deviation.txt`). At G10 and G15 the only finding allowed was `/brand/openarbiter-seal.svg` missing; G7, G12 and G17 had to have none.

| Step | Findings |
| --- | --- |
| G5, arbiter, first step | 16, all about the four files |
| G7, arbiter, with the page | **0** |
| G10, Oja, first step | 1: `/brand/openarbiter-seal.svg` answered 404 |
| G12, Oja, new pages | **0** |
| G15, storefront, first step | 1: `/brand/openarbiter-seal.svg` answered 404 |
| G17, storefront, new page | **0** |

**To do next (owner):** `check-headers.mjs` must know which files a first step leaves out, with a test, so that the next run needs no exception.

## Steps

| Step | Result |
| --- | --- |
| G0 | Pass: `C` clean and green, staging serves `C`, wrangler 4.172.1, 0 advisories. In place of the Orca pass: the [automated check](screen-reader-check/README.md); the owner accepted its one open point for now |
| G1 to G3 | Pass: the versions, key and migration in the list; 38 events; the storefront's undo folder equals production, 57 of 57; the three folders have the names in the list |
| G4 to G7 | Pass, with the deviation above. Program answers at the root, key set and catalogue byte for byte the same throughout; a browser gets the page from G6 on |
| G8 | Pass: 9 of 9 in Chromium, Firefox and WebKit |
| G9 to G12 | Pass, with the deviation above: 121 of 121 other files as built; both old pages unchanged in between. G10's headers check first ended on a connection timeout, before it had checked anything, and was repeated (output kept) |
| G13 | Pass: six older receipts valid on the new Oja (versions 1 and 2; NGN, USD and USDC); 0 policy violations |
| G14 to G17 | Pass, with the deviation above: 106 of 106 other files as built; the old page unchanged in between |
| G18 | Pass: both badges lead to the arbiter's page |
| G19 | Pass: [load check](https://github.com/maxchichar/open-arbiter/actions/runs/52598112018), below; [conformance](https://github.com/maxchichar/open-arbiter/actions/runs/52598117892): production's Oja PASS, "2 agents: oja_steward, oja_dealer" |
| G20 | Pass: "CROSS-SITE CHECK OK" in three browsers with a scripted model, 0 of 31 requests to Oja with the visitor's key, 0 policy violations; the storefront PASS in upstream's checker, which ran without a real model |
| G21 | Pass: full verify `ok`, 38 events, the same end as at G1; six receipts as expected |

## Loading on an emulated 3G network

| Page | Own files | Main content (limit 2.5 s) | Usable (limit 5 s) | Assistant ready (limit 5 s) |
| --- | --- | --- | --- | --- |
| arbiter `/` | 62.8 of 80 KB | 0.85 s | 1.68 s | |
| Oja `/` | 88.2 of 95 KB | 1.62 s | 2.19 s | 3.51 s |
| Oja `/vendor.html` | 53.7 of 70 KB | 1.11 s | 1.97 s | |
| storefront `/` | 59.7 of 75 KB | 1.51 s | 3.70 s | the same: its assistant comes last |

## Still open

- `check-headers.mjs`, as above.
- After confirming a deal, the focus isn't moved to the receipt. It ships with the "busy" retry (#81) in one Oja list, before 7 Jan 2027.
- What the list says it doesn't show: a deal on production's new Oja, the spec §6 cases there, and a real model there.
