# Slice 4 on staging (24 Dec 2026)

Owner's approval: merge #28, then S0 to S13 of `../../s1.4-storefront-build.md`, with Oja's browser check after S6 and a bridge-sharing check after S8. Merged #28 as `17610ac`; ci run 51482283784 green on it. Every step from S4 on was saved by `scripts/save-output.mjs` with its exit status (the last line of each file). In these copies only the account id (one dashboard link in S8) is replaced, as `<account>`; there was no email in them. Nothing on production changed.

| Step | Record | Result |
| --- | --- | --- |
| S0 to S3 | run before the switch to `save-output.mjs`; their exit status, 0 each, was printed but not saved | clean main at `17610ac`; both Pages projects listed; no storefront deployment yet; staging Oja at `03764e1c-c10e-44ba-abb8-4762db2668f3` (the rollback target) |
| S4 Oja staging deploy | `S4-deploy-oja-staging.txt` | exit 0; version `6fbf2c80-a8ad-4a6d-b0aa-8bb71061c7f2`; one file changed (`js/config.js`) |
| S5 served config | `S5-oja-config-served.txt` | equal to the build: `BRIDGE_CALLERS = ["https://tundolari-foodstuff-staging.pages.dev"]` |
| S6 Oja headers | `S6-check-headers-oja-staging.txt` | every rule served |
| added: Oja browser check | `S6b-browser-oja-staging.txt`, `S6b-…-agent-calls.json` | BROWSER CHECK OK, 0 CSP violations; two simulated deals (`rct_o4x2X8dNosFwa8y6`, `rct_e9VUnR1TpKvLlOjF`) stay in staging's log |
| S7 storefront deploy | `S7-deploy-tundolari-staging.txt` | exit 0; 57 files and `_headers` uploaded |
| S8 deployments | `S8-pages-deployments.txt` | one: `ad76820a-eeff-492b-8ae8-a4d6daacc088`, Production, branch `main`, source `17610ac` |
| added: bridge sharing | `S8b-bridge-share.txt` (`sites/tundolari/tests/bridge_share_check.py`) | `https://tundolari-foodstuff-staging.pages.dev`: `get_market_state` and `verify_receipt`, and `rct_o4x2X8dNosFwa8y6` verifies against the pinned key. The per-deploy address `https://ad76820a.tundolari-foodstuff-staging.pages.dev`: `get_market_state` only, and `verify_receipt` is refused ("Action is not exposed to this caller.") |
| S9 served config | `S9-storefront-config-served.txt` | equal to the build |
| S10 storefront headers | `S10-check-headers-storefront.txt` | every rule served (Pages answers `.html` paths with a 308, and the CSP is on both); `_headers`, `environments.json`, `tests/` and an unknown path are 404 |
| S11 check_partner | `S11-check-partner.txt` | OK from `https://tundolari-foodstuff-staging.pages.dev` |
| S12 cross-site, run 51483943085 | `S12-*.txt` | Chrome, Firefox and WebKit: CROSS-SITE CHECK OK. The card names `oja-staging.openarbiter.workers.dev` before any request, Decline sends nothing, 0 of 29 requests to Oja carry the key or Authorization, 0 CSP violations. `check_site.mjs` on the storefront: PASS, P5 included |
| S13 conformance, run 51484259064 | `S13-*.txt` | staging Oja PASS, 2 agents; production PASS, 1 agent (unchanged) |

Undo, if wanted: U1 `(cd sites/oja && npx wrangler rollback 03764e1c-c10e-44ba-abb8-4762db2668f3 --env staging -m "undo slice 4" -y)`; U2 `npx wrangler pages deployment delete ad76820a-eeff-492b-8ae8-a4d6daacc088 --project-name tundolari-foodstuff-staging` (separate approval).
