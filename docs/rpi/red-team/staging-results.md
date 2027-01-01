# The red-team fixes on staging

Two runs on 1 Jan 2027. **What is live now is the [second run](#the-second-run-94-and-95).**

## The first run: #92 and #93

18:02 to 18:44 UTC, from `c2aa7ee2` (#92 and #93 merged, CI green). Approval: the owner's message of that evening. Nothing was undone. Production got reads only. Outputs and pictures: `~/oa-evidence/red-team-staging/`; the scripts of the cases: `~/oa-evidence/red-team/`.

| Site | Before, the undo target | First step, files only | Second step |
| --- | --- | --- | --- |
| Arbiter | `96cefef2-f286-4447-8f96-601a4873c33e` | `02878728-d2c7-4d67-a81d-86ba7e2438be` | `8cf50802-7e48-4db7-8808-2c4b1f81a3bf` |
| Oja | `feddc331-2abe-4487-b95a-7de1f9ef047e` | `c13fb3a9-f471-4e2c-adc2-9a57b72cb3b6` | `5f9527e9-e677-46d6-8079-1eac0910dc55` |
| Storefront (Pages) | `82538ef0-b635-4fa3-8c69-10973f768722` | `30ef61d5-26b6-4e2c-9aa3-164e209d8fbe` | `39d8f74d-32c3-44a6-96d6-2da679dd380f` |

**Undo**, only with the owner's approval, one step at a time and never past the first step's version in one go: `npx wrangler rollback <version> --env staging -m "undo" -y` in `arbiter/` or `sites/oja/`; the storefront in the Cloudflare dashboard. The database needs nothing.

### The deploys

- Both PRs combined, before the second merge: 780 of 780 unit tests. `main` is that tree.
- After each first step, 60 s later: the old pages byte for byte, every new file as built, every header rule served.
- **Oja and the storefront, second step, watched:** 24 and 21 visits during the change, 0 files missing or of another version.
- **The arbiter's page doesn't change,** so the watch has nothing to see. Instead the page and `/health` were read through the change: 33 of 33 the same page, and healthy.
- At the end every file is as built and every header rule is served, on all three.

### The red-team cases again

The cases that write nothing were first run on the old version. They failed there, as they should.

| Found on 1 Jan | On staging now |
| --- | --- |
| Bids on invented items had no cap | 25 of 25 refused, `422 item_unavailable`, also over MCP. Nothing written: the log grew only by the one real bid |
| Each IPv6 address was a new buyer | **Proven on a local Worker of the same commit only, which the owner accepted on 1 Jan 2027:** neither this machine nor GitHub's runners have IPv6, and Cloudflare sets the caller's address itself. The test from a host with IPv6 is P6.10 in the [production plan](../../production-plan.md), after the submission. One /64: 1 of 25 equal bids made, 20 of 25 different ones (the cap), 100 of 130 requests. IPv4 counts by address |
| A padded seller list made an old bid look new | The same seller twice or five times: `409 identical_terms`. Beside a made-up seller, or 60 KB of them: refused, `422`, nothing written |
| Malformed MCP input gave 500, and a batch lost a bid's token | No 500 in 13 cases. One batch with a bid, two bad messages and `null`: the token arrived, each bad message has its own error |
| Phone: both buttons of the bid's box out of sight | In view at 390 × 844 and 390 × 664, in Chromium, Firefox and WebKit |
| The box named one kind of rice | It names all three |
| The storefront's answer had no link | Oja's address is a link, and pressing it opens Oja, in three browsers |
| After a lost answer the page stayed at "unknown" | In three browsers, with a real purchase whose answer was dropped and the arbiter away for 40 s: 5 to 19 s after it was back, the page said "went through after all" and showed the verified receipt. The purchase was sent once |
| After too many requests, no market and a false alarm about the log | A real burst (140 reads, 37 refused): the next visitor reads "too many requests"; the checkpoint "could not be loaded"; the market came by itself after 60 s |

Also: the whole video path once on desktop and phone (Chromium), the storefront asking Oja and the spec §6 cases in three browsers (X5b is the known gap), upstream's conformance check, and the load check (arbiter 78.7 of 80 KB, Oja 90.3 of 95, storefront 60.9 of 75).

**Written to staging:** 22 events (322 to 344, all verified): one bid that nobody accepted (2) and five deals (20). Five receipts, all valid offline. Seven bags of rice.

### Found on the way

- **`/mcp` still refuses some requests in the REST form** (a body that isn't JSON, a batch that is too long, the request limit), and one message that fails unexpectedly outside a batch is still a plain 500. The owner had asked for JSON-RPC errors: #94, in the second run.
- **On a phone, a strip of cut-off text shows below the box's two buttons.** They can be read and pressed. From #93; #95, in the second run.
- **"Allow" on the storefront took 7 to 24 s from the owner's machine.** It is the connection: production, with the old version, took 9 to 19 s at the same time, and GitHub's runner about 1 s. It makes 35 requests, most of them one after another.

## The second run: #94 and #95

19:11 to 22:26 UTC on 1 Jan 2027, most of it waiting for a steady connection, from `50dc84aa` (#94 and #95 merged, CI green). Approval: the owner's message of that evening. Outputs: `~/oa-evidence/red-team-staging-2/`.

| Site | Before, the undo target | First step, files only | Second step |
| --- | --- | --- | --- |
| Arbiter | `8cf50802-7e48-4db7-8808-2c4b1f81a3bf` | `32c882ec-01c8-4b79-b61f-5243ccb33cd2` | `815dd255-ea8a-4af4-bfc1-431c1927ad1a`, **live** |
| Storefront (Pages) | `39d8f74d-32c3-44a6-96d6-2da679dd380f` | `00d4dc2c-5890-4085-a3a8-eb0b1fc8e526` | `fc2bced8-53ff-40b2-9be9-f0cf7b01643e`, **live** |
| Oja | `5f9527e9-e677-46d6-8079-1eac0910dc55` | `2181407d-bea2-46f5-a08a-f2de7c9cec94` | `a3ec31ed-c477-42c0-a5cd-03956a212c73`, **live** |

Undo as in the first run: to the first step's version, then to the one before.

- After each first step: the old pages byte for byte, every new file as built, every header rule served, on all three.
- **The arbiter, second step:** 32 of 32 reads the same page, and healthy. Afterwards every file is as built.
- **Oja, second step:** it took three tries. The connection dropped during the first (the upload timed out) and the second (it stopped before the upload); after the first the version list showed that nothing had come, and before the third that the first step's version was still live. The third, at 22:12 UTC: 24 visits watched, 12 the old page and 12 the new one, no file missing or of another version.
- **The storefront, second step: its changeover was not watched.** It went out while the connection dropped, and the watch finished none of its 237 visits. What is shown is the end state.
- **End state, all three:** every file as built (arbiter 13, Oja 161, storefront 144, and the pages three times in a row), every header rule served.
- **Locally, at the same commit:** the address rules (IPv6 and IPv4) and all 20 MCP error cases pass on a real Worker.

### The cases again, on staging

| Case | On `c2aa7ee2`, before | On `50dc84aa` |
| --- | --- | --- |
| 20 kinds of bad input to `/mcp`, the request limit among them | 5 answered in the REST form: not JSON, an empty body, 70 KB, 21 messages, two bids in one batch | all 20 pass; the five are JSON-RPC errors (`-32700` or `-32600`) with the HTTP status as before |
| The bid and the purchase box on a phone (390 px wide, 844, 664 and for the purchase 560 high), in Chromium, Firefox and WebKit | the bid box in WebKit: text below the buttons at both heights | no text below the buttons and both in view, in all three; declined, nothing is sent |
| The bid rules of #92: 25 invented items, a batch with one bid and bad messages, the same terms in other spellings | passed in the first run | pass |
| The link in the storefront's answer | passed in the first run | passes in all three browsers |

- **Not shown on staging:** the `-32603` answer to a single message that fails unexpectedly. No input from outside is known to cause it; a unit test does.
- **Not repeated:** the lost answer and the request limit on Oja's page. They passed in the first run, and #94 and #95 don't touch that code.
- **Log:** 8 events added by four bids, no deal: 344 before, 352 after, and the full verify is `ok`.
- **GitHub's runner, on `50dc84aa`:** CI and the load check on staging pass; cross-site passes in all three browsers, and the conformance check with it.

### Found on the way, second run

- **The seller page can log an uncaught error when a visitor leaves it at once.** `sites/oja/js/vendor.js` catches a failed `/health` read, but not a break in the middle of its answer. It failed one of two `pages (oja)` runs on `91a4001` (WebKit, "too many requests", which opens the seller page first), a commit with documents only. Reproduced with a server that holds the answer's second half: 5 of 5 visits in WebKit and in Firefox, 0 of 5 in Chromium. The next page isn't affected. The code is from 27 Nov 2026 and is on production already, so it doesn't hold this release back. Fix proposed for later: one `catch` for the whole read, with a test that holds the answer.
