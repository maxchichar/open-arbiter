# The floor-leak test: no chance matches, and formatted amounts caught

Tier: standard (tests only), for a critical guarantee (invariant 1). Owner's request, 24 Dec 2026. No shipped code changes.

**Found.** "production floors: random … never printed or saved" (`arbiter/test/seed.test.mjs`) looked for a floor's bare digits. That was wrong in two ways:
- **Chance match:** a USDC floor of exactly 10 or 11 is also an event's `"seq":10` or `"seq":11`. That is 2 of the 151 floors the item can have, so 1.3% of runs failed. It blocked a push on 24 Dec. No event holds a floor.
- **Missed leaks:** it looked for `86000`, so `₦86,000` in a log line or an event was not found.

**Change.** `arbiter/test/floor-leak.mjs` reads every number in the text by its value, however it is written. A floor is given away by its minor units, or by its major units when the number is an amount: next to a currency sign or code, with decimals, 1,000 or more, the value of a JSON field, or after a word like "floor". Never counted: the counters `seq`, `created`, `updated`, `unchanged`, and digits inside ids, keys, hashes and stack positions.

**Limit.** A bare whole number under 1,000 with nothing around it to say it is an amount ("stored 10") is not reported, because it can't be told from a count. The old rule did report it, along with the false alarms. The same floor in minor units (`10000000`) is reported.

| Acceptance | Check |
| --- | --- |
| No floor that any listing can have matches what the seed normally writes | "no floor a listing can have is mistaken…": every whole-unit floor of all 10 listings |
| A real leak in NGN, USD, EUR and USDC is still caught, and only that floor is named | four "a planted … floor" tests: the seed's own request also writes the floor to a log line, a public event or the keys file, in 13 forms, at two floors (whole and with decimals) |
| Each part of the rule is needed | `evidence/mutations.txt`: removing any one of nine parts makes a test fail |
| Nothing random reaches the rule | `evidence/numbers-left.txt`: over 400 random seeds, the same five numbers and the timestamps |
| 0 flakes | `evidence/1000-runs.txt`: the whole `seed.test.mjs` file, 1,000 separate runs |

Evidence: `evidence/red.txt` (the new tests with the old rule: 5 of 17 failed), `green.txt`, `npm-test.txt`. Undo: revert the PR.

The new rule was also run over all past output: `past-output-scan.md`. No seller's floor was found.
