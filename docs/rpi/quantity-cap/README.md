# One bid asks for at most ten units

Tier: critical (a rule in `arbiter/src/`). Request: owner, 30 Dec 2026, before the README invites outside agents: "a per-bid quantity cap for demo listings (e.g. max 10 units per mandate, configurable, refused with a clear error code)".

**Why.** Anyone can buy on production without an account, and a purchase takes demo stock (200 of each since 29 Dec). In a local copy, one address emptied a 200-unit listing in two deals.

**What changes**

- `MAX_QUANTITY_PER_MANDATE`, `"10"` in every environment of `arbiter/wrangler.toml`. Absent: the mechanism's own limit, 10,000. A value that can't be used gives 10, so a typing mistake never removes the cap.
- A bid over it gets `422 quantity_over_limit` with `max_quantity`, over MCP a tool error with the same words. It is refused before anything is written, so it leaves no record and doesn't count against the daily limit.
- `GET /` publishes it as `limits.max_quantity_per_negotiation`.

**What stays:** the mechanism, prices, receipts, the leakage bound, the database (no migration). A bid made before the cap can still be retried, resolved and bought. The quantity cap needs no deploy of Oja or the storefront: Oja shows the arbiter's sentence as it is (tested).

**Choices**

- **For the whole environment, not per listing.** Every listing on staging and production is a demo listing. A cap per listing needs a new column, so a migration on production days before judging. If a real seller joins, this setting has to be looked at again.
- **Checked in the Worker, not by the database.** It concerns one request's own number, so concurrent requests can't get round it.

**Five a day on production** (owner, 30 Dec, added to this change). `MANDATES_PER_ITEM_PER_DAY` is `"5"` there and stays 20 on staging, so one address takes at most 50 units of an item in 24 hours. Oja's assistant is told the number by its build, so production's Oja is deployed too; only `js/config.js` changes in it.

- **The price of it:** people behind one address (an office, a mobile network) share five negotiations per item a day, and a bid without agreement counts. After that they are told that the limit for this item is reached.

**What it doesn't do.** Several addresses together can still empty a listing. That's what the [daily stock check](../../runbooks/judging.md) is for.

**Evidence:** red first ([red](red.txt), [the daily cap](red-daily-cap.txt)); all unit tests ([green](green.txt)); seed, e2e and concurrency on a real local Worker ([worker](worker.txt)); the cap broken in eight ways, each noticed ([controls](controls.txt)); `npm run test:m2` passed. `concurrency.mjs` now varies the hours instead of the quantity, because it asks 25 different questions about one item.

**Release:** on staging since 30 Dec 2026, together with the arbiter's new page ([record](../combined-rollout/staging-results.md)). Production waits for the owner's approval of [one list](../combined-rollout/production-commands.md), before 7 Jan 2027.
