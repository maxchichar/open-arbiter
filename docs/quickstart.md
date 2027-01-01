# Quickstart: negotiate from your own site or agent

Open Arbiter takes a buyer's most and a seller's least, both sealed, and answers with one price by a fixed public rule. This guide takes you from nothing to a signed deal that you have checked yourself, and then to a page on your own site.

**Deals here are made on an arbiter on your own machine.** Settlement is simulated everywhere: no money moves. The public demo arbiter is `https://open-arbiter-production.openarbiter.workers.dev`. Open it in a browser to look around, but please don't make test deals there, because its log is kept for good.

## 1. Start an arbiter

You need Node 24 or later and git.

```shell start
git clone https://github.com/maxchichar/open-arbiter
cd open-arbiter && npm install
node arbiter/scripts/worker-harness.mjs --port 8787 --serve seed
```

It is ready when it prints its address. It has demo sellers with rice, garri, beans and more, its own signing key, and a database that is thrown away when you press Ctrl-C.

## 2. Make a deal

Pick one of three ways. They reach the same arbiter by the same rules.

### From a web page or Node: one file

Copy `sites/oja/js/arbiter-client.js` into your project. It has no dependencies. It makes the buyer's secret itself and keeps it out of your page's state and your model's context.

```js deal.mjs
import { ArbiterClient } from "./arbiter-client.js";
import { writeFileSync } from "node:fs";

const arbiter = new ArbiterClient(
  "http://127.0.0.1:8787");

const asked = await arbiter.negotiate({
  sku: "rice-50kg",
  quantity: 2,
  maxTotal: 176000, // naira
  deliverWithinHours: 48, // change this to ask again
});
if (!asked.ok) throw new Error(asked.reason);

const { agreement, message, offers } = asked.outcome;
if (!agreement) throw new Error(message);

const best = offers[0];
console.log(best.vendor_name, best.currency, best.total);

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
A=http://127.0.0.1:8787
curl -s "$A/v1/catalog?sku=rice-50kg"
```

Seal what you want and the most you will pay. `max_total_cents` is in the smallest unit of the currency, so this is ₦176,000, the same as in the JavaScript above. Only the hours differ, because the arbiter answers the same question from one address only once:

```shell mandate
A=http://127.0.0.1:8787
# Kobo: 17600000 is ₦176,000.
# Change the hours to ask again.
curl -s "$A/v1/mandates" \
  -H 'content-type: application/json' \
  -d '{
    "sku": "rice-50kg",
    "quantity": 2,
    "max_total_cents": 17600000,
    "deliver_within_hours": 72
  }'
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
{
  "url":
    "http://127.0.0.1:8787/mcp",
  "tools": ["list_catalog", "negotiate"]
}
```

Over MCP the `buyer_token` goes to whoever called, so your model sees it. **Leave `accept_offer` out**, and let your own code accept after a person agrees. A model that holds both can buy by itself.

The same call by hand (amounts here are in naira, not kobo):

```shell mcp-negotiate
A=http://127.0.0.1:8787
curl -s "$A/mcp" -H 'content-type: application/json' -d '{
  "jsonrpc": "2.0", "id": 1, "method": "tools/call",
  "params": { "name": "negotiate", "arguments": {
    "sku": "rice-50kg", "quantity": 3, "max_total": 264000,
    "deliver_within_hours": 48 } } }'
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

## 4. Put it on your own site

Your page can be on any origin. It needs three files: `arbiter-client.js` from step 2, and these two.

```html index.html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; img-src 'self'; connect-src http://127.0.0.1:8787; base-uri 'none'; form-action 'none'">
<title>Buy rice</title>
<script type="module" src="shop.js"></script>
</head>
<body>
<main>
<h1>Buy rice</h1>
<form id="ask">
  <p><label>Bags <input id="quantity" type="number" min="1" max="100" value="2" required></label></p>
  <p><label>The most I will pay in total, in naira <input id="most" type="number" min="1" step="0.01" required></label></p>
  <button>Ask for a price</button>
</form>
<p id="said" role="status"></p>
<button id="accept" hidden></button>
</main>
</body>
</html>
```

```js shop.js
import { ArbiterClient } from "./arbiter-client.js";

const arbiter = new ArbiterClient("http://127.0.0.1:8787");
const at = (id) => document.getElementById(id);
const say = (text) => { at("said").textContent = text; }; // always as text: a seller wrote the names
let offer = null;

at("ask").addEventListener("submit", async (event) => {
  event.preventDefault();
  offer = null;
  at("accept").hidden = true;
  say("Asking…");
  const asked = await arbiter.negotiate({
    sku: "rice-50kg", quantity: at("quantity").valueAsNumber, maxTotal: at("most").valueAsNumber, deliverWithinHours: 48,
  });
  if (!asked.ok) return say(asked.reason);
  if (!asked.outcome.agreement) return say(asked.outcome.message);
  offer = asked.outcome.offers[0];
  const price = `${offer.currency} ${offer.total.toLocaleString("en")}`;
  say(`${offer.vendor_name} offers ${offer.quantity} for ${price}.`);
  at("accept").textContent = `Buy ${offer.quantity} for ${price}`;
  at("accept").hidden = false;
});

// Only this click buys.
at("accept").addEventListener("click", async () => {
  at("accept").hidden = true; // one click, one purchase
  const deal = await arbiter.accept(offer.offer_id);
  if (deal.unknown) return say("No answer came back. You may have bought it, so don't buy it again yet.");
  if (!deal.ok) return say(deal.reason);
  const check = await arbiter.verify(deal);
  say(`Receipt ${deal.receipt.receipt_id}: ${check.valid ? "valid" : "NOT valid"}. This is a demo: no money moved.`);
});
```

Serve the folder and open `http://127.0.0.1:8090/`:

```shell serve
python3 -m http.server 8090 --bind 127.0.0.1
```

Apart from its own files, the page's policy lets it reach one address, the arbiter's. The buyer's maximum goes there and nowhere else.

### If your site has its own agent

On the agentic-web runtime, give your agent two actions. Save this as `site-actions.js` beside `arbiter-client.js`, and name it in your manifest as `"actions": { "version": 1, "module": "./site-actions.js" }`:

```js site-actions.js
import { ArbiterClient } from "./arbiter-client.js";

const arbiter = new ArbiterClient("http://127.0.0.1:8787");

export function registerActions(actions) {
  actions.register({
    name: "negotiate",
    description: "Ask the arbiter for a price in naira. Needs the most the visitor will pay in total: ask them, and never choose it for them.",
    effect: "irreversible", // the runtime asks the visitor first
    inputSchema: {
      type: "object", additionalProperties: false, required: ["sku", "quantity", "max_total", "deliver_within_hours"],
      properties: {
        sku: { type: "string", minLength: 1, maxLength: 64 },
        quantity: { type: "integer", minimum: 1, maximum: 10000 },
        max_total: { type: "number", minimum: 1, maximum: 10000000 },
        deliver_within_hours: { type: "integer", minimum: 0, maximum: 2160 },
      },
    },
    execute: (a) => arbiter.negotiate({ sku: a.sku, quantity: a.quantity, maxTotal: a.max_total, deliverWithinHours: a.deliver_within_hours }),
  });
  actions.register({
    name: "accept_offer",
    description: "Buy: accept one offer. It is binding. Call it only after the visitor chose this seller and this price.",
    effect: "irreversible",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["offer_id"],
      properties: { offer_id: { type: "string", minLength: 5, maxLength: 64 } },
    },
    execute: async ({ offer_id }, context) => {
      const deal = await arbiter.accept(offer_id, { signal: context?.signal });
      if (deal.unknown) throw new Error(deal.reason); // the runtime then reports "unknown", so nobody buys twice
      return deal.ok ? { ...deal, valid: (await arbiter.verify(deal)).valid === true } : deal;
    },
  });
}
```

The buyer's secret stays in `ArbiterClient`, so your model can't accept an offer without the visitor's yes. Oja does the same with more checks: [`site-actions.js`](../sites/oja/site-actions.js).

## Before your site goes live

- **Pin the keys.** Pass them as `new ArbiterClient(url, { pinnedKeys: [...] })`. For an arbiter that isn't on your machine, the client reports every receipt as not verified until you do. Never fetch the keys at the moment you check: that asks the arbiter to vouch for itself.
- **Ask a person before `accept`**, with a button or the runtime's question, as above.
- **Send the policy as a header.** Name your arbiter in `connect-src`, and add `frame-ancestors 'none'`, which works only in a header: without it, another site could put your buy button in a frame and trick someone into clicking it.
- **Use HTTPS.** The client needs the browser's cryptography, which plain `http://` pages have only on your own machine.
- **Keep the buyer's token private.** Whoever has it can accept the offers. Don't log it, show it, or give it to a model.
- **Read a receipt's amounts by its `version`.** Version 2 has `total_minor`, version 1 has `total_cents`. Both are in the currency's smallest unit; divide by 10 to the power of `currency_decimals`, which is 6 for USDC and otherwise 2.
- **Name the currency** if it isn't naira: `currency: "USD"`, `"EUR"` or `"USDC"`. Nothing is ever converted.

## When it says no

Every error is JSON with an `error` code. These are the ones a buyer meets; [the README](../README.md#error-codes) has them all.

| Code | What to do |
| --- | --- |
| `identical_terms` | You already asked for exactly this. Change the quantity, the delivery time or the sellers |
| `item_unavailable` | Nobody sells that item, or a seller you named in `vendor_ids` doesn't. The catalogue lists the items and who sells them |
| `currency_unavailable` | Nobody sells this item in that currency. The catalogue says which they use |
| `quantity_over_limit` | One bid may ask for 10 units at most. The answer's `max_quantity` says how many |
| `offer_expired` | Offers last 15 minutes. Negotiate again with other terms |
| `out_of_stock` | The seller ran out. Nothing changed; another offer may still be open |
| `rate_limited` | 20 negotiations per item per day from one address; the public arbiter may allow fewer, and `GET /` says how many |
| `rate_limited_ip` | 100 requests a minute from one address. Wait for the time in `retry-after` |
| `busy` | Too many wrote at once, and nothing of yours was written. Ask again after a moment; `ArbiterClient` does so once by itself |
| `internal` | Unknown outcome. Read the state again before repeating anything binding |

"No agreement" isn't an error. It means that the two sealed limits don't meet, and the answer doesn't say by how much.

## What stays private

The other side never sees your limit, but prices do say something about it. [ADR 0001](decisions/0001-price-leakage-policy.md) gives the bound: any number of deals narrows a seller's limit to no less than one price step. The arbiter's operator can see both limits.

## Selling

Sellers get a key from the arbiter's operator, then list items with a sealed lowest price. On your local arbiter the demo sellers are already there. [`seed.mjs`](../arbiter/scripts/seed.mjs) shows how they were made.
