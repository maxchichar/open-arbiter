# Staging: receipts with `total_minor`, run of 24 Dec 2026 (from `305ab87`)

List: `docs/rpi/receipt-minor/staging-commands.md` (T0 to T15), approved by the owner on 24 Dec. Run 20:26 to 20:36 UTC. Every step is saved here with its exit status, except the deployment lists of T1 (their output names the account's author).

| Step | Result |
| --- | --- |
| T0 | HEAD = origin/main = `305ab870c369001ab72c6dc07a1ba62a882223cf` (#43's merge commit), clean, CI run 51661137368 success |
| T1 | arbiter git `243b99c`, 4.0.0, 0005/0005, kid `07b28474641bdfb3`. Rollback targets: arbiter `34f9c62b-cbf2-4fe8-9bbd-bd89db33735c`, Oja `beccc67b-764b-4251-b129-974d737d859a`. The two deployment lists first failed on the network and were read again |
| T2 | 10 items; checkpoint `ok`; verify `ok`, `done`, 158 events |
| T3 | the three version 1 receipts pass: the baseline |
| T4a, T4 | config, manifest and `_headers` agree; staging Oja version `71a2fcf5-a225-4587-81f4-5af8e69d5469` |
| T5 | five files equal to the build; every header rule served |
| T6 | the three version 1 and four early version 2 receipts Valid with their amounts; 0 CSP violations; no deal. The first try failed because the scripted model was not running (`T6-try1-no-scripted-llm.txt`) |
| T7, T8 | bindings as in the last run; staging arbiter version `9fe4a278-80a2-48c3-ac15-56fd831b164c` |
| T9 | ok; git = `305ab87…` (no `-dirty`), 4.0.0, 0005/0005, same kid; verify 158 events; checkpoint `ok` |
| T10 | **exit 1, in its last part, after all four deals.** The seven earlier receipts Valid; four deals with receipts, listed below; 0 violations up to there. Then the "Connect with Otari" part, which makes no deal and uses a mocked host, timed out after 15 s. That code did not change in this deploy, and the connection was slow (5.6 s for one connect just after). The part was run again alone, without the deal steps: US and EU both pass, 0 violations, exit 0 (`T10b-connect-part-only.txt`). The full check was not repeated, because it would have made four more deals |
| T11 | the four new receipts pass the field check, below |
| T12 | the three version 1 receipts pass again |
| T13 | an early version 2 receipt fails the field check with exit 1, as it should: it has `total_cents` |
| T14 | verify `ok`, `done`, 174 events (158 + 16) |
| T15 | conformance run 51662504795 and two-site run 51662521609: success (Chromium, Firefox, WebKit) |

T11, T12 and T13 each lost a connection on their first try (exit 3, "could not be read"). Those outputs are the `-network` files; the repeats are the results above.

## The new receipts (T11)

| Field | `rct_Gc0W1SxVKdIS5dN0` | `rct_jcPK4ewXyFW_uCBH` | `rct_bPEzbImgCzTgcvPQ`, `rct_MOdT7V1KjbnnS3qR` |
| --- | --- | --- | --- |
| `version` | 2 | 2 | 2 |
| `currency` | USD | USDC | NGN |
| `currency_id` | `iso4217:USD` | `eip155:8453/erc20:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `iso4217:NGN` |
| `currency_decimals` | 2 | 6 | 2 |
| `total_minor` | 4224 ($42.24) | 11680000 (11.68 USDC) | 9440000 (₦94,400) and 16320000 (₦163,200) |
| `list_total_minor` | 4500 | 12500000 | 10000000 and 19000000 |

None has a field ending in `_cents`. Each signature is valid with the pinned key `07b28474641bdfb3`.

Nothing was rolled back. Nothing on production changed.
