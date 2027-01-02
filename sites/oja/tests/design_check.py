"""How Oja looks and works in Chromium, Firefox and WebKit, in light and dark (docs/rpi/design-overhaul/plan.md §8).

    node arbiter/scripts/worker-harness.mjs --port 8787 oja       (the arbiter with demo sellers, the site with its real
                                                                   _headers, the scripted LLM; then the slow-network check)
    PAGE_CONTROLS=1 ...                                           (breaks the site on purpose; each must be noticed)
    PAGE_ONLY="deal" ...                                          (one case)

browser_check.py checks what the site does, in Chrome. This checks the restyled pages through the same steps.
"""
import itertools
import json
import os
import sys
from playwright.sync_api import expect

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../design/tests"))
import page_checks as design  # noqa: E402

BASE = os.environ["SITE_URL"].rstrip("/")
ARBITER = "http://localhost:8787"  # js/config.js
BROWSERS = os.environ.get("BROWSERS", "chromium firefox webkit").split()
CONTROLS = os.environ.get("PAGE_CONTROLS") == "1"
OUT = sys.argv[1] if len(sys.argv) > 1 else None
SELLER_KEY = json.load(open(os.environ["SEED_KEYS"]))["tundolari-foodstuff"]["api_key"]  # of this throwaway arbiter
KEY = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test LLM", "key": "test-key", "model": "fake-1", "router": "http://127.0.0.1:8799", "runner": False, "updatedAt": ""}]}
WIDE, PHONE = (1280, 800), (390, 844)
# The same terms can be negotiated once per address, 20 times a day per item: each browser has its own item, each deal its own deadline.
ITEM = {"chromium": ("garri-ijebu-50kg", 54_000), "firefox": ("beans-oloyin-50kg", 118_000), "webkit": ("rice-50kg", 95_000)}
# WebKit's rice also serves every browser's chat and is near that limit, so the deals about the focus are for something else there.
ITEM_FOR_FOCUS = {**ITEM, "webkit": ("palm-oil-25l", 60_000)}
CHAT_HOURS = {"chromium": 400, "firefox": 500, "webkit": 600}
hours = itertools.count(72)


def visit(browser, alter):
    return design.Visit(browser, alter, BASE, OUT, [f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(KEY))});"])


def market(v, assistant=False, **how):
    page = v.open("/", **how)
    expect(page.locator(".item-card").first).to_be_visible()
    expect(page.locator("#checkpoint-status")).not_to_contain_text("Checking")
    if assistant:
        expect(page.locator("#assistant-status")).to_contain_text("connected")
    return page


def seller(v, **how):
    page = v.open("/vendor.html", **how)
    expect(page.locator("#arbiter-health")).to_contain_text("Arbiter healthy")
    return page


def ask(page, v, items=ITEM):
    sku, price = items[v.name]
    page.select_option("#h-sku", sku)
    page.fill("#h-hours", str(next(hours)))
    page.fill("#h-max", str(price))
    page.click("#haggle-form button[type=submit]")
    expect(page.locator(".offers button").first).to_be_visible()


# ---------- the cases ----------
def market_page(v):
    for scheme in ("light", "dark"):
        for size in (WIDE, PHONE):
            where = f"the market, {scheme}, {size[0]} px"
            page = market(v, assistant=True, scheme=scheme, size=size)
            design.axe(page, where)
            design.fits(page, where)
            v.done(page, where, f"oja-{scheme}-{size[0]}")


def a_deal(v, scheme, size):
    where = f"{scheme}, {size[0]} px"
    page = market(v, scheme=scheme, size=size)
    ask(page, v)
    design.axe(page, f"offers, {where}")
    design.fits(page, f"offers, {where}")
    dialog, accept = page.locator("#confirm"), page.locator(".offers button").first
    accept.click()
    expect(dialog).to_be_visible()
    design.axe(page, f"the confirm box, {where}")
    design.within_view(page, dialog, f"the confirm box, {where}")
    design.buttons_in_view(page, dialog, f"the confirm box, {where}")
    dialog.get_by_role("button", name="Don't accept").click()
    expect(dialog).to_be_hidden()
    assert page.locator(".receipt").count() == 0, "declined, and there is a receipt"
    accept.click()
    dialog.get_by_role("button", name="Accept and settle").click()
    expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
    page.click("#haggle-form button[type=submit]")  # the same terms again: refused
    expect(page.locator("#flash.error")).to_be_visible()
    design.axe(page, f"a receipt and a refusal, {where}")
    design.fits(page, f"a receipt and a refusal, {where}")
    v.done(page, f"a deal, {where}", f"oja-deal-{scheme}-{size[0]}")


def deal_in_light(v):
    a_deal(v, "light", WIDE)


def deal_in_dark_on_a_phone(v):
    a_deal(v, "dark", PHONE)


def busy_arbiter(v):
    """The arbiter is busy once for the bid and once for the purchase: both go through by themselves (P7.8)."""
    page, asked = market(v), {"mandates": 0, "accept": 0}

    def once(route):
        if route.request.method != "POST":
            return route.continue_()
        step = "accept" if route.request.url.endswith("/accept") else "mandates"
        asked[step] += 1
        if asked[step] > 1:
            return route.continue_()
        route.fulfill(status=503, headers={"access-control-allow-origin": "*", "content-type": "application/json"},
                      body=json.dumps({"error": "busy", "message": "The arbiter's audit log is busy. Try again in a moment."}))

    page.route(f"{ARBITER}/v1/mandates", once)
    page.route(f"{ARBITER}/v1/offers/*/accept", once)
    ask(page, v)
    page.locator(".offers button").first.click()
    page.locator("#confirm").get_by_role("button", name="Accept and settle").click()
    expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
    assert asked == {"mandates": 2, "accept": 2}, f"asked the arbiter {asked}"
    assert page.locator(".receipt").count() == 1, "more than one receipt"
    v.done(page, "a deal with a busy arbiter")


def a_lost_answer(v):
    """The arbiter makes the purchase, its answer is lost, and it stays away for a while. The page asks again by itself, and then says so."""
    page, away, sent, asked = market(v, clock=True), [False], [], []

    def go(route):
        if route.request.method == "POST" and route.request.url.endswith("/accept"):
            sent.append(route.fetch().status)
            away[0] = True
        asked.append(route.request.url)
        return route.abort() if away[0] else route.continue_()

    page.route(f"{ARBITER}/**", go)
    ask(page, v)
    page.locator(".offers button").first.click()
    page.locator("#confirm").get_by_role("button", name="Accept and settle").click()
    expect(page.locator("#flash.error")).to_contain_text("it isn't known yet whether this purchase went through")
    expect(page.locator("#catalog-body .error")).to_be_visible()  # it looked once, at once, and the arbiter was away
    before = len(asked)
    page.clock.run_for(31_000)
    page.wait_for_timeout(300)
    assert len(asked) > before, "the page doesn't ask again by itself"
    assert page.locator(".receipt").count() == 0
    expect(page.locator("#flash.error")).to_contain_text("it isn't known yet")
    away[0] = False
    page.clock.run_for(31_000)
    expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
    expect(page.locator("#flash")).to_contain_text("Your purchase went through after all. Receipt rct_")
    expect(page.locator(".item-card").first).to_be_visible()
    assert sent == [200], f"the purchase was sent {len(sent)} times: {sent}"
    v.done(page, "a lost answer")


def too_many_requests(v):
    """Somebody behind the same address used up the arbiter's 100 requests a minute: the page says so, and recovers without a reload."""
    page, full = v.open("/vendor.html", clock=True), [True]

    def go(route):
        if not full[0]:
            return route.continue_()
        route.fulfill(status=429, headers={"access-control-allow-origin": "*", "content-type": "application/json", "retry-after": "60"},
                      body=json.dumps({"error": "rate_limited_ip", "message": "Too many requests from this address. Retry in 60 s."}))

    page.route(f"{ARBITER}/**", go)
    page.goto(BASE + "/")
    expect(page.locator("#catalog-body .error")).to_contain_text("Too many requests from this address")
    expect(page.locator("#checkpoint-status")).to_contain_text("could not be loaded")
    expect(page.locator("#checkpoint-status")).not_to_contain_text("verified")
    full[0] = False
    page.clock.run_for(61_000)
    expect(page.locator(".item-card").first).to_be_visible()
    v.done(page, "too many requests")


def a_chat(v, scheme, size, send):
    where = f"{scheme}, {size[0]} px"
    page = market(v, assistant=True, scheme=scheme, size=size)
    page.fill("#ns-input", f"I need 2 bags of rice within {CHAT_HOURS[v.name] + next(hours)} hours and won't pay more than 170,000 naira in total.")
    page.click("#ns-send")
    dialog = page.locator("dialog.assistant-review[open]")
    expect(dialog).to_contain_text("Send this sealed bid", timeout=15_000)
    design.axe(page, f"the bid box, {where}")
    design.within_view(page, dialog, f"the bid box, {where}")
    design.buttons_in_view(page, dialog, f"the bid box, {where}")
    dialog.get_by_role("button", name="Seal and negotiate" if send else "Don't send").click()
    expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("Which one" if send else "No agreement", timeout=15_000)
    expect(page.locator("#ns-send")).to_be_enabled()
    design.axe(page, f"the answer, {where}")
    if size == PHONE:
        design.long_chat_by_keyboard(page)
        design.axe(page, f"a long conversation, {where}")
    for part in (".ns-settings", ".ns-settings-advanced"):
        page.locator(f"{part} > summary").first.click()
    design.axe(page, f"the chat's settings, {where}")
    design.fits(page, f"the chat's settings, {where}")
    v.done(page, f"the chat, {where}", f"oja-chat-{scheme}-{size[0]}")


def chat_in_light_on_a_phone(v):
    a_chat(v, "light", PHONE, send=False)


def chat_in_dark(v):
    a_chat(v, "dark", WIDE, send=True)


def offers_in_the_chat_on_a_phone(v):
    """The table is all the chat has to compare offers with, so each column must be in view without scrolling sideways."""
    page = market(v, assistant=True, size=PHONE)
    page.fill("#ns-input", f"I need 2 bags of rice within {CHAT_HOURS[v.name] + next(hours)} hours and won't pay more than 170,000 naira in total.")
    page.click("#ns-send")
    page.locator("dialog.assistant-review[open]").get_by_role("button", name="Seal and negotiate").click(timeout=15_000)
    table = page.locator("#ns-msgs table").last
    expect(table).to_contain_text("Delivery", timeout=15_000)
    cut = table.evaluate("""t => { let box = t; while (box && getComputedStyle(box).overflowX === 'visible') box = box.parentElement;
        return Math.max(t.getBoundingClientRect().right - box.getBoundingClientRect().right, t.scrollWidth - t.clientWidth); }""")
    assert cut <= 1, f"{cut:.0f} px of the offers table are out of view"
    design.fits(page, "offers in the chat, on a phone")
    v.done(page, "offers in the chat, on a phone", "oja-chat-offers-phone")


def busy_at(page, *which):
    """The visitor's AI provider answers 503 to these model calls, counted from now. The runtime never repeats one."""
    seen = []

    def go(route):
        if route.request.method == "POST":
            seen.append(route.request.url)
            if len(seen) in which:
                return route.fulfill(status=503, headers={"access-control-allow-origin": "*", "content-type": "application/json"}, body='{"error": {"message": "This model is currently experiencing high demand."}}')
        return route.continue_()
    page.route("http://127.0.0.1:8799/**", go)


def failed_message(v, scheme="light", size=WIDE):
    """The last model call of a bid fails, then the last one of the purchase: the chat says so, and the page says what went through."""
    where = f"a failed message, {scheme}, {size[0]} px"
    page = market(v, assistant=True, scheme=scheme, size=size)
    sku, price = ITEM[v.name]
    busy_at(page, 5, 11)  # five calls for the bid; six for the purchase, because the failed answer never showed the offers in the chat
    page.evaluate(HEAR)
    notice, dialog, last = page.locator("#assistant-notice"), page.locator("dialog.assistant-review[open]"), page.locator("#ns-msgs .ns-msg.bot").last
    page.fill("#ns-input", f"I need 1 bag of {sku.split('-')[0]} within {CHAT_HOURS[v.name] + next(hours)} hours and won't pay more than {price:,} naira in total.")
    page.click("#ns-send")
    dialog.get_by_role("button", name="Seal and negotiate").click(timeout=15_000)
    expect(last).to_contain_text("HTTP 503", timeout=15_000)
    expect(notice).to_contain_text("your bid went through")
    expect(page.locator(".offers button").first).to_be_visible()
    page.wait_for_timeout(150)
    said = [s for s in page.evaluate("window.__heard.splice(0)") if "your bid went through" in s]
    assert len(said) == 1, f"the notice is announced {len(said)} times"
    design.axe(page, where)
    design.fits(page, where)
    notice.get_by_role("link").click()
    assert page.url.endswith("#negotiations"), page.url
    page.fill("#ns-input", "Accept the cheapest offer.")
    page.click("#ns-send")
    expect(dialog).to_contain_text("Accept this offer", timeout=15_000)
    assert notice.inner_text() == "", "the notice about the message before is still there"
    dialog.get_by_role("button", name="Accept and settle").click()
    expect(notice).to_contain_text("your purchase went through", timeout=15_000)
    expect(last).to_contain_text("HTTP 503")
    expect(page.locator(".receipt .badge").first).to_contain_text("Signature verified")
    assert not page.evaluate(FOCUS)["receipt"], "a purchase in the chat took the visitor out of the chat"
    v.done(page, where, f"oja-failed-{scheme}-{size[0]}")


def failed_message_in_dark_on_a_phone(v):
    failed_message(v, "dark", PHONE)


def google_key(v):
    page = market(v, assistant=True)
    asked = []
    page.on("request", lambda r: asked.append(r.url) if "googleapis.com" in r.url else None)
    for part in (".ns-settings", ".ns-settings-advanced"):
        page.locator(f"{part} > summary").first.click()
    expect(page.locator("#oja-model-note")).to_contain_text("fast model")
    page.fill("#ns-key", "AIza" + "x" * 35)  # made up
    expect(page.locator("#ns-router")).to_have_value("https://generativelanguage.googleapis.com/v1beta/openai")
    model = page.locator("#ns-model").input_value()
    assert model == "models/gemini-3.5-flash-lite", f"a Google key gets {model}"
    assert asked == [], f"asked before Save and start: {asked}"
    page.fill("#ns-key", "")
    v.done(page, "a Google key")


def free_key_guide(v):
    """A visitor without a key finds the way to a free one beside the key field, and it goes away once there is a key."""
    for scheme, size in (("light", PHONE), ("dark", WIDE)):
        where = f"the free key guide, {scheme}, {size[0]} px"
        page = market(v, assistant=True, scheme=scheme, size=size)
        page.locator(".ns-settings > summary").first.click()
        guide = page.locator(".ns-key-help #oja-key-guide")
        expect(guide).to_be_hidden()  # the visitor has a key
        page.fill("#ns-key", "")
        summary = guide.get_by_text("No key? Get a free Google AI Studio key")
        expect(summary).to_be_visible()
        expect(guide.locator("li").first).to_be_hidden()
        summary.focus()
        page.keyboard.press("Enter")
        expect(guide.locator("li")).to_have_count(3)
        expect(guide.locator("li").last).to_be_visible()
        assert guide.locator("ol").evaluate("l => getComputedStyle(l).listStyleType") == "decimal", "the steps have no numbers"
        link = guide.get_by_role("link")
        got = [link.get_attribute(a) for a in ("href", "target", "rel")]
        assert got == ["https://aistudio.google.com/apikey", "_blank", "noopener noreferrer"], f"the guide's link: {got}"
        design.axe(page, where)
        design.fits(page, where)
        v.done(page, where, f"oja-key-guide-{scheme}-{size[0]}")


def seller_page(v):
    for scheme, size in (("light", PHONE), ("dark", WIDE)):
        where = f"the seller page, {scheme}, {size[0]} px"
        page = seller(v, scheme=scheme, size=size)
        design.axe(page, where)
        page.fill("#key", SELLER_KEY)
        page.click("#login button")
        expect(page.locator("#rows tr").first).to_be_visible()
        design.fits(page, f"{where}, signed in")
        design.axe(page, f"{where}, signed in")
        page.fill("#key", "")
        v.done(page, where, f"oja-seller-{scheme}-{size[0]}")


def keyboard_walk(v):
    for opened, size in ((market, WIDE), (market, PHONE), (seller, WIDE)):
        page = opened(v, size=size, **({"assistant": True} if opened is market else {}))
        design.keyboard_walk(page, f"{opened.__name__}, {size[0]} px")
        v.done(page, "the keyboard walk")


def confirm_by_keyboard(v):
    page = market(v)
    ask(page, v)
    page.locator(".offers button").first.focus()
    page.keyboard.press("Enter")
    dialog = page.locator("#confirm")
    expect(dialog).to_be_visible()
    inside = "document.activeElement.closest('dialog') !== null || document.activeElement === document.body"
    for _ in range(4):
        assert page.evaluate(inside), "focus left the open confirm box"
        page.keyboard.press("Tab")
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    assert page.locator(".receipt").count() == 0, "Escape accepted the offer"
    assert page.evaluate("document.activeElement.textContent") == "Accept", "focus isn't back on the button"
    v.done(page, "the confirm box by keyboard")


FOCUS = "() => { const e = document.activeElement; return { tag: e.tagName, id: e.id, name: e.getAttribute('aria-label') ?? '', receipt: e.matches('.receipt') }; }"
REFRESH = """async () => { const at = document.querySelector('script[type="module"][src$="site.js"]').src;
  await (await import(new URL('js/market.js', at).href)).App.page.refreshCatalog(); }"""


def on_the_receipt(page, when):
    for _ in range(20):
        at = page.evaluate(FOCUS)
        if at["receipt"]:
            return at
        page.wait_for_timeout(50)
    raise AssertionError(f"{when}, the focus is on {at['tag']} {at['id']}, not on the receipt")


def receipt_gets_the_focus(v):
    """After "Accept and settle" the visitor is on the receipt: it has a name, it is in view, and it keeps the focus."""
    for keys, size in ((True, WIDE), (False, PHONE)):
        page = market(v, size=size)
        ask(page, v, ITEM_FOR_FOCUS)
        best, accept = page.locator(".offers strong").first.inner_text(), page.locator(".offers button").first
        if keys:
            accept.focus()
            page.keyboard.press("Enter")
            expect(page.locator("#confirm")).to_be_visible()
            page.keyboard.press("Enter")  # the box opens on "Accept and settle"
        else:
            accept.click()
            page.locator("#confirm").get_by_role("button", name="Accept and settle").click()
        expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
        at = on_the_receipt(page, "after confirming")
        assert at["name"].startswith(f"Receipt from {best}") and "Signature verified" in at["name"], f"the receipt's name is {at['name']!r}"
        expect(page.get_by_role("article", name=at["name"], exact=True)).to_have_count(1)
        page.wait_for_timeout(300)
        shown = page.evaluate(design.FOCUSED)
        assert shown["seen"] and page.locator(".receipt").evaluate("(e) => e.getBoundingClientRect().bottom <= innerHeight + 1"), f"the receipt is out of view or covered ({shown['box']})"
        assert not keys or shown["outline"] >= 2, "no visible focus on the receipt"
        page.evaluate(REFRESH)
        on_the_receipt(page, "after a refresh")
        page.keyboard.press("Tab")
        assert page.evaluate("document.querySelector('.receipt').compareDocumentPosition(document.activeElement) & Node.DOCUMENT_POSITION_FOLLOWING"), "Tab doesn't go on from the receipt"
        design.axe(page, f"a receipt with the focus, {size[0]} px")
        v.done(page, f"the receipt gets the focus, {size[0]} px")


def receipt_leaves_a_busy_visitor_alone(v):
    """The arbiter takes its time, and the visitor has gone on to the form: the receipt comes, the focus stays."""
    for at_once in (False, True):
        page, held = market(v), []
        page.route(f"{ARBITER}/v1/offers/*/accept", lambda route: held.append(route) if route.request.method == "POST" else route.continue_())
        ask(page, v, ITEM_FOR_FOCUS)
        page.locator(".offers button").first.click()
        expect(page.locator("#confirm")).to_be_visible()
        if at_once:  # in the field before the page even hears that the box has closed
            page.evaluate("() => { document.querySelector('#confirm button[value=confirm]').click(); document.querySelector('#h-qty').focus(); }")
        else:
            page.locator("#confirm").get_by_role("button", name="Accept and settle").click()
            page.wait_for_timeout(300)
            page.focus("#h-qty")
        for _ in range(40):
            if held:
                break
            page.wait_for_timeout(50)
        assert len(held) == 1, f"{len(held)} purchases asked for"
        assert page.evaluate(FOCUS)["id"] == "h-qty", "the visitor couldn't go to the form"
        held[0].continue_()
        expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
        page.wait_for_timeout(300)
        at = page.evaluate(FOCUS)
        assert at["id"] == "h-qty", f"the visitor was in the form{' at once' if at_once else ''}, and the focus went to {at['tag']} {at['name']}"
        v.done(page, "a visitor who went on")


def fonts_and_banner(v):
    for opened in (market, seller):
        for size in (WIDE, PHONE):
            where = f"{opened.__name__}, {size[0]} px"
            page = opened(v, size=size)
            design.fonts_loaded(page, ["Bricolage Grotesque", "Inter"])
            assert page.evaluate("getComputedStyle(document.querySelector('h1')).fontFamily").replace('"', "").startswith("Bricolage Grotesque"), where
            design.banner_in_view(page, where)
            v.done(page, where)


def arbiter_badge(v):
    for scheme in ("light", "dark"):
        page = market(v, scheme=scheme)
        design.badge(page, ARBITER, scheme)
        v.done(page, "the badge")


WATCH_PRICES = """() => { window.__counts = []; window.__made = 0; const known = new WeakSet();
  new MutationObserver(() => { for (const f of document.querySelectorAll('number-flow')) if (!known.has(f)) { known.add(f); window.__made += 1; }
  }).observe(document.querySelector('#negotiations'), { childList: true, subtree: true });
  (function look() { const f = document.querySelector('number-flow'); if (f) { const li = f.closest('li'), b = li.querySelector('button').getBoundingClientRect(), p = li.querySelector('.plain');
    window.__counts.push({ hidden: f.getAttribute('aria-hidden'), plain: p.textContent, height: li.getBoundingClientRect().height, button: b.top - li.getBoundingClientRect().top, value: f.value, width: p.getBoundingClientRect().width }); }
    requestAnimationFrame(look); })(); }"""


def price_counts_once(v):
    page = market(v, motion="no-preference")
    fetched = []
    page.on("request", lambda r: fetched.append(r.url) if r.url.endswith("/js/number-flow.js") else None)
    assert fetched == [], "the counter is fetched before it is needed"
    page.evaluate(WATCH_PRICES)
    page.focus("#h-qty")
    expect(page.locator("#h-qty")).to_be_focused()
    page.wait_for_timeout(400)  # the counter arrives; if it came later, the price would not count
    ask(page, v)
    first = page.locator(".offers li").first
    expect(page.locator("number-flow")).to_have_count(0, timeout=3_000)
    design.no_violations(page, "the price counts")  # first: without its stylesheet the counter also makes the offer jump
    seen, shown = page.evaluate("window.__counts"), first.locator(".price").inner_text()
    assert len(seen) >= 5, f"the price didn't count: seen in {len(seen)} frames"
    assert {s["hidden"] for s in seen} == {"true"}, "a screen reader hears the moving number"
    assert {s["plain"] for s in seen} == {shown}, f"the plain price wasn't the offer's all along: {shown}"
    assert max(s["width"] for s in seen) <= 1, "both prices show at once"
    final = first.evaluate("(li) => [li.getBoundingClientRect().height, li.querySelector('button').getBoundingClientRect().top - li.getBoundingClientRect().top]")
    jump = max(max(abs(s["height"] - final[0]), abs(s["button"] - final[1])) for s in seen)
    assert jump <= 1, f"the offer jumps by {jump:.1f} px while its price counts"
    assert page.evaluate(design.MOVING) == 0, "still moving after the count"
    ask(page, v)  # a second negotiation draws the first one again
    expect(page.locator(".deal")).to_have_count(2)
    page.wait_for_timeout(1_600)
    made = page.evaluate("window.__made")
    assert made == 2, f"{made} counts for two negotiations"
    v.done(page, "the price counts once")


def price_without_the_counter(v):
    page = market(v)  # asked for less motion
    fetched = []
    page.on("request", lambda r: fetched.append(r.url) if r.url.endswith("/js/number-flow.js") else None)
    page.evaluate(WATCH_PRICES)
    ask(page, v)
    page.wait_for_timeout(600)
    assert page.evaluate("window.__made") == 0 and fetched == [], "a price counts for a visitor who asked for less motion"
    v.done(page, "a price, less motion")
    page = v.open("/", motion="no-preference")
    page.route("**/js/number-flow.js", lambda route: route.abort())
    expect(page.locator(".item-card").first).to_be_visible()
    ask(page, v)
    expect(page.locator(".offers li .price").first).to_contain_text("₦")
    assert page.locator("number-flow").count() == 0
    v.done(page, "a price, the counter didn't load")
    page = v.open("/", motion="no-preference")  # the scripts arrive after the offers: a price already shown never jumps back up
    held = []
    page.route("**/js/price-count.js", lambda route: held.append(route))
    expect(page.locator(".item-card").first).to_be_visible()
    page.evaluate(WATCH_PRICES)
    ask(page, v)
    expect(page.locator(".offers li").first).to_contain_text("₦")
    assert len(held) == 1, f"price-count.js asked for {len(held)} times"
    held[0].continue_()
    page.wait_for_timeout(800)
    ask(page, v)  # draws the first negotiation again, and a new one, which may count
    expect(page.locator(".deal")).to_have_count(2)
    page.wait_for_timeout(1_600)
    made = page.evaluate("window.__made")
    assert made == 1, f"{made} counts, one was expected: only the offer that came after the script"
    v.done(page, "a price, the counter came late")


# What a screen reader is told by itself: the text of a live region each time something in it changes.
HEAR = """() => { window.__heard = []; const live = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log]', at = new Set();
  new MutationObserver((all) => { for (const m of all) { const r = (m.target.closest ? m.target : m.target.parentElement)?.closest(live); if (r) at.add(r); }
    for (const r of at) if (r.textContent.trim()) window.__heard.push(r.textContent.replace(/\\s+/g, ' ').trim()); at.clear();
  }).observe(document.body, { childList: true, characterData: true, subtree: true }); }"""


def announces_only_news(v):
    page = market(v, assistant=True, clock=True)
    page.evaluate(HEAR)

    def heard():
        page.wait_for_timeout(150)
        return page.evaluate("window.__heard.splice(0)")

    ask(page, v)
    best, price = (page.locator(f".offers li:first-child {part}").inner_text() for part in ("strong", ".price"))
    said = heard()
    assert len(said) == 1 and best in said[0] and price in said[0], f"new offers, and a screen reader hears {len(said)} things: {said}"
    assert page.locator(".offers li").count() > 1 and page.locator(".offers li").nth(1).locator("strong").inner_text() not in said[0], f"it reads out every offer: {said[0]}"
    accept = page.locator(".offers button").first
    accept.focus()
    for _ in range(4):
        page.clock.run_for(30_000)  # the page looks every 30 seconds whether an offer has expired
    assert heard() == [], "nothing changed for two minutes, and it speaks"
    assert page.evaluate("document.activeElement.textContent") == "Accept", "nothing changed, and the button under the visitor's focus was replaced"
    accept.click()
    page.get_by_role("button", name="Accept and settle").click()
    expect(page.locator(".receipt .badge")).to_contain_text("Signature verified")
    said = heard()
    assert len(said) == 1 and best in said[0] and price in said[0] and "Deal" in said[0], f"one deal, and a screen reader hears {len(said)} things: {said}"
    for _ in range(2):  # the same terms again: refused, and said each time
        page.click("#haggle-form button[type=submit]")
        expect(page.locator("#flash.error")).to_be_visible()
        expect(page.locator("#haggle-form button[type=submit]")).to_be_enabled()
        said = heard()
        assert said == [page.locator("#flash").inner_text()], f"a refusal, and a screen reader hears {said}"
    v.done(page, "what a screen reader hears")


def reduced_motion(v):
    page = market(v)
    design.still(page, "the market")
    v.done(page, "less motion")
    page = market(v, motion="no-preference")
    design.settles(page, "the market")
    v.done(page, "with motion")


def narrow_and_zoomed(v):
    for opened in (market, seller):
        for width, height, text in design.SIZES:
            page = opened(v, size=(width, height))
            design.set_text_size(page, text)
            design.fits(page, f"{opened.__name__}, {width} px, text at {text}")
            v.done(page, "zoomed")


CASES = [market_page, deal_in_light, deal_in_dark_on_a_phone, busy_arbiter, a_lost_answer, too_many_requests, chat_in_light_on_a_phone, chat_in_dark, offers_in_the_chat_on_a_phone, failed_message, failed_message_in_dark_on_a_phone, google_key, free_key_guide, seller_page, keyboard_walk, confirm_by_keyboard,
         receipt_gets_the_focus, receipt_leaves_a_busy_visitor_alone,
         fonts_and_banner, arbiter_badge, price_counts_once, price_without_the_counter, announces_only_news, reduced_motion, narrow_and_zoomed]


def change(path, *edits, **options):
    return design.change(BASE, path, *edits, **options)


# What is broken, what the check must then say, the case, the change.
CONTROL_CASES = [
    ("text shows in a strip below a box's buttons", "text shows below the buttons", chat_in_light_on_a_phone, change("/assistant.css", ("position: sticky; bottom: -24px;", "position: sticky; bottom: 0;"))),
    ("a box's buttons scroll out of sight on a phone", "out of sight when the box opens", chat_in_light_on_a_phone, change("/assistant.css", (".assistant-review-actions { position: sticky;", ".assistant-review-actions { position: static;"))),
    ("the page never asks again", "the page doesn't ask again by itself", a_lost_answer, change("/js/app.js", ("renderNegotiations(m); lookAgain(); }", "renderNegotiations(m); }"))),
    ("the page doesn't say what became of the purchase", "went through after all", a_lost_answer, change("/js/app.js", ("renderReceipts(m); sayWhatBecameOfIt(m); }", "renderReceipts(m); }"))),
    ("a checkpoint that didn't load is called unverified", "could not be loaded", too_many_requests, change("/js/app.js", ("else if (!r.ok) status.textContent", "else if (false) status.textContent"))),
    ("the policy doesn't allow the page's own fonts", "fonts: ", fonts_and_banner, change("/", policy=("font-src 'self'; ", ""))),
    ("the demo banner scrolls out of view", "demo banner is out of view", fonts_and_banner, change("/styles.css", (".top{z-index:40;position:sticky;top:0}", ""))),
    ("secondary text is too pale in light mode", "color-contrast", market_page, change("/styles.css", ("--muted-foreground:#65574a", "--muted-foreground:#a89a8c"))),
    ("a keyboard can't reach the conversation", "the keyboard can't reach the conversation", chat_in_light_on_a_phone, change("/site.js", ('"tabindex", "0"', '"tabindex", "-1"'))),
    ("the chat keeps white bubbles in dark mode", "color-contrast", chat_in_dark, change("/assistant.css", ("--ns-msgbg: var(--sunken)", "--ns-msgbg: #fff"))),
    ("the confirm box keeps a white background in dark mode", "the confirm box, dark", deal_in_dark_on_a_phone, change("/assistant.css", ("body > dialog { margin: auto; background: var(--card);", "body > dialog { margin: auto; background: #fff !important;"))),
    ("the confirm box is wider than a phone", "doesn't fit", deal_in_dark_on_a_phone, change("/assistant.css", (".assistant-review { max-width: 640px; width: 85%;", ".assistant-review { max-width: 640px; width: 640px;"))),
    ("a field has no label", "label", market_page, change("/", ('<label>Receipt id <input id="v-id" required placeholder="rct_…"></label>', '<p>Receipt id</p><input id="v-id" required>'))),
    ("focus can't be seen", "no visible focus", keyboard_walk, change("/styles.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}"))),
    ("the banner covers the skip link", "focus is on #main, which is out of view or covered", keyboard_walk, change("/styles.css", ("z-index:60", "z-index:10"))),
    ("the keyboard can't reach a button", "Tab reached", keyboard_walk, change("/", ('<a class="btn" href="#haggle">', '<a class="btn" tabindex="-1" href="#haggle">'))),
    ("the focus doesn't go to the receipt", "after confirming, the focus is on BODY", receipt_gets_the_focus, change("/js/app.js", ("if (r.ok) focusReceipt(r.receipt_id, button);", ""))),
    ("a refresh draws the receipt again", "after a refresh, the focus is on BODY", receipt_gets_the_focus, change("/js/app.js", ("if (old?.now !== now) {", "{"))),
    ("the receipt has no name", "the receipt's name is ''", receipt_gets_the_focus, change("/js/app.js", (', "aria-label": `Receipt from ${r.seller}. ${signature}`', ""))),
    ("the focus on the receipt can't be seen", "no visible focus on the receipt", receipt_gets_the_focus, change("/styles.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}"))),
    ("the page stays where it was", "the receipt is out of view or covered", receipt_gets_the_focus, change("/js/app.js", ('card.scrollIntoView({ block: "nearest" });', ""))),
    ("the receipt takes the focus from a field", "the visitor was in the form, and the focus went to ARTICLE", receipt_leaves_a_busy_visitor_alone, change("/js/app.js", ("if (!card || (at && at !== document.body && at !== button)) return;", ""))),
    ("the page looks where the visitor is only after the box has closed", "the visitor was in the form at once, and the focus went to ARTICLE", receipt_leaves_a_busy_visitor_alone, change("/js/app.js", ('if (dlg.returnValue !== "confirm") return;', 'if (dlg.returnValue !== "confirm") return; button = document.activeElement;'))),
    ("the policy doesn't allow the counter's own style", "policy violations", price_counts_once, change("/", policy=(" 'sha256-HR6/MuuYfB8aijiNP5MPm3YOR8WqVmL7UkE3Q8OslTs='", ""))),
    ("the moving number is read out", "a screen reader hears the moving number", price_counts_once, change("/js/price-count.js", ('flow.setAttribute("aria-hidden", "true");', ""))),
    ("the price counts again at every redraw", "counts for two negotiations", price_counts_once, change("/js/price-count.js", ("this.#counted.add(offer.offer_id);", ""))),
    ("the plain price shows beside the moving one", "both prices show at once", price_counts_once, change("/js/price-count.js", ('price.classList.add("counting");', ""))),
    ("a price already shown jumps back up to count", "only the offer that came after the script", price_without_the_counter, change("/js/app.js", ("shown.add(o.offer_id);", ""))),
    ("the price counts for a visitor who asked for less motion", "a price counts for a visitor who asked for less motion", price_without_the_counter, change("/js/price-count.js", ('matchMedia("(prefers-reduced-motion: reduce)").matches', "false"))),
    ("the list of offers is a live region again", "a screen reader hears 2 things", announces_only_news, change("/", ('<div id="negotiations">', '<div id="negotiations" aria-live="polite">'))),
    ("the message under the form is a live region again", "a screen reader hears 2 things", announces_only_news, change("/", ('<p id="flash" class="flash">', '<p id="flash" class="flash" role="status">'))),
    ("the news is said again at every look", "nothing changed for two minutes, and it speaks", announces_only_news, change("/js/news.js", ("!this.#told.has(id) && this.#told.add(id)", "true"))),
    ("the list is redrawn when nothing changed", "the button under the visitor's focus was replaced", announces_only_news, change("/js/app.js", ("if (now === drawn) return;", ""))),
    ("an error is only shown", "a refusal, and a screen reader hears []", announces_only_news, change("/js/app.js", ("if (isError) say(text);", ""))),
    ("the notice after a failed message isn't announced", "the notice is announced 0 times", failed_message, change("/", ('<p id="assistant-notice" role="status">', '<p id="assistant-notice">'))),
    ("the notice stays when the next message starts", "the notice about the message before is still there", failed_message, change("/js/turn-notice.js", ("show(null);", ""))),
    ("the page doesn't hear that a message failed", "expected to contain text 'your bid went through'", failed_message, change("/js/turn-notice.js", ('status === "error"', 'status === "never"'))),
    ("the offers table is cut off on a phone", "of the offers table are out of view", offers_in_the_chat_on_a_phone, change("/styles.css", ("#agent-app .ns-msg:has(table){max-width:100%}", ""))),
    ("a Google key gets the runtime's slower model", "a Google key gets models/gemini-3.8-flash", google_key, change("/site.js", ("preferFastModels();", ""))),
    ("the guide to a free key leads somewhere else", "the guide's link:", free_key_guide, change("/js/provider-guard.js", ("link.href = FREE_KEY_GUIDE.url;", 'link.href = "https://example.com/";'))),
    ("the guide's steps have no numbers", "the steps have no numbers", free_key_guide, change("/styles.css", ("padding-left:1.6em;list-style:decimal}#oja-key-guide li", "padding-left:1.6em;list-style:none}#oja-key-guide li"))),
    ("Oja doesn't ask again when the arbiter is busy", "expected to be visible", busy_arbiter, change("/js/arbiter-client.js", ('created.code === "busy" && attempt === 0', "false"))),
    ("scrolling glides for everyone", "scrolling glides", reduced_motion, change("/styles.css", ("@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}", "@media all{html{scroll-behavior:smooth}"))),
    ("the cards don't shrink on a small phone", "scrolls sideways", narrow_and_zoomed, change("/styles.css", ("minmax(min(100%,19rem),1fr)", "minmax(19rem,1fr)"))),
    ("the seller's table can't scroll inside itself", "scrolls sideways", seller_page, change("/styles.css", (".scroll{overflow-x:auto}", ""))),
    ("the badge leads somewhere else", "the badge leads to", arbiter_badge, change("/", ('<a class="arbiter-badge" href="http://localhost:8787/">', '<a class="arbiter-badge" href="https://example.com/">'))),
    ("the badge is dark in dark mode", "the badge isn't white", arbiter_badge, change("/styles.css", ("background-color:#fff;border-radius:20px", "background-color:var(--card);border-radius:20px"))),
]

sys.exit(1 if design.run("OJA DESIGN", BROWSERS, CASES, visit, CONTROL_CASES if CONTROLS else None, os.environ.get("PAGE_ONLY", ""), limit=90) else 0)
