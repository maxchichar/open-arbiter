# Staging: Oja (3b), the arbiter (3a), then the export listings, run of 24 Dec 2026 (from `243b99c`)

List: `docs/rpi/multi-currency/staging-3ab-commands.md` (N0 to N18), approved by the owner on 24 Dec. Run 18:44 to 18:53 UTC. Every step is saved here with its exit status, except the deployment lists of N1 (their output names the account's author).

| Step | Result |
| --- | --- |
| N0 | HEAD = origin/main = `243b99c74136db1e6a5501c9b58d04cd8e2dfa54` (#41's merge commit; #40 is in it, so its refusal messages ship with Oja), clean, CI run 51646012581 success |
| N1 | arbiter `136d09d4-1ef8-465d-aa96-cd0bdcd50002`, git `72509ca`, 4.0.0, 0005/0005, kid `07b28474641bdfb3`. Rollback targets: arbiter `136d09d4-…`, Oja `6fbf2c80-a8ad-4a6d-b0aa-8bb71061c7f2` |
| N2 | 8 items, 3 sellers, all NGN; checkpoint `ok`; verify `ok`, `done`, 132 events |
| N3 | folder ends at 0005. The first remote read failed on the network ("fetch failed", `N3-list.txt`); the read-only retry: no migrations to apply |
| N4a | config, manifest and `_headers` agree; `BRIDGE_CALLERS` is exactly the staging storefront |
| N4 | staging Oja version `beccc67b-764b-4251-b129-974d737d859a` |
| N5 | five files equal to the build; every header rule served |
| N6 | the three earlier receipts Valid (3.0.0 with the retired key, 3.0.0, 4.0.0); 0 CSP violations; no deal. The first try stopped before opening the site: no Playwright on this machine (`N6-try1-no-playwright.txt`) |
| N7 | OK, 0 violations. Manual garri ×2 within 1054 h: ₦94,400 and ₦96,000, `rct_uNFz1PVWZpZg3Id4`. Agent rice ×2 within 1000 h: ₦163,200, ₦166,400 and ₦169,600, `rct_36FoTB-lyRijQ-3F`. USD and USDC skipped (not listed yet) |
| N8 | both: version 1, NGN, mechanism 4.0.0, key `07b28474641bdfb3` |
| N9 | builds; bindings as in staging-0005 M7 |
| N10 | staging arbiter version `34f9c62b-cbf2-4fe8-9bbd-bd89db33735c` |
| N11 | ok; git = `243b99c…` (no `-dirty`), 4.0.0, 0005/0005, kid `07b28474641bdfb3`, `schema: ok` |
| N12 | verify `ok`, `done`, 140 events (132 + 8); checkpoint `ok` |
| N13 | 2 listings created, 8 unchanged; 3 sellers unchanged |
| N14 | nothing written; 10 items. The 8 NGN items keep every value and gain slice 3a's `currency_decimals: 2`. New: sesame USD 45.00 and shea butter USDC 12.50, both Okapemi, "(export price)" |
| N15 | OK, 0 violations. Five earlier receipts Valid. NGN as in N7 (`rct_4zu8Jmy-WZbUNbpd`, `rct_rdTmGnhM9rFyBKrR`); USD `$42.24` (`rct_aa_hUl4hpBW9bw7e`); USDC `11.68 USDC` (`rct_bgfAGGLIqPrC8Q_H`) |
| N16 | all four receipts version 2, fields below; verify `ok`, `done`, 158 events (140 + 18) |
| N17 | run 51647233170 success: staging "2 agents: oja_steward, oja_dealer", PASS; production "1 agent: oja_steward", PASS (unchanged) |
| N18 | run 51647239859 success: Chromium, Firefox, WebKit and the storefront's conformance. The first `gh run watch` lost its connection (exit 1, "connection reset by peer", `N18-cross-site.txt`); watching the same run again exited 0. The log does not print an item count; N14 shows the 10 items |

## Version 2 receipts (N16)

| Field | `rct_aa_hUl4hpBW9bw7e` | `rct_bgfAGGLIqPrC8Q_H` | the two NGN receipts |
| --- | --- | --- | --- |
| `version` | 2 | 2 | 2 |
| `currency` | USD | USDC | NGN |
| `currency_id` | `iso4217:USD` | `eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `iso4217:NGN` |
| `currency_decimals` | 2 | 6 | 2 |
| `total_cents` | 4224 | 11680000 | 9440000 and 16320000 |
| `list_total_cents` | 4500 | 12500000 | 10000000 and 19000000 |
| `mechanism.version` | 4.0.0 | 4.0.0 | 4.0.0 |
| `key_id` | `07b28474641bdfb3` | `07b28474641bdfb3` | `07b28474641bdfb3` |

In each, `currency_id` and `currency_decimals` also equal the receipt's own `mechanism.currencies` entry. The page checked each signature against the pinned key (N15).

Local setup: Playwright 1.65.2 in a scratch venv. `sites/oja/tests/requirements.txt` pins greenlet's CPython 3.12 wheel and this machine has 3.14, so the scratch copy named the 3.14 wheel's hash, checked against PyPI's published one. The repo's file is unchanged.

Nothing was rolled back. Nothing on production changed.
