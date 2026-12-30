# Restock R0 to R6 ([the list](commands.md)): done on staging and production

29 Dec 2026, 22:33 to 22:59 UTC, from `D` = `8a5ba8445cba3c979aa3ae56ced36cae73d0f3cd`, approval A6. **All 10 demo listings are at 200 on both.** Nothing was undone. Outputs are kept outside the repository, in `~/oa-evidence/restock/`.

## The owner's condition: held on both

"The stock change is recorded as audit events, the full chain verifies after both runs, and the event count rises by exactly the number of listings changed."

| | Listings written | Events before | Events after | New records | Chain |
| --- | --- | --- | --- | --- | --- |
| Staging, R2 | 10 | 260 | **270** | 261 to 270, each `LISTING_SEALED`, one per listing | verifies |
| Production, R5 (22:57 UTC) | 10 | 42 | **52** | 43 to 52, each `LISTING_SEALED`, one per listing | verifies |

Sellers, items, prices and delivery times are the same as before on both. Production's six receipts of G21 are still valid.

**What the log doesn't show:** a record names the seller and the item, not the stock before and after. So it proves that a listing was written, not what changed. The numbers are in the script's output only (`R2.txt`, `R5.txt`). Backlog item P3.11 in the [production plan](../../production-plan.md), for after the submission.

## Production's stock before

| Listing | Tundolari Foodstuff | Okapemi Provisions | Zuvaleko Grains |
| --- | --- | --- | --- |
| `rice-50kg` | 36 | 8 | 120 |
| `beans-oloyin-50kg` | 15 | | 60 |
| `garri-ijebu-50kg` | 24 | | 76 |
| `palm-oil-25l` | | 12 | |
| `sesame-25kg` | | 29 | |
| `shea-butter-1kg` | | 49 | |

## Different from the list

- **Four events more than G21 on production, before the restock.** Records 39 to 42 are one ordinary deal, asked for at 22:27 and accepted at 22:30 UTC on 29 Dec. It wasn't made by this run. The count was taken after it.
- **The connection here kept dropping.** On staging, R3's second run failed before it wrote anything (270 events afterwards) and was repeated after a dry run had said "nothing to do" for all 10. R4's audit check was repeated once the connection held. The first outputs are kept.
- **R6 used the dry run** ("nothing to do", 10 of 10) in place of a second real run that would have had nothing to write.
- **Reads added for the condition:** the new audit records' kinds, with a `SELECT` on each database.
