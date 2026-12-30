# Video script (draft, 30 Dec 2026)

**You explain it yourself, in your own voice, and you are on camera at the start and at the end.** No AI narration, no text-to-speech, no dubbing, no avatar. The words below are a draft: say them your way, and don't read them aloud word for word.

**Length: 1:50, and never 2:00 or more. Deadline: 11 Jan 2027, 16:00 UTC;** record by 8 Jan, so that there is time for a second try.

## Shots

| Time | Picture | You say | Shows |
| --- | --- | --- | --- |
| **0:00 to 0:12** | **You, on camera** | "Hi, I'm [name]. When two AI agents haggle, the first one to show its limit loses. So I built OpenArbiter. Both sides seal their limit, and plain code finds the price." | Idea |
| **0:12 to 0:22** | Oja's page: the headline, then a slow scroll to the market's list | "This is Oja, my demo food market in Lagos. The sellers are invented, and no money moves. Each seller has sealed the lowest price it takes." | Impact |
| **0:22 to 0:37** | Chat: the request already typed, press Enter. Cut. The dialog "Send this sealed bid to the arbiter?" Click **Seal and negotiate** | "I ask for two bags of rice within 48 hours, for 170,000 naira at most. The assistant prepares my bid, but the page asks me before anything is sealed." | Design |
| **0:37 to 0:52** | Cut. The offers in the chat and on the page, with what each saves | "The AI doesn't set the price. My code takes the middle, on a public price step. However many deals you make, you never get a limit closer than one step." | Idea, technology |
| **0:52 to 1:05** | Choose the lowest offer. Cut. The dialog "Accept this offer?" Click **Accept and settle**. The receipt with "Signature verified" | "I take the cheaper one. The assistant can't buy by itself, so I confirm. This is my signed receipt, already checked in my browser." | Design, technology |
| **1:05 to 1:20** | Tundolari Foodstuff: ask for the price of rice. The card with Oja's name and the request. Allow. Cut. The answer | "This is a different website, one seller's own shop. Its assistant wants to ask Oja's agents, and I have to agree first. Now it has today's price." | Technology |
| **1:20 to 1:36** | OpenArbiter's page: paste the receipt's number, check it, the result. Then a terminal: the offline command and `VALID` | "You don't have to trust me. Anyone can check this receipt on OpenArbiter's page, or offline with one command. Change one digit, and it fails." | Idea, technology |
| **1:36 to 1:50** | **You, on camera** | "It works in four currencies. Your website or your agent can use it today, and the code is open. Try it on Oja. The links are below." | Impact |

That is about 220 words in 110 seconds, two words a second: a calm speed with room for the clicks. The last column names the judging criterion that each shot serves; it isn't for the video.

**To sound like yourself:** read each line twice, look away, then say it in your own words. Record the camera shots first, the voice for the screen shots after that, one shot at a time. A small mistake is better than a perfect reading.

Put these on the picture as plain text: "Demo: no real payment" from 0:11 to 1:37, and "Waiting time cut" at every cut. The owner's real run took an estimated 20 to 30 seconds for each message, so the cuts have to be honest.

## Before you record

1. Check that Oja and the shop on production answer with your key. No run with a real model is recorded there yet.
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
- [ ] You are on camera at the start and at the end, and every word is your own voice. No AI voice, dubbing, avatar or generated picture
- [ ] No music. If you want some, it must be your own
- [ ] No other company's name or logo: no browser logo, desktop, provider's name or other tab. The page's address contains Cloudflare's `workers.dev`, so crop the address bar or show it only where the two sites differ
- [ ] No key, email, notification or real person's data
- [ ] Public on YouTube, and it plays in a private window
- [ ] Captions checked by hand: "Oja", "OpenArbiter" and "naira" are often misheard

**[CHECK]** These rules come from the repository's list of 27 Nov 2026. Compare them with the Devpost page before you record. In the challenge's forum a maintainer answered that a text-to-speech voice is fine ([#389](https://github.com/cognizant-ai-labs/agentic-web/discussions/389)), while the question quotes the overview page as "not AI generated". Your own voice meets both.
