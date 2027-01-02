# The red-team fixes on production: done

P0 to P17 of the [list](production-commands.md), 23:19 to 23:56 UTC on 1 Jan 2027, from `50dc84aa` (#92 to #95). Approval: the owner's message of that night. Every step gave what the list expects; nothing was undone. Outputs: `~/oa-evidence/red-team-production/`.

| Site | Before, the undo target | First step, files only | Second step, **live** |
| --- | --- | --- | --- |
| Arbiter | `493fbcfa-15d4-4950-8c67-b97957a6a4e3` | `81426de4-3acd-4611-80c1-082ae1f1ed38` | `f8c22523-ef32-4648-bf1e-f55238138760` |
| Oja | `8e4d630b-bf7b-4351-abb5-c890db9b7ee3` | `97841051-9bbb-4f45-8b12-fc16d6526007` | `03754f15-e0fc-4f60-b4ca-eba26c83dace` |
| Storefront (Pages) | `8f391c44-ae9f-4037-b434-00cb5d907a24` | `de08d174-c326-430c-bb69-5f98cc47d7bd` | `02fb1735-ae11-4dbe-b078-73ccfbd99ce3` |

Undo, only with the owner's approval: to the first step's version, then to the one before. The storefront in the Cloudflare dashboard.

## The deploys

- **After each first step:** the old pages byte for byte, every file as built, every header rule served.
- **The arbiter's second step:** 30 of 30 reads the same page, and healthy.
- **Oja's second step:** 27 visits watched, 13 the old pages and 14 the new ones; none unfinished, no file missing or of another version.
- **The storefront's second step:** 24 visits, 12 and 12; the same.
- **End state:** every file as built (arbiter 13, Oja 161, storefront 143, and the pages three times in a row), every header rule served.
- **The connection check held P10 back once,** from 23:32 to 23:41 UTC, with Oja on its first step. No deploy was tried in that time.

## The cases

| Case | Result |
| --- | --- |
| P5: 25 bids on invented items, the same over MCP, 60 KB of made-up sellers | all refused (`422 item_unavailable`) |
| P5: bad input to the API and 19 kinds to `/mcp` | every `/mcp` refusal is a JSON-RPC error; no 500 |
| P16: the bid box at 390 × 844 and 390 × 664, in Chromium, Firefox and WebKit | both buttons in view, no text below them, three kinds of goods named; declined, nothing is sent |
| P16: the link in the storefront's answer | opens Oja, in all three |
| After the run, as the owner asked: an invented item once over the API and once over MCP, and 15 kinds of bad MCP input without any other bid | both bids refused, all JSON-RPC |
| P17: four receipts, one per mechanism and currency | valid |
| P17: load check and conformance on GitHub's runner | pass |

- **Log:** `ok` and 72 events before, after P5, in P17 and after the last cases. No bid and no deal was written.
- **Stock:** not changed; the lowest listing had 195.

## Not shown on production

- The IPv6 /64 rule on a real IPv6 connection: P6.10 in the [production plan](../../production-plan.md), after the submission.
- The request limit, a lost answer, and the purchase box: shown on [staging](staging-results.md). They need a burst or a real bid.
- The `-32603` answer to a message that fails unexpectedly: a unit test only.
