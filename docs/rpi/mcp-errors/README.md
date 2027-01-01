# What /mcp refuses is a JSON-RPC error

Tier: critical (`arbiter/src/`). It completes the owner's condition for #92: "return proper JSON-RPC errors (no 500s) without losing a bid's token".

**What was left after #92.** Every 500 found in the red-team pass of 1 Jan 2027 was gone, and a batch no longer loses a bid's token. Two kinds of answers still weren't JSON-RPC, which the staging check of the same day showed:

- A request refused as a whole (a body that isn't JSON or is over 64 KB, too many messages, two bids in one batch, too many requests a minute) had the REST form, `{"error": "invalid_json", …}`.
- An unexpected failure in a single message was a plain HTTP 500. In a batch it was already `-32603`.

**What changes**

| Case | HTTP status | JSON-RPC error |
| --- | --- | --- |
| The body isn't JSON | 400, as before | `-32700` |
| Too large, too many messages, two bids in a batch, too many requests | 413, 400, 400, 429, as before; `retry-after` stays | `-32600` |
| One message fails unexpectedly | 200 (was 500), also outside a batch | `-32603`, with the message's own id |

`error.data` has the arbiter's own code and the request id. The log is the same: the code, and the fingerprint of an unexpected failure.

**What stays:** every REST answer, all tools, prices, caps, the database (no migration). Oja and the storefront don't use `/mcp`.

**Evidence:** red first ([red](red.txt): the two new tests fail); all unit tests ([green](green.txt)); seed, e2e and concurrency on a local Worker ([worker](worker.txt)); the older releases' tests ([m2](m2.txt)). Two older tests read the code and the request id from their new place, and check the same things.

**Release:** live on staging ([results](../red-team/staging-results.md)) and on production ([results](../red-team/production-results.md)) since 1 Jan 2027. Undo: deploy the previous Worker.
