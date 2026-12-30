# ADR 0008: The arbiter's public page, served from its own root

- **Status:** accepted, 2026-12-25 (owner's Sprint 3 request; decisions S3-1 to S3-6 in `docs/rpi/sprint-3/plan.md`). Not deployed: staging and production need their own approved lists.
- **Code:** `arbiter/src/page.js`, the root route in `arbiter/src/index.js`, `arbiter/public/`, `[assets]` in `arbiter/wrangler.toml`
- **Tests:** `arbiter/test/page.test.mjs`, `arbiter/test/page_check.py` (real browsers, `worker-harness.mjs page`, with `PAGE_CONTROLS=1`), `arbiter/test/verify.test.mjs`

## Context

The arbiter had no page. Someone holding a receipt could check it only through Oja, or by asking the arbiter's own `POST /v1/receipts/verify`, which is the arbiter vouching for itself. The bound on what a deal reveals (ADR 0001) was only in the source. Programs already read JSON at the root, so that answer can't change.

## Decision

1. **One address, two answers.** At `/`, a caller whose `Accept` names `text/html` and doesn't prefer `application/json` gets the page. Everyone else (`*/*`, no header, JSON) gets the same JSON as before. Both answers say `Vary: Accept`. If the page's file can't be read, the browser gets the JSON as well.
2. **Static files, in the arbiter's own Worker.** They are in `arbiter/public/ui/` and Cloudflare serves them under `/ui/`, where no API address lives. There is no `index.html`, so the root always reaches the Worker. No second site, and nothing to build when deploying.
3. **The check runs in the browser.** `verify.js` is the same file the offline command uses. A pasted receipt is sent nowhere. The page never calls `/v1/receipts/verify`.
4. **It says what it proves.** The page uses the keys the arbiter publishes, so "valid" there means "matches what this arbiter publishes today". The page names the offline command, whose keys are pinned in this repository, as the independent check.
5. **Read-only.** Four public addresses, `GET` only. No admin function, no seller key, no mandate or offer id, no cookie, no storage.
6. **A stricter policy than Oja's.** Everything from its own origin, no frames in either direction, no inline style, and Trusted Types with no policy allowed at all, so any write of HTML fails. Cloudflare doesn't apply `_headers` to a Worker's answer, so `src/page.js` sets the same headers on the page; a test keeps both equal and `check-headers.mjs --site arbiter` compares what a deployment serves.

## Changed on 25 Dec 2026: the design

The page uses the shared design system (`design/`). Its stylesheet, fonts and marks are built with `npm run design` and committed; `npm test` checks that they match their sources. The policy gained one directive, `font-src 'self'`, approved by the owner, so the page can load its own two font files. Everything else in the policy is unchanged.

## Changed on 30 Dec 2026: the deal instrument

The page now opens with a deal that the visitor works: two limits and one price; then they try to find the seller's limit. Decisions 1 to 6 stand, and so does the policy, unchanged.

- **The price comes from the real rule.** `ui/mechanism.js` is a built copy of `src/mechanism.js` (`node scripts/page-mechanism.mjs`), because the page can only load its own files. A test fails if the copy is out of date. It adds nothing to what is public: the source is open.
- **The instrument makes no request and keeps nothing.** The limits set there are the visitor's own numbers and never reach the arbiter.
- **The hunt doesn't tell sealed limits apart.** The second screen lets the visitor play the buyer: each deal runs the real rule on other terms and narrows the band to one price step, never less. Two sealed limits with the same outcomes give the same document: every attribute, text and `data-` attribute, what is announced, every frame and every pixel. A browser check does this for every limit that this listing can seal. (The first version had a switch to the buyer's view instead.)
- **Few words, and the exact ones kept.** At most 150 words show; the full claims are in one closed "The fine print" per screen. Verdicts, warnings, the simulated settlement and what the operator can see are never folded away. Tests hold both.
- **"Try an example" is an ordinary check** of one production receipt that the owner chose (`rct_KF7Qt8z4X2JKeTrT`). An arbiter without it, such as staging, answers "Not checked: this arbiter has no such record."
- **One field takes a receipt number or a signed receipt.** Both ways of checking, and their messages, are the same as before.
- The page ends with the name in capitals, made of small squares with liquid in them, drawn on a canvas by `ui/name.js`. It moves only while it can be seen, stops for a button, and never blocks scrolling.

## Also changed

`/.well-known/jwks.json` left out `retired_at` for the key that is signing now, even when its retirement was already scheduled (runbook R5). It is published now, so a reader learns the date before it arrives. With no date scheduled, the answer is byte for byte what it was.

## Consequences

- Files under `/ui/` don't reach the Worker, so they aren't in its request log and don't count against the per-IP limit. The page itself makes four counted requests.
- **Undo:** `wrangler rollback` to the version before. No data, schema, price or receipt changes.
- The page and the API share an origin. The API uses bearer tokens and no cookies, so a visitor's browser holds nothing that the page could misuse.

## Alternatives

| Option | Why not |
| --- | --- |
| A separate site for the page | A second deployment and address to keep in step, and requests across origins |
| The page at `/ui/` or `/about`, JSON alone at `/` | A person opening the arbiter's address would still see raw JSON |
| HTML inside the Worker's code | Harder to review and test, and it still needs separate files for the script under this policy |
| Letting the server do the check | It would be the arbiter vouching for itself |
