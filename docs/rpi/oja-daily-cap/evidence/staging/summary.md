# Staging: Oja from `2c6d6aa` (#46's merge commit), run of 24 Dec 2026

The staging step of `docs/rpi/sprint-1/production-end-of-sprint-commands.md` ("Before the run", item 4), approved by the owner on 24 Dec. Run 21:20 to 21:23 UTC. Oja only: no arbiter deploy, no deal.

| Step | Result |
| --- | --- |
| S0 | a clean checkout of `2c6d6aa2eb63470cd1c6b8e308205b79b7d151e6`; CI run 51664561507 success (merging #44 had cancelled it, so it was run again). Rollback target: Oja `71a2fcf5-a225-4587-81f4-5af8e69d5469` (read, not saved: that output names the account's author) |
| S1 | dry run: config, manifest and `_headers` agree; `NEGOTIATIONS_PER_ITEM_PER_DAY` is 20; `BRIDGE_CALLERS` is exactly the staging storefront |
| S2 | staging Oja version `05c0745e-b85a-4c4f-901b-62be7a74fd4f` |
| S3 | five served files equal to the build, `js/config.js` and `js/market.js` among them; every header rule served |
| S4 | seven receipts Valid with their amounts: the three version 1, and T10's four version 2 with `total_minor`; 0 CSP violations; nothing negotiated |
| S5 | two-site run 51669118595 on `4a7500c` (`main`; only docs differ from `2c6d6aa`): success in Chromium, Firefox and WebKit, and the storefront's conformance |

Nothing was rolled back. Nothing on production changed.
