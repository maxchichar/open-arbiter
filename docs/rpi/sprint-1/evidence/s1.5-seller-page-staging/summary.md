# Slice 5 on staging: Tundolari's seller_page (24 Dec 2026)

Owner's approval: merge #30, then V0 to V7 of `../../s1.5-seller-page-staging.md`; V8 skipped (V7 covers it). Merged #30 as `8e87422`; ci run 51487482198 green on it. Every step saved by `scripts/save-output.mjs`, unfiltered, with its exit status (all 0). Nothing on production changed.

| Step | Result |
| --- | --- |
| V0 | HEAD = origin/main = `8e87422`, clean, ci success |
| V1 | 8 items; all three sellers' `vendor_origin` = `https://oja-staging.openarbiter.workers.dev` |
| V2 | checkpoint `ok`, `last_seq` 119 |
| V3 seed | `floors: committed fixtures (local or staging)`; `seller page: tundolari-foodstuff -> https://tundolari-foodstuff-staging.pages.dev`; `sellers updated 1, unchanged 2; listings unchanged 8` (Tundolari Foodstuff `ven_22tunpjmMPcg4mcv` updated) |
| V4 | Tundolari Foodstuff's `vendor_origin` = `https://tundolari-foodstuff-staging.pages.dev`; the other two unchanged; the 8 items, list prices and delivery times unchanged |
| V5 | the same seed with `--expect-unchanged`: `sellers unchanged 3, listings unchanged 8` |
| V6 | `GET /v1/audit/verify?full=1`: `ok: true`, `done: true`, 120 events checked from genesis; the new `VENDOR_UPDATED` is seq 120, after V2's 119 |
| V7 | cross-site run 51487974885 on `8e87422`: Chrome, Firefox and WebKit CROSS-SITE CHECK OK (0 of 29 requests to Oja with a key or Authorization, 0 CSP violations); `check_site.mjs` on the storefront PASS |

Undo (separate approval): the V3 seed without `--seller-origin`, then V4.
