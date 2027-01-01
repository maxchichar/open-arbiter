"""How the storefront looks and works in Chromium, Firefox and WebKit, in light and dark (docs/rpi/design-overhaul/plan.md §8).

    node arbiter/scripts/worker-harness.mjs --port 8787 tundolari  (the arbiter with demo sellers, Oja and the storefront with
                                                                    their real _headers, the scripted LLM; then the slow network)
    PAGE_CONTROLS=1 ...                                            (breaks the page on purpose; each must be noticed)
    PAGE_ONLY="card" ...                                           (one case)

cross_site_check.py checks what reaches Oja and when. This checks the restyled page through the same question.
"""
import json
import os
import sys
from playwright.sync_api import expect

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../design/tests"))
import page_checks as design  # noqa: E402

BASE = os.environ["SITE_URL"].rstrip("/")
ARBITER, OJA = "http://localhost:8787", "http://127.0.0.1:8080"
BROWSERS = os.environ.get("BROWSERS", "chromium firefox webkit").split()
CONTROLS = os.environ.get("PAGE_CONTROLS") == "1"
OUT = sys.argv[1] if len(sys.argv) > 1 else None
KEY = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test LLM", "key": "test-key", "model": "fake-1", "router": "http://127.0.0.1:8799", "runner": False, "updatedAt": ""}]}
WIDE, PHONE = (1280, 800), (390, 844)


def visit(browser, alter):
    return design.Visit(browser, alter, BASE, OUT, [f"if (location.origin === {json.dumps(BASE)}) localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(KEY))});"])


def shop(v, **how):
    page = v.open("/", **how)
    expect(page.locator("#assistant-status")).to_contain_text("connected")
    return page


def ask(page):
    page.fill("#ns-input", "What is your rice price on Oja today?")
    page.click("#ns-send")
    card = page.locator("#ns-msgs .ns-consent").last
    expect(card.locator(".ns-consent-actions")).to_be_visible(timeout=15_000)
    return card


# ---------- the cases ----------
def shop_page(v):
    for scheme in ("light", "dark"):
        for size in (WIDE, PHONE):
            where = f"the shop, {scheme}, {size[0]} px"
            page = shop(v, scheme=scheme, size=size)
            design.axe(page, where)
            design.fits(page, where)
            v.done(page, where, f"tundolari-{scheme}-{size[0]}")


def a_question(v, scheme, size):
    where = f"{scheme}, {size[0]} px"
    page = shop(v, scheme=scheme, size=size)
    card = ask(page)
    design.axe(page, f"the card that asks before Oja is contacted, {where}")
    design.fits(page, f"the card, {where}")
    out = card.evaluate("""(c) => { const q = c.getBoundingClientRect(); return [...c.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect();
      return r.left < q.left || r.right > q.right || b.scrollWidth > b.clientWidth + 1; }).map((b) => b.textContent); }""")
    assert out == [], f"the card, {where}: these buttons don't fit in it: {out}"
    card.locator("button[data-d=decline]").click()
    expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("Oja did not answer", timeout=15_000)
    ask(page).locator("button[data-d=allow]").click()
    answer = page.locator("#ns-msgs .ns-msg.bot").last
    expect(answer).to_contain_text("From Oja:", timeout=30_000)
    expect(page.locator("#ns-send")).to_be_enabled()
    links = answer.evaluate("(a) => [...a.querySelectorAll('a')].map((l) => [l.getAttribute('href'), l.textContent, l.target, l.rel])")
    assert links and {tuple(l) for l in links} == {(f"{OJA}/", f"{OJA}/", "_blank", "noopener noreferrer")}, f"Oja's address can't be clicked in the answer: {links}"
    if size == PHONE:
        design.long_chat_by_keyboard(page)
    design.axe(page, f"Oja's answer, {where}")
    for part in (".ns-settings", ".ns-settings-advanced"):
        page.locator(f"{part} > summary").first.click()
    design.axe(page, f"the chat's settings, {where}")
    design.fits(page, f"the chat's settings, {where}")
    v.done(page, f"a question, {where}", f"tundolari-chat-{scheme}-{size[0]}")


def card_in_light_on_a_phone(v):
    a_question(v, "light", PHONE)


def card_in_dark(v):
    a_question(v, "dark", WIDE)


def card_by_keyboard(v):
    page = shop(v)
    to_oja = []
    page.on("request", lambda r: to_oja.append(r.url) if r.url.startswith(OJA + "/") else None)
    page.focus("#ns-input")
    page.keyboard.type("What is your rice price on Oja today?")
    page.keyboard.press("Enter")
    decline = page.locator("#ns-msgs .ns-consent button[data-d=decline]")
    expect(decline).to_be_visible(timeout=15_000)
    # The runtime moves focus to the question, so that a screen reader says it; Tab then goes through the answers.
    assert page.evaluate("document.activeElement.classList.contains('ns-consent-title')"), "focus isn't on the card's question"
    for want in ("allow", "always", "decline"):
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.dataset.d") == want, f"Tab doesn't reach {want!r}"
        focus = page.evaluate(design.FOCUSED)
        assert focus["outline"] >= 2 and focus["seen"], f"no visible focus on {want!r}: {focus}"
    page.keyboard.press("Enter")
    expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("Oja did not answer", timeout=15_000)
    assert to_oja == [], f"declined, and Oja was contacted: {to_oja[:3]}"
    v.done(page, "the card by keyboard")


def google_key(v):
    page = shop(v)
    asked = []
    page.on("request", lambda r: asked.append(r.url) if "googleapis.com" in r.url else None)
    for part in (".ns-settings", ".ns-settings-advanced"):
        page.locator(f"{part} > summary").first.click()
    page.fill("#ns-key", "AIza" + "x" * 35)  # made up
    expect(page.locator("#ns-router")).to_have_value("https://generativelanguage.googleapis.com/v1beta/openai")
    model = page.locator("#ns-model").input_value()
    assert model == "models/gemini-3.5-flash-lite", f"a Google key gets {model}"
    assert asked == [], f"asked before Save and start: {asked}"
    page.fill("#ns-key", "")
    v.done(page, "a Google key")


def keyboard_walk(v):
    for size in (WIDE, PHONE):
        page = shop(v, size=size)
        design.keyboard_walk(page, f"the shop, {size[0]} px")
        v.done(page, "the keyboard walk")


def fonts_and_banner(v):
    for size in (WIDE, PHONE):
        where = f"the shop, {size[0]} px"
        page = shop(v, size=size)
        design.fonts_loaded(page, ["Fraunces", "Work Sans"])
        assert page.evaluate("getComputedStyle(document.querySelector('h1')).fontFamily").replace('"', "").startswith("Fraunces"), where
        design.banner_in_view(page, where)
        v.done(page, where)


def arbiter_badge(v):
    for scheme in ("light", "dark"):
        page = shop(v, scheme=scheme)
        design.badge(page, ARBITER, scheme)
        v.done(page, "the badge")


def reduced_motion(v):
    page = shop(v)
    design.still(page, "the shop")
    v.done(page, "less motion")
    page = shop(v, motion="no-preference")
    design.settles(page, "the shop")
    v.done(page, "with motion")


def narrow_and_zoomed(v):
    for width, height, text in design.SIZES:
        page = shop(v, size=(width, height))
        design.set_text_size(page, text)
        design.fits(page, f"the shop, {width} px, text at {text}")
        v.done(page, "zoomed")


def not_found_page(v):
    for scheme, size in (("light", PHONE), ("dark", WIDE)):
        where = f"the not-found page, {scheme}, {size[0]} px"
        page = v.open("/404.html", scheme=scheme, size=size)
        design.axe(page, where)
        design.fits(page, where)
        design.banner_in_view(page, where)
        design.keyboard_walk(page, where)
        v.done(page, where)


CASES = [shop_page, card_in_light_on_a_phone, card_in_dark, card_by_keyboard, google_key, keyboard_walk, fonts_and_banner, arbiter_badge, reduced_motion, narrow_and_zoomed, not_found_page]


def change(path, *edits, **options):
    return design.change(BASE, path, *edits, **options)


# What is broken, what the check must then say, the case, the change.
CONTROL_CASES = [
    ("Oja's address in an answer is plain text", "Oja's address can't be clicked", card_in_dark, change("/site.js", ('.linkOja(document.querySelector("#ns-msgs"));', ';'))),
    ("a keyboard can't reach the conversation", "the keyboard can't reach the conversation", card_in_light_on_a_phone, change("/site.js", ('"tabindex", "0"', '"tabindex", "-1"'))),
    ("the policy doesn't allow the page's own fonts", "fonts: ", fonts_and_banner, change("/", policy=("font-src 'self'; ", ""))),
    ("the demo banner scrolls out of view", "demo banner is out of view", fonts_and_banner, change("/styles.css", (".top{z-index:40;position:sticky;top:0}", ""))),
    ("secondary text is too pale in light mode", "color-contrast", shop_page, change("/styles.css", ("--muted-foreground:#4b5a4f", "--muted-foreground:#9aa89d"))),
    ("the card that asks before Oja is contacted stays light in dark mode", "the card that asks before Oja is contacted, dark", card_in_dark, change("/assistant.css", ("#agent-app .ns-consent { background: var(--warning-tint);", "#agent-app .ns-consent { background: #fffbeb;"))),
    ("the card's buttons don't wrap on a phone", "these buttons don't fit in it", card_in_light_on_a_phone, change("/assistant.css", ("#agent-app .ns-consent-actions { flex-wrap: wrap; }", ""))),
    ("focus can't be seen on the card", "no visible focus on 'allow'", card_by_keyboard, change("/assistant.css", ("#agent-app :is(button, summary, a):focus-visible,", "#agent-app button:focus-visible { outline: none; } #agent-app :is(summary, a):focus-visible,"))),
    ("a Google key gets the runtime's slower model", "a Google key gets models/gemini-3.8-flash", google_key, change("/site.js", ("AssistantMount.preferFastModel(API_KEY_PROVIDERS);", ""))),
    ("focus can't be seen", "no visible focus", keyboard_walk, change("/styles.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}"))),
    ("the banner covers the skip link", "focus is on #main, which is out of view or covered", keyboard_walk, change("/styles.css", ("z-index:60", "z-index:10"))),
    ("the keyboard can't reach the link to Oja", "Tab reached", keyboard_walk, change("/", ('class="btn">See our prices', 'class="btn" tabindex="-1">See our prices'))),
    ("scrolling glides for everyone", "scrolling glides", reduced_motion, change("/styles.css", ("@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}", "@media all{html{scroll-behavior:smooth}"))),
    ("the headline doesn't break on a small phone", "scrolls sideways", narrow_and_zoomed, change("/", ("<h1>", '<h1 style="white-space:nowrap">'))),
    ("the badge leads somewhere else", "the badge leads to", arbiter_badge, change("/", ('<a class="arbiter-badge" href="http://localhost:8787/">', '<a class="arbiter-badge" href="https://example.com/">'))),
    ("the badge is dark in dark mode", "the badge isn't white", arbiter_badge, change("/styles.css", ("background-color:#fff;border-radius:20px", "background-color:var(--card);border-radius:20px"))),
    ("the not-found page has no banner", "banner", not_found_page, change("/404.html", ('<p class="demo-banner" role="note">Demo: no real payment</p>', '<p class="demo-banner" role="note" hidden>Demo: no real payment</p>'))),
]

sys.exit(1 if design.run("STOREFRONT DESIGN", BROWSERS, CASES, visit, CONTROL_CASES if CONTROLS else None, os.environ.get("PAGE_ONLY", ""), limit=90) else 0)
