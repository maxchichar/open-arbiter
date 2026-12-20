"""One buy flow on a deployed Oja with a real model, on the visitor's own key (BYOK).

    python3 sites/oja/tests/real_model_check.py https://oja-staging.openarbiter.workers.dev

Opens a visible browser with an empty, throwaway profile. You add your key under "AI model settings" (or
with Connect with Otari); the script then sends the messages, confirms the two dialogs and times each
step. It never reads the key, storage, request headers or bodies, takes no screenshots, and redacts
key-shaped text from what it prints. The key is gone when the window closes. Staging only: it accepts an offer.
OJA_FAKE=1 rehearses it headless, with tests/fake-llm.mjs on :8799 in place of the provider.
"""
import json
import os
import random
import re
import sys
import time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

SITE = sys.argv[1].rstrip("/")
assert "production" not in SITE, "staging only"
FAKE = os.environ.get("OJA_FAKE") == "1"
LIMIT = 90  # seconds the runtime gives one message's agents; time on a dialog does not count
CHAT = "#ns-msgs .ns-msg.bot"


def clean(text):
    return re.sub(r"\S*[A-Za-z0-9_\-]{20,}\S*", lambda m: m.group() if "rct_" in m.group() else "[redacted]", text.replace("\n", " "))[:240]


def ask(page, text, button):
    """Send one message and confirm its dialog. Returns agent seconds before the dialog and after it."""
    page.fill("#ns-input", text)
    start = time.monotonic()
    page.click("#ns-send")
    dialog = page.locator("dialog.assistant-review[open]")
    while not dialog.count():
        if time.monotonic() - start > LIMIT + 15:
            raise AssertionError(f"no dialog within {LIMIT + 15} s. Last reply: {clean(page.locator(CHAT).last.inner_text())}")
        page.wait_for_timeout(100)
    thinking = time.monotonic() - start
    dialog.locator("button", has_text=button).click()
    return thinking, time.monotonic()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=FAKE)
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    if FAKE:
        profile = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test", "key": "test-key", "model": "fake-1", "router": "https://api.otari.ai/v1", "runner": False, "updatedAt": ""}]}
        context.add_init_script(f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(profile))});")
        context.route("https://api.otari.ai/**", lambda r: r.fulfill(response=r.fetch(url="http://127.0.0.1:8799" + urlparse(r.request.url).path)))
    page = context.new_page()
    page.goto(SITE + "/")
    expect(page.locator(".item-card").first).to_be_visible(timeout=45000)
    page.locator("#assistant").scroll_into_view_if_needed()
    print("Add your key in the browser window (AI model settings). Waiting up to 10 minutes; do not send a message yourself.", flush=True)
    in_use = page.locator("#ns-in-use")
    expect(in_use).to_contain_text(re.compile("key (ending|set)"), timeout=600_000)
    print("in use:", re.split(r"\s·\s*key (?:ending|set)", in_use.text_content())[0], flush=True)
    page.wait_for_timeout(2000)

    total = time.monotonic()
    hours = random.randint(25, 71)
    t1, confirmed = ask(page, f"I need 2 bags of rice within {hours} hours and won't pay more than 170,000 naira in total.", "Seal and negotiate")
    print(f"bid dialog after {t1:.1f} s", flush=True)
    expect(page.locator(".offers li button").first).to_be_visible(timeout=45000)
    before = page.locator(".offers li").count()
    expect(page.locator("#ns-input")).to_be_enabled(timeout=(LIMIT + 15) * 1000)
    expect(page.locator(CHAT).last).to_contain_text("₦", timeout=(LIMIT + 15) * 1000)
    page.wait_for_function("() => { const t = [...document.querySelectorAll('#ns-msgs .ns-msg.bot')].at(-1).innerText; const same = window.__last === t; window.__last = t; return same; }", polling=2500, timeout=60000)
    print(f"offers: {before}; model's answer {time.monotonic() - confirmed:.1f} s after the confirmation: {clean(page.locator(CHAT).last.inner_text())}", flush=True)

    t2, accepted = ask(page, "Accept the cheapest offer.", "Accept and settle")
    print(f"accept dialog after {t2:.1f} s", flush=True)
    badge = page.locator(".receipt .badge").first
    expect(badge).to_have_text(re.compile("^signature verified$", re.I), timeout=45000)
    print(f"receipt {page.locator('.receipt .small').first.inner_text().split()[1]} verified in the browser {time.monotonic() - accepted:.1f} s after Accept")
    print(f"TIME TO RECEIPT {time.monotonic() - total:.1f} s from the first message; longest wait for a dialog {max(t1, t2):.1f} s (limit {LIMIT} s)")
    browser.close()
print("REAL MODEL CHECK OK" if not FAKE else "REHEARSAL OK (scripted model)")
