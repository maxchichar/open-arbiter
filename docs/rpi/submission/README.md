# Submission drafts (P8.6 to P8.8, first pass)

Tier: **standard** (texts and one test). Request: owner, night of 29 Dec 2026. Nothing deployed, captured or sent.

- **What:** the [Devpost text](../../submission/devpost.md), the [video script](../../submission/video-script.md), the [screenshot plan](../../submission/screenshots.md) and the README's "Try it in two minutes".
- **Sources:** this repository, production's public addresses (read only), and the challenge's repository at `4caf5d0`. Devpost's own pages refuse automated reading, so its rules are unverified and marked.
- **Test:** `sites/oja/tests/judge-guide.test.mjs` holds the texts to the code: the example bids get those offers for every lowest price that production's seed could have drawn, and the dialogs, buttons, model, addresses and links are the real ones. [Red](red.txt), [green](green.txt). Four deliberate mistakes in the texts were each caught.
- **Tried for real:** the README's receipt commands, from a fresh clone of GitHub: `VALID`, and `NOT VALID` after one digit was changed.
- **Not tried:** the README's steps 1 to 3 on production. They describe the pages after the production run (#77), so this is merged after it.
- **Watch:** one seller of rice began with 8 bags. After a few purchases the examples bring one offer instead of two. Look at the stock before judging starts; adding stock on production needs the owner's approval.

## Owner's decisions, 29 Dec 2026

- **Pitch:** the accurate one: four currencies including USDC, demonstrated in a demo Lagos market. The market lists NGN, USD and USDC; euros are in the service and its tests only.
- **Pricing:** a fee for each signed receipt of $0.05, $0.50 or $5.00 by deal size, the first 1,000 each month free, and never more because of a higher price. The owner named the Business section of `docs/production-plan.md` as the source, but no branch, tag or commit has that section, so the limits of the bands are open. The draft takes the size from the list price, because a band set by the agreed price would earn more from a higher one.
- **Otari:** a placeholder, until the owner has tried it with a real account after the production run.
- **Stock on production:** a separate list after the run, for the owner's approval. `seed.mjs` can't do it: it keeps the stock of a listing that exists, and `--expect-unchanged` reports a change only after writing it.

## Earlier work, checked 29 Dec 2026

- **Before 23 Nov 2026 `main` has one commit:** `a8f7cca`, 21 July 2026, "Initial away-bot": a Discord bot in Python, seven files, 466 lines.
- **`f9f4afa`, 23 Nov 2026, 12:09 (UTC+1),** deletes all seven. None is on `main` at `fc8ad6b`. `README.md` and `.gitignore` have the same names and new contents; no file on `main` has the content of an old one.
- **`7a81755`, 23 Nov 2026, 12:53 (UTC+1),** is the first OpenArbiter commit: 78 files, 13,442 lines, of which 8,017 are the runtime (35 files, byte for byte upstream's at `c178171`) and 2,079 the package lock. `site.js` and `assistant.css` were mostly upstream's example lines, and `bridge/action-bridge.html` was identical. 77 of the 78 paths are still on `main`; the other, `arbiter/schema.sql`, became the migrations.
- **Not known from git:** when that first version was begun. It names an upstream commit of 23 Nov 2026, 01:53 UTC, so it was finished after that.
