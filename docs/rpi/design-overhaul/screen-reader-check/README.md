# Automated in place of the human screen-reader pass

Request: owner, 29 Dec 2026. It replaces the owner's pass with Orca as G0's condition, if every check passes. **One doesn't, so the production run waited for the owner's decision.** Later the same day the owner accepted the point for now ("pre-existing and still announced"), and the run was done ([results](../production-results.md)). The focus will move to the receipt in the next Oja list.

**Run:** staging, 29 Dec 2026, 19:03 to 19:09 UTC, Playwright's Chromium 160 and Firefox 159, a scripted model and no real key. Oja served exactly the files of `C` just before (160 of 160). Two simulated deals: `rct_UVLiyof9noA3Sm57` and `rct_Cx9g65umgmtHGoYn`.

| Asked for | Result in both browsers |
| --- | --- |
| 1. From asking for offers until 60 s after them: one announcement with the number of offers and the best price, no repeats | **Pass.** One change of one live region: "2 offers for 1 × garri-ijebu-50kg. Best: ₦47,200 from Zuvaleko Grains." Nothing more for 65 s |
| 2. The box has a name, and the focus moves into it | **Pass.** "Accept this offer?"; the focus is on "Accept and settle" and visible |
| 2. The receipt is announced once | **Pass.** "Deal: 1 × White garri, 50 kg bag from Zuvaleko Grains for ₦47,200. The receipt is below." Nothing more for 65 s |
| 2. The receipt can be reached with the keyboard | **Fail.** None of the 42 Tab stops is in the receipt: it is text, without a link or a button. After confirming, the focus is on no control, because the button that opened the box is gone. Page Down does bring the receipt into view |
| 3. Keyboard only, on the arbiter's page and Oja (market, chat settings, seller page, with offers, with a receipt) | **Pass.** Tab reaches every control, each has a visible focus, and each button and link has a name |

**The same in production today:** `f4049b1` draws the receipt the same way and doesn't move the focus either, by its code. So this isn't new in `C`.

**Could the check fail?** Nine things broken on purpose, on a local copy, in both browsers: 18 of 18 noticed ([list](controls.txt)).

**Not shown:** what a real screen reader says and in which order, Safari, and the chat's way to a deal (these deals were made with the form).

Files: [`check.py`](check.py), and its output for [Oja in Chromium](oja-chromium.txt), [Oja in Firefox](oja-firefox.txt), the arbiter's page in [Chromium](arbiter-chromium.txt) and [Firefox](arbiter-firefox.txt).

**Changed after this run:** `check.py` now asks that the focus is on the receipt after confirming, and stays there ([receipt focus](../../receipt-focus/README.md)). The version that made the output above is in git, at `3e01176`.
