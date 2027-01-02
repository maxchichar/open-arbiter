# The arbiter's CPU time: accept, resolve, new bid and the nightly check

Tier: critical (`arbiter/src/`). Owner's order, 2 Jan 2027: the account stays on the Workers Free plan (10 ms of CPU per request), so make the arbiter cheaper instead. Targets on Cloudflare: **accept and resolve under 5 ms in the median, the nightly check under 8 ms**, with no change to signatures, receipts or the audit chain. Live before 7 Jan 2027.

## Research

Cloudflare's own numbers (Workers Analytics, 26 Dec 2026 to 2 Jan 2027, medians): accept 9.7 ms on production and 7.7 on staging, resolve 8.8 and 7.8, a new bid 6.6 and 5.8, the nightly check 12.1 and 8.9. No request was ever cut off.

`arbiter/scripts/cpu-profile.mjs` (new) runs the Worker's bundle in workerd with V8's profiler, a fresh instance per measurement. Its first-call numbers rank the same way as Cloudflare's, so it can compare two versions ([before](before-local.txt)). What it shows:

- **Half of a first call is the engine compiling and first running our functions**: 1.6 to 1.9 ms of 2.8 to 3.6 here, and 0.1 to 0.2 ms once warm. A quiet arbiter serves mostly first calls.
- **Each trip to the database costs CPU in Cloudflare's D1 client**, and a call makes many: new bid 5, resolve 8, accept 7, nightly 8.
- Importing keys, signing and hashing are small: together about 0.3 ms.
- A minified bundle changes nothing. Most of `console.log`'s local cost is a terminal formatter that Cloudflare doesn't run.

## Plan

1. One trip to read and one to write, for a bid, its answer and its acceptance; at most three for the nightly check. The chain's head comes with the first read; if someone else writes in between, the existing retry reads it again.
2. Rehearse one made-up deal and one nightly check while the instance starts, outside any request, with a stand-in database and key. It never touches the real ones, and if it fails the arbiter works as before.
3. Keep the parsed key settings and the imported keys for the life of the instance.
4. Don't check the same signature twice at night, when the anchor is the latest checkpoint.
5. Hash the caller's address and write each signed text once.

Rejected: minifying (no effect); trusting stored event text without parsing it again (would change what counts as a broken chain); importing the real key at start-up (the rehearsal shouldn't be near it).

Proof that nothing else changes: `arbiter/test/same-records.test.mjs` compares a whole story, byte for byte, with what the code before this work wrote and answered. The existing receipt and chain tests stay as they are, with one exception named below.

**Red first:** [red](red.txt), 6 of 10 fail; the other four guard what must stay.

## Result

Medians in ms. "Here" is the local profile of a first call in a fresh instance, 20 trials each ([before](before-local.txt), [after](after-local.txt)). The last column multiplies Cloudflare's own "before" by the local ratio. **It is an estimate, not a measurement: the real "after" comes from staging.**

| Call | Here, before | Here, after | Ratio | Production, before | Target | Production, estimated |
|---|---|---|---|---|---|---|
| Accept | 3.52 | 1.55 | 0.44 | 9.7 | under 5 | 4.3 |
| Resolve | 3.30 | 1.55 | 0.47 | 8.8 | under 5 | 4.1 |
| New bid | 2.83 | 1.35 | 0.48 | 6.6 | | 3.1 |
| Nightly check | 3.60 | 1.88 | 0.52 | 12.1 | under 8 | 6.3 |

The production medians rest on few calls (accept 5, resolve 5, bid 7, nightly 7). Trips to the database: bid 5 to 2, resolve 8 to 2, accept 7 to 2, nightly 8 to 3.

**What it costs:** start-up takes about 26 ms of CPU here instead of about 12 (`wrangler check startup`, three runs each; one old run read 1.1). Start-up isn't part of any request's 10 ms. The deploy prints Cloudflare's own start-up time; compare it.

## Found on the way

- **A false rewind alarm, caused by my first version and fixed before this commit.** It read the checkpoints before the anchor. Another nightly run that finished in between left an anchor newer than the checkpoint just read, which looks like a rewound log. The anchor is read first again, and a test runs two checks at once at both points.
- Rehearsing an MCP call as well made no call faster and the nightly check slower (2.20 ms against 1.85), so it was left out.
- Cloudflare's clock can read 0 during start-up. The rehearsal is tested that way too.

## Evidence

| Check | Result |
|---|---|
| Unit, property and page tests | [green](green.txt), all pass |
| Same story, byte for byte, as the code before | part of the above (`same-records.test.mjs`) |
| Seed, end to end, concurrency, rehearsal in workerd | [worker](worker.txt), all pass |
| Older releases' tests on today's migrations | [m2](m2.txt), 24 of 24 |
| Migrations on a local D1 | [migrations-d1](migrations-d1.txt), 6 of 6 |
| Ten protections broken on purpose | nine caught at once; the tenth (an outdated database taken as checked) got a test, which catches it |
| A broken rehearsal inside workerd | `worker-harness.mjs` now fails on it; the Worker kept answering |

**One existing test changed.** AC-12.7 (`checkpoint.test.mjs`) has another writer extend the log between the nightly check's verification and its write. It did so at the first database batch, which is now a read, so it waits for the batch after the events were read. Its assertions are the same, and it also passes on the old code.

Not done here: nothing is deployed, and the "after" on Cloudflare is not measured yet.
