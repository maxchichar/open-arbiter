# Staging run H0 to H20 ([the list](staging-commands.md)): done, all as expected

26 Dec 2026, `D` = `8fae1a1`. Nothing was undone. Outputs are kept outside the repository, in `~/oa-evidence/staging-hashed/`.

## What the watcher saw

`check-served.mjs --watch` visited the pages from 5 seconds before each second deploy until ten visits in a row got the new page.

| Second deploy | Visits with the old page | With the new page | Files missing or of another version |
| --- | --- | --- | --- |
| H6, arbiter | 19 | 10 | **0** |
| H11, Oja (both pages) | 14 | 17 | **0** |
| H16, storefront | 16 | 12 | **0** |

Every visit finished. It is a sample from one place: the changeover takes seconds, and one visit here takes one to several seconds.

## Steps

| Step | Result |
| --- | --- |
| H0 to H3 | Pass: CI green, wrangler 4.172.1, 0 advisories; 206 events; the three folders have the names in the list |
| H4 to H7 | Arbiter `f78c793d` (files), then `414f8938-515a-4b37-a21e-698f69c7b7f3`. After the first step the page was byte for byte the old one; root, key set and catalogue never changed; every header rule served |
| H8 | Pass: 9 of 9 in Chromium, Firefox and WebKit. Firefox and WebKit each needed a second try: one read timed out after 8 s on this computer's connection (outputs kept) |
| H9 to H12 | Oja `274c237a` (files), then `c3274f52-be50-410a-bd53-7a77840ac153`: 124 of 124 files as built, the old pages unchanged in between |
| H13 | Pass: seven older receipts valid on the new Oja, one signed by the retired key; 0 policy violations |
| H14 to H17 | Storefront, two deployments: 108 of 108 files as built, the old page unchanged in between |
| H18 | Pass: [cross-site](https://github.com/maxchichar/open-arbiter/actions/runs/51980580406) in three browsers, the spec cases (X5b is the known gap), upstream's checker PASS without a real model; [load check](https://github.com/maxchichar/open-arbiter/actions/runs/51980637299) green |
| H19 | Pass: four simulated deals (`rct_HfrEDlHMZ_JmGk5T`, `rct_BoN-ZFklD21GMM63`, `rct_yCix-NdokUi5mVmM`, `rct_O1fmqnwhYvThUSPO`), 0 policy violations |
| H20 | Pass: full verify `ok`, 222 events (206 + 16); eleven receipts as expected |

## The exception for #76, closed

#76 was merged with one red check, `load (oja)`: it measured staging as deployed at `45ae5f7`, 95.7 KB of 95. The owner approved it on two conditions.

1. **Before the merge, #76's built Oja under 95 KB.** Met: 85.5 KB with the fixed counter; 94.3 KB with the two scripts that load only when a price moves, added up separately.
2. **After H20, the load check green on `main` for all four pages, or nothing goes to production.** Met ([run 51981365269](https://github.com/maxchichar/open-arbiter/actions/runs/51981365269)):

| Page | Own files | Main content (limit 2.5 s) | Usable (limit 5 s) | Assistant ready (limit 5 s) |
| --- | --- | --- | --- | --- |
| arbiter `/` | 62.8 of 80 KB | 0.85 s | 1.68 s | |
| Oja `/` | 87.1 of 95 KB | 1.58 s | 2.17 s | 3.50 s |
| Oja `/vendor.html` | 53.7 of 70 KB | 1.10 s | 1.95 s | |
| storefront `/` | 59.4 of 75 KB | 1.50 s | 3.70 s | the same: its assistant comes last |
