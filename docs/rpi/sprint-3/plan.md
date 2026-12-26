# Sprint 3: the arbiter's public page, an offline verifier and a quickstart

**Tier:** critical (a verdict people rely on, `arbiter/src/`, a CSP, a new deploy surface). **Status:** 25 Dec 2026, research and plan done; built on branches. **Nothing deployed:** the staging and production lists come to the owner later. Request: owner, 25 Dec.

## 1. What is true today

| Fact | Where | So |
| --- | --- | --- |
| `GET /` answers JSON: mechanism, endpoints, limits. Our own scripts read it | `arbiter/src/index.js`, `concurrency.mjs`, `worker-harness.mjs` | The page can't replace it |
| The arbiter serves no files | `wrangler.toml` | Needs static files, or a page inside the code |
| Oja verifies receipts inside `ArbiterClient`, against **pinned** keys | `sites/oja/js/arbiter-client.js` | No verify code another program can import |
| `POST /v1/receipts/verify` verifies on the server | `core.js` | Asks the arbiter to vouch for itself; the page must not use it |
| Receipts: version 1 (NGN, `*_cents`); version 2 (four currencies, `*_minor`); early version 2 on staging (`*_cents`) | ADR 0007, `staging-receipts.json` | All three must verify |
| A retired key counts only for records issued before its `retired_at` | runbook R5 | The verifier applies it, and the page shows it |
| **Gap:** `/.well-known/jwks.json` leaves out `retired_at` when the key signing today is scheduled to retire | `core.js`, `jwks()` | Fixed in slice 2, red test first |
| No checkpoint is made on a day without new events | `audit.js`, "unchanged" | An older checkpoint is normal; the page must say so |
| `_headers` isn't applied to responses a Worker makes (Cloudflare docs, read 25 Dec), though local `wrangler dev` does apply it | docs; tried locally | The Worker sets the page's CSP itself |
| Requests for static files are free and never reach the Worker | same docs | They don't use the 100,000 requests a day |

## 2. Decisions taken (recommended defaults; tell me if you want another)

| # | Decision | Instead of |
| --- | --- | --- |
| S3-1 | At `/`, a browser (`Accept: text/html`) gets the page. Everything else gets the same JSON as today | A page at another path: not "at the root". Replacing the JSON: breaks programs |
| S3-2 | The page is static files in `arbiter/public/`, served by the arbiter's own Worker (ADR 0008) | Strings inside the Worker: the browser and the CLI couldn't share one file. A separate site: another origin and deploy |
| S3-3 | One module, `arbiter/public/ui/verify.js`, does all verifying for the page and the CLI. No network, no page access, no dependency | Two copies |
| S3-4 | Oja's client stays as it is: one file for other sites to copy. A test holds both to the same verdicts | Rewriting it would mean another Oja deploy |
| S3-5 | The page uses the keys the arbiter publishes, **and says what that proves**: the arbiter vouches for itself. The CLI uses the keys pinned in this repository, which is the independent check | Claiming more than the page proves |
| S3-6 | A receipt can be pasted, or fetched by its id from the public endpoint Oja already uses. The page never shows the mandate id, offer id or caller | Paste only: harder for a visitor |
| S3-7 | The quickstart makes test deals on a local arbiter. Production is only read | Inviting strangers to write demo deals to production |

## 3. Slices

| Slice | Branch | What |
| --- | --- | --- |
| 1 | `s3-verify` | `verify.js`, the CLI `arbiter/scripts/verify-receipt.mjs`, this plan |
| 2 | `s3-page` (on 1) | The page, the root route, `[assets]`, CSP, the key-set gap, browser check in CI, ADR 0008 |
| 3 | `s3-quickstart` (on 2) | `docs/quickstart.md`, with its code run by a test |

Only slice 2 changes what a deploy ships. No migration, mechanism, price, receipt, bridge or Oja change in any of them.

## 4. What must hold

**The verifier**
- V1. Valid: version 1 NGN, version 2 in NGN, USD, EUR and USDC, early version 2, and the real staging receipts.
- V2. Not valid, each with its own reason: any changed field; another key; an unknown key id; a key retired before the receipt was issued; a checkpoint passed as a receipt; an unknown version; amounts named for the other version; a currency that differs from the receipt's own signed table; a malformed signature.
- V3. The key set is checked too: the key id must be the hash of that key, ids must be unique, and an unreadable `retired_at` refuses the key.
- V4. Amounts are exact: decimal digits, never floating point.
- V5. A receipt that isn't valid has none of its contents shown. In a valid one, invisible and control characters are shown as codes, so a title can't rewrite a terminal or reorder a line.
- V6. The same verdicts as Oja's client on every case both support.

**The CLI**
- C1. Works with the network blocked, so that any attempt ends the process (corrected 25 Dec: Node 24's `--permission` leaves the network open, which CI showed), and imports nothing but Node's file functions and `verify.js`.
- C2. Exit 0 valid, 1 not valid, 2 it couldn't check (no file, not JSON, no keys).

**The page**
- P1. Browsers get the page and programs get today's JSON, unchanged; both say `Vary: Accept`.
- P2. CSP: `default-src 'none'`, scripts, styles, images and requests from its own origin only, no framing, Trusted Types with **no** policy allowed. That is stricter than Oja's, which needs one policy and inline style attributes. 0 violations; a probe that writes HTML must be blocked.
- P3. Only `GET` to five public addresses. It never asks for a seller key or an admin token, and never calls the server's own verifier.
- P4. A file in `public/` can never take the place of an API address.
- P5. The leakage bound on the page is ADR 0001's, and its example is computed from `mechanism.js` in a test, so it can't drift.
- P6. Every failure is visible: arbiter unreachable, no checkpoint yet, a rewound log, a checkpoint that doesn't verify.
- P7. Usable by keyboard and on a phone; verdicts are announced and never shown by colour alone.

**The quickstart**
- Q1. Its code blocks are taken from the document and run against a local arbiter: negotiate, accept, verify. A stale quickstart fails the tests.

## 5. Risks

| Risk | Answer |
| --- | --- |
| A wrong "valid" | Red tests for every V2 case; mutants of `verify.js` must each be caught; compared with Oja's client |
| The page proves less than a reader assumes | S3-5 is written next to the result, with the CLI as the independent way |
| Text in a receipt attacks the reader | Text is written as text only, never as HTML or a link; V5 |
| Static files hide an API route, or the CSP is lost in deployment | P4; the Worker sets the CSP; the staging list checks the real headers |
| Undoing the deploy | `wrangler rollback` to the version before, which has no files; no data changes |

**Not in these slices:** checking the whole log offline, checkpoints in the CLI, a package on npm, agreement records with supplier signatures (P3.2 to P3.5).

## 6. The command again (26 Dec 2026)

Asked: "the offline receipt verifier CLI (node, no network, same verify code as the page, v1 and v2, all four currencies)". It exists since slice 1 and does all of this. What was missing was proof through the command itself: its tests used one receipt in euros and the staging receipts, and never read the total that it prints.

| Asked | Before | Now |
| --- | --- | --- |
| Node, no network | Tested: any use of the network ends the process | The same, for every receipt below |
| The page's verify code | Tested for the command | Also that the page and the command have no other signature check |
| Version 2 in NGN, USD, EUR and USDC, and version 1 | Tested in `verify.js`; through the command only "valid" | Exact total, list price and currency for each, as text and as JSON, against amounts worked by hand. One unit less is refused |
| Version 1 in the other currencies | Tested in `verify.js` | Refused by the command too: version 1 was only ever naira |

**Red first:** `verify-mutants.mjs` now also breaks the command in 8 ways. With the tests from before, 4 went unnoticed, the wrong total among them (`evidence/cli-red.txt`). Now all 46 are caught (`cli-green.txt`). The command itself needed no change.
