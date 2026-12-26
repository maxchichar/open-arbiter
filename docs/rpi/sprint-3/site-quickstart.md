# The quickstart for another site (Sprint 3, 26 Dec 2026)

**Asked:** the quickstart for another site to use the arbiter. **Tier:** standard (documentation and tests; nothing that is deployed changes).

## What is true

`docs/quickstart.md` exists since slice 3. Its code is run by `arbiter/test/quickstart.test.mjs`. It takes a reader to a signed deal from Node, over HTTP and over MCP. For a **site** it has only a list of advice: no page, and nothing that shows the advice working in a browser. A page has rules that Node doesn't: another origin (CORS), a Content-Security-Policy, and a person who must say yes.

## What changes

Section 4 of the quickstart, "Put it on your own site":

1. **A whole page**, `index.html` and `shop.js`: a form, an offer, a button that buys, a receipt checked in the page. It has a strict policy that allows one address, the arbiter's.
2. **The same for an agentic site**, `site-actions.js`: `negotiate` and `accept_offer` as actions of the agentic-web runtime, both `irreversible`, so the runtime asks the visitor.

| Must hold | Evidence |
| --- | --- |
| The page works as written, from another origin, in Chromium, Firefox and WebKit | `quickstart_check.py` takes the files from the document and serves them with the document's own command |
| Nothing is bought before the person's click, and one click buys once | the same check counts what reaches the arbiter |
| The page's policy lets through only the arbiter, with no violation | the same check; without the arbiter's address in it, the check fails |
| A refusal, no agreement, no answer to the purchase and an arbiter that is down are each said on the page | the same check |
| The buyer's secret is never on the page, in storage or in an action's result | the same check, and `quickstart.test.mjs` |
| The page is usable by keyboard and passes axe | the same check |
| The actions register with the real runtime, ask first, and report a lost answer as unknown | `quickstart.test.mjs`, with the runtime's own registry |

**Red first:** both tests, before the document has the section. **Controls:** each protection in the page is taken out once, and the check must fail for that reason.

**Not included:** a package on npm, selling from another site, a hosted example.
