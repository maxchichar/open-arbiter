# Quickstart: negotiate from your own site or agent

Open Arbiter takes a buyer's most and a seller's least, both sealed, and answers with one price by a fixed public rule. This guide takes you from nothing to a signed deal that you have checked yourself.

**Deals here are made on an arbiter on your own machine.** Settlement is simulated everywhere: no money moves. The public demo arbiter is `https://open-arbiter-production.openarbiter.workers.dev`. Open it in a browser to look around, but please don't make test deals there, because its log is kept for good.

## 1. Start an arbiter

You need Node 24 or later and git.

```shell start
git clone https://github.com/maxchichar/open-arbiter && cd open-arbiter && npm install
node arbiter/scripts/worker-harness.mjs --port 8787 --serve seed
```

It is ready when it prints its address. It has demo sellers with rice, garri, beans and more, its own signing key, and a database that is thrown away when you press Ctrl-C.

## 2. Make a deal

Pick one of three ways. They reach the same arbiter by the same rules.

### From a web page or Node: one file

Copy `sites/oja/js/arbiter-client.js` into your project. It has no dependencies. It makes the buyer's secret itself and keeps it out of your page's state and your model's context.

```js deal.mjs
import { writeFileSync } from "node:fs";
import { ArbiterClient } from "./arbiter-client.js";

const arbiter = new ArbiterClient("http://127.0.0.1:8787");

const asked = await arbiter.negotiate({ sku: "rice-50kg", quantity: 2, maxTotal: 176000, deliverWithinHours: 48 });
if (!asked.ok) throw new Error(asked.reason);
if (!asked.outcome.agreement) throw new Error(asked.outcome.message);

const best = asked.outcome.offers[0];
console.log(`${best.vendor_name}: ${best.currency} ${best.total} for ${best.quantity} (list price ${best.list_total})`);

// Accepting is binding. On a real site, a person says yes to this offer before the next line runs.
const deal = await arbiter.accept(best.offer_id);
if (deal.unknown) throw new Error("No answer came back. The deal may have gone through, so don't accept again.");
if (!deal.ok) throw new Error(deal.reason);

const check = await arbiter.verify(deal);
writeFileSync("receipt.json", JSON.stringify(deal));
console.log(`${deal.receipt.receipt_id}: ${check.valid ? "valid" : "NOT valid"}`);
```

```shell run-deal
node deal.mjs
```

Run it a second time and it is refused with `identical_terms`. That is a rule, not a fault: a buyer can't ask again with only a higher budget. Change the quantity or the delivery time.

### Over HTTP

Look at what is on offer:

```shell catalog
curl -s 'http://127.0.0.1:8787/v1/catalog?sku=rice-50kg'
```

Seal what you want and the most you will pay. `max_total_cents` is in the smallest unit of the currency, so this is ₦88,000:

```shell mandate
curl -s http://127.0.0.1:8787/v1/mandates -H 'content-type: application/json' \
  -d '{"sku":"rice-50kg","quantity":1,"max_total_cents":8800000,"deliver_within_hours":48}'
```

Set `MANDATE` to the answer's `mandate_id` and `TOKEN` to its `buyer_token`, then ask for offers:

```shell resolve
curl -s -X POST "http://127.0.0.1:8787/v1/mandates/$MANDATE/resolve" -H "authorization: Bearer $TOKEN"
```

Set `OFFER` to an `offer_id`. This step is binding:

```shell accept
curl -s -X POST "http://127.0.0.1:8787/v1/offers/$OFFER/accept" -H "authorization: Bearer $TOKEN"
```

### From an agent, over MCP

Give your agent the address and two tools:

```json mcp
{ "url": "http://127.0.0.1:8787/mcp", "tools": ["list_catalog", "negotiate"] }
```

Over MCP the `buyer_token` goes to whoever called, so your model sees it. **Leave `accept_offer` out**, and let your own code accept after a person agrees. A model that holds both can buy by itself.

The same call by hand (amounts here are in naira, not kobo):

```shell mcp-negotiate
curl -s http://127.0.0.1:8787/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"negotiate","arguments":{"sku":"rice-50kg","quantity":3,"max_total":264000,"deliver_within_hours":48}}}'
```

## 3. Check the receipt yourself

A receipt is only worth as much as the key you check it with. Save the arbiter's public keys once:

```shell pin
curl -s http://127.0.0.1:8787/.well-known/jwks.json > keys.json
```

Then check offline, as often as you like, from the `open-arbiter` folder with both files in it:

```shell offline
node arbiter/scripts/verify-receipt.mjs receipt.json --keys keys.json
```

It exits with 0 for valid, 1 for not valid and 2 if it couldn't check. For the public arbiter, leave out `--keys`: its keys are pinned in this repository.

"Valid" means that the arbiter signed exactly this record. It doesn't mean that anyone paid or delivered.

## Before you put it on a site

- **Pin the keys.** Pass them as `new ArbiterClient(url, { pinnedKeys: [...] })`. For an arbiter that isn't on your machine, the client reports every receipt as not verified until you do. Never fetch the keys at the moment you check: that asks the arbiter to vouch for itself.
- **Ask a person before `accept`.** In a site built on the agentic-web runtime, register `negotiate` and `accept_offer` as `irreversible` actions and the runtime asks. Oja does this in [`site-actions.js`](../sites/oja/site-actions.js).
- **Allow one address.** If your page has a Content-Security-Policy, add the arbiter's origin to `connect-src`. Nothing else is needed.
- **Keep the buyer's token private.** Whoever has it can accept the offers. Don't log it, show it, or give it to a model.
- **Read a receipt's amounts by its `version`.** Version 2 has `total_minor`, version 1 has `total_cents`. Both are in the currency's smallest unit; divide by 10 to the power of `currency_decimals`, which is 6 for USDC and otherwise 2.
- **Name the currency** if it isn't naira: `currency: "USD"`, `"EUR"` or `"USDC"`. Nothing is ever converted.

## When it says no

Every error is JSON with an `error` code. These are the ones a buyer meets; [the README](../README.md#error-codes) has them all.

| Code | What to do |
| --- | --- |
| `identical_terms` | You already asked for exactly this. Change the quantity, the delivery time or the sellers |
| `currency_unavailable` | Nobody sells this item in that currency. The catalogue says which they use |
| `offer_expired` | Offers last 15 minutes. Negotiate again with other terms |
| `out_of_stock` | The seller ran out. Nothing changed; another offer may still be open |
| `rate_limited` | 20 negotiations per item per day from one address |
| `rate_limited_ip` | 100 requests a minute from one address. Wait for the time in `retry-after` |
| `internal` | Unknown outcome. Read the state again before repeating anything binding |

"No agreement" isn't an error. It means that the two sealed limits don't meet, and the answer doesn't say by how much.

## What stays private

The other side never sees your limit, but prices do say something about it. [ADR 0001](decisions/0001-price-leakage-policy.md) gives the bound: any number of deals narrows a seller's limit to no less than one price step. The arbiter's operator can see both limits.

## Selling

Sellers get a key from the arbiter's operator, then list items with a sealed lowest price. On your local arbiter the demo sellers are already there. [`seed.mjs`](../arbiter/scripts/seed.mjs) shows how they were made.
