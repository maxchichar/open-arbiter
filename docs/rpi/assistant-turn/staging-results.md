# Staging run J0 to J17 ([the list](staging-commands.md)): done, passed

28 Dec 2026, 21:26 to 22:32 UTC, `D` = `fc8ad6b` (the merge of #78). Nothing was undone. Outputs, failed tries included, are outside the repository in `~/oa-evidence/staging-assistant-turn/`.

| Step | Result |
| --- | --- |
| J0 | Pass, after one CI job was run again. On `main`, `pages (oja)` had hit its 20-minute limit while the runner downloaded Ubuntu packages, before any test. The same tree had passed that job twice; run again, it passed |
| J1 to J3 | Pass: staging at `8fae1a1`, 222 events; the undo targets and both folder names as in the list |
| J4 to J7 | Oja `24c75aa5-2be1-4ed3-817b-10c699949b39` (files), then `30705b2a-a5ad-43b9-8295-7e3b788d4522`. 160 of 160 files as built; the old pages unchanged in between |
| J8 | Pass: eleven older receipts valid on the new page, 0 policy violations |
| J9 | Pass: the storefront's page untouched by Oja's deploys |
| J10 to J13 | Storefront `38466d38` (files), then `82538ef0`. 142 of 142 files as built; the old page unchanged in between |
| J14 | Pass in Chromium, Firefox and WebKit: a Google key gets `models/gemini-3.5-flash-lite`; only `GET`, nothing to Google |
| J15 | Pass: [cross-site](https://github.com/maxchichar/open-arbiter/actions/runs/52398532555) in three browsers with the §6 cases (X5b is the known gap), upstream's checker PASS without a real model; [load check](https://github.com/maxchichar/open-arbiter/actions/runs/52398566357) below |
| J16 | Pass: four simulated deals (`rct_EPlVkbRlveyZb0OG`, `rct_nTBl5Sdy8FAxAyaz`, `rct_jzv9Kt70QzigES5u`, `rct_I8knT4OiWlPnewaQ`), 0 policy violations. The chat's bid and purchase took five model calls each |
| J17 | Pass: full verify `ok`, 238 events (222 + 16); fifteen receipts as expected |

**The watcher:** Oja 35 visits with the old page, 17 with the new; the storefront 27 and 12. No file missing or of another version.

| Page | Own files | Main content (limit 2.5 s) | Usable (limit 5 s) | Assistant ready (limit 5 s) |
| --- | --- | --- | --- | --- |
| Oja `/` | 88.7 of 95 KB | 1.61 s | 2.21 s | 3.57 s |
| Oja `/vendor.html` | 53.8 of 70 KB | 1.12 s | 1.98 s | |
| storefront `/` | 59.7 of 75 KB | 1.50 s | 3.69 s | the same: its assistant comes last |
| arbiter `/` (not deployed) | 62.9 of 80 KB | 0.84 s | 1.67 s | |

## What didn't go as written

- **J5's header check failed once: a new file answered 404.** It was started seconds after the deploy, while both versions still answered; runbook R8 says to wait a minute first. After that minute, 40 of 40 reads of the file were right and the whole check passed. No live page used the file yet. The production list now says to wait before checking.
- **J15 was started before J13 had finished.** Both only read.
- **J14 failed twice because of the script written for it** (it waited for the wrong status line, then closed the settings instead of opening them), not because of the page.
- **The connection here dropped at times.** J3's dry runs, J8 and J10 were repeated for that. J10's failed deploy was repeated only after the deployment list showed no new version.

**Not shown by J0 to J17:** a real model. That is the owner's run, below.

## The owner's real-model run on staging Oja: passed

Reported as passed by the owner on 29 Dec 2026. Google AI Studio with the owner's own key, `models/gemini-3.5-flash-lite`. **The details are not confirmed:** in both reports of that day their fields were still open (`[N] s`, `[yes/no]`).

| Message | To confirm | Time |
| --- | --- | --- |
| Ask for a bid | offers shown? | not given |
| Accept | confirmation dialog shown? receipt verified? | not given |

- **Oddities:** not stated.
- **The 90 seconds:** the runtime stops a message at 90 s over all its model calls, so if both messages finished, each was inside that limit. How far inside isn't known without the times.
- **What it ran on:** on 29 Dec at about 00:20 UTC staging's Oja (160 of 160 files) and storefront (142 of 142) served exactly the files of `fc8ad6b`.
- **Not checked independently:** no receipt number was given, and the public audit checkpoint of that moment was from 27 December, before the run.
