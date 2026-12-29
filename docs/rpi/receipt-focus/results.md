# Oja on staging, K0 to K11 ([the list](commands.md)): done

29 Dec 2026, 22:33 to 23:22 UTC, from `D` = `8a5ba8445cba3c979aa3ae56ced36cae73d0f3cd` (#83, #81, #84 and #85 merged), approval A6. **Staging's Oja now has the focus on the receipt and the one more try when the arbiter is busy.** Nothing was undone. Production's Oja is unchanged: L0 to L10 wait for the owner. Outputs are kept outside the repository, in `~/oa-evidence/oja-focus-busy/`.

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

## The Firefox half of K8 was run twice

**What happened.** The first try stopped after 6 checks: opening the market for the second time, the item cards weren't there within 20 s.

**Checked before repeating:** it had not asked for any offers. The only new deal in the log was Chromium's (same item, delivery time and receipt number). The page then opened in Firefox 12 times out of 12, with no failed or refused request.

**The second try** passed, so K8 made two deals, as listed. The likely cause is the connection, which had dropped often that evening. **That isn't proven:** the check keeps no list of failed requests. Both outputs are kept (`K8-firefox-try1.txt`).

## Other repeats, reads only

K6's headers check timed out twice before it had checked anything, then passed.

## Not shown

- The arbiter really being busy on a deployed site.
- A real model with this version, and a real screen reader.
