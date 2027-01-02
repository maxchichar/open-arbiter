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

Proof that nothing else changes: `arbiter/test/same-records.test.mjs` compares a whole story, byte for byte, with what the code before this work wrote and answered. The existing receipt and chain tests stay as they are.

**Red first:** [red](red.txt), 6 of 10 fail; the other four guard what must stay.
