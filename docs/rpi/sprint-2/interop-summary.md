# Spec §6 interoperability: what is shown, where, and by which run

**Tier:** critical (tests only; no product change). **Status:** 25 Dec 2026, on the deployed staging and production sites, and locally. Plan: `interop-proofs.md` (PR #49).

**How.** `sites/tundolari/tests/interop_check.py` drives the storefront calling Oja in a real browser. In each case one file a site serves is altered inside the test browser, and the output says which. The deployed sites are only read: no deal, no write, nothing published. The model is scripted.

| # | §6 check | Shown by | Where |
| --- | --- | --- | --- |
| 1 | Two-agent network and manifest on ordinary HTTPS | conformance, "2 agents" | staging and production (24 Dec, PR #48) |
| 2 | Runs with the published default router and model; the visitor's choice too | conformance P1, with a scripted model | **still open for a real model**: Otari journeys J1 to J3 and J10 |
| 3 | An internal agent and a grounded capability | browser check: steward → dealer → negotiate, accept | staging and production (24 Dec) |
| 4 | An exact named network from a second origin, after approval | two-site check; **X1**: a name Oja doesn't publish is refused, and no other network is loaded | X1: production, staging, local |
| 5 | The peer never gets the key and can't change the router | **X3** in every case: 0 requests to Oja with the key. **X2**: Oja names another router and model; every call still goes to the visitor's provider with the visitor's model | production, staging, local |
| 6 | Private context stays home unless a field is named | **X4**: two private fields, one allowed: Oja's read gets that one only. **X4n**: none allowed, none arrives. Neither value is in any model request, request to Oja's server, card or chat | production, staging, local |
| 7 | Failures stop with visible errors | **X5** invalid network, **X6** cycle, **X7** too many calls, **X8** origin not allowed, **X9** the site's own network invalid | production, staging, local |

| Run | Result | Evidence (`evidence/`) |
| --- | --- | --- |
| Staging, Chrome | 13 of 13 | `interop-staging-chromium.txt` |
| Staging, Firefox | 13 of 13 | `interop-staging-firefox.txt` |
| Staging, WebKit (GitHub's runner, run 51708169305) | 13 of 13 | `interop-staging-webkit-github.txt` |
| **Production, Chrome** (read-only) | 13 of 13 | `interop-production-2026-12-25/I2.txt` |
| **Production, Firefox** (read-only) | 13 of 13 | `interop-production-2026-12-25/I3.txt` |
| Local, Chrome and Firefox | 26 of 26 | `interop-local.txt` |
| Controls: each case with its protection broken in the served runtime | 12 of 12 fail, as they must | `interop-controls.txt` |

X5e (a network with no agents) has no control of its own; it goes through the same validation as X5.

## What the visitor sees

- **Invalid network, unpublished name, denied origin, too many calls:** the reason reaches the agent as text, and the developer trace shows it. The scripted model repeats it in the chat. A real model may shorten it.
- **Cycle:** the call back is never offered, so nobody is asked and nothing runs. The **only** sign is a trace row reading "COMPOSITION_SKIP", with no reason. This is the weakest of the visible errors.
- **The site's own network is invalid:** "The assistant could not load. You can still use the page directly.", and the page works.
- **Denied origin:** the consent card appears first and is refused after Allow. Nothing is sent to the peer.

## Known gap, not claimed as a pass

**X5b: two agents with one name.** The pinned runtime runs such a network and the last definition wins. Spec §3.1 says to reject "duplicate or missing agent references". Upstream's `main` (`183e406`) does the same, its build script accepts the file, and only its conformance check refuses it. This corrects the plan, which said the build script catches it. We don't edit `runtime/`. The check fails when this gap closes, so it can't be forgotten. On production only Firefox showed the gap itself ("the network ran"). Chrome got no answer in time, and the check then printed "KNOWN GAP" for any problem at all, so its Chrome line on production proves nothing about X5b. Every other recorded run says "the network ran".

**Fixed after that run (25 Dec):** only Oja's network running counts as the gap, only a refusal closes it, and anything else fails the check, no answer and a leaked key included. Three controls keep it so (`x5b-red.txt`, `x5b-green.txt`; the whole check and its controls: `x5b-full-local.txt`, `x5b-controls.txt`).

## First tries that failed

- `interop-staging-try1.txt`: X4 failed because the test cut Oja's answer at 200 characters; fixed. X2 got no answer in 30 seconds. It passed in all six later staging runs in Chrome. The cause is not known. A likely one is this connection's DNS server (`p2-owner-machine.md`).
- `interop-staging-firefox-try1.txt`: the test tool couldn't unpack a `zstd` response. A fault in the test, fixed.

## Next

- Before the Otari journeys: the DNS fix in `p2-owner-machine.md`.
