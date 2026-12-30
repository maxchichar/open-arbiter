# Oja asks once more when the arbiter is busy (P7.8)

Tier: **critical** (it repeats a request that buys). Owner's approval: the backlog item of 29 Dec 2026, and that night's list. Red tests first. Not merged, not deployed.

## Research

- The arbiter answers 503 `busy` when a write lost the race for the audit log's head 12 times ([ADR 0003](../../decisions/0003-audit-chain-design.md)). The business rows and the log are one transaction, so **nothing of that request was written**.
- Asking again is safe for each of the three requests. A negotiation carries the hash of the page's own secret, so a repeat finds the one already made. Resolving returns the stored result. An offer can be accepted once: the database refuses a second.
- An unknown outcome is something else: a timeout, a platform's error page, `internal`. There the request may have gone through, so a purchase is never repeated.

**Measured on this machine,** with the real arbiter code, a database in memory and an artificial delay per database call; purchases at the same moment:

| At once | Delay per call | First answer `busy` | Still refused after one repeat (wait 250 to 750 ms) |
| --- | --- | --- | --- |
| 20 | 50 ms | 11 of 160 | 0 |
| 36 | 50 ms | 99 of 288 | 0 |
| 60 | 20 ms | 97 of 240 | 0 |
| 60 | 50 ms | 134 of 240 | 20 (8%) |
| 100 | 50 ms | 298 of 400 | 155 (39%) |

No round had a wrong number of receipts or a broken log. A longer wait (500 to 1,500 ms) made no difference up to 36 and little at 60 (12 instead of 20 refused). Real delays on Cloudflare weren't measured.

## What changes

- **`js/arbiter-client.js`:** after `busy`, and only then, the client waits a random 250 to 750 ms and sends the same request once more. A lost answer to a bid was already repeated once; the two share one limit, so **no request that changes something is sent more than twice**. After a second `busy` the visitor gets the arbiter's message, as today.
- **Stopping:** if the visitor or the runtime stops the action during the wait, nothing more is sent and the answer is the definite "busy". `site-actions.js` and `js/market.js` pass that signal for bids too; it ends only the wait, not a bid already sent.
- **A found gap, closed for `busy`:** when a bid's first answer was lost and the second was a refusal, the page dropped the secret, though the first may have made the negotiation. After `busy` it is now kept, and the same bid finds that negotiation again.
- The runtime's 90 seconds count model calls only, and an action may take 180 s, so at most two waits in a bid and one in a purchase fit.

**Unchanged:** the arbiter, the confirmation dialogs, the tool texts, the policy, `runtime/`, the storefront (it asks through Oja).

## Checks

| Check | Result |
| --- | --- |
| `red.txt` | 9 of 15 failed before the change; the 6 that passed protect what must stay |
| `green.txt` | all pass |
| `mutants.txt` | the client broken in 11 ways, each caught |
| `npm test` | 696 of 696 |
| `browser_check.py`, `design_check.py` (20 cases in each browser), the slow-network check, the quickstart page (15 of 15) | pass |
| A bid and a purchase on the page, the arbiter busy once for each (`design_check.py`, "busy arbiter") | Chromium, Firefox and WebKit: two requests each, one receipt; with the repeat taken out, all three notice |

## Left open

- The same gap for other refusals after a lost answer (`rate_limited_ip`, for example): the secret is still dropped, and the same terms may then be refused as already negotiated. Rare; not part of this item.
- `accept` over MCP or plain HTTP isn't repeated: those callers decide for themselves. The quickstart says so.
