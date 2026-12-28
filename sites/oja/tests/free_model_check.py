"""Oja's free model in Chromium, Firefox and WebKit: a whole deal without a key (docs/rpi/llm-proxy/plan.md).

    node arbiter/scripts/worker-harness.mjs --port 8787 free     (the proxy as a local Worker, the scripted LLM behind it)
    PAGE_CONTROLS=1 ...                                          (breaks the page on purpose; each must be noticed)
    FREE_MODEL=off ...                                           (set by the harness: the kill switch is on)
"""
import json
import os
import sys
from playwright.sync_api import expect

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../design/tests"))
import page_checks as design  # noqa: E402

BASE, PROXY, PROVIDER = os.environ["SITE_URL"].rstrip("/"), "http://127.0.0.1:8788", "http://127.0.0.1:8799"
BROWSERS = os.environ.get("BROWSERS", "chromium firefox webkit").split()
KEY = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test LLM", "key": "visitor-key-0123456789", "model": "fake-1", "router": PROVIDER, "runner": False, "updatedAt": ""}]}
# The same terms can be negotiated once per address: each browser has its own item, each deal its own deadline.
ITEM = {"chromium": ("garri", 54_000), "firefox": ("beans", 118_000), "webkit": ("rice", 95_000)}


def opened(v, **how):
    page = v.open("/", **how)
    page.calls = []
    page.on("request", lambda r: page.calls.append(r) if r.method == "POST" and r.url.endswith("/chat/completions") else None)
    expect(page.locator(".item-card").first).to_be_visible()
    expect(page.locator("#assistant-status")).to_contain_text("connected")
    return page


def deal(page, v, within):
    item, most = ITEM[v.name]
    dialog, last = page.locator("dialog.assistant-review[open]"), page.locator("#ns-msgs .ns-msg.bot").last
    page.fill("#ns-input", f"I need 1 bag of {item} within {within} hours and won't pay more than {most:,} naira in total.")
    page.click("#ns-send")
    dialog.get_by_role("button", name="Seal and negotiate").click(timeout=20_000)
    expect(last).to_contain_text("Which one would you like?", timeout=20_000)
    page.fill("#ns-input", "Accept the cheapest offer.")
    page.click("#ns-send")
    dialog.get_by_role("button", name="Accept and settle").click(timeout=20_000)
    expect(last).to_contain_text("Receipt rct_", timeout=20_000)
    expect(page.locator(".receipt .badge").first).to_contain_text("Signature verified")


def a_deal_without_a_key(v):
    page = opened(v)
    expect(page.locator(".assistant-note")).to_contain_text("this site pays for the model")
    expect(page.locator("#ns-in-use")).to_have_text("In use: gemini-3.5-flash-lite (this site's model) · paid for by this site, no key needed")
    deal(page, v, 300)
    assert len(page.calls) == 10, f"{len(page.calls)} model calls"
    for r in page.calls:
        assert r.url == f"{PROXY}/v1/chat/completions", f"a call went to {r.url}"
        assert not {"authorization", "x-api-key"} & set(r.all_headers()), "a call carried a key"
    v.done(page, "a deal without a key")


def a_deal_with_ones_own_key(v):
    v.scripts = [f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(KEY))});"]
    page = opened(v)
    expect(page.locator(".assistant-note")).to_contain_text("on your own key")
    deal(page, v, 400)
    assert {r.url for r in page.calls} == {f"{PROVIDER}/chat/completions"}, f"calls went to {({r.url for r in page.calls})}"
    v.done(page, "a deal with one's own key")


def note_and_settings(v):
    # On this machine the guard lets every local address pass, so here it runs as on a published page.
    broken, published = v.alter, design.change(BASE, "/js/provider-guard.js", ("if (pageHref && isLoopback(pageHref) && isLoopback(text)) return null;", ""))
    v.alter = lambda page: (published(page), broken and broken(page))
    for scheme, size in (("light", (390, 844)), ("dark", (1280, 800))):
        where = f"the free model, {scheme}, {size[0]} px"
        page = opened(v, scheme=scheme, size=size)
        for part in (".ns-settings", ".ns-settings-advanced"):
            page.locator(f"{part} > summary").first.click()
        expect(page.locator("#ns-router")).to_have_value(f"{PROXY}/v1")
        expect(page.locator("#oja-router-blocked")).to_be_hidden()
        design.axe(page, where)
        design.fits(page, where)
        page.fill("#ns-key", "otk_" + "x" * 40)  # made up: an Otari key still gets Otari's address and model
        expect(page.locator("#ns-router")).to_have_value("https://api.otari.ai/api/v1")
        expect(page.locator("#ns-model")).to_have_value("alibaba/qwen3.8-flash")
        page.fill("#ns-key", "")
        assert page.calls == [], "asked the model without a message"
        v.done(page, where)


def switched_off(v):
    page = opened(v)
    page.fill("#ns-input", "What rice is there?")
    page.click("#ns-send")
    expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("The free model is off at the moment. To use the assistant, add your own key in ⚙ AI model settings.", timeout=15_000)
    v.done(page, "switched off")


OFF = os.environ.get("FREE_MODEL") == "off"
CASES = [switched_off] if OFF else [a_deal_without_a_key, a_deal_with_ones_own_key, note_and_settings]
# What is broken, what the check must then say, the case, the change.
CONTROLS = [
    ("the page doesn't say that the site pays", "this site pays for the model", a_deal_without_a_key, design.change(BASE, "/site.js", ("AssistantMount.sayWhoPays(booted.engine);", ""))),
    ("the network names another model", "gemini-3.5-flash-lite (this site's model)", a_deal_without_a_key, design.change(BASE, "/oja_market.network.json", ('"model_name": "gemini-3.5-flash-lite"', '"model_name": "another-model"'))),
    ("the settings call the free model blocked", "to be hidden", note_and_settings, design.change(BASE, "/site.js", ("allowRouter(booted.engine.top?.manifest?.llm_router?.base_url);", ""))),
] if os.environ.get("PAGE_CONTROLS") == "1" else None
make = lambda browser, alter: design.Visit(browser, alter, BASE)  # noqa: E731
sys.exit(1 if design.run("FREE MODEL", BROWSERS, CASES, make, CONTROLS, os.environ.get("PAGE_ONLY", ""), limit=60) else 0)
