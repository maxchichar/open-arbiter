# Video script (draft, 30 Dec 2026)

**Length: 1:50, and never 2:00 or more.** Production has shown the new pages since 29 Dec 2026, so it can be recorded. The text is a draft: say it in your own words and with your own voice. The requirements list says that the video can't be AI-generated.

## Shots

| Time | Picture | You say |
| --- | --- | --- |
| **0:00 to 0:11** | **You, on camera** | "When two AI agents haggle, the first one to show its limit loses. I'm [name]. OpenArbiter lets both sides agree on a price and keep their limits sealed." |
| **0:11 to 0:21** | Oja's page: the headline, then a slow scroll to the market's list | "This is Oja, a demo food market in Lagos. The sellers are invented, and no money moves. Each seller has sealed the lowest price it accepts." |
| **0:21 to 0:36** | Chat: the request already typed, press Enter. Cut. The dialog "Send this sealed bid to the arbiter?" Click **Seal and negotiate** | "I ask for two bags of rice within 48 hours, for 170,000 naira at most. The assistant prepares the bid, and the page asks me before it is sealed." |
| **0:36 to 0:50** | Cut. The offers in the chat and on the page, with what each saves | "Fixed code sets the price, not the AI. It takes the middle, on a public price step. However many deals you make, nobody's limit is known closer than one step." |
| **0:50 to 1:04** | Choose the lowest offer. Cut. The dialog "Accept this offer?" Click **Accept and settle**. The receipt with "Signature verified" | "I take the lower one. The assistant can't buy alone: I confirm. And here is a signed receipt, already checked in my browser." |
| **1:04 to 1:20** | Tundolari Foodstuff: ask for the price of rice. The card with Oja's name and the request. Allow. Cut. The answer | "This is another website, one seller's own shop. Its assistant asks Oja's agents, but only after I agree on this card. Now it has today's price." |
| **1:20 to 1:37** | OpenArbiter's page: paste the receipt's number, **Fetch and check**, the result. Then a terminal: the offline command and `VALID` | "Anyone can check that receipt, on OpenArbiter's page or offline with one command. If one digit changes, the check fails." |
| **1:37 to 1:50** | **You, on camera** | "It works in four currencies, and any site can add it with one file. Next, sellers sign each deal too. Try it on Oja. The link is below." |

That is about 210 words in 110 seconds, a calm speed with room for the clicks.

Put these on the picture as plain text: "Demo: no real payment" from 0:11 to 1:37, and "Waiting time cut" at every cut. The owner's real run took an estimated 20 to 30 seconds for each message, so the cuts have to be honest.

## Before you record

1. Check that Oja on production answers with your key. No run with a real model is recorded there yet.
2. Use a new browser profile without extensions, bookmarks or your name. Window 1280 × 720, light mode, zoom 110%.
3. Add your key first, then **close AI model settings**. No key, key ending or provider's name should be in the picture. Look at the "In use" line and at the **Connect with …** buttons.
4. Use new terms for every take: from one address, the same terms can be negotiated only once.

| Take | Type this | Always gives |
| --- | --- | --- |
| 1 | I need 2 bags of rice within 48 hours and won't pay more than 170,000 naira in total. | Two offers, ₦156,800 to ₦169,600 |
| 2 | I need 3 bags of rice within 48 hours and won't pay more than 260,000 naira in total. | Two offers, ₦235,200 to ₦254,400 |
| 3 | I need 2 bags of rice within 40 hours and won't pay more than 170,000 naira in total. | As take 1 |

Both sellers need enough stock, and each purchase takes some. Every listing was set to 200 on 29 Dec 2026. Every deal on production stays in its log for good, so practise on staging.

For the shop, type: "What does rice cost on Oja today, and is it in stock?"

For the terminal, have this ready, with your receipt's number:

```shell
curl -s https://open-arbiter-production.openarbiter.workers.dev/v1/receipts/rct_… > receipt.json
node arbiter/scripts/verify-receipt.mjs receipt.json
```

## Rules to keep

- [ ] Under 2:00, checked on the finished file and on YouTube
- [ ] You are on camera at the start and at the end, with your own voice
- [ ] No music. If you want some, it must be your own
- [ ] No other company's name or logo: no browser logo, desktop, provider's name or other tab. The page's address contains Cloudflare's `workers.dev`, so crop the address bar or show it only where the two sites differ
- [ ] No key, email, notification or real person's data
- [ ] Public on YouTube, and it plays in a private window
- [ ] Captions checked by hand: "Oja", "OpenArbiter" and "naira" are often misheard

**[CHECK]** These rules come from the repository's list of 27 Nov 2026. Compare them with the Devpost page before you record.
