# P5.7: a free model for Oja's visitors, paid by the site

Tier: **critical** (a server that holds the owner's provider key and spends money on anonymous requests, one more address in Oja's policy, a new Worker and database). Earlier records: [the plan of 24 Dec](../sprint-1/p5.7-proxy-plan.md), [the assessment of Google](../sprint-1/p5.7-google-assessment.md).

## Owner's decisions, 28 Dec 2026

- **Provider:** Google, `gemini-3.5-flash-lite`, on the **paid** tier.
- **Caps:** **$0.20 a day for one address, $2 a day for the whole site** during judging.
- **Kill switch from the first deploy.**
- Built on a branch, red tests first. **The first measurement is one real deal that the owner runs with their own key.**
- The staging list and the production list each go to the owner. Nothing is created or deployed before.
- Still standing from 24 Dec: Oja only (D3); one retry after a wait of at most 15 s, and a fixed note by the chat (D4); one exact address in Oja's `connect-src` (D5); the names `oja-llm-staging` and `oja-llm-production` (D6).

## Facts it rests on

| Fact | Source |
| --- | --- |
| $0.30 per million input tokens, $2.50 per million output tokens, thinking included; a "priority" tier costs 1.8 times as much | [Google's prices](https://aistudio.google.com/docs/pricing), 28 Dec |
| The highest output length covers thinking and answer together | [Google on thinking](https://ai.google.dev/gemini-api/docs/thinking), 28 Dec |
| The model thinks at "minimal" unless asked otherwise | [Google on the model](https://aistudio.google.com/docs/whats-new-gemini-3.6), 28 Dec |
| The runtime calls the proxy with `Content-Type` only, shows a `text/plain` refusal as written (300 characters), and sends Gemini's signature back in `tool_calls[].extra_content` | `sites/oja/runtime/llm.js` |
| **Not found:** how the OpenAI-style answer counts thinking, and whether a failed request is billed | the measurement shows the first; the second is assumed free for an answer of 4xx or 5xx |

## Design

A Worker with its own database, in `llm-proxy/`. A request passes these steps in order, and a refusal at any of them sends nothing to Google:

1. **Kill switch.** `DAILY_USD` is `0`, missing or not a plain amount: off.
2. **Origin** is exactly this environment's Oja. This stops other websites, not scripts.
3. **No key.** A request with a key is refused, never forwarded.
4. **Rate:** 40 calls a minute per address (a deal is about 10).
5. **Body:** at most 64 KB, and rebuilt from a list of known fields. The proxy sets the model and the highest output length. Text only: a picture's address is short, and its tokens are not. No tools but the site's own functions: Google's search is billed apart. No service tier.
6. **Money.** One database statement holds the call's highest possible cost for the address and for the site, or writes nothing. A token is at least one byte, so the body's bytes at the input price plus 1,024 output tokens is an upper bound. At the provider's `[DONE]`, the hold becomes what the reported tokens cost. Without a report, or without `[DONE]`, the hold stands.
7. **One retry** after 429 or 503, after `Retry-After` or 8 s, at most 15 s.
8. **The answer** is passed on line by line, known fields only. The provider's error text, headers and ids never are.

**An address** is an IPv4 address or an IPv6 `/64`, because one IPv6 household has 2^64 addresses. The database holds a salted hash that changes every day.

**Thinking** counts as output even if the report leaves it out of `completion_tokens`: output is the larger of `completion_tokens` and `total_tokens` minus `prompt_tokens`.

**The model's name** (left open in the assessment). Oja's network names `gemini-3.5-flash-lite`, so the page names the model that answers. A visitor's own key still gets its provider's model, Otari's included, because the settings fill it in when a key is entered. Only a key that the page doesn't recognise, with the Model field left empty, is affected: it goes to Otari with Google's model name and is refused there.

**On the page:** when the site pays, the note by the chat says that messages go through this site's server to Google, that the server doesn't keep them, and that a reply can pause. When the visitor uses their own key, the note is today's.

## Acceptance

1. Every refusal sends nothing to the provider and takes no money.
2. 50 calls at once never pass either cap, in the database look-alike and on a local Worker.
3. A key in a request reaches neither the provider nor the log. The provider's key goes to Google's address only, and only a local run may name another.
4. The provider's error text, with a made-up project id, appears in no reply, header or log.
5. A visitor without a key completes a bid and a purchase through the proxy in a real browser, 0 policy violations. A visitor with a key sends the proxy nothing.
6. With the switch off, the chat says so and how to go on with one's own key.
7. Oja without a proxy is built exactly as before.

## Slices

1. **Done.** The Worker, local: this plan's steps 1 to 8.
2. **Done.** Oja: manifest, build, policy, note, network model; browser checks with the scripted model.
3. **Command ready, waits for the owner.** The measurement: `node arbiter/scripts/worker-harness.mjs --port 8787 measure` asks for the owner's key without showing it, and reports calls, tokens and cost. The key is in a private temporary file while it runs, which is deleted at the end.
4. **Drafts.** [Staging list](staging-commands.md) and [production list](production-commands.md), for approval. The numbers of slice 3 go in first.

## Evidence (28 Dec 2026)

| Criterion | Shown by |
| --- | --- |
| 1, 3, 4 | `llm-proxy/test/`; red against a proxy that only forwards: `red-proxy.txt`, `red-done.txt` |
| 2 | `money.test.mjs`; 50 calls at once on a local Worker and D1, room for 19: 19 answered, 31 refused (`free-model.txt`) |
| 5, 6 | `free_model_check.py` in Chromium, Firefox and WebKit (`free-model.txt`); three deliberate breakages noticed in each (`free-model-controls.txt`) |
| 7 | `free-model.test.mjs` (red first: `red-oja.txt`): the router and the policy are as before. **The network's model name is the one difference**, for every environment |
| Slice 3 | a rehearsal with a made-up key and the scripted model, whose token numbers are made up: `measure-rehearsal.txt` |

**Not shown yet:** anything with the real Google service. The scripted model proves the path, not Google's token counts, its signatures in a real answer, or a real 503.

**This branch isn't merged before the production run of the redesign and #78:** that list needs `main` to stay where it is.
