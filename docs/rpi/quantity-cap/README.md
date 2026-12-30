# One bid asks for at most ten units

Tier: critical (a rule in `arbiter/src/`). Request: owner, 30 Dec 2026, before the README invites outside agents: "a per-bid quantity cap for demo listings (e.g. max 10 units per mandate, configurable, refused with a clear error code)".

**Why.** Anyone can buy on production without an account, and a purchase takes demo stock (200 of each since 29 Dec). In a local copy, one address emptied a 200-unit listing in two deals.

**What changes**

- `MAX_QUANTITY_PER_MANDATE`, `"10"` in every environment of `arbiter/wrangler.toml`. Absent: the mechanism's own limit, 10,000. A value that can't be used gives 10, so a typing mistake never removes the cap.
- A bid over it gets `422 quantity_over_limit` with `max_quantity`, over MCP a tool error with the same words. It is refused before anything is written, so it leaves no record and doesn't count against the daily limit.
- `GET /` publishes it as `limits.max_quantity_per_negotiation`.

**What stays:** the mechanism, prices, receipts, the leakage bound, the database (no migration). A bid made before the cap can still be retried, resolved and bought. Oja and the storefront need no deploy: Oja shows the arbiter's sentence as it is (tested).

**Choices**

- **For the whole environment, not per listing.** Every listing on staging and production is a demo listing. A cap per listing needs a new column, so a migration on production days before judging. If a real seller joins, this setting has to be looked at again.
- **Checked in the Worker, not by the database.** It concerns one request's own number, so concurrent requests can't get round it.

**What it doesn't do.** 20 bids of 10 are 200 units, so one address can still empty a listing within a day, in 20 deals instead of 2, and several addresses faster. That's what the [daily stock check](../../runbooks/judging.md) is for.

**Evidence:** red first ([red](red.txt)); all unit tests ([green](green.txt)); seed, e2e and concurrency on a real local Worker ([worker](worker.txt)); the cap broken in eight ways, each noticed ([controls](controls.txt)); `npm run test:m2` passed. `concurrency.mjs` now varies the hours instead of the quantity, because it asks 25 different questions about one item.

**Release:** nothing is deployed. [Staging list](staging-commands.md), then [production list](production-commands.md), each on the owner's approval, before 7 Jan 2027.
