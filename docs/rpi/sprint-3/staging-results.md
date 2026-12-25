# Staging: the arbiter's public page, results of Y0 to Y13

**25 Dec 2026, 21:26 to 22:23 UTC, from `0252a99` (the merge of #64). Every step ended as expected.** Staging now runs version `41204d2e-e28c-4e85-8456-7c44de778bb2` with the page. The list: [`staging-commands.md`](staging-commands.md).

| Step | Result |
| --- | --- |
| Y0, Y1 | `C` = `0252a99`, clean, CI green, built files match; staging on `fe206787`, git `eb4fec7`, 4.0.0, 0005/0005, kid `07b28474641bdfb3` |
| Y2 | JSON at the root, 2 keys (one retired), 10 items; log `ok`, `done`, **190 events**. That is 16 more than at the end of the last run's R8: the four deals of its R9 |
| Y3 | Builds; the only new binding is `ASSETS`; 14 entries read |
| Y4, Y5 | Version `22ee4a1b`, git `0252a99`, the same key and schema |
| Y6 | What programs read at the root, the key set and the catalogue: byte for byte as before |
| Y7 | Every header rule served; the 8 private or unpublished addresses answer 404 |
| Y8, Y9 | 9 of 9 in each of Chromium, Firefox and WebKit: three real receipts valid (one by the retired key), altered copies refused, the checkpoint checked, 0 policy violations |
| Y10 | Within every limit: main content after 1.6 s, usable after 2.6 s. The check's size of 39 KB was too low (see below); measured directly, the files are 71.8 KB of 80 KB |
| Y11 | **The undo works:** back on `fe206787`, JSON at the root, 404 for the page's files |
| Y12 | Deployed again: `41204d2e`, health and every header rule as before |
| Y13 | Log `ok`, `done`, still 190 events with the same last hash; three receipts valid |

## What to know before production

- **For a few seconds after a deploy or an undo, both versions answer.** During Y11 one read got the page from the new version while its script already came from the old one, as a 404. A visitor in that moment can see the page without its style; reloading fixes it. In production, wait until `/health` shows the new version three times in a row before judging anything.
- **The size check counted some files as 0 bytes** on a live page. Fixed since; the corrected sizes are in [the design record](../design-overhaul/oja.md#correction-the-sizes-in-these-records).

## Repeated steps

This computer's connection lost up to 25% of its packets that evening, to every host. These steps were repeated after a lost connection or a timeout, as the list allows: Y7 (3 failed tries), Y8 (5), Y10, Y12's header check and one of Y13's receipts. Every finished try's output is kept; two waiting or unfinished passes of Y8 were stopped and left none. **Y11 is a deploy step, so not covered by that rule:** its first try timed out while still reading the current deployment. It was repeated only after `/health` showed that nothing had changed.

Outputs: `~/oa-evidence/staging-page/` on the owner's computer.
