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
OJA_FAKE=429 makes the provider answer 429, with a made-up org id in the body, until the script has waited and
sent the message again; the output must not contain the org id. OJA_FAKE=429twice keeps answering 429: the script must
stop after its one retry.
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
LIMIT = 90  # seconds the runtime gives one message, over all its model calls; the waits for a dialog don't count
DIALOG_WAIT = 300  # how long to wait for a dialog: provider rate-limit waits count here, so it is not a limit
RETRY_WAIT = 2 if FAKE else 60  # after a 429 ends a message without a dialog, wait this long and send it once more
CHAT = "#ns-msgs .ns-msg.bot"


STEP = ["start"]
FAKE_ORG = "org_FAKEORG0123456789"  # OJA_FAKE=429: a made-up org id in the 429 body; the output must not contain it
THROTTLE = [FAKE in ("429", "429twice")]  # the fake provider answers 429: until the script has waited once (429), or always (429twice)


def fake_provider(route):
    if THROTTLE[0] and route.request.url.endswith("/chat/completions"):
        body = {"error": {"message": f"Rate limit reached for model in organization {FAKE_ORG} on tokens per minute (TPM): Limit 8000", "type": "tokens"}}
        return route.fulfill(status=429, headers={"content-type": "application/json", "retry-after": "0"}, body=json.dumps(body))
    return route.fulfill(response=route.fetch(url="http://127.0.0.1:8799" + urlparse(route.request.url).path))


class Failed(Exception):
    """A failure whose text is ours, so it is safe to print."""


def step(name):
    STEP[0] = name


CALLS = {"open": {}, "seconds": [], "429": 0, "503": 0}  # model calls to the provider: timings and statuses only
# P5.1 (S1-1): model calls per turn, to measure the dealer's extra call against the one-agent run.
# Per turn: calls, their seconds, and the characters each request sent (its body's length only).
TURN = ["setup"]
TURNS = {}


def watch_model_calls(page):
    """Time each model request; never read its URL beyond the path, its headers, or its body beyond its length."""
    is_call = lambda r: r.method == "POST" and urlparse(r.url).path.endswith("/chat/completions")
    def started(r):
        if is_call(r):
            CALLS["open"][r] = (time.monotonic(), TURN[0])
            turn = TURNS.setdefault(TURN[0], {"calls": 0, "seconds": 0.0, "chars": 0})
            turn["calls"] += 1
            turn["chars"] += len(r.post_data_buffer or b"")
    def ended(r):
        opened = CALLS["open"].pop(r, None)
        if opened is not None:
            CALLS["seconds"].append(time.monotonic() - opened[0])
            TURNS[opened[1]]["seconds"] += CALLS["seconds"][-1]
    def answered(resp):
        if resp.status in (429, 503) and is_call(resp.request):
            CALLS[str(resp.status)] += 1
    page.on("request", started)
    page.on("requestfinished", ended)
    page.on("requestfailed", ended)
    page.on("response", answered)


def ask(page, text, button):
    """Send one message and confirm its dialog. Returns the wait for the dialog and the time it was confirmed.
    If the message ends without a dialog after a provider 429, wait and send it once more. That is safe:
    nothing irreversible happens before the visitor confirms a dialog."""
    dialog = page.locator("dialog.assistant-review[open]")
    box = page.locator("#ns-input")
    start = time.monotonic()
    for attempt in (1, 2):
        throttled, replies = CALLS["429"], page.locator(CHAT).count()
        page.fill("#ns-input", text)
        page.click("#ns-send")
        sent = time.monotonic()
        while not dialog.count():
            if CALLS["429"] > throttled and page.locator(CHAT).count() > replies and box.is_enabled() and not CALLS["open"]:
                page.wait_for_timeout(1000)  # let a retry inside the runtime start, if it makes one
                if not dialog.count() and box.is_enabled() and not CALLS["open"]:
                    break  # the message ended on a 429, without a dialog
            if time.monotonic() - sent > DIALOG_WAIT:
                raise Failed(f"no dialog within {DIALOG_WAIT} s; read the assistant's last reply in the window")
            page.wait_for_timeout(100)
        if dialog.count():
            break
        if attempt == 2:
            raise Failed("the provider answered 429 (rate limit) again after one wait; try again in a few minutes")
        print(f"provider rate limit (HTTP 429): waiting {RETRY_WAIT} s, then sending the message once more", flush=True)
        THROTTLE[0] = FAKE == "429twice"
        page.wait_for_timeout(RETRY_WAIT * 1000)
    thinking = time.monotonic() - start
    dialog.locator("button", has_text=button).click()
    return thinking, time.monotonic()


def report():
    """Each message's model calls against its 90 seconds. After a failure too: it shows how far the message got."""
    for name in ("bid", "accept"):
        t = TURNS.get(name, {"calls": 0, "seconds": 0.0, "chars": 0})
        print(f"{name} turn: {t['calls']} model calls, {t['seconds']:.1f} of {LIMIT} s, {t['chars']} characters sent (about {t['chars'] // 4} tokens in)")
    print(f"longest single model call {max(CALLS['seconds'], default=0.0):.1f} s; {len(CALLS['seconds'])} model calls finished, {CALLS['429']} answered 429, {CALLS['503']} answered 503")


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
    TURN[0] = "bid"
    total = time.monotonic()
    hours = random.randint(25, 71)
    t1, confirmed = ask(page, f"I need 2 bags of rice within {hours} hours and won't pay more than 170,000 naira in total.", "Seal and negotiate")
    print(f"bid dialog after {t1:.1f} s", flush=True)
    expect(page.locator(".offers li button").first).to_be_visible(timeout=45000)
    before = page.locator(".offers li").count()
    expect(page.locator("#ns-input")).to_be_enabled(timeout=DIALOG_WAIT * 1000)
    expect(page.locator(CHAT).last).to_contain_text("₦", timeout=DIALOG_WAIT * 1000)
    page.wait_for_function("() => { const t = [...document.querySelectorAll('#ns-msgs .ns-msg.bot')].at(-1).innerText; const same = window.__last === t; window.__last = t; return same; }", polling=2500, timeout=60000)
    print(f"offers: {before}; model's answer {time.monotonic() - confirmed:.1f} s after the confirmation", flush=True)

    step("accept the offer")
    TURN[0] = "accept"
    t2, accepted = ask(page, "Accept the cheapest offer.", "Accept and settle")
    print(f"accept dialog after {t2:.1f} s", flush=True)
    step("verify the receipt")
    badge = page.locator(".receipt .badge").first
    # A loopback page pins no key (invariant 12), so a scripted rehearsal there shows the dev-key badge.
    loopback = urlparse(SITE).hostname in ("127.0.0.1", "localhost") and FAKE
    expect(badge).to_have_text(re.compile(r"^signature verified \(dev key, not pinned\)$" if loopback else "^signature verified$", re.I), timeout=45000)
    print(f"receipt {re.search(r"rct_[\w-]{16}", page.locator('.receipt').first.inner_text()).group()} verified in the browser {time.monotonic() - accepted:.1f} s after Accept")
    print(f"TIME TO RECEIPT {time.monotonic() - total:.1f} s from the first message")
    step("wait for the accept turn to end")
    expect(page.locator("#ns-input")).to_be_enabled(timeout=DIALOG_WAIT * 1000)
    report()
    print(f"longest wait for a dialog {max(t1, t2):.1f} s (includes rate-limit waits; information, not a limit)")
    if FAKE == "429" and (not CALLS["429"] or THROTTLE[0]):
        raise Failed("rehearsal: the fake provider's 429 was not seen and waited out")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=bool(FAKE))
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    if FAKE:
        profile = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test", "key": FAKE_KEY, "model": "fake-1", "router": "https://api.otari.ai/v1", "runner": False, "updatedAt": ""}]}
        context.add_init_script(f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(profile))});")
        context.route("https://api.otari.ai/**", fake_provider)
    page = context.new_page()
    watch_model_calls(page)
    ok = False
    try:
        flow(page)
        ok = True
    except Failed as e:
        print(f"FAILED at: {STEP[0]}: {e}")
    except BaseException as e:  # never the message: it can hold the page's form fields
        print(f"FAILED at: {STEP[0]} ({type(e).__name__})")
    if not ok:
        report()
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
