"""The arbiter's public page in real browsers (Sprint 3, slice 2; docs/rpi/sprint-3/plan.md P1 to P7).

    node arbiter/scripts/worker-harness.mjs --port 8787 page      (starts the Worker with two test keys)
    PAGE_CONTROLS=1 ...                                           (breaks the page on purpose; each must be noticed)
    PAGE_ONLY="not framed" ...                                    (one case)

A deployed arbiter, read only (GET requests; no deal, key or token):
    PAGE_LIVE=staging ARBITER_URL=https://… RECEIPTS="rct_… rct_…" python3 arbiter/test/page_check.py
compares the keys on the page with those pinned in sites/oja/environments.json and checks receipts that already
exist. PAGE_LIVE=<file> takes the keys from a file; the harness rehearses this mode with PAGE_REHEARSE=1.

BROWSERS="chromium firefox webkit" by default. Nothing is injected: the page and its files come from the Worker with the
headers they really have. Playwright answers for the arbiter only where a case needs an answer it wouldn't give
(unreachable, a rewound log, another receipt), and page_check says so in the case's name.
"""
import json
import os
import re
import sys
import urllib.request
from playwright.sync_api import expect

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../design/tests"))
import page_checks as design  # noqa: E402

BASE = os.environ["ARBITER_URL"].rstrip("/")
LIVE = os.environ.get("PAGE_LIVE")
FX = {} if LIVE else json.load(open(os.environ["PAGE_FIXTURES"]))
BROWSERS = os.environ.get("BROWSERS", "chromium firefox webkit").split()
CONTROLS = os.environ.get("PAGE_CONTROLS") == "1"
ONLY = os.environ.get("PAGE_ONLY", "")  # part of a case's name
FILES = ["page.js", "verify.js", "deal.js", "mechanism.js", "name.js", "page.css", "page.html", "favicon.svg", "openarbiter-seal.svg", "openarbiter-seal-dark.svg", "fonts/Inter.woff2", "fonts/SpaceGrotesk.woff2"]
OUT = sys.argv[1] if len(sys.argv) > 1 else None
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; "
       "object-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'")
LISTEN = design.LISTEN
# Counts frames, from before the page's first script.
COUNT_FRAMES = "\n;window.__frames = 0; { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => { window.__frames++; return real(f); }; }"


def call(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"content-type": "application/json", "user-agent": "open-arbiter-page-check", **({"authorization": f"Bearer {token}"} if token else {})})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def real_deal():
    """One deal through this Worker, so the page fetches a receipt that the arbiter really stored."""
    m = call("POST", "/v1/mandates", {"sku": "rice-50kg", "quantity": 2, "max_total_cents": 17_600_000, "deliver_within_hours": 72})
    offers = call("POST", f"/v1/mandates/{m['mandate_id']}/resolve", {}, m["buyer_token"])["offers"]
    return call("POST", f"/v1/offers/{offers[0]['offer_id']}/accept", {}, m["buyer_token"])


class Run:
    """One browser: every case gets a fresh page; requests, console errors and CSP violations are collected."""

    def __init__(self, browser, deal, alter=None):
        self.browser, self.deal, self.alter, self.extra = browser, deal, alter, []
        self.context = browser.new_context(viewport={"width": 1100, "height": 900}, reduced_motion="reduce")
        self.context.set_default_timeout(8_000)
        self.context.add_init_script(LISTEN + COUNT_FRAMES)

    def close(self):
        for context in [self.context, *self.extra]:
            context.close()

    def open(self, routes=None, wait=True, **options):
        """A page in the shared context, or, with options such as color_scheme, in one of its own."""
        context = self.context
        if options:
            context = self.browser.new_context(**{"viewport": {"width": 1100, "height": 900}, "reduced_motion": "reduce", **options})
            context.set_default_timeout(8_000)
            context.add_init_script(LISTEN + COUNT_FRAMES)
            self.extra.append(context)
        page = context.new_page()
        page.seen, page.problems = [], []
        page.on("request", lambda r: page.seen.append((r.method, r.url, r.post_data or "")))
        page.on("pageerror", lambda e: page.problems.append(f"page error: {e}"))
        if self.alter:
            self.alter(page)
        for path, answer in (routes or {}).items():
            page.route(BASE + path, answer)
        page.first = page.goto(BASE + "/")
        if wait:
            for part in ("#key-list", "[data-rule=mechanism]"):
                expect(page.locator(part)).not_to_contain_text("loading", timeout=10_000)
            expect(page.locator("#checkpoint")).not_to_be_empty(timeout=10_000)
        return page

    def paste(self, page, record):
        page.locator("#receipt").fill(record if isinstance(record, str) else json.dumps(record))
        page.get_by_role("button", name="Check", exact=True).click()
        return page.locator("#result")

    def clean(self, page, picture=None):
        assert page.problems == [], page.problems
        design.no_violations(page, "the page")
        if picture:
            design.picture(page, OUT, f"arbiter-page-{self.browser.browser_type.name}{picture}")
        page.close()


def answer(data, status=200):
    return lambda route: route.fulfill(status=status, content_type="application/json", body=json.dumps(data))


# ---------- the cases ----------
def served(r):
    page = r.open()
    h = page.first.headers
    assert page.first.status == 200 and h["content-type"].startswith("text/html"), h
    assert h["content-security-policy"] == CSP, h["content-security-policy"]
    assert h["vary"].lower().find("accept") >= 0, h["vary"]
    folder = re.search(r'href="(/ui/[^"]*)page\.css"', page.first.text()).group(1)  # /ui/v/<hash>/ on a built page
    for f in FILES:
        got = page.request.get(f"{BASE}{folder if re.search('css|js|woff2', f) else '/ui/'}{f}")
        assert got.status == 200 and got.headers["content-security-policy"] == CSP, f
    expect(page.get_by_role("heading", level=1)).to_be_visible()
    r.clean(page)


def keys_shown(r):
    page = r.open()
    rows = page.locator("#key-list tbody tr")
    expect(rows).to_have_count(2)
    expect(rows.nth(0)).to_contain_text(FX["kids"]["now"])
    expect(rows.nth(0)).to_contain_text("In use")
    expect(rows.nth(1)).to_contain_text(FX["kids"]["old"])
    expect(rows.nth(1)).to_contain_text("Retired 2026-")
    expect(page.locator("[data-rule=mechanism]")).to_have_text(re.compile(r"^open-arbiter/nash-midpoint-grid 4\.\d+\.\d+$"))
    expect(page.locator("#key-trouble")).to_be_hidden()
    r.clean(page)


def a_problem_with_a_key_is_never_folded_mocked(r):
    """The key table is in the fine print. A key that can't be used, or keys that can't be read, are said on the screen itself."""
    published = call("GET", "/.well-known/jwks.json")["keys"]
    other = {**published[0], "kid": "0123456789abcdef"}  # an id that isn't the hash of its key
    for answers, said in ((answer({"keys": [*published, other]}), "⚠ A published key can't be used: 0123456789abcdef"), (lambda route: route.abort(), "⚠ The keys can't be shown."), (answer({"keys": []}), "⚠ The keys can't be shown.")):
        page = r.open({"/.well-known/jwks.json": answers}, wait=False)
        trouble = page.locator("#key-trouble")
        expect(trouble).to_be_visible()
        expect(trouble).to_contain_text(said)
        assert page.locator("details[open]").count() == 0 and trouble.evaluate("(e) => !e.closest('details')"), "the warning about a key is folded away"
        r.clean(page)


def receipt_by_number(r):
    page = r.open()
    got = r.deal["receipt"]
    page.locator("#receipt").fill(f"  {got['receipt_id']} ")
    page.locator("#receipt").press("Enter")
    box = page.locator("#result")
    expect(box).to_have_attribute("data-verdict", "valid")
    for text in ("✓ Valid", got["receipt_id"], got["vendor"]["name"], got["item"]["title"], f"NGN {got['total_minor'] // 100:,}.00", "Signed by this arbiter's key and unchanged since.", "This doesn't show that anyone paid or delivered."):
        expect(box.get_by_text(text).first).to_be_visible()
    for text in (got["receipt_id"], FX["kids"]["now"], "simulated"):  # the rest is in the fine print
        expect(page.locator("#facts")).to_contain_text(text)
    shown = page.locator("body").inner_text()
    for hidden in (got["mandate_id"], got["offer_id"]):
        assert hidden not in shown, "a mandate or offer id is on the page"
    r.clean(page)


def four_currencies_and_version_1(r):
    page = r.open()
    for currency, x in FX["valid"].items():
        box = r.paste(page, x["record"])
        expect(box).to_contain_text(x["record"]["receipt"]["receipt_id"])
        expect(box).to_have_attribute("data-verdict", "valid")
        expect(page.locator("#facts")).to_contain_text(f"{currency} {x['list_total']}")
    box = r.paste(page, FX["v1_by_retired_key"])
    expect(box).to_contain_text("version 1")
    expect(box).to_have_attribute("data-verdict", "valid")
    expect(box).to_contain_text("NGN 94,400.00")
    expect(page.locator("#facts")).to_contain_text("retired 2026-")
    r.clean(page)


def refused(r):
    page = r.open()
    expect(r.paste(page, FX["valid"]["USD"]["record"])).to_have_attribute("data-verdict", "valid")  # nothing of it may stay behind
    for name, reason in (("altered", "signature doesn't match"), ("after_retirement", "was retired at"), ("by_a_stranger", "not one of the trusted keys"), ("checkpoint_as_receipt", "doesn't say it is an arbiter's receipt")):
        box = r.paste(page, FX[name])
        expect(box).to_contain_text(reason)
        expect(box).to_have_attribute("data-verdict", "invalid")
        expect(box).to_contain_text("✗ Not valid")
        said = page.locator("#check").text_content()  # folded or not
        assert "Altered title" not in said and "Iya Basira" not in said, "contents of a refused receipt"
    r.clean(page)


def not_checked(r):
    page = r.open()
    for text, reason in (("", "empty"), ("{ hello", "not JSON"), ("x" * 41, "not JSON"), ("x" * 70_000, "64 KB")):
        box = r.paste(page, text)
        expect(box).to_contain_text(reason)
        expect(box).to_have_attribute("data-verdict", "unchecked")
    before = len(page.seen)
    for bad in ("rct_short", "../v1/catalog", "rct_AAAAAAAAAAAAAAAA/x", "hello", "rct_" + "A" * 60):
        page.locator("#receipt").fill(bad)
        page.locator("#receipt").press("Enter")
        expect(page.locator("#result")).to_contain_text("A receipt number is rct_")
    assert len(page.seen) == before, f"a malformed number was requested: {page.seen[before:]}"
    page.locator("#receipt").fill("rct_AAAAAAAAAAAAAAAA")
    page.locator("#receipt").press("Enter")
    expect(page.locator("#result")).to_contain_text("no such record")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "unchecked")
    r.clean(page)


def hostile_title(r):
    page = r.open()
    box = r.paste(page, FX["hostile"]["record"])
    expect(box).to_have_attribute("data-verdict", "valid")
    expect(box).to_contain_text(FX["hostile"]["title"])
    assert page.locator("#result script, #result a, #result img:not(.seal img)").count() == 0 and page.locator("#result .seal img").count() == 1, "the title became HTML"
    assert page.evaluate("window.__pwned") is None
    r.clean(page)


def change_one_digit(r):
    """After a valid receipt: a copy with one digit changed fails the real check, says what was changed, and can be put back."""
    page = r.open()
    for record, was, now in ((r.deal, f"NGN {r.deal['receipt']['total_minor'] // 100:,}.00", None), (FX["valid"]["USDC"]["record"], None, None), (FX["v1_by_retired_key"], "NGN 94,400.00", "NGN 14,400.00")):
        box = r.paste(page, record)
        expect(box).to_have_attribute("data-verdict", "valid")
        expect(box).to_contain_text(record["receipt"]["receipt_id"])
        expect(box.locator("img")).to_be_visible()
        total = box.locator(".total strong").inner_text()
        assert was in (None, total), (was, total)
        before = len(page.seen)
        page.get_by_role("button", name="Change one digit").press("Enter")
        expect(box).to_have_attribute("data-verdict", "invalid")
        expect(box).to_contain_text("signature doesn't match")
        text = box.locator(".changed").inner_text()
        changed = re.search(r"now reads ([A-Z]+ [\d,.]+) instead of ([A-Z]+ [\d,.]+)\.$", text)
        assert changed and changed[2] == total and now in (None, changed[1]), text
        assert len(changed[1]) == len(total) and sum(a != b for a, b in zip(changed[1], total)) == 1, f"more than one digit differs: {text}"
        assert box.locator("img").count() == 0 and record["receipt"]["receipt_id"] not in page.locator("#check").text_content(), "a receipt that isn't valid shows a seal or its contents"
        back = page.get_by_role("button", name="Put it back")
        expect(back).to_be_focused()
        back.press("Enter")
        expect(box).to_have_attribute("data-verdict", "valid")
        expect(box.locator(".total strong")).to_have_text(total)
        expect(page.get_by_role("button", name="Change one digit")).to_be_focused()
        assert page.seen[before:] == [], f"changing a digit made requests: {page.seen[before:]}"
    r.paste(page, "rct_AAAAAAAAAAAAAAAA")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "unchecked")
    assert page.locator("#result img, #result button").count() == 0, "a receipt that wasn't checked shows a seal"
    r.clean(page)


EXAMPLE = "rct_KF7Qt8z4X2JKeTrT"  # the owner's choice (30 Dec 2026): a real receipt, which exists only on production


def the_example(r):
    """Try an example is the ordinary check of one number: fetched, checked, and changed by a digit. Where the receipt doesn't exist, the page says so."""
    asked = [("GET", f"{BASE}/v1/receipts/{EXAMPLE}")]
    page = r.open()
    before, box = len(page.seen), page.locator("#result")
    page.get_by_role("button", name="Try an example").click()
    expect(box).to_contain_text("This arbiter has no such record.")
    expect(box).to_contain_text("Not checked")
    expect(box).to_have_attribute("data-verdict", "unchecked")
    assert page.locator("#result img, #result button").count() == 0, "an example that wasn't found shows a seal or a button"
    assert page.locator("#receipt").input_value() == EXAMPLE and [x[:2] for x in page.seen[before:]] == asked, page.seen[before:]
    r.clean(page)
    page = r.open({f"/v1/receipts/{EXAMPLE}": answer(FX["example"])})
    before, box = len(page.seen), page.locator("#result")
    page.get_by_role("button", name="Try an example").press("Enter")
    expect(box).to_have_attribute("data-verdict", "valid")
    expect(box).to_contain_text(EXAMPLE)
    expect(box.locator("img")).to_be_visible()
    page.get_by_role("button", name="Change one digit").click()
    expect(box).to_have_attribute("data-verdict", "invalid")
    expect(box).to_contain_text("signature doesn't match")
    page.get_by_role("button", name="Put it back").click()
    expect(box).to_have_attribute("data-verdict", "valid")
    assert [x[:2] for x in page.seen[before:]] == asked, f"the example isn't one ordinary request: {page.seen[before:]}"
    r.clean(page)
    page = r.open({f"/v1/receipts/{EXAMPLE}": answer({**FX["example"], "signature": FX["altered"]["signature"]})})
    page.get_by_role("button", name="Try an example").click()
    expect(page.locator("#result")).to_have_attribute("data-verdict", "invalid")
    r.clean(page)


def nothing_sent(r):
    page = r.open()
    before = len(page.seen)
    expect(r.paste(page, r.deal)).to_have_attribute("data-verdict", "valid")
    page.wait_for_timeout(200)
    assert page.seen[before:] == [], f"checking a pasted receipt made requests: {page.seen[before:]}"
    paths = sorted({design.plain(u.removeprefix(BASE)) for _, u, _ in page.seen})
    allowed = {"/", "/.well-known/jwks.json", "/v1/audit/checkpoint", *(f"/ui/{f}" for f in FILES if f != "page.html")}
    assert set(paths) <= allowed, paths
    assert {m for m, _, _ in page.seen} == {"GET"}, page.seen
    assert page.context.cookies() == [] and page.evaluate("localStorage.length + sessionStorage.length") == 0
    r.clean(page)


def checkpoint_real(r):
    page = r.open()
    box = page.locator("#checkpoint-facts")
    now = call("GET", "/v1/audit/checkpoint")["checkpoint"]
    expect(box).to_contain_text("✓ Signature checked in your browser.")
    expect(box).to_contain_text(now["payload"]["head_hash"])
    expect(box).to_contain_text(now["key_id"])
    expect(page.locator("#checkpoint")).to_contain_text(f"{now['payload']['event_count']:,} entries")
    expect(page.locator("#checkpoint")).not_to_contain_text("went backwards")
    r.clean(page)


def log_marks(r):
    """One mark for each entry of a checkpoint whose signature is right, 60 at most, and it says so. None otherwise."""
    page = r.open()
    entries = call("GET", "/v1/audit/checkpoint")["checkpoint"]["payload"]["event_count"]
    marks = "() => ['entries', 'newest'].map((id) => (document.getElementById(id).getAttribute('d').match(/M/g) || []).length)"
    assert page.evaluate(marks) == [min(60, entries) - 1, 1], f"{entries} entries: {page.evaluate(marks)}"
    note = page.locator("#checkpoint p").inner_text()
    assert note.startswith(f"The last 60 of {entries:,} entries" if entries > 60 else f"{entries} entr"), note
    r.clean(page)
    page = r.open({"/v1/audit/checkpoint": answer({"status": "ok", "checkpoint": FX["checkpoint"]})})
    many = FX["checkpoint"]["payload"]["event_count"]
    assert page.evaluate(marks) == [min(60, many) - 1, 1], f"{many} entries: {page.evaluate(marks)}"
    r.clean(page)
    page = r.open({"/v1/audit/checkpoint": answer({"status": "ok", "checkpoint": FX["checkpoint_altered"]})})
    assert page.evaluate(marks) == [0, 0] and "entr" not in page.locator("#keys").inner_text(), "a checkpoint that doesn't verify is drawn"
    r.clean(page)


def copy_buttons(r):
    """Whole keys and hashes, a button that answers in its place, and, without the right to copy, a selection instead."""
    page = r.open()
    # The clipboard itself isn't the same in the three browsers without a permission; what the page hands to it is.
    page.evaluate("() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { if (window.__refuse) throw new Error('no'); window.__copied.push(t); } } }); }")
    now = call("GET", "/v1/audit/checkpoint")["checkpoint"]
    whole = page.get_by_role("button", name="Copy the newest checkpoint")
    width = whole.bounding_box()["width"]
    whole.press("Enter")
    expect(page.locator("#copied")).to_have_text("Newest checkpoint: copied")
    done = page.locator("#checkpoint button[data-done=copied]")
    expect(done.get_by_text("Copied", exact=True)).to_be_visible()
    expect(done.get_by_text("Copy the newest checkpoint", exact=True)).to_be_hidden()
    assert done.bounding_box()["width"] == width, "the button changes its width"
    expect(page.locator("#checkpoint button[data-done]")).to_have_count(0)
    page.locator("#keys summary").click()
    page.locator("#key-list button").first.click()
    expect(page.locator("#copied")).to_have_text(re.compile("^Key .*: copied$"))
    page.locator("#keys summary").click()
    copied = [json.loads(x) for x in page.evaluate("window.__copied")]
    published = {k["kid"]: k for k in call("GET", "/.well-known/jwks.json")["keys"]}
    assert len(copied) == 2 and copied[0] == now and all(published[copied[1]["kid"]].get(f) == copied[1][f] for f in copied[1]), copied
    page.evaluate("window.__refuse = true")
    whole.click()
    expect(page.locator("#copied")).to_have_text("Newest checkpoint: selected")
    assert json.loads(page.evaluate("String(getSelection())")) == now, "the checkpoint isn't selected"
    expect(page.locator("#checkpoint-facts pre")).to_be_visible()  # what is selected can be seen
    r.clean(page)


def three_ways(r):
    """The ways to use it are tabs by mouse and keyboard, and a copy button gives the whole command. The root's own answer fills the facts."""
    page = r.open()
    tabs, panels = page.get_by_role("tab"), page.locator("#ways .way")
    expect(tabs).to_have_text(["JavaScript", "HTTP", "MCP"])
    state = "() => [...document.querySelectorAll('#ways [role=tab]')].map((t, i) => [t.getAttribute('aria-selected'), t.tabIndex, document.getElementById(t.getAttribute('aria-controls')).checkVisibility()])"
    only = lambda n: [["true", 0, True] if i == n else ["false", -1, False] for i in range(3)]
    assert page.evaluate(state) == only(0), page.evaluate(state)
    tabs.nth(2).click()
    assert page.evaluate(state) == only(2), page.evaluate(state)
    expect(panels.nth(2)).to_contain_text("Leave accept_offer out")
    for key, want in (("ArrowRight", 0), ("ArrowLeft", 2), ("ArrowLeft", 1), ("Home", 0), ("End", 2)):
        page.keyboard.press(key)
        assert page.evaluate(state) == only(want) and tabs.nth(want).evaluate("(e) => e === document.activeElement"), f"{key}: {page.evaluate(state)}"
    page.evaluate("() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } }); }")
    page.get_by_role("button", name="Copy MCP settings").click()
    assert json.loads(page.evaluate("window.__copied")[0])["tools"] == ["list_catalog", "negotiate"]
    root = call("GET", "/")
    expect(page.locator("[data-rule=tools]")).to_have_text(", ".join(root["tools"]))
    limits = page.locator("[data-rule=limits]")
    expect(limits).to_have_count(2)
    for i in range(2):
        expect(limits.nth(i)).to_contain_text(f"{root['limits']['negotiations_per_item_per_day']:,} negotiations per item per day")
    r.clean(page)
    page = r.open(wait=False, java_script_enabled=False)  # without the script they stand under each other, with their headings
    for name in ("JavaScript", "HTTP", "MCP"):
        expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()
    page.close()


# Whether a block of code is broken into more lines than it has: then it is lower once nothing may wrap.
WRAPS = "(c) => { const h = () => c.getBoundingClientRect().height, now = h(); c.style.whiteSpace = 'pre'; const flat = h(); c.style.whiteSpace = ''; return now > flat + 1; }"


# The edges of a button that something else is painted over. A box that scrolls is painted after the plain things beside it, also over a button that overlaps it.
COVERED = """(b) => { b.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = b.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
  return Object.entries({ top: [x, q.top + 1], bottom: [x, q.bottom - 1], left: [q.left + 1, y], right: [q.right - 1, y] }).filter(([, at]) => !b.contains(document.elementFromPoint(...at))).map(([side]) => side); }"""


def code_scrolls(r):
    """No line of a command is broken: on a narrow screen the block scrolls sideways by itself, by keyboard too, and on a wide one nothing has to."""
    for width in (320, 390, 1280):
        page = r.open(viewport={"width": width, "height": 800})
        page.locator("#use summary").click()
        for i, name in enumerate(("JavaScript", "HTTP", "MCP")):
            page.get_by_role("tab", name=name).click()
            block = page.locator("#ways .way").nth(i).locator("pre")
            assert not block.locator("code").evaluate(WRAPS), f"{width} px, {name}: a line is broken"
            wide = block.evaluate("(e) => e.scrollWidth - e.clientWidth")
            assert wide <= 0 if width == 1280 else wide > 0, f"{width} px, {name}: {wide} px to scroll"
            rows = block.locator(".note").evaluate("(e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))")
            assert rows == 1 if width == 1280 else rows <= 3, f"{width} px, {name}: the comment above takes {rows} lines"
            # Said by us and not left to the browser: Firefox and Chromium let Tab reach a scrolling box by themselves, Safari doesn't.
            assert block.evaluate("(e) => e.getAttribute('tabindex') === '0' && e.getAttribute('role') === 'group' && !!e.getAttribute('aria-label')"), f"{name}: the keyboard can't reach the block"
            if width == 390:
                block.focus()
                page.keyboard.press("ArrowRight")
                page.wait_for_function("(e) => e.scrollLeft > 0", arg=block.element_handle(), timeout=3_000)
        for block in page.locator("#use .code pre").all():
            if block.is_visible():
                assert not block.locator("code").evaluate(WRAPS), f"{width} px: a line is broken in {block.text_content()[:60]!r}"
        for button in page.locator("#use .copy").all():
            if button.is_visible():
                assert button.evaluate(COVERED) == [], f"{width} px: {button.inner_text().split()[0]!r} is covered at {button.evaluate(COVERED)}"
        design.fits(page, f"{width} px, the commands")
        r.clean(page)
    page = r.open()
    page.evaluate("() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } }); }")
    for name, what, first in (("JavaScript", "deal.mjs", "import { ArbiterClient }"), ("HTTP", "negotiation request", "A=https://")):
        page.get_by_role("tab", name=name).click()
        page.get_by_role("button", name=f"Copy {what}").click()
        page.wait_for_function("window.__copied.length > 0")
        assert page.evaluate("window.__copied.pop()").startswith(first), f"{name}: the copy starts with something else than the command"
    r.clean(page)


FRAMES = "async (ms) => { const a = window.__frames; await new Promise((r) => setTimeout(r, ms)); return window.__frames - a; }"
# The name as it is painted: a print of all its pixels, how many are painted within `near` px of a place, and its highest painted row.
NAME = """([x, y, near]) => { const c = document.querySelector('.name canvas'), b = c.getBoundingClientRect(), k = c.width / b.width, { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let print = 0, here = 0, top = height, all = 0; const cx = (x - b.left) * k, cy = (y - b.top) * k, d2 = (near * k) ** 2;
  for (let i = 3, n = 0; i < data.length; i += 4, n++) { if (!data[i]) continue; const px = n % width, py = (n - px) / width; all++; print = (Math.imul(print ^ (n * 4 + data[i - 1]), 16777619) + data[i - 3] * 256 + data[i - 2]) | 0; if (py < top) top = py; if ((px - cx) ** 2 + (py - cy) ** 2 < d2) here++; }
  return { print, here, all, top: top / k }; }"""


def at_the_end(r, routes=None, wait=True, **options):
    """The page scrolled to its name, and a place on one of the letters."""
    page = r.open(routes, wait=wait, **options)
    page.evaluate("scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })")
    page.wait_for_timeout(100)
    box = page.locator(".name canvas").bounding_box()
    return page, box, [box["x"] + box["width"] * 0.905, box["y"] + box["height"] * 0.52, box["width"] * 0.02] if box else None  # the upright of the last E


def until(page, script, what, arg=None, seconds=4):
    for _ in range(int(seconds * 20)):
        if page.evaluate(script, arg):
            return
        page.wait_for_timeout(50)
    raise AssertionError(what)


def the_name_parts_and_sleeps(r):
    """Squares part under a pointer and come back exactly, a press sends a ring, a pull past the end stretches; no frame is drawn when nobody sees it, or once it is paused and at rest."""
    page = r.open(**MOVING)
    page.wait_for_timeout(1200)
    assert page.evaluate(FRAMES, 300) == 0, "the name moves while nobody can see it"
    page.close()
    page, box, spot = at_the_end(r, **MOVING)
    pause = page.get_by_role("button", name="Pause the movement")
    asleep = "async () => { const a = window.__frames; await new Promise((r) => setTimeout(r, 200)); return window.__frames === a; }"
    assert page.evaluate(FRAMES, 300) > 3, "the liquid stands still"
    before = page.evaluate(NAME, spot)
    page.wait_for_timeout(200)
    assert page.evaluate(NAME, spot)["print"] != before["print"], "the liquid stands still"
    pause.press("Space")
    expect(pause).to_have_attribute("aria-pressed", "true")
    until(page, asleep, "frames are still drawn after the movement was paused")
    rest = page.evaluate(NAME, spot)
    assert rest["here"] > 50 and rest["all"] > 5_000, f"nothing is drawn: {rest}"
    # It still answers while it is paused.
    page.mouse.move(spot[0], spot[1])
    page.wait_for_timeout(500)
    parted = page.evaluate(NAME, spot)
    assert parted["here"] < rest["here"] / 2, f"the squares don't part under the pointer: {rest['here']} pixels, then {parted['here']}"
    page.mouse.move(spot[0], box["y"] - 60)
    until(page, asleep, "frames are still drawn after the pointer left")
    assert page.evaluate(NAME, spot) == rest, "the squares don't come back to their places"
    # A press is felt far from the pointer, where the pointer itself doesn't reach.
    far = [box["x"] + box["width"] * 0.60, spot[1], spot[2] * 2]
    quiet = page.evaluate(NAME, far)["here"]
    page.mouse.move(spot[0], spot[1])
    page.mouse.down()
    page.mouse.up()
    page.mouse.move(spot[0], box["y"] - 60)
    until(page, f"(a) => ({NAME})(a[0]).here !== a[1]", "a press sends no ring", [far, quiet], 2)
    until(page, asleep, "frames are still drawn after a ring")
    assert page.evaluate(NAME, spot) == rest, "the squares don't come back after a ring"
    # Pulling past the end.
    where = page.evaluate("scrollY")
    page.mouse.wheel(0, 300)
    until(page, f"(a) => ({NAME})(a[0]).top < a[1] - 4", "pulling past the end doesn't stretch the letters", [spot, rest["top"]], 2)
    until(page, asleep, "frames are still drawn after a pull")
    assert page.evaluate(NAME, spot) == rest and page.evaluate("scrollY") == where, "the letters don't settle after a pull"
    for way, press in (("mouse", pause.click), ("key", lambda: pause.press("Enter")), ("finger", pause.tap)):
        was = pause.get_attribute("aria-pressed")
        press()
        assert pause.get_attribute("aria-pressed") != was, f"the {way} doesn't press the button"
    assert pause.get_attribute("aria-pressed") == "false" and page.evaluate(FRAMES, 300) > 3, "the liquid doesn't go on"
    page.evaluate("scrollTo({ top: 0, behavior: 'instant' })")
    page.wait_for_timeout(400)
    assert page.evaluate(FRAMES, 300) == 0, "the name moves while nobody can see it"
    r.clean(page)


MOVING = {"reduced_motion": "no-preference", "has_touch": True}


def the_name_is_a_still_picture(r):
    """For a visitor who asked for less motion nothing moves, whatever they do; without a script, or without what the squares need, it is the plain name."""
    page, box, spot = at_the_end(r)
    until(page, "() => document.querySelector('.name').dataset.ready === ''", "the name isn't drawn")
    expect(page.locator(".name canvas")).to_be_visible()
    expect(page.locator(".name button")).to_be_hidden()  # there is nothing to pause
    rest = page.evaluate(NAME, spot)
    assert rest["all"] > 5_000, f"nothing is drawn: {rest}"
    page.mouse.move(spot[0], spot[1])
    page.mouse.down()
    page.mouse.up()
    page.mouse.wheel(0, 300)
    for _ in range(4):
        page.wait_for_timeout(80)
        assert page.evaluate(NAME, spot) == rest, "the name moves for a visitor who asked for less motion"
    page.emulate_media(reduced_motion="no-preference")  # the setting can change while the page is open
    expect(page.locator(".name button")).to_be_visible()
    until(page, f"(a) => ({NAME})(a[0]).print !== a[1]", "the liquid doesn't start when motion is allowed again", [spot, rest["print"]])
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_timeout(150)
    rest = page.evaluate(NAME, spot)
    page.wait_for_timeout(200)
    assert page.evaluate(NAME, spot) == rest, "the name goes on moving after less motion was asked for"
    r.clean(page)
    broken = r.context.new_page()
    if r.alter:
        r.alter(broken)
    broken.add_init_script("window.OffscreenCanvas = class { constructor() { throw new Error('no'); } }")
    broken.problems = []
    broken.on("pageerror", lambda e: broken.problems.append(f"page error: {e}"))
    broken.goto(BASE + "/")
    broken.evaluate("document.fonts.ready")
    broken.wait_for_timeout(300)
    plain = r.open(wait=False, java_script_enabled=False, reduced_motion="no-preference")
    for page, how in ((broken, "when the squares can't be made"), (plain, "without JavaScript")):
        expect(page.locator(".name svg text")).to_have_text("OPENARBITER")
        assert page.locator(".name svg").is_visible() and not page.locator(".name canvas").is_visible() and not page.locator(".name button").is_visible(), f"the plain name doesn't show {how}"
        assert page.locator(".name svg").evaluate("(e) => getComputedStyle(e).fill") == "rgb(109, 40, 217)"
        assert page.problems == [], page.problems
        page.close()


def a_swipe_on_the_name_scrolls(r):
    """The page's own scrolling is never blocked, wherever the finger starts. Chromium can make a real swipe; everywhere the events are left alone."""
    page, box, spot = at_the_end(r, viewport={"width": 390, "height": 800}, **MOVING, **({"is_mobile": True} if r.browser.browser_type.name == "chromium" else {}))
    assert page.locator(".name canvas").evaluate("(e) => getComputedStyle(e).touchAction") == "pan-y", "the browser may not scroll from the name"
    blocked = page.evaluate("""() => { const c = document.querySelector('.name canvas'), out = [];
      for (const n of ['wheel', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'pointerup']) { const e = new Event(n, { bubbles: true, cancelable: true });
        Object.assign(e, n.startsWith('touch') ? { touches: [{ clientY: 100 }] } : { deltaY: 5, clientX: 50, clientY: 600, pointerType: 'touch' }); c.dispatchEvent(e); if (e.defaultPrevented) out.push(n); } return out; }""")
    assert blocked == [], f"the name keeps the page from scrolling: {blocked}"
    if r.browser.browser_type.name == "chromium":
        page.wait_for_timeout(500)
        before = page.evaluate("scrollY")
        cdp = page.context.new_cdp_session(page)
        touch = lambda kind, *points: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y} for x, y in points]})
        touch("touchStart", (spot[0], spot[1]))
        for y in range(int(spot[1]) + 8, 796, 8):  # down, as there is nothing below the name to scroll to
            touch("touchMove", (spot[0], y))
            page.evaluate(FRAME)
        touch("touchEnd")
        page.wait_for_timeout(300)
        assert page.evaluate("scrollY") < before - 40, f"a swipe that starts on the name doesn't scroll the page: {before} to {page.evaluate('scrollY')}"
    page.close()


def checkpoint_states_mocked(r):
    where = "/v1/audit/checkpoint"
    for data, text, not_text in (
        ({"status": "ok", "checkpoint": None}, "no checkpoint yet", "✓"),
        ({"status": "ok", "checkpoint": FX["checkpoint_altered"]}, "doesn't verify", "✓"),
        ({"status": "rewound", "checkpoint": FX["checkpoint"]}, "log went backwards", "no checkpoint yet"),
        ({"status": "rewound", "checkpoint": None}, "log went backwards", "✓"),
    ):
        page = r.open({where: answer(data)})
        expect(page.locator("#checkpoint")).to_contain_text(text)
        expect(page.locator("#keys")).not_to_contain_text(not_text)
        expect(page.locator("#checkpoint").get_by_text(text)).to_be_visible()  # said on the screen, not in the fine print
        assert page.locator("#checkpoint .alarm").count() == (data["status"] == "rewound"), "the warning about the log doesn't stand out"
        r.clean(page)


def arbiter_down_mocked(r):
    page = r.open({p: (lambda route: route.abort()) for p in ("/.well-known/jwks.json", "/v1/audit/checkpoint")})
    for part in ("#key-list", "#checkpoint"):
        expect(page.locator(part)).to_contain_text("can't be reached")
    box = r.paste(page, FX["valid"]["USD"]["record"])
    expect(box).to_have_attribute("data-verdict", "unchecked")
    expect(box).to_contain_text("can't be reached")
    page.unroute(BASE + "/.well-known/jwks.json")
    expect(r.paste(page, FX["valid"]["USD"]["record"])).to_have_attribute("data-verdict", "valid")
    r.clean(page)
    page = r.open({"/.well-known/jwks.json": answer({"error": "rate_limited"}, 429)})
    expect(page.locator("#key-list")).to_contain_text("Wait a minute")
    r.clean(page)
    page = r.open({"/.well-known/jwks.json": answer({"keys": [{"kid": FX["kids"]["now"]}]})})
    box = r.paste(page, FX["valid"]["USD"]["record"])
    expect(box).to_contain_text("no key that can be used")
    expect(box).to_have_attribute("data-verdict", "unchecked")
    r.clean(page)


def another_receipt_mocked(r):
    page = r.open({"/v1/receipts/rct_AAAAAAAAAAAAAAAA": answer(FX["valid"]["USD"]["record"])})
    page.locator("#receipt").fill("rct_AAAAAAAAAAAAAAAA")
    page.locator("#receipt").press("Enter")
    expect(page.locator("#result")).to_contain_text("Not the receipt you asked for")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "invalid")
    r.clean(page)


def newest_check_wins(r):
    held = []
    page = r.open({f"/v1/receipts/{r.deal['receipt']['receipt_id']}": lambda route: held.append(route)})
    page.locator("#receipt").fill(r.deal["receipt"]["receipt_id"])
    page.locator("#receipt").press("Enter")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "working")
    expect(r.paste(page, FX["altered"])).to_have_attribute("data-verdict", "invalid")
    held[0].fulfill(content_type="application/json", body=json.dumps(r.deal))
    page.wait_for_timeout(400)  # time for the old answer to do harm
    expect(page.locator("#result")).to_have_attribute("data-verdict", "invalid")
    r.clean(page)


def policy_blocks(r):
    page = r.open()
    got = page.evaluate("""() => {
      const out = { tt: 'trustedTypes' in window };
      try { document.body.insertAdjacentHTML('beforeend', '<i id=probe></i>'); out.html = document.getElementById('probe') ? 'written' : 'gone'; } catch (e) { out.html = e.name; }
      try { trustedTypes.createPolicy('x', {}); out.policy = 'made'; } catch (e) { out.policy = e.name; }
      const s = document.createElement('script'); try { s.textContent = 'window.__inline = 1'; document.head.append(s); } catch (e) { out.script = e.name; }
      out.inline = window.__inline ?? null;
      return out;
    }""")
    assert got["inline"] is None, "an inline script ran"
    if got["tt"]:
        assert got["html"] == "TypeError" and got["policy"] == "TypeError", got
    else:
        print("    (this browser has no Trusted Types; the inline script was still refused)")
    refused_fetch = page.evaluate("fetch('https://example.com/').then(() => 'sent', () => 'refused')")
    assert refused_fetch == "refused" and any("connect-src" in v for v in page.evaluate("window.__csp")), "another origin was reachable"
    page.close()


def not_framed(r):
    page = r.context.new_page()
    if r.alter:
        r.alter(page)
    # Another origin on this machine (localhost, not 127.0.0.1), so no name has to be looked up.
    framer = "http://localhost:" + (BASE.rsplit(":", 1)[1] if "127.0.0.1" in BASE else "8080") + "/framer"
    page.route(framer, lambda route: route.fulfill(content_type="text/html", body=f"<iframe src='{BASE}/' id=f></iframe>"))
    # A refused frame can't be asked anything (Firefox never answers), but a page that loaded fetches its script.
    seen = []
    page.on("request", lambda q: seen.append(design.plain(q.url.removeprefix(BASE))))
    page.goto(framer)
    page.wait_for_timeout(700)
    assert "/" in seen, f"the frame wasn't even tried: {seen}"
    assert "/ui/page.js" not in seen, "the page loaded inside another site's frame"
    page.close()


def small_screen_and_keyboard(r):
    page = r.open()
    page.keyboard.press("Tab")
    assert page.evaluate("document.activeElement.className") == "skip", "the skip link comes first"
    page.set_viewport_size({"width": 340, "height": 700})
    r.paste(page, FX["valid"]["USDC"]["record"])
    expect(page.locator("#result")).to_have_attribute("data-verdict", "valid")
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"the page scrolls sideways by {wide}px at 340px"
    unnamed = page.evaluate("[...document.querySelectorAll('input, textarea')].filter((e) => !e.labels.length).length")
    assert unnamed == 0, f"{unnamed} fields have no label (axe takes a placeholder for one)"
    assert page.locator("#result").get_attribute("role") == "status"
    r.clean(page, "-340")


# ---------- the design (docs/rpi/design-overhaul/plan.md §8) ----------
def fonts_and_banner(r):
    for size in ({"width": 1280, "height": 800}, {"width": 390, "height": 844}):
        page = r.open(viewport=size)
        design.fonts_loaded(page, ["Inter", "Space Grotesk"])
        design.banner_in_view(page, f"{size['width']} px")
        r.clean(page)


# Firefox gives a foot's box four times its size (its stroke doesn't scale with the drawing), so axe thinks that it covers
# the first slider's label. LABEL_ON_TOP asks the browser what is really there, and DRAWING measures the label's colour.
BY_HAND = r"color-contrast (.*\.price$|text\[x=\"[\d.]+\"\]$|label\[for=\"(floor|max)\"\]$|output\[data-amount=\"(floor|max)\"\]$)"
LABEL_ON_TOP = """() => [...document.querySelectorAll('.limits label, .limits output')].map((e) => { e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const b = e.getBoundingClientRect(); return [0.02, 0.5, 0.98].every((k) => e.contains(document.elementFromPoint(b.left + b.width * k, b.top + b.height / 2)) || e === document.elementFromPoint(b.left + b.width * k, b.top + b.height / 2)); })"""
# What axe can't judge in the drawing: the real colours of its price, feet, legs, line, pin and band on the page's real background.
DRAWING = r"""() => {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const back = lum(getComputedStyle(document.body).backgroundColor), on = (c) => { const l = lum(c); return (Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05); };
  return [['.price', 'fill', 4.5], ['.known', 'fill', 3], ['.pin', 'stroke', 3], ['.pin-dot', 'stroke', 3], ['.rise-l', 'stroke', 3], ['.rise-r', 'stroke', 3], ['.ring', 'stroke', 3], ['.base', 'stroke', 3], ['.ticks', 'stroke', 3], ['.limits label', 'color', 4.5], ['.limits output', 'color', 4.5], ['p.limits', 'color', 4.5], ['p.limits strong', 'color', 4.5]]
    .flatMap(([s, what, min]) => [...document.querySelectorAll(s)].map((e) => [s, on(getComputedStyle(e)[what]), min]));
}"""


def accessible(r, scheme):
    for width, height in ((1280, 800), (390, 844)):
        page = r.open(color_scheme=scheme, viewport={"width": width, "height": height})
        assert page.evaluate("getComputedStyle(document.body).backgroundColor") == ("rgb(10, 10, 10)" if scheme == "dark" else "rgb(255, 255, 255)")
        for state, record in (("unchecked", "rct_short"), ("invalid", FX["altered"]), ("valid", FX["valid"]["USDC"]["record"])):
            expect(r.paste(page, record)).to_have_attribute("data-verdict", state)
            design.axe(page, f"{width} px, a receipt that is {state}", BY_HAND)
        for _ in range(5):
            page.get_by_role("button", name="Make another deal").click()
        design.axe(page, f"{width} px, after some deals", BY_HAND)
        page.evaluate("() => { for (const d of document.querySelectorAll('details')) d.open = true; }")
        design.axe(page, f"{width} px, the fine print open", BY_HAND)
        assert page.evaluate(LABEL_ON_TOP) == [True] * 4, f"{width} px: the drawing covers a slider's label"
        measured = page.evaluate(DRAWING)
        assert len(measured) >= 15, measured
        for part, ratio, least in measured:
            assert ratio >= least, f"{part} in the drawing has {ratio:.2f}:1"
        r.clean(page, f"-{scheme}-{width}")


def accessible_in_light(r):
    accessible(r, "light")


def accessible_in_dark(r):
    accessible(r, "dark")


def keyboard_walk(r):
    for width, height in ((1280, 800), (390, 844)):
        page = r.open(viewport={"width": width, "height": height})
        feet = {"floor": "#deal .limit-l", "max": "#deal .limit-r"}
        design.keyboard_walk(page, f"{width} px", feet)
        page.evaluate("() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' }); getSelection().removeAllRanges(); for (const d of document.querySelectorAll('details')) d.open = true; }")
        page.locator(".skip").focus()
        page.keyboard.press("Shift+Tab")
        design.keyboard_walk(page, f"{width} px, the fine print open", feet)
        page.locator("#receipt").focus()
        page.keyboard.insert_text(json.dumps(FX["valid"]["USD"]["record"]))
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")  # past Try an example, to Check
        page.keyboard.press("Enter")
        expect(page.locator("#result")).to_have_attribute("data-verdict", "valid")
        r.clean(page)


def reduced_motion(r):
    page = r.open(wait=False)
    design.still(page, "the page")
    # A change lands at once: the next thing the script can see is the end of it.
    for floor, want in ((78_400, "₦81,600"), (89_000, "No agreement"), (80_000, "₦83,200")):
        now, later = page.evaluate(SLIDE_AND_LOOK, ["floor", floor])
        assert now == later and now["price"] == want, f"something travels for a visitor who asked for less motion: {now}, then {later}"
    design.still(page, "the page")
    r.clean(page)
    page = r.open(reduced_motion="no-preference")
    design.settles(page, "the drawing")
    r.clean(page)


# ---------- the deal instrument (docs/rpi/deal-instrument/plan.md) ----------
LOOK = """() => { const a = (s, k) => document.querySelector(s).getAttribute(k), at = (s) => document.querySelector(s).getScreenCTM().e;
  const [, pin, up] = a('.pin', 'd').match(/M([\\d.]+) ([\\d.]+)/).map(Number);
  return { price: document.querySelector('.price').textContent, pin, up, left: at('.limit-l'), right: at('.limit-r'), outcome: document.querySelector('#deal').dataset.outcome }; }"""
SLIDE = "([name, value]) => { const e = document.querySelector(`[name=${name}]`); e.value = value; e.dispatchEvent(new Event('input', { bubbles: true })); }"
# A foot is taken, pulled to an amount and let go, by the events of a pointer.
PULL = """([name, value]) => { const foot = document.querySelector(name === 'floor' ? '#deal .limit-l' : '#deal .limit-r'), m = foot.ownerSVGElement.getScreenCTM(), y = foot.getScreenCTM().f;
  foot.setPointerCapture = () => {}; const at = (n, x) => foot.dispatchEvent(new PointerEvent(n, { clientX: x, clientY: y, pointerId: 7, bubbles: true, cancelable: true })), to = m.e + m.a * (40 + (value - 72000) / 19200 * 920);
  at('pointerdown', foot.getScreenCTM().e); at('pointermove', to); at('pointerup', to); }"""
SLIDE_AND_LOOK = f"async (a) => {{ ({PULL})(a); const now = ({LOOK})(); await new Promise((r) => setTimeout(r, 150)); return [now, ({LOOK})()]; }}"
FRAME = "new Promise((r) => requestAnimationFrame(r))"


DRAWN = """(e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 1) return false; } return e.getClientRects().length > 0; }"""


def drawn(page, part):
    """Whether a part of the drawing shows. Playwright's own to_be_visible() calls every upright line and every foot hidden: their boxes have no width."""
    return page.locator(f"#deal {part}").evaluate(DRAWN)


def line_y(page):
    return page.locator("#deal .base").evaluate("(e) => { const q = e.getBoundingClientRect(); return q.top + q.height / 2; }")


def a_foot_is_dragged(r):
    """The foot stays under the finger, the price stays still inside a step, then clicks once."""
    page = r.open(viewport={"width": 1280, "height": 900}, reduced_motion="no-preference")
    page.locator("#deal").scroll_into_view_if_needed()
    design.settles(page, "the drawing")
    start, y, grip, log = page.evaluate(LOOK), line_y(page), 6, []
    page.mouse.move(start["left"] + grip, y)
    page.mouse.down()
    for way in range(1, 91):
        page.mouse.move(start["left"] + grip - way, y)
        page.evaluate(FRAME)
        now = page.evaluate(LOOK)
        off = now["left"] - (start["left"] - way)
        assert abs(off) < 0.5, f"the foot is {off:.1f} px from the finger"
        log.append(now)
    clicks = [i + 1 for i in range(1, len(log)) if log[i]["price"] != log[i - 1]["price"]]
    assert start["price"] == "₦83,200" and log[-1]["price"] == "₦81,600" and len(clicks) == 1, f"{start['price']} to {log[-1]['price']}, changed at {clicks} px"
    assert 70 <= clicks[0] <= 82, f"the price clicked after {clicks[0]} px; a step is 81 px here"
    assert {q["pin"] for q in log[:clicks[0] - 1]} == {start["pin"]}, "the pin moved while the price was silent"
    page.mouse.up()
    expect(page.locator("[data-moved]")).to_have_text("New price: ₦81,600.")
    assert page.locator("[data-live]").inner_text() == "New price: ₦81,600.", "the change isn't announced"
    r.clean(page)


def a_finger_drags_a_foot(r):
    """Real touch events, as only Chromium can make them: the foot keeps the finger, and the page doesn't scroll under it."""
    if r.browser.browser_type.name != "chromium":
        return
    page = r.open(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True)
    cdp = page.context.new_cdp_session(page)
    touch = lambda kind, *points: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(points)]})
    start, y = page.evaluate(LOOK), line_y(page)
    touch("touchStart", (start["left"] - 16, y + 14))  # off its centre, inside the 44 px that a finger needs
    for way in range(3, 64, 3):
        touch("touchMove", (start["left"] - 16 - way, y + 14 + way))  # a thumb wanders down as it goes
        page.evaluate(FRAME)
        off = page.evaluate(LOOK)["left"] - (start["left"] - way)
        assert abs(off) < 1, f"the foot is {off:.0f} px from the finger after {way} px"
    touch("touchEnd")
    assert page.evaluate("scrollY") == 0, "the page scrolls under the finger"
    start, y = page.evaluate(LOOK), line_y(page)
    touch("touchStart", (start["left"], y))
    touch("touchStart", (start["left"], y), (start["right"], y))
    for way in range(5, 41, 5):
        touch("touchMove", (start["left"] - way, y), (start["right"] + way, y))
    page.evaluate(FRAME)
    now = page.evaluate(LOOK)
    assert abs(now["left"] - start["left"] + 40) < 1 and abs(now["right"] - start["right"] - 40) < 1, "two fingers don't move two feet"
    touch("touchEnd")
    touch("touchStart", (40, 500))
    for way in range(20, 220, 20):
        touch("touchMove", (40, 500 - way))
    touch("touchEnd")
    page.wait_for_timeout(200)
    assert page.evaluate("scrollY") > 50, "a finger on the empty part of the drawing doesn't scroll the page"
    r.clean(page)


def the_price_holds_then_clicks(r):
    """The brief's own numbers, on the slider: ₦78,500 changes nothing, ₦78,400 does."""
    page = r.open()
    for floor, price in ((78_500, "₦83,200"), (78_400, "₦81,600"), (80_000, "₦83,200"), (81_600, "₦83,200"), (81_700, "₦84,800")):
        page.evaluate(SLIDE, ["floor", floor])
        got = page.evaluate(LOOK)["price"]
        assert got == price, f"the seller's limit at {floor}: {got}, expected {price}"
    r.clean(page)


HUNT = """() => { const q = (s) => document.querySelector('#hunt ' + s), a = (s, k) => +q(s).getAttribute(k), [, x, y] = q('.sealed').getAttribute('transform').match(/translate\\((-?[\\d.]+) (-?[\\d.]+)\\)/).map(Number);
  return { from: a('.known', 'x'), wide: a('.known', 'width'), ring: [x, y], hole: getComputedStyle(q('.hole')).stroke, price: q('.price').textContent, range: q('[data-range]').textContent, count: q('[data-count]').textContent, enough: q('[data-enough]').textContent, label: q('svg').getAttribute('aria-label') }; }"""
STEP = 1_600 / 19_200 * 920  # one price step on the line


def deal_again(page, times=1):
    for _ in range(times):
        page.get_by_role("button", name="Make another deal").click()


def the_hunt(r):
    """Deals narrow the band to one step and no further, and it says so. Opening shows where the limit was; a new one is sealed again."""
    page = r.open(viewport={"width": 1280, "height": 900})
    look = lambda: page.evaluate(HUNT)
    start = look()
    assert start["from"] == -40 and start["ring"] == [500, 60] and (start["price"], start["range"], start["count"], start["enough"]) == ("", "at most ₦89,600", "", ""), start
    deal_again(page)
    one = look()
    assert abs(one["wide"] - 2 * STEP) < 0.01 and one["price"] == "₦3,200" and one["range"] == "above ₦78,400, at most ₦81,600" and one["count"] == "1 deal. Down to ₦3,200.", one
    deal_again(page)
    two = look()
    assert abs(two["wide"] - STEP) < 0.01 and two["range"] == "above ₦78,400, at most ₦80,000" and two["count"] == "2 deals. Down to ₦1,600." and two["enough"] == "", two
    deal_again(page, 5)
    seven = look()
    assert {k: seven[k] for k in ("from", "wide", "price", "range", "ring", "hole")} == {k: two[k] for k in ("from", "wide", "price", "range", "ring", "hole")}, f"more deals changed what is known: {seven}"
    assert seven["count"] == "7 deals. Still ₦1,600." and seven["enough"] == "₦1,600. That’s as close as it gets.", seven
    deal_again(page, 60)
    assert look()["wide"] == two["wide"] and look()["count"] == "67 deals. Still ₦1,600."
    page.get_by_role("button", name="Open it").press("Enter")
    opened = look()
    assert opened["count"] == "It was ₦80,000." and abs(opened["ring"][0] - (40 + 8_000 / 19_200 * 920)) < 0.01 and opened["ring"][1] == 330 and opened["hole"] != two["hole"], opened
    expect(page.get_by_role("button", name="Seal a new limit")).to_be_focused()  # its own button is gone
    expect(page.get_by_role("button", name="Open it")).to_have_count(0)
    page.keyboard.press("Enter")
    again = look()
    assert again == start, f"a new limit doesn't start again: {again}"
    # Moving the limit on the first screen starts the hunt again, for that limit.
    deal_again(page, 3)
    page.evaluate(SLIDE, ["floor", 74_300])
    assert look() == start, "the hunt goes on for a limit that has moved"
    deal_again(page, 2)
    assert look()["range"] == "above ₦73,600, at most ₦75,200", look()
    page.evaluate(SLIDE, ["max", 80_000])
    assert look()["count"] == "2 deals. Down to ₦1,600.", "the buyer's limit on the first screen starts the hunt again"
    page.locator("[name=floor]").focus()
    page.keyboard.press("PageUp")
    assert look() == start, "a key moved the limit, and the hunt goes on for the old one"
    r.clean(page)


# Everything in the document, seen or hidden, after each of `deals` deals, for each limit from ₦72,000 to ₦89,600. Limits in the same step
# must give the same: that step is all that the outcomes tell. `random` limits are sealed by the button; others on the first screen.
SAME_FOR_ALL = f"""([deals, random]) => {{ const q = (s) => document.querySelector(s), press = (s) => q(s).click(), groups = new Map(), wrong = [];
  const see = () => (random ? document.documentElement : q('#find')).outerHTML, place = Math.random;
  for (let i = 0; i < 177; i++) {{
    if (random) {{ Math.random = () => (i + 0.5) / 177; press('[data-seal]'); Math.random = place; }} else ({SLIDE})(['floor', 72000 + i * 100]);
    const sees = [see()]; for (let n = 0; n < deals; n++) {{ press('[data-deal]'); sees.push(see()); }}
    const step = Math.ceil((72000 + i * 100) / 1600), first = groups.get(step);
    if (!first) groups.set(step, {{ i, sees, n: 1 }}); else {{ first.n++;
      sees.forEach((s, n) => {{ if (s === first.sees[n] || wrong.length) return; let k = 0; while (s[k] === first.sees[n][k]) k++;
        wrong.push(`after ${{n}} deals: with ${{72000 + first.i * 100}} the page has "${{first.sees[n].slice(Math.max(0, k - 80), k + 40)}}", with ${{72000 + i * 100}} "${{s.slice(Math.max(0, k - 80), k + 40)}}"`); }}); }}
    press('[data-show]');
    if (q('[data-count]').textContent !== `It was ₦${{(72000 + i * 100).toLocaleString('en-US')}}.`) return {{ wrong: [`the check doesn't know the limit: ${{i}}, ${{q('[data-count]').textContent}}`] }};
    if (!random) {{ ({SLIDE})(['floor', i ? 72000 : 72100]); }}
  }}
  const last = [...groups.values()].map((g) => g.sees.at(-1));
  return {{ wrong, sizes: [...groups.values()].map((g) => g.n), different: new Set(last).size }}; }}"""
# Every frame of the band's movement, with a clock of the check's own, so that two runs can be compared.
EVERY_FRAME = """([limit, deals]) => { const q = (s) => document.querySelector(s), queue = [], real = [window.requestAnimationFrame, window.cancelAnimationFrame, Math.random], frames = [];
  let clock = 0; window.requestAnimationFrame = (f) => queue.push(f); window.cancelAnimationFrame = () => { queue.length = 0; };
  const run = () => { for (let k = 0; queue.length && k < 400; k++) { clock += 16; queue.splice(0).forEach((f) => f(clock)); frames.push(document.documentElement.outerHTML); } };
  // Sealed twice: the first movement still starts from what the last hunt left.
  const seal = () => { Math.random = () => ((limit - 72000) / 100 + 0.5) / 177; q('[data-seal]').click(); Math.random = real[2]; run(); };
  seal(); frames.length = 0; seal();
  for (let n = 0; n < deals; n++) { q('[data-deal]').click(); run(); }
  [window.requestAnimationFrame, window.cancelAnimationFrame] = real; return frames; }"""


def the_hunt_hides_the_limit(r):
    """Limits that give the same outcomes give the same page: every attribute, text and data- value, seen or hidden, what is announced, every frame, every pixel."""
    page = r.open(viewport={"width": 1280, "height": 900})
    for deals, random in ((8, True), (3, False)):
        got = page.evaluate(SAME_FOR_ALL, [deals, random])
        assert got["wrong"] == [], f"the page tells sealed limits apart, {got['wrong'][0]}"
        assert sum(got["sizes"]) == 177 and len(got["sizes"]) == 12 and got["different"] == 12, f"the check is blind: {got}"
    shots, told = [], []
    for limit in (78_500, 79_200, 80_000, 80_100):  # three in one step, and one outside it
        page.evaluate("(v) => { const real = Math.random; Math.random = () => ((v - 72000) / 100 + 0.5) / 177; document.querySelector('[data-seal]').click(); Math.random = real; }", limit)
        deal_again(page, 6)
        page.mouse.move(5, 300)
        page.evaluate(f"async () => {{ document.activeElement.blur(); const e = document.querySelector('#hunt'); e.hidden = true; await {FRAME}; await {FRAME}; e.hidden = false; await {FRAME}; await {FRAME}; }}")
        shots.append(page.locator("#hunt").screenshot())
        told.append(page.locator("#hunt").aria_snapshot())
    assert len(set(shots[:3])) == 1 and shots[3] != shots[0], "the picture tells sealed limits apart, or the check is blind"
    assert len(set(told[:3])) == 1 and told[3] != told[0], f"a screen reader is told of the sealed limit: {told}"
    page.close()  # not clean(): WebKit's own screenshot adds a <style>, which the policy refuses
    page = r.open(viewport={"width": 1280, "height": 900}, reduced_motion="no-preference")
    page.wait_for_timeout(700)
    for one, other, outside in ((78_500, 80_000, 80_100), (72_100, 73_600, 73_700)):
        a, b, c = (page.evaluate(EVERY_FRAME, [limit, 3]) for limit in (one, other, outside))
        assert len(a) > 20 and a == b and a != c, f"a frame of the movement tells {one} and {other} apart ({len(a)} and {len(b)} frames), or the check is blind"
    r.clean(page)


def the_hunt_stays_in_place(r):
    """Nothing moves under the finger: the picture and the buttons stay where they are through the whole hunt, on a phone too."""
    for width in (320, 390, 1280):
        page = r.open(viewport={"width": width, "height": 900})
        where = "() => ['.stage', '[data-deal]', '[data-seal]', '[data-count]'].map((s) => { const b = document.querySelector('#hunt ' + s).getBoundingClientRect(); return [b.left, b.top + scrollY, s === '[data-count]' ? 0 : b.width].map(Math.round); })"
        before = page.evaluate(where)
        for n in range(6):
            deal_again(page)
            assert page.evaluate(where) == before, f"{width} px: deal {n + 1} moves the hunt under the finger"
        page.get_by_role("button", name="Open it").click()
        assert page.evaluate(where) == before, f"{width} px: opening the limit moves the hunt under the finger"
        r.clean(page)


def the_line_tells_what_happened(r):
    """The amounts in the sentence are the ones that changed, also when a slider moves with no press and no focus before it, as a screen reader can."""
    page = r.open()
    told = page.locator("[data-moved]")
    expect(told).to_have_text("Drag a limit.")
    for name, value, want in (("floor", 79_100, "Moved ₦900. Price unchanged."), ("max", 84_800, "New price: ₦81,600."), ("floor", 86_000, "The limits don’t meet."),
                              ("max", 72_500, "Moved ₦12,300. Still no agreement."), ("floor", 72_000, "New price: ₦72,000.")):
        page.evaluate(SLIDE, [name, value])
        assert told.inner_text() == want, f"{name} to {value}: {told.inner_text()}"
    r.clean(page)


# The words that show in main. Not counted: labels, buttons, tabs, amounts, code, and what is folded away or only for screen readers.
SHOWN = r"""() => { const out = [], walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (e.closest('button, label, pre, code, svg, .sr-only, [role=tab]') || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    out.push(...walk.currentNode.textContent.split(/\s+/).filter((w) => /\p{L}/u.test(w))); } return out; }"""


def few_words(r):
    """At most 150 words show in main, also after the deals and with a valid and a refused receipt; the sentences that must stay visible do."""
    for width in (390, 1280):
        page = r.open({f"/v1/receipts/{EXAMPLE}": answer(FX["example"])}, viewport={"width": width, "height": 900})
        counts = {}
        def count(when):
            words = page.evaluate(SHOWN)
            counts[when] = len(words)
            assert 60 < len(words) <= 150, f"{width} px, {when}: {len(words)} words show: {' '.join(words)}"
            for said in ("Demo: no real payment", "Settlement is simulated. No money moves here.", "The operator can see both limits."):
                part = page.locator("header, main p, main li").filter(has_text=said).first
                assert part.is_visible() and part.evaluate("(e) => !e.closest('details')"), f"{when}: it no longer says: {said}"
        count("at the start")
        page.evaluate(SLIDE, ["floor", 79_100])
        deal_again(page, 7)
        count("after the deals")
        for button, verdict in (("Try an example", "valid"), ("Change one digit", "invalid")):
            page.get_by_role("button", name=button).click()
            expect(page.locator("#result")).to_have_attribute("data-verdict", verdict)
            count(f"with a receipt that is {verdict}")
        print(f"    {width} px: {counts}")
        r.clean(page)


def three_sizes_of_text(r):
    """Headings of 48 to 96 px, a sentence of 20 to 24, text of 16 (code 14), and nothing between; four lines on the third screen are set larger."""
    for width in (320, 390, 768, 1280, 1920):
        page = r.open(viewport={"width": width, "height": 900})
        deal_again(page, 6)
        r.paste(page, FX["valid"]["USD"]["record"])
        expect(page.locator("#result")).to_have_attribute("data-verdict", "valid")
        page.evaluate("() => { for (const d of document.querySelectorAll('details')) d.open = true; }")
        got = page.evaluate("""() => { const out = {}, walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) { const e = walk.currentNode.parentElement; if (!walk.currentNode.textContent.trim() || e.closest('.sr-only, .btn, .plain, svg') || !e.checkVisibility({ visibilityProperty: true })) continue;
            (out[parseFloat(getComputedStyle(e).fontSize).toFixed(1)] ??= []).push(walk.currentNode.textContent.trim().slice(0, 30)); } return out; }""")
        for size, texts in got.items():
            size, code = float(size), 13.9 <= float(size) < 16
            assert 48 <= size <= 96 or 20 <= size <= 24 or size == 16 or code, f"{width} px: text of {size} px: {texts[:3]}"
        heads = page.evaluate("[...document.querySelectorAll('main h1, main h2')].map((e) => parseFloat(getComputedStyle(e).fontSize))")
        assert len(heads) == 6 and min(heads) >= 48, heads
        r.clean(page)


def no_agreement(r):
    page = r.open()
    page.evaluate(SLIDE, ["max", 80_000])
    page.evaluate(SLIDE, ["floor", 86_000])
    got = page.evaluate(LOOK)
    assert got["price"] == "No agreement" and got["up"] == 330, got
    assert not drawn(page, ".pin") and not drawn(page, ".pin-dot") and drawn(page, ".rise-l") and drawn(page, ".limit-l"), "the pin stays without a price"
    ink = page.evaluate("getComputedStyle(document.body).color")
    for part, what in ((".price", "fill"), (".rise-l", "stroke"), (".rise-r", "stroke")):
        assert page.locator(f"#deal {part}").evaluate(f"(e) => getComputedStyle(e).{what}") == ink, f"{part} isn't in plain ink"
    r.clean(page)


def instrument_by_keyboard(r):
    page = r.open(reduced_motion="no-preference")
    page.evaluate("() => { window.__said = 0; new MutationObserver((l) => { window.__said += l.length; }).observe(document.querySelector('[data-live]'), { childList: true }); }")
    for name, low, high in (("floor", 72_000, 89_600), ("max", 72_000, 91_200)):
        slider = page.locator(f"[name={name}]")
        slider.focus()
        for key, want in (("Home", low), ("ArrowRight", low + 100), ("ArrowUp", low + 200), ("PageUp", low + 1_800), ("PageDown", low + 200), ("ArrowLeft", low + 100), ("ArrowDown", low), ("End", high)):
            before = page.evaluate("window.__said")
            page.keyboard.press(key)
            assert int(slider.input_value()) == want, f"{name}, {key}: {slider.input_value()}, expected {want}"
            assert slider.get_attribute("aria-valuetext") == f"₦{want:,}", f"{name}, {key}: a screen reader hears {slider.get_attribute('aria-valuetext')}"
            now, later = page.evaluate(f"async () => {{ const a = ({LOOK})(); await new Promise((r) => setTimeout(r, 60)); return [a, ({LOOK})()]; }}")
            assert now == later, f"{name}, {key}: the drawing glides after a key"
            assert page.evaluate("window.__said") - before == 1, f"{name}, {key}: {page.evaluate('window.__said') - before} announcements for one change"
    r.clean(page)


def thumbs_under_feet(r):
    """The sliders lie unseen over the line, for keys and screen readers. On every width the thumb is where its foot is: with the drawing
    out of the way, a press on the slider at its foot leaves the limit where it is."""
    for width in (320, 390, 768, 1280, 1920):
        page = r.open(viewport={"width": width, "height": 900})
        for name, side, value in (("floor", "left", 74_000), ("floor", "left", 88_300), ("max", "right", 73_500), ("max", "right", 90_900)):
            page.evaluate(SLIDE, [name, value])
            slider = page.locator(f"[name={name}]")
            slider.scroll_into_view_if_needed()
            box, y = slider.bounding_box(), line_y(page)
            assert abs(box["y"] + box["height"] / 2 - y) < 1, f"{width} px: the slider isn't on the line"
            slider.evaluate("(e) => { e.style.pointerEvents = 'auto'; e.style.zIndex = 9; }")
            page.mouse.click(page.evaluate(LOOK)[side], y)
            slider.evaluate("(e) => { e.style.pointerEvents = e.style.zIndex = ''; }")
            off = abs(int(slider.input_value()) - value)
            assert off <= max(100, 160_000 / width), f"{width} px, {name} at {value}: its thumb is ₦{off} from its foot"
        r.clean(page)


def a_foot_shows_the_focus(r):
    """The focused slider can't be seen itself: its foot shows a wide disc in the focus colour, and only for a key."""
    for scheme in ("light", "dark"):
        page = r.open(color_scheme=scheme)
        disc = "() => ['.limit-l .hold', '.limit-r .hold'].map((s) => { const c = getComputedStyle(document.querySelector('#deal ' + s)); return [c.stroke, c.strokeWidth]; })"
        ring = page.evaluate("() => { const p = document.createElement('p'); document.body.append(p); p.style.color = 'var(--ring)'; const c = getComputedStyle(p).color; p.remove(); return c; }")
        clear = page.evaluate(disc)
        assert ring not in [c for c, _ in clear] and clear[0] == clear[1], clear
        page.locator("[name=max]").focus()
        page.keyboard.press("Shift+Tab")
        assert page.evaluate(disc) == [[ring, "56px"], clear[1]], f"the seller's foot doesn't show the focus: {page.evaluate(disc)}"
        page.keyboard.press("Tab")
        assert page.evaluate(disc) == [clear[0], [ring, "56px"]], f"the buyer's foot doesn't show the focus: {page.evaluate(disc)}"
        r.clean(page)


def touch_targets(r):
    """Everything that is pressed is 44 px high and wide at least, at every width; a foot by what a press there really hits."""
    for width in (320, 390, 1280):
        page = r.open(viewport={"width": width, "height": 900}, reduced_motion="no-preference")
        r.paste(page, r.deal)
        expect(page.locator("#result")).to_have_attribute("data-verdict", "valid")
        small = page.evaluate("""() => [...document.querySelectorAll('button, .btn, [role=tab], textarea, summary')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
          .map((e) => [e.textContent.trim().slice(0, 30) || e.name, e.getBoundingClientRect()]).filter(([, b]) => b.height < 43.9 || b.width < 43.9).map(([n, b]) => `${n}: ${b.width.toFixed(0)} by ${b.height.toFixed(0)}`)""")
        assert small == [], f"{width} px: too small for a finger: {small}"
        page.locator("#deal .board").evaluate("(e) => e.scrollIntoView({ block: 'center', behavior: 'instant' })")
        missed = page.evaluate("""() => ['.limit-l', '.limit-r'].flatMap((s) => { const m = document.querySelector(s).getScreenCTM(), y = m.b * 0 + m.f;
          return [[-21, 0], [21, 0], [0, -21], [0, 21], [15, 15], [-15, -15]].filter(([dx, dy]) => !document.querySelector(s).contains(document.elementFromPoint(m.e + dx, y + dy))).map((d) => `${s} ${d}`); })""")
        assert missed == [], f"{width} px: a press beside a foot misses it: {missed}"
        r.clean(page)


def first_screen_on_a_phone(r):
    page = r.open(viewport={"width": 1280, "height": 800})  # and on a laptop, the invitation to try it
    q = page.locator("[data-moved]").evaluate("(e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().bottom; }")
    assert q <= 800, f"the invitation is below a laptop's first screen: {q:.0f}"
    r.clean(page)
    page = r.open(viewport={"width": 390, "height": 800})
    for part in (".price", ".limit-l", ".limit-r"):
        q = page.locator(f"#deal {part}").evaluate("(e) => { const q = e.getBoundingClientRect(); return [q.top, q.bottom]; }")
        assert q[0] >= 0 and q[1] <= 800, f"{part} is below a phone's first screen: {q}"
    for width in (320, 390, 1280):  # and the price never leaves the page's edges
        page.set_viewport_size({"width": width, "height": 800})
        for floor, most in ((72_000, 72_000), (89_600, 91_200), (89_600, 72_000), (73_000, 72_000), (89_600, 89_500)):
            page.evaluate(SLIDE, ["floor", floor])
            page.evaluate(SLIDE, ["max", most])
            page.evaluate(FRAME)
            q = page.locator("#deal .price").evaluate("(e) => { const q = e.getBoundingClientRect(), s = e.closest('.stage').getBoundingClientRect(); return [q.left - s.left, s.right - q.right]; }")
            assert min(q) >= -1.5, f"{width} px, limits {floor} and {most}: the price leaves the edge by {-min(q):.0f} px"
    r.clean(page)


def movement_settles_and_stops(r):
    """A step, the fall and the rise: never past the end or backwards, in the time the plan gives, and then no more frames."""
    page = r.open(reduced_motion="no-preference")
    page.wait_for_timeout(700)  # the legs stand up once
    # The drawing's own clock: a late frame counts for 32 ms at most, as it does there, so a busy computer doesn't change the answer.
    log = """async (a) => { const seen = [], t0 = performance.now(); let clock = 0, last = 0; (PULL)(a);
      while (performance.now() - t0 < 900) { const t = await new Promise((r) => requestAnimationFrame(r)); clock += last ? Math.min(32, t - last) : 16; last = t; const { pin, up } = (LOOK)(); seen.push([clock, pin, up]); } return seen; }""".replace("PULL", PULL).replace("LOOK", LOOK)
    for what, value, limit in (("a step", 78_400, 260), ("the fall", 89_000, 450), ("the rise", 80_000, 450)):
        seen = page.evaluate(log, ["floor", value])
        for k in (1, 2):
            moves = [b[k] - a[k] for a, b in zip(seen, seen[1:])]
            assert all(m >= -1e-6 for m in moves) or all(m <= 1e-6 for m in moves), f"{what}: it goes past its end, or backwards"
        end = seen[-1]
        late = max((t for t, *q in seen if max(abs(q[0] - end[1]), abs(q[1] - end[2])) > 2), default=0)
        assert 0 < late <= limit, f"{what}: settled after {late:.0f} ms, expected at most {limit}"
    before = page.evaluate("window.__frames")
    page.wait_for_timeout(300)
    assert page.evaluate("window.__frames") == before, "frames are still drawn when nothing moves"
    # A change in the middle of a movement goes on from what is on the screen.
    jump = page.evaluate("""async () => { (PULL)(['floor', 78400]); for (let i = 0; i < 4; i++) await FRAME; const a = (LOOK)().pin; (PULL)(['floor', 80000]); return [a, (LOOK)().pin]; }""".replace("PULL", PULL).replace("LOOK", LOOK).replace("FRAME", FRAME))
    assert jump[0] == jump[1] and 500 < jump[0] < 576.6, f"an interrupted movement jumps: {jump}"
    r.clean(page)


def without_javascript(r):
    page = r.open(wait=False, java_script_enabled=False)
    page.wait_for_timeout(700)  # the legs stand up once, without a script too
    for part in (".price", ".limit-l", ".limit-r", ".pin", ".pin-dot", ".rise-l", ".rise-r"):
        assert drawn(page, part), f"{part} isn't drawn without JavaScript"
    expect(page.locator("#deal .price")).to_have_text("₦83,200")
    for part in ("[name=floor]", "[name=max]", "[data-moved]", "[data-deal]", "[data-show]", "[data-seal]"):
        expect(page.locator(part)).to_be_hidden()
    folds = page.locator("summary")
    expect(folds).to_have_count(6)
    for i in range(6):  # the fine print is the browser's own element: it opens without a script
        folds.nth(i).click()
    for text in ("Settlement is simulated.", "Demo: no real payment", "Seller’s lowest ₦80,000", "Buyer’s highest ₦86,400", "one price step of ₦1,600", "no less than one price step", "They are sealed from the other side, not from the operator."):
        expect(page.get_by_text(text).first).to_be_visible()
    page.close()


def narrow_and_zoomed(r):
    for width, height, text in design.SIZES:
        page = r.open(viewport={"width": width, "height": height})
        design.set_text_size(page, text)
        for state, record in (("valid", FX["valid"]["USDC"]["record"]), ("invalid", FX["altered"])):
            expect(r.paste(page, record)).to_have_attribute("data-verdict", state)
            design.fits(page, f"{width} px, text at {text}")
        deal_again(page, 6)
        page.evaluate("() => { for (const d of document.querySelectorAll('details')) d.open = true; }")
        design.fits(page, f"{width} px, text at {text}, the fine print open")
        r.clean(page)


CASES = [served, few_words, three_sizes_of_text, keys_shown, a_problem_with_a_key_is_never_folded_mocked, receipt_by_number, four_currencies_and_version_1, refused, not_checked, hostile_title, change_one_digit, the_example, nothing_sent, checkpoint_real, log_marks, copy_buttons, three_ways, code_scrolls, the_name_parts_and_sleeps, the_name_is_a_still_picture, a_swipe_on_the_name_scrolls,
         checkpoint_states_mocked, arbiter_down_mocked, another_receipt_mocked, newest_check_wins, policy_blocks, not_framed, small_screen_and_keyboard,
         a_foot_is_dragged, a_finger_drags_a_foot, the_price_holds_then_clicks, the_hunt, the_hunt_hides_the_limit, the_hunt_stays_in_place, the_line_tells_what_happened, no_agreement, instrument_by_keyboard, thumbs_under_feet, a_foot_shows_the_focus, touch_targets, first_screen_on_a_phone,
         movement_settles_and_stops, without_javascript, fonts_and_banner, accessible_in_light, accessible_in_dark, keyboard_walk, reduced_motion, narrow_and_zoomed]


# ---------- a deployed arbiter, read only ----------
def live_keys(r):
    page = r.open()
    rows = page.locator("#key-list tbody tr")
    expect(rows).to_have_count(len(FX["pinned"]))
    for k in FX["pinned"]:
        row = rows.filter(has_text=k["kid"])
        expect(row).to_contain_text(k["x"])
        expect(row).to_contain_text(f"Retired {k['retired_at'][:10]}" if "retired_at" in k else "In use")
    expect(page.locator("[data-rule=mechanism]")).to_have_text(re.compile(r"^open-arbiter/nash-midpoint-grid \d+\.\d+\.\d+$"))
    r.clean(page)


def live_receipts(r):
    page = r.open()
    for record in FX["records"]:
        got = record["receipt"]
        page.locator("#receipt").fill(got["receipt_id"])
        page.locator("#receipt").press("Enter")
        box = page.locator("#result")
        expect(box).to_contain_text(f"{got['receipt_id']} (version {got['version']})")
        expect(box).to_have_attribute("data-verdict", "valid")
        expect(page.locator("#facts")).to_contain_text(record["key_id"])
        shown = page.locator("body").inner_text()
        assert got["mandate_id"] not in shown and got["offer_id"] not in shown
        print(f"    {got['receipt_id']}: {box.locator('.total strong').inner_text()}, key {record['key_id']}")
    r.clean(page)


def live_altered(r):
    page = r.open()
    for record in FX["records"]:
        copy = json.loads(json.dumps(record))
        copy["receipt"]["item"]["quantity"] += 1
        box = r.paste(page, copy)
        expect(box).to_contain_text("signature doesn't match")
        expect(box).to_have_attribute("data-verdict", "invalid")
    r.clean(page)


def live_example(r):
    """The example is a production receipt: valid there, and the ordinary "no such record" anywhere else."""
    page = r.open()
    page.get_by_role("button", name="Try an example").click()
    box = page.locator("#result")
    if LIVE == "production":
        expect(box).to_contain_text(EXAMPLE)
        expect(box).to_have_attribute("data-verdict", "valid")
        page.get_by_role("button", name="Change one digit").click()
        expect(box).to_have_attribute("data-verdict", "invalid")
    else:
        expect(box).to_contain_text("This arbiter has no such record.")
        expect(box).to_contain_text("Not checked")
        expect(box).to_have_attribute("data-verdict", "unchecked")
    r.clean(page)


def small_screen(r):
    page = r.open()
    page.set_viewport_size({"width": 340, "height": 700})
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"the page scrolls sideways by {wide}px at 340px"
    r.clean(page)


LIVE_CASES = [served, live_keys, live_receipts, live_altered, live_example, nothing_sent, checkpoint_real, policy_blocks, not_framed, small_screen]


def live_setup():
    """The pinned keys and the receipts to look at. Reads only."""
    if os.path.sep in LIVE:
        pinned = json.load(open(LIVE))
    else:
        envs = json.load(open(os.path.join(os.path.dirname(__file__), "../../sites/oja/environments.json")))
        assert BASE == envs[LIVE]["arbiter_url"].rstrip("/"), f"{BASE} is not {LIVE}'s arbiter"
        pinned = envs[LIVE]["keys"]
    ids = os.environ["RECEIPTS"].split()
    assert ids, "RECEIPTS names no receipt"
    FX.update(pinned=pinned, records=[call("GET", f"/v1/receipts/{i}") for i in ids])
    return FX["records"][0]


# ---------- controls: break the page, and the case that guards it must fail ----------
def change(path, *edits, **options):
    return design.change(BASE, path, *edits, **options)


# What is broken, what the check must then say, the case, the change.
CONTROL_CASES = [
    ("the signature result is ignored", "signature doesn't match", refused, change("/ui/verify.js", ("if (good !== true) return", "if (false) return"))),
    ("the page is served without its policy", "an inline script ran", policy_blocks, change("/", csp=False)),
    ("another site may frame the page", "inside another site's frame", not_framed, change("/", csp=False)),
    ("a pasted receipt is sent to the server", "made requests", nothing_sent, change("/ui/page.js", ("const { record, problem } = parseRecord(text);", "fetch('/v1/receipts/verify', { method: 'POST', body: text }); const { record, problem } = parseRecord(text);"))),
    ("a changed digit isn't checked again", "attribute 'invalid'", change_one_digit, change("/ui/page.js", ("({ record: copy, ", "({ record, "))),
    ("a checkpoint that doesn't verify is drawn", "is drawn", log_marks, change("/ui/page.js", ('if (!v.valid) return box.replaceChildren(...parts, el("p", "✗ The latest', 'if (!v.valid) drawLog(9); if (!v.valid) return box.replaceChildren(...parts, el("p", "✗ The latest'))),
    ("a copy button changes its width", "changes its width", copy_buttons, change("/ui/page.js", ("b.dataset.done = done;", "b.dataset.done = done; b.style.paddingInline = '3rem';"))),
    ("the arrow keys don't change the tab", "ArrowRight", three_ways, change("/ui/page.js", ("pick(to); all[to].focus();", "all[to].focus();"))),
    ("a command's long lines are broken", "a line is broken", code_scrolls, change("/ui/page.css", (".code pre{padding", ".code pre code{white-space:pre-wrap}.code pre{padding"))),
    ("the commands cover their buttons", "is covered at ['top']", code_scrolls, change("/ui/page.css", (".code pre{padding", ".code pre{position:relative;z-index:1;margin-bottom:-20px;padding"))),
    ("a command can't be scrolled by keyboard", "the keyboard can't reach the block", code_scrolls, change("/ui/page.js", ("pre.tabIndex = 0;", ""))),
    ("the button doesn't stop the name", "frames are still drawn after the movement was paused", the_name_parts_and_sleeps, change("/ui/name.js", ('flowing = seen && pause.getAttribute("aria-pressed") === "false"', "flowing = seen"))),
    ("the squares don't part", "don't part under the pointer", the_name_parts_and_sleeps, change("/ui/name.js", ("if (far < reach) {", "if (false) {"))),
    ("a press does nothing", "a press sends no ring", the_name_parts_and_sleeps, change("/ui/name.js", ("if (near > 0) {", "if (false) {"))),
    ("a pull past the end does nothing", "doesn't stretch the letters", the_name_parts_and_sleeps, change("/ui/name.js", ("pull = Math.min(0.35, pull + by * 0.0015);", "pull = 0;"))),
    ("the name moves for everyone", "asked for less motion", the_name_is_a_still_picture, change("/ui/name.js", ("if (!raf && seen && !still.matches)", "if (!raf && seen)"), ("seen && !still.matches && (flowing", "seen && (flowing"))),
    ("a name that can't be drawn leaves nothing", "plain name doesn't show", the_name_is_a_still_picture, change("/ui/name.js", ("delete root.dataset.ready;", ""))),
    ("the name takes the finger", "keeps the page from scrolling", a_swipe_on_the_name_scrolls, change("/ui/name.js", ("const y = e.touches[0].clientY; tug((finger - y) * 2);", "e.preventDefault(); const y = e.touches[0].clientY; tug((finger - y) * 2);"), ("finger = y; }, { passive: true });", "finger = y; }, { passive: false });"))),
    ("the name moves where nobody sees it", "while nobody can see it", the_name_parts_and_sleeps, change("/ui/name.js", ("seen = e.isIntersecting;", "seen = true;"))),
    ("the seal is shown for any answer", "shows a seal", change_one_digit, change("/ui/page.js", ('show("invalid", "✗ Not valid",', 'show("invalid", "✗ Not valid", seal(),'))),
    ("the answer's receipt number isn't compared", "Not the receipt you asked for", another_receipt_mocked, change("/ui/page.js", ("if (id !== undefined && v.facts.receipt_id !== id)", "if (false)"))),
    ("a rewound log isn't mentioned", "log went backwards", checkpoint_states_mocked, change("/ui/page.js", ("if (status !== \"ok\")", "if (false)"))),
    ("an old answer replaces a newer one", "attribute 'invalid'", newest_check_wins, change("/ui/page.js", ("if (mine !== turn) return;", ""))),
    ("the policy doesn't allow the page's own fonts", "fonts: ", fonts_and_banner, change("/", policy=("font-src 'self'; ", ""))),
    ("the demo banner scrolls out of view", "demo banner is out of view", fonts_and_banner, change("/ui/page.css", (".top{z-index:40;position:sticky;top:0}", ""))),
    ("secondary text is too pale in light mode", "color-contrast", accessible_in_light, change("/ui/page.css", ("--muted-foreground:#525252", "--muted-foreground:#949494"))),
    ("links are the light mode's purple in dark mode", "color-contrast", accessible_in_dark, change("/ui/page.css", ("--link:#c4b5fd", "--link:#5b21b6"))),
    ("the line in the drawing is too pale", "in the drawing has", accessible_in_light, change("/ui/page.css", (".board .base,.board .ticks{stroke:var(--input)", ".board .base,.board .ticks{stroke:var(--border)"))),
    ("a foot trails the finger", "px from the finger", a_foot_is_dragged, change("/ui/deal.js", ("held.set(input, to);", "held.set(input, to + 9);"))),
    ("the price follows every movement", "changed at", a_foot_is_dragged, change("/ui/deal.js", ("agreed = offer ? offer.total_cents : null;", "agreed = offer ? (floor + max) / 2 : null;"))),
    ("the page has a price rule of its own", "expected ₦81,600", the_price_holds_then_clicks, change("/ui/mechanism.js", ("(p+h)/2n*u", "(p+h)*u/2n"))),
    ("the closed ring stands where the limit is", "tells sealed limits apart", the_hunt_hides_the_limit, change("/ui/deal.js", ("ringX.aim(500); ringY.aim(60);", "ringX.aim(x(limit)); ringY.aim(60);"))),
    ("the sealed limit is kept on an element", "tells sealed limits apart", the_hunt_hides_the_limit, change("/ui/deal.js", ("limit = kobo; known = all;", "limit = kobo; root.dataset.limit = kobo; known = all;"))),
    ("the label says more than the buyer has", "tells sealed limits apart", the_hunt_hides_the_limit, change("/ui/deal.js", ('set(svg, { "aria-label": words.label });', 'set(svg, { "aria-label": words.label + (limit % 160000 ? "" : " ") });'))),
    ("the band moves in from the limit", "a frame of the movement tells", the_hunt_hides_the_limit, change("/ui/deal.js", ("    known = next; n++;", "    known = next; n++; if (!still()) left.jump(x(limit));"))),
    ("the band is narrower than one step", "", the_hunt, change("/ui/deal.js", ("to: Math.min(known.to, told.to) }", "to: Math.min(known.to, told.to, floor) }"))),
    ("the hunt goes on for a limit that has moved", "goes on for", the_hunt, change("/ui/deal.js", ("if (kobo !== given) seal(given = kobo, false);", "if (given === null) seal(given = kobo, false);"))),
    ("the buttons move under the finger", "moves the hunt under the finger", the_hunt_stays_in_place, change("/ui/page.css", ("[data-open] [data-show]{visibility:hidden}", "[data-open] [data-show]{display:none}"))),
    ("a sentence too many", "words show", few_words, change("/", ("<h2 id=\"cover-h\">", "<p>" + "One word more. " * 30 + "</p><h2 id=\"cover-h\">"))),
    ("a size of text between the three", "text of 18", three_sizes_of_text, change("/", ("<p>These ask the public arbiter, <a", "<p class=\"lead\">These ask the public arbiter, <a"))),
    ("a key that can't be used is only in the fine print", "expected to be visible", a_problem_with_a_key_is_never_folded_mocked, change("/ui/page.js", ("if (unusable.length) trouble(", "if (false) trouble("))),
    ("the foot doesn't show the focus", "doesn't show the focus", a_foot_shows_the_focus, change("/ui/page.css", (".hold{stroke:var(--ring)}", ".hold{--x:0}"))),
    ("the example isn't fetched and checked", "no such record", the_example, change("/ui/page.js", ('$("receipt").value = e.currentTarget.value;\n  $("check-form").requestSubmit();', '$("receipt").value = e.currentTarget.value;'))),
    ("the sentence measures from the wrong place", "floor to 79100", the_line_tells_what_happened, change("/ui/deal.js", ("value: stood.get(input), price", "value: kobo(input), price"))),
    ("a button is too small for a finger", "too small for a finger", touch_targets, change("/ui/page.css", (".tab{min-height:", ".tab{min-height:0;--x:"))),
    ("a foot is only as large as it looks", "beside a foot misses it", touch_targets, change("/ui/page.css", ("stroke-width:56px;", "stroke-width:30px;"))),
    ("no agreement looks like an error", "isn't in plain ink", no_agreement, change("/ui/page.css", (".price{fill:var(--foreground)", ".price{fill:var(--destructive)"))),
    ("the drawing glides after a key", "glides after a key", instrument_by_keyboard, change("/ui/deal.js", ("() => shift(input, false));\n    input.addEventListener(\"change\"", "() => shift(input, true));\n    input.addEventListener(\"change\""))),
    ("a screen reader hears a bare number", "a screen reader hears", instrument_by_keyboard, change("/ui/deal.js", ('input.setAttribute("aria-valuetext", naira(value));', ""))),
    ("the sliders have another scale than the line", "from its foot", thumbs_under_feet, change("/ui/page.css", ("left:calc(4% - var(--thumb) / 2)", "left:0"))),
    ("the drawing starts below a phone's first screen", "below a phone's first screen", first_screen_on_a_phone, change("/ui/page.css", ("height:clamp(15rem,", "top:400px;height:clamp(15rem,"))),
    ("the price runs off the edge", "leaves the edge", first_screen_on_a_phone, change("/ui/deal.js", ("Math.max(half, Math.min(wide - half, (x / 1000) * wide))", "(x / 1000) * wide"))),
    ("the pin overshoots", "past its end, or backwards", movement_settles_and_stops, change("/ui/deal.js", ("value = to + (d + k * dt) * e;", "value = to - (d + k * dt) * e;"))),
    ("frames are drawn for ever", "frames are still drawn", movement_settles_and_stops, change("/ui/deal.js", ("raf = moving ? requestAnimationFrame(frame) : 0;", "raf = requestAnimationFrame(frame);"))),
    ("the page needs its script to draw the deal", "isn't drawn without JavaScript", without_javascript, change("/", ('<text class="price" x="57.67%"', '<text class="price" display="none" x="57.67%"'))),
    ("a field has no label", "fields have no label", small_screen_and_keyboard, change("/", ('<label for="receipt">A receipt number, or the whole signed receipt</label>', '<p>Receipt number</p>'))),
    ("focus can't be seen", "no visible focus", keyboard_walk, change("/ui/page.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}"))),
    ("the banner covers the skip link", "focus is on #main, which is out of view or covered", keyboard_walk, change("/ui/page.css", ("z-index:60", "z-index:10"))),
    ("the keyboard can't reach a button", "Tab reached", keyboard_walk, change("/", ('<a class="btn" href="#use">', '<a class="btn" tabindex="-1" href="#use">'))),
    ("the drawing moves for everyone", "something moves", reduced_motion, change("/ui/page.css", ("@media (prefers-reduced-motion:no-preference){.arch", "@media all{.arch"))),
    ("the page is wider than a small phone", "scrolls sideways", narrow_and_zoomed, change("/ui/page.css", (".wrap{width:100%;", ".wrap{width:100%;min-width:400px;"))),
    ("an unreachable arbiter reads as not valid", "attribute 'unchecked'", arbiter_down_mocked, change("/ui/page.js", ("show(\"unchecked\", \"Not checked\"", "show(\"invalid\", \"Not valid\""))),
]


def main():
    if LIVE:
        assert not CONTROLS, "controls are for a local arbiter"
        deal = live_setup()
    else:
        # One deal and one checkpoint for all browsers, which the harness runs at the same time: PAGE_SETUP=1 makes them.
        if os.environ.get("PAGE_SETUP") == "1":
            with open(os.environ["PAGE_DEAL"], "w") as f:
                json.dump(real_deal(), f)
            # The cron as Cloudflare would run it at 02:00 UTC, so the page has a real checkpoint to verify.
            with urllib.request.urlopen(f"{BASE}/cdn-cgi/handler/scheduled", timeout=20) as x:
                assert x.status == 200
            return
        with open(os.environ["PAGE_DEAL"]) as f:
            deal = json.load(f)
    assert call("GET", "/v1/audit/checkpoint")["checkpoint"], "there is no checkpoint"
    label = "LIVE PAGE" if LIVE else "PAGE"
    sys.exit(1 if design.run(label, BROWSERS, LIVE_CASES if LIVE else CASES, lambda browser, alter: Run(browser, deal, alter), CONTROL_CASES if CONTROLS else None, ONLY) else 0)


main()
