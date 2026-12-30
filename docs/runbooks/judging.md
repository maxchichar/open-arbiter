# Runbook: the judging period, 12 to 19 Jan 2027

Judges and strangers can buy on production, and each purchase takes demo stock. A sold-out listing makes no offers, so a judge would see "no agreement".

## Stock, once a day

Every day from 12 to 19 Jan, after 02:10 UTC (not between 01:55 and 02:10, the daily checkpoint). From a clean checkout of `main`, a read with the demo sellers' own keys (the public catalogue says only whether something is in stock, not how much):

```shell
export A=https://open-arbiter-production.openarbiter.workers.dev SEED_KEYS_OUT=~/.config/open-arbiter/production/seed-keys.json
node arbiter/scripts/restock.mjs $A --stock 200 --dry-run
```

It prints ten lines such as `Okapemi Provisions: palm-oil-25l: 173 -> 200, not written (dry run)`. The first number is today's stock.

- **All ten at 50 or more:** note the date and the lowest number below. Nothing else.
- **Any listing below 50:** tell the owner which ones and their numbers, and ask for a restock. **Each restock needs the owner's yes at that time.**

## Restock, after the owner's yes

1. Full verify (`GET /v1/audit/verify`, admin token). Note the event count `n`.
2. The dry run again. Count the listings that aren't at 200: `w`.
3. **Changes data:** the same command without `--dry-run`. It puts **every** listing at 200, not only the low ones, and expects "10 listings, `w` written; only stock changed".
4. The dry run once more: "nothing to do" ten times. Full verify: `ok`, `n + w` events, unless somebody dealt meanwhile.

If it stops halfway, report before running it again. What was written stays, and each listing is written whole or not at all ([its record](../rpi/restock/commands.md)).

One bid takes at most 10 units ([the cap](../rpi/quantity-cap/README.md)), and one address may make 5 bids per item in 24 hours, so 50 units. Several addresses together can still sell a listing out between two checks. If one has fallen by more than 100 since the day before, say so to the owner too.

## After 19 Jan: the daily cap, if wanted

Production allows 5 negotiations per item per address in 24 hours for the judging period; before it was 20. To raise it again, on the owner's decision:

1. In a pull request, set `MANDATES_PER_ITEM_PER_DAY` back to `"20"` in `[env.production.vars]` of `arbiter/wrangler.toml`, with the two tests that name it (`wrangler-env.test.mjs`, `daily-cap.test.mjs`) and the sentences about the judging period in the README, `CLAUDE.md` and ADR 0001.
2. After the merge, with the owner's approval of a list: deploy production's arbiter, **then production's Oja**, whose assistant is told the number by its build. The [list that lowered it](../rpi/quantity-cap/production-commands.md) has the steps.

The cap of 10 units per bid is separate and may stay.

## Log

| Date | Lowest stock | Restocked |
| --- | --- | --- |
