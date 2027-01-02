# No key? Get a free Google AI Studio key

Tier: standard (page text, README). Owner's order, 2 Jan 2027: the free-model proxy (P5.7, #80) is **parked until after the submission**. Instead, a short guide in Oja's settings and the README leads a visitor without a key to a free one from Google, for Flash-Lite.

## Research

**What was there.** The runtime's settings panel has a box, "Don't have an API key?", with links to four providers and no steps. It shows only while the key field is empty. Oja already fills in `gemini-3.5-flash-lite` for a Google key (`js/provider-guard.js`).

**What Google says**, read on 2 Jan 2027:

| Said in the guide | Source |
| --- | --- |
| The key page is `https://aistudio.google.com/apikey`. A new user may get a key made for them; otherwise "Create API key" | [API keys](https://aistudio.google.com/docs/api-key) |
| A new key can take up to a minute to work | the same |
| `gemini-3.5-flash-lite`: input and output are free of charge on the free tier; it can call functions | [the model's page](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) |
| Limits per day, counted per project | [Rate limits](https://aistudio.google.com/docs/rate-limits) |
| Free use may improve Google's products, and people may read it; no personal information; 18 or older | [Terms](https://aistudio.google.com/docs/terms) |
| In the EEA, Switzerland and the UK, only paid use for an app offered to users there | the same |

**Left out** because those pages don't say it: that no payment card is needed.

**New keys start with `AQ.`** The runtime's panel recognises them. Users on Google's forum reported in 2026 that such keys were refused on the OpenAI-compatible address, which is the one the runtime uses, and no page confirms a fix. On 2 Jan 2027 that address answered a made-up `AQ.` key with "Invalid Auth key" and a made-up `AIza` key with "Please pass a valid API key", so it knows both kinds, and it allows calls from a browser. **A real new key has not been tried.** That is a step for the owner in the staging list, before production.

## Plan

- Put the guide inside the runtime's own box, so it goes away with it once there is a key. `runtime/` stays as it is.
- The address comes from the runtime's provider list and the model from this page's own setting, and a test keeps both equal to the text. The README says the same.
- No change to the page's security policy: a link in a new tab needs none.
- Only Oja's files change, so the storefront isn't deployed.

## Evidence

| Check | Result |
| --- | --- |
| Red first | [red](red.txt): 3 of 4 fail; the fourth shows that the panel recognises both kinds of key |
| All unit tests | [green](green.txt): all pass |
| Chromium, Firefox and WebKit, light on a phone and dark on a desktop | shown without a key, hidden with one; opens from the keyboard; three numbered steps; the link; axe; nothing cut off |
| Broken on purpose: another address, no numbers | both noticed, in all three browsers |
| Page weight on 3G | 88.5 of 95 KB |
| Slow networks | The slow-network control once showed "The assistant could not load", and the reason wasn't recorded. It didn't come back: 22 more slow loads of this version and 22 of `main` all ended ready, and the full control then passed |
