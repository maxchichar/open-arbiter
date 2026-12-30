# Oja on staging and production, K0 to K11 and L0 to L10 ([the list](commands.md)): done

Production is [below](#production-l0-to-l10): done, with one gap in the evidence, at L5.

## Staging, K0 to K11

29 Dec 2026, 22:33 to 23:22 UTC, from `D` = `8a5ba8445cba3c979aa3ae56ced36cae73d0f3cd` (#83, #81, #84 and #85 merged), approval A6. **Staging's Oja now has the focus on the receipt and the one more try when the arbiter is busy.** Nothing was undone. Outputs are kept outside the repository, in `~/oa-evidence/oja-focus-busy/`.

| Before | K3, files first | K5, the new page |
| --- | --- | --- |
| `30705b2a-a5ad-43b9-8295-7e3b788d4522` | `2e06b588-8712-4df6-9a12-06da210d9a0c` | `feddc331-2abe-4487-b95a-7de1f9ef047e` |

| Step | Result |
| --- | --- |
| K0 to K2 | clean, green, 0 advisories; 270 events; the new folder as listed; no production value in the build |
| K4 | the old pages byte for byte the same; 161 of 161 other files as built; no finding |
| K5 | 24 visits during the change, 12 with each page: 0 files missing or of another version |
| K6 | 161 of 161 files as built; no finding |
| K7 | the fifteen earlier receipts valid; 0 policy violations |
| K8 | Chromium 32 of 32, Firefox 26 of 26 (second try, below): the focus goes to the receipt, which has a name and a visible outline; it is announced once, also after 65 s |
| K9 | four deals, each receipt valid; exactly five model calls for the chat's bid and five for its purchase; 0 policy violations |
| K10 | all three green. Cross-site and §6 in three browsers, X5b being the known gap; Oja's page 89.5 of 95 KB, usable after 2.2 s on 3G; the conformance check green on staging and production (it skips the real model) |
| K11 | 294 events (`n + 24`), the chain verifies; the six new receipts valid |

### The Firefox half of K8 was run twice

**What happened.** The first try stopped after 6 checks: opening the market for the second time, the item cards weren't there within 20 s.

**Checked before repeating:** it had not asked for any offers. The only new deal in the log was Chromium's (same item, delivery time and receipt number). The page then opened in Firefox 12 times out of 12, with no failed or refused request.

**The second try** passed, so K8 made two deals, as listed. The likely cause is the connection, which had dropped often that evening. **That isn't proven:** the check keeps no list of failed requests. Both outputs are kept (`K8-firefox-try1.txt`).

### Other repeats, reads only

K6's headers check timed out twice before it had checked anything, then passed.

## Production, L0 to L10

29 Dec 2026, 23:27 to 23:43 UTC, from the same `D`, approval A7 (L0 to L10, L8 included). **Production's Oja now has both changes too.** Nothing was undone.

| Before | L3, files first | L5, the new page |
| --- | --- | --- |
| `41273f1d-17f5-4544-96eb-80d6d143ce7b` | `536ccc73-998e-48ef-8709-0dbf5c6d57b1` | `66542367-41b1-4a9a-8ffe-3a38c5d281bd` |

| Step | Result |
| --- | --- |
| L0 to L2 | clean, green, 0 vulnerabilities; staging still serves `D`; 52 events; the new folder as listed; no staging value in the build |
| L4 | the old pages byte for byte the same; 161 of 161 other files as built; no finding |
| L5 | deployed. **The watcher gave no result** (below) |
| L6 | both pages and 161 of 161 other files as built; no finding |
| L7 | the six earlier receipts valid; 0 policy violations |
| L8 | 32 of 32 in Chromium; one simulated deal, 1 bag of garri for ₦45,600, receipt `rct_-9veHsIx_WD1Twxx`, events 53 to 56 |
| L9 | the pages within their sizes and times (Oja 89.1 of 95 KB, usable after 2.2 s on 3G); Oja and the storefront pass the conformance check, which skips the real model; the storefront calls Oja in three browsers |
| L10 | 56 events (`n + 4`), the chain verifies; seven of seven receipts valid |

### The gap: L5's watcher gave no result

**What happened.** The run had put a time limit of 115 seconds around `check-served.mjs --watch`. On a slow connection that was too short: the watcher was cut off (exit 124). It printed only at its end, so nothing of what it saw is left. The same limit had been enough on staging.

**Not known:** whether a visitor got a missing file, or one of another version, while the new page came. The change can't be watched again.

**Known:** before the change, both versions' files were served as built (L4). After it, both pages and every file were as built (L6).

**The owner's decision (30 Dec):** the run stopped at L5. L5 is accepted without the watcher's result, on the basis of L4 and L6; the gap is recorded here.

**So that it can't happen again:** the watcher now prints each finding as it happens and a running summary, and runbook R8 says to run it without an outer time limit ([record](../watcher-reports/README.md)).

### Reads that weren't on the list

The number of events just before L8, and the new records' kinds after it.

## Not shown

- The arbiter really being busy on a deployed site.
- A real model with this version, and a real screen reader.
