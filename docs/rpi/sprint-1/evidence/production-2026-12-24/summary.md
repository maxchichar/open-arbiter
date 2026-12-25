# Production, end of Sprint 1: run of 24 Dec 2026 (from `f4049b1`)

List: `docs/rpi/sprint-1/production-end-of-sprint-commands.md`, approved by the owner on 24 Dec (A4) with one addition, Q21b. Started on the owner's word at 22:16 UTC, held after Q8, continued on a second go at 22:26 UTC, finished at 22:43 UTC. Q27 ran at 23:02 UTC, and Q28 and Q29 at 02:12 UTC on 25 Dec. **Every step gave the result the list expects. Nothing was rolled back, and every state change ran once.**

| Step | Result |
| --- | --- |
| Q0, Q0b, Q0c | HEAD = origin/main = `f4049b1ea6b67aefa5a822aa9c6a012babdf20c9`, clean, CI green. Its staging build of Oja equals what staging serves as `05c0745e`: 63 of 63 files. The arbiter's code is the same as staging's |
| Q1, Q2 | rollback targets: Oja `17433496-6d69-4c4d-b627-e2cfb9202870`, arbiter `eb4b561f-48f9-4936-8cfd-f5c5967790ac`. No storefront deployment yet |
| Q3, Q3b, Q3c | `v0.1`, 3.0.0, 0004, 8 NGN items, 19 events; both old receipts pass; `test:m2` 23 of 23 |
| Q4, **Q5** | Oja deployed: `4e7f81ca-cd9b-4cdf-a7bf-f27977f2e0f3` |
| Q6, Q7, Q7b | files and headers equal the build; the old receipts are Valid on the new Oja (₦91,200 and ₦160,000); 0 CSP violations |
| Q8 | bookmark `00000028-00000000-0000514b-28292ffd01eb0a404217a986d24bab1e`, no findings, nothing applied. **Hold** |
| **Q9**, Q10 | own bookmark `00000029-00000000-0000514b-2479e6734d13b5e72925f7b7a9016b68`, then `0005_currency.sql` applied. `v0.1` healthy on the new schema, the catalogue identical |
| Q11, **Q12**, Q13 | arbiter deployed: `4f4c8fb8-6668-413b-8801-cb7d8581f61e`, git `f4049b1`, 4.0.0, 0005/0005, key `b737437804620e87` |
| Q14, Q14b | 19 events; the 8 items keep their values and gain `currency_decimals: 2`; the old receipts pass again |
| Q15, **Q16**, Q17 | the storefront's first deployment: Production, `main`, `f4049b1` |
| Q18, Q19, Q20 | files and headers equal the build. The storefront gets `get_market_state` and `verify_receipt`; its per-deploy address gets only the catalogue and is refused the rest |
| Q21 | the two-site check passes in Chromium and Firefox, 0 violations, no key sent to Oja. Conformance: PASS, with a warning (below) |
| Q21b, **Q22**, Q23 | `seed-keys.json` has the same hash before and after. One seller row and two listings written; a second pass writes nothing. 10 items |
| **Q24** | four simulated deals, both old receipts Valid, 0 CSP violations |
| Q25 | all six receipts pass the field check |
| Q26 | the chain verifies with 38 events (19 + 3 from the seed + 16 from the deals); health as in Q13 |
| Q27 | run 51682987784 on GitHub: production Oja PASS, "2 agents: oja_steward, oja_dealer" |
| Q28 | the night's checkpoint, made at 02:00:29 UTC on 25 Dec: 38 events, signed by `b737437804620e87`, linked to the checkpoint before it. The full verify passes, and the KV anchor is the same signed payload. Health as in Q13 |
| **Q29** | tag `v0.2` pushed, on `f4049b1`, the commit `/health` reports |

The tag was rehearsed first: `f4049b1`'s own 329 tests pass on the current migrations (`Q29-rehearsal-release-tests.txt`), which is what `test:m2` runs in CI now that the tag exists.

## The new receipts (Q25)

| Receipt | Version | Currency | `total_minor` | Amount |
| --- | --- | --- | --- | --- |
| `rct_VbApD2IV1acdoED_` | 2 | NGN, 2 decimals | 9120000 | ₦91,200 |
| `rct_KF7Qt8z4X2JKeTrT` | 2 | NGN, 2 decimals | 16000000 | ₦160,000 |
| `rct_teq9yHBcimqPq7mr` | 2 | USD, 2 decimals | 4224 | $42.24 |
| `rct_LkBAHAAlSPlyU8uZ` | 2 | USDC on Base, 6 decimals | 11840000 | 11.84 USDC |

All are signed by `b737437804620e87` under mechanism 4.0.0, and none has a `*_cents` field.

## Repeated reads

This machine's connection dropped several times. Only reads were affected, each passed on the repeat, and both outputs are kept (`*-try1-network.txt`): Q7, Q18's headers, Q19, Q20. A reachability check before Q21b also timed out, so Q21b and Q22 waited for ten good answers in a row; neither had started.

Q27's log was first saved empty (`Q27-conformance-try1-empty.txt`), and then from the workflow's staging job (`Q27-conformance-staging-job.txt`). `Q27-conformance.txt` is the production job.

## A conformance warning seen only from the owner's machine

Q21's conformance gives WARN on P2: "The page sent no model request in the real-request visit, after 3 visits." The second production run (`Q21-conformance-try2.txt`) and staging's storefront (`Q21-conformance-control-staging.txt`), checked from the same machine, give the same warning. On GitHub's runner, staging's storefront gave INFO on 24 Dec ("skipped", no key set), and so does production Oja in Q27. So the warning isn't specific to production. **Cause, found on 25 Dec:** that internet connection's DNS server never answers IPv6 questions for names without an IPv6 address, so the page's first request to Otari waits 10 seconds and the checker stops waiting. With IPv4-only lookups, staging's storefront gives INFO from the same machine (`docs/rpi/sprint-2/p2-owner-machine.md`, PR #52).

## What isn't here

- The deployment lists of Q1 and Q17 as printed: they name the account's author. The ids are above.
- The storefront's per-deploy address: withheld, because the list never publishes it. It is replaced in Q16, Q17 and Q20; the full id is in the owner's local copy.
- `$K/bookmarks.log` and the keys.

The floor-leak rule was run over these files, with every amount that could be a floor of any listing counted as a match (80 to 92% of the list price, the two export listings included). Every match is a list price, an offer total, an id, a duration or an event count.
