# A bid names something real, and one network is one caller

Tier: critical (`arbiter/src/`). Found in the red-team pass of 1 Jan 2027, on a local copy. Nothing was tried on staging or production.

**What was wrong**

1. **Bids on invented items had no limit.** The daily cap is per item, and a bid on an item that nobody lists was written like any other. One address could send 60 in a row; only the 100 requests a minute held it back. Each bid writes 8 database rows (the mandate with 4 indexes, the event with 2), so one address uses up D1's 100,000 free rows a day in about two hours, and then every query fails until 00:00 UTC. `vendor_ids` could carry 60 KB of text, which takes about 0.19 MB with its index: about 2,700 such bids, under half an hour, fill a free database (500 MB), and that doesn't heal by itself. These times are calculated from the local measurements.
2. **Each IPv6 address was another buyer.** A home or a phone has a whole /64 to itself. 25 of 25 bids with the same terms went through from one /64, so neither the daily cap nor the request limit meant anything there, and one person could empty the demo stock. The README named IPv6 rotation as a limit; this closes the easy form of it.
3. **Padding made an old bid look new.** The same seller named twice, or beside a made-up one, got past `identical_terms`. Prices stayed within the published bound (each floor still had one whole price step of room after 360 bids), so this cost load, not privacy.
4. **Bad input gave `500 internal`:** `null` as a body, and missing or wrong-typed arguments over MCP. In a batch, one such message threw away the other answers, and with them the `buyer_token` of a bid, which is given only once.
5. **A message without an id was run:** its bid's token and its purchase's receipt went to nobody.

**What changes**

- A bid on an item nobody lists, or naming a seller that doesn't list it in that currency, is `422 item_unavailable`. Nothing is written and it doesn't count against the cap. A seller named twice counts once.
- The buyer key and the request limit use the IPv4 address or the IPv6 /64 (`callerNetwork`).
- A body is counted as it arrives, not only by its length header. Cloudflare adds that header itself (staging refused 200 KB sent in pieces), so this matters for other hosts and for local runs.
- A body that is no object, and wrong-typed arguments, are `invalid` and say which field. In a batch each message has its own answer; a broken one is `-32603`, and the log still has its fingerprint.
- A message without an id gets no answer and runs nothing.

**What stays:** the mechanism, prices, receipts, the leakage bound and the database (no migration). A bid written before can still be retried, resolved and bought. No deploy of Oja or the storefront is needed.

**Choices**

- **Refused, not "no agreement".** An invented item used to end as "no agreement". The catalogue is public, so a plain refusal reveals nothing, and a typing mistake now gets a useful answer.
- **/64, not /56 or /48.** Neighbouring /64s belong to different phones on a mobile network.

**What it doesn't do.** Somebody with many networks (a /48 has 65,536 /64s) can still spend the quotas or the stock. On deploy, IPv6 visitors get a new buyer key once, so their count for that day starts again.

**IPv6 is proven on a local Worker only; the owner accepted that on 1 Jan 2027.** Neither the owner's machine nor GitHub's runners have IPv6, and on a deployed Worker Cloudflare sets the caller's address itself, so staging couldn't show it. Locally, with staging's settings: from 25 addresses of one /64, 1 of 25 equal bids and 20 of 25 different ones were made (the cap), and 100 of 130 requests answered; five other /64s weren't affected. What stays unproven is that Cloudflare gives the Worker the full IPv6 address in `cf-connecting-ip` in the form that the code expects. The test from a host with IPv6 is P6.10 in the [production plan](../../production-plan.md), after the submission.

**Evidence:** red first ([red](red.txt): 11 of 12 failed); all unit tests ([green](green.txt)); seed, e2e and concurrency on a real local Worker ([worker](worker.txt)); each protection broken in turn, 13 of 13 noticed ([controls](controls.txt)); the older releases' tests ([m2](m2.txt)). Six older tests and `concurrency.mjs` bid on items that nobody listed; they now list them first, and what they check is the same.

**Release:** live on staging ([results](../red-team/staging-results.md)) and on production ([results](../red-team/production-results.md)) since 1 Jan 2027. Undo: deploy the previous Worker; there is nothing to undo in the database.
