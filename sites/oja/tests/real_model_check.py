"""One buy flow on a deployed Oja with a real model, on the visitor's own key (BYOK).

    python3 sites/oja/tests/real_model_check.py https://oja-staging.openarbiter.workers.dev

Opens a visible browser with an empty, throwaway profile. You add your key under "AI model settings" (or
with Connect with Otari); the script then sends the messages, confirms the two dialogs and times each
step. The key is typed only into the page: the script takes no key from the terminal, its arguments or the
environment, never reads it from the page, storage or requests, and takes no screenshots. It prints step
names, times, the model line and the receipt id, never page text or a traceback, because Playwright's error
messages include the page's form fields. The key is gone when the window closes. Staging only: it accepts an offer.
OJA_FAKE=1 rehearses it headless, with tests/fake-llm.mjs on :8799 in place of the provider.
OJA_FAKE=fail forces a failure with a made-up key in the form; the output must not contain the key.
"""
import json
import os
import random
import re
import sys
import time

for name in ("DEBUG", "PWDEBUG", "DEBUG_FILE"):  # Playwright's debug logs would include the provider requests
    os.environ.pop(name, None)

from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

SITE = sys.argv[1].rstrip("/")
assert "production" not in SITE, "staging only"
FAKE = os.environ.get("OJA_FAKE", "")  # a mode, not a key
FAKE_KEY = "made-up-key-0123456789abcdef-WXYZ"
LIMIT = 90  # seconds the runtime gives one message's agents; time on a dialog does not count
CHAT = "#ns-msgs .ns-msg.bot"


STEP = ["start"]


class Failed(Exception):
    """A failure whose text is ours, so it is safe to print."""


def step(name):
    STEP[0] = name


def ask(page, text, button):
    """Send one message and confirm its dialog. Returns agent seconds before the dialog and after it."""
    page.fill("#ns-input", text)
    start = time.monotonic()
    page.click("#ns-send")
    dialog = page.locator("dialog.assistant-review[open]")
    while not dialog.count():
        if time.monotonic() - start > LIMIT + 15:
            raise Failed(f"no dialog within {LIMIT + 15} s; read the assistant's last reply in the window")
        page.wait_for_timeout(100)
    thinking = time.monotonic() - start
    dialog.locator("button", has_text=button).click()
    return thinking, time.monotonic()


def flow(page):
    step("open the site")
    page.goto(SITE + "/")
    expect(page.locator(".item-card").first).to_be_visible(timeout=45000)
    page.locator("#assistant").scroll_into_view_if_needed()
    print("Add your key in the browser window (AI model settings). Waiting up to 10 minutes; do not send a message yourself.", flush=True)
    step("wait for your key")
    in_use = page.locator("#ns-in-use")
    expect(in_use).to_contain_text(re.compile("key (ending|set)"), timeout=600_000)
    print(re.split(r"\s*·?\s*key (?:ending|set)", in_use.text_content())[0], flush=True)
    if FAKE == "fail":
        page.evaluate("(k) => { document.querySelectorAll('details').forEach((d) => { d.open = true; }); document.querySelector('#ns-key').value = k; }", FAKE_KEY)
        expect(page.locator("#not-on-the-page")).to_contain_text("x", timeout=500)
    page.wait_for_timeout(2000)

    step("negotiate")
    total = time.monotonic()
    hours = random.randint(25, 71)
    t1, confirmed = ask(page, f"I need 2 bags of rice within {hours} hours and won't pay more than 170,000 naira in total.", "Seal and negotiate")
    print(f"bid dialog after {t1:.1f} s", flush=True)
    expect(page.locator(".offers li button").first).to_be_visible(timeout=45000)
    before = page.locator(".offers li").count()
    expect(page.locator("#ns-input")).to_be_enabled(timeout=(LIMIT + 15) * 1000)
    expect(page.locator(CHAT).last).to_contain_text("₦", timeout=(LIMIT + 15) * 1000)
    page.wait_for_function("() => { const t = [...document.querySelectorAll('#ns-msgs .ns-msg.bot')].at(-1).innerText; const same = window.__last === t; window.__last = t; return same; }", polling=2500, timeout=60000)
    print(f"offers: {before}; model's answer {time.monotonic() - confirmed:.1f} s after the confirmation", flush=True)

    step("accept the offer")
    t2, accepted = ask(page, "Accept the cheapest offer.", "Accept and settle")
    print(f"accept dialog after {t2:.1f} s", flush=True)
    step("verify the receipt")
    badge = page.locator(".receipt .badge").first
    expect(badge).to_have_text(re.compile("^signature verified$", re.I), timeout=45000)
    print(f"receipt {re.search(r"rct_[\w-]{16}", page.locator('.receipt').first.inner_text()).group()} verified in the browser {time.monotonic() - accepted:.1f} s after Accept")
    print(f"TIME TO RECEIPT {time.monotonic() - total:.1f} s from the first message; longest wait for a dialog {max(t1, t2):.1f} s (limit {LIMIT} s)")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=bool(FAKE))
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    if FAKE:
        profile = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test", "key": FAKE_KEY, "model": "fake-1", "router": "https://api.otari.ai/v1", "runner": False, "updatedAt": ""}]}
        context.add_init_script(f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(profile))});")
        context.route("https://api.otari.ai/**", lambda r: r.fulfill(response=r.fetch(url="http://127.0.0.1:8799" + urlparse(r.request.url).path)))
    page = context.new_page()
    ok = False
    try:
        flow(page)
        ok = True
    except Failed as e:
        print(f"FAILED at: {STEP[0]}: {e}")
    except BaseException as e:  # never the message: it can hold the page's form fields
        print(f"FAILED at: {STEP[0]} ({type(e).__name__})")
    if not ok and not FAKE:
        print("The window stays open for 5 minutes so you can read it.", flush=True)
        try:
            page.wait_for_event("close", timeout=300_000)
        except BaseException:
            pass
    try:
        browser.close()
    except BaseException:
        pass
if not ok:
    sys.exit(1)
print("REAL MODEL CHECK OK" if not FAKE else "REHEARSAL OK (scripted model)")
