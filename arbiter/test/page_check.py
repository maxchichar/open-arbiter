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
FILES = ["page.js", "verify.js", "deal.js", "mechanism.js", "page.css", "page.html", "favicon.svg", "openarbiter-seal.svg", "openarbiter-seal-dark.svg", "fonts/Inter.woff2", "fonts/SpaceGrotesk.woff2"]
OUT = sys.argv[1] if len(sys.argv) > 1 else None
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; "
       "object-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'")
LISTEN = design.LISTEN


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
        self.context.add_init_script(LISTEN)

    def close(self):
        for context in [self.context, *self.extra]:
            context.close()

    def open(self, routes=None, wait=True, **options):
        """A page in the shared context, or, with options such as color_scheme, in one of its own."""
        context = self.context
        if options:
            context = self.browser.new_context(**{"viewport": {"width": 1100, "height": 900}, "reduced_motion": "reduce", **options})
            context.set_default_timeout(8_000)
            context.add_init_script(LISTEN)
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
            for part in ("#key-list", "#checkpoint", "#mechanism"):
                expect(page.locator(part)).not_to_contain_text("loading", timeout=10_000)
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
    expect(page.locator("#mechanism")).to_have_text(re.compile(r"^open-arbiter/nash-midpoint-grid 4\.\d+\.\d+$"))
    r.clean(page)


def receipt_by_number(r):
    page = r.open()
    got = r.deal["receipt"]
    page.locator("#receipt").fill(f"  {got['receipt_id']} ")
    page.locator("#receipt").press("Enter")
    box = page.locator("#result")
    expect(box).to_have_attribute("data-verdict", "valid")
    for text in ("✓ Valid", got["receipt_id"], got["vendor"]["name"], got["item"]["title"], f"NGN {got['total_minor'] // 100:,}.00", FX["kids"]["now"], "simulated"):
        expect(box).to_contain_text(text)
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
        expect(box).to_contain_text(f"{currency} {x['list_total']}")
    box = r.paste(page, FX["v1_by_retired_key"])
    expect(box).to_contain_text("version 1")
    expect(box).to_have_attribute("data-verdict", "valid")
    expect(box).to_contain_text("NGN 94,400.00")
    expect(box).to_contain_text("retired 2026-")
    r.clean(page)


def refused(r):
    page = r.open()
    for name, reason in (("altered", "signature doesn't match"), ("after_retirement", "was retired at"), ("by_a_stranger", "not one of the trusted keys"), ("checkpoint_as_receipt", "doesn't say it is an arbiter's receipt")):
        box = r.paste(page, FX[name])
        expect(box).to_contain_text(reason)
        expect(box).to_have_attribute("data-verdict", "invalid")
        expect(box).to_contain_text("✗ Not valid")
        assert "Altered title" not in box.inner_text() and "Iya Basira" not in box.inner_text(), "contents of a refused receipt"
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
        assert box.locator("img").count() == 0 and record["receipt"]["receipt_id"] not in box.inner_text(), "a receipt that isn't valid shows a seal or its contents"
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
    box = page.locator("#checkpoint")
    now = call("GET", "/v1/audit/checkpoint")["checkpoint"]
    expect(box).to_contain_text("✓ Signature checked in your browser.")
    expect(box).to_contain_text(now["payload"]["head_hash"])
    expect(box).to_contain_text(now["key_id"])
    expect(box).not_to_contain_text("went backwards")
    r.clean(page)


def log_marks(r):
    """One mark for each entry of a checkpoint whose signature is right, 60 at most, and it says so. None otherwise."""
    page = r.open()
    entries = call("GET", "/v1/audit/checkpoint")["checkpoint"]["payload"]["event_count"]
    marks = "() => ['entries', 'newest'].map((id) => (document.getElementById(id).getAttribute('d').match(/M/g) || []).length)"
    assert page.evaluate(marks) == [min(60, entries) - 1, 1], f"{entries} entries: {page.evaluate(marks)}"
    note = page.locator("#entries-note").inner_text()
    assert note.startswith(f"The last 60 of {entries:,} entries" if entries > 60 else f"{entries} entr"), note
    r.clean(page)
    page = r.open({"/v1/audit/checkpoint": answer({"status": "ok", "checkpoint": FX["checkpoint"]})})
    many = FX["checkpoint"]["payload"]["event_count"]
    assert page.evaluate(marks) == [min(60, many) - 1, 1], f"{many} entries: {page.evaluate(marks)}"
    r.clean(page)
    page = r.open({"/v1/audit/checkpoint": answer({"status": "ok", "checkpoint": FX["checkpoint_altered"]})})
    assert page.evaluate(marks) == [0, 0] and page.locator("#entries-note").inner_text() == "", "a checkpoint that doesn't verify is drawn"
    r.clean(page)


def copy_buttons(r):
    """Whole keys and hashes, a button that answers in its place, and, without the right to copy, a selection instead."""
    page = r.open()
    # The clipboard itself isn't the same in the three browsers without a permission; what the page hands to it is.
    page.evaluate("() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { if (window.__refuse) throw new Error('no'); window.__copied.push(t); } } }); }")
    now = call("GET", "/v1/audit/checkpoint")["checkpoint"]["payload"]["head_hash"]
    hash_button = page.locator("#checkpoint").get_by_role("button", name="Copy Newest hash")
    width = hash_button.bounding_box()["width"]
    hash_button.press("Enter")
    expect(page.locator("#copied")).to_have_text("Newest hash: copied")
    done = page.locator("#checkpoint button[data-done=copied]")
    expect(done.get_by_text("Copied", exact=True)).to_be_visible()
    expect(done.get_by_text("Copy", exact=True)).to_be_hidden()
    assert done.bounding_box()["width"] == width, "the button changes its width"
    expect(page.locator("#checkpoint button[data-done]")).to_have_count(0)
    page.locator("#key-list button").first.click()
    expect(page.locator("#copied")).to_have_text(re.compile("^Key .*: copied$"))
    copied = page.evaluate("window.__copied")
    published = {k["kid"]: k for k in call("GET", "/.well-known/jwks.json")["keys"]}
    key = json.loads(copied[1])
    assert copied[0] == now and len(copied) == 2 and all(published[key["kid"]].get(f) == key[f] for f in key), copied
    page.evaluate("window.__refuse = true")
    page.locator("#checkpoint button").click()
    expect(page.locator("#copied")).to_have_text("Newest hash: selected")
    assert page.evaluate("String(getSelection())").strip() == now, "the hash isn't selected"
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
    expect(page.locator("#tools")).to_have_text(", ".join(root["tools"]))
    expect(page.locator("#limits")).to_contain_text(f"{root['limits']['negotiations_per_item_per_day']:,} negotiations per item per day")
    r.clean(page)
    page = r.open(wait=False, java_script_enabled=False)  # without the script they stand under each other, with their headings
    for name in ("JavaScript", "HTTP", "MCP"):
        expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()
    page.close()


FLOWING = """async () => { const w = [...document.querySelectorAll('.flow path')], at = () => w.map((e) => getComputedStyle(e).transform);
  for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));  // a change of play state counts from the next frame
  const a = at(); await new Promise((r) => setTimeout(r, 200)); const b = at(); return a.map((v, i) => v !== b[i]); }"""


def the_name_at_the_end(r):
    """The one endless movement: on the screen only, and until the visitor stops it by mouse, key or finger."""
    page = r.open(reduced_motion="no-preference", has_touch=True)
    flow, button = page.locator(".flow"), page.get_by_role("button", name="Pause the movement")
    assert page.evaluate(FLOWING) == [False] * 3, "the name moves while nobody can see it"
    into_view = lambda: flow.evaluate("(e) => e.scrollIntoView({ block: 'end', behavior: 'instant' })")
    for how, stop in (("mouse", button.click), ("key", lambda: button.press("Space")), ("finger", button.tap)):
        into_view()
        expect(flow).to_have_attribute("data-flow", "on")
        assert page.evaluate(FLOWING) == [True] * 3, f"before the {how}: a wave stands still"
        stop()
        expect(button).to_have_attribute("aria-pressed", "true")
        assert page.evaluate(FLOWING) == [False] * 3, f"the {how} doesn't stop the movement"
        stop()
        expect(button).to_have_attribute("aria-pressed", "false")
    into_view()
    assert page.evaluate(FLOWING) == [True] * 3
    page.evaluate("scrollTo({ top: 0, behavior: 'instant' })")
    expect(flow).to_have_attribute("data-flow", "off")
    assert page.evaluate(FLOWING) == [False] * 3, "the name moves while nobody can see it"
    r.clean(page)
    for options in ({"reduced_motion": "reduce"}, {"reduced_motion": "no-preference", "java_script_enabled": False}):
        page = r.open(wait=False, **options)
        into_view = page.locator(".flow").evaluate("(e) => e.scrollIntoView({ block: 'end', behavior: 'instant' })")
        expect(page.locator(".flow-pause")).to_be_hidden()  # there is nothing to pause
        for part in (".flow-back", ".flow-mid", ".flow-front", ".flow-edge"):
            expect(page.locator(part)).to_be_visible()
        if options.get("java_script_enabled", True):
            assert page.evaluate(FLOWING) == [False] * 3, "the name moves for a visitor who asked for less motion"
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
        expect(page.locator("#checkpoint")).not_to_contain_text(not_text)
        assert page.locator("#checkpoint .alarm").count() == (data["status"] == "rewound"), "the warning about the log isn't in its own frame"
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
BY_HAND = r"color-contrast (\.price$|\.flow-edge$|label\[for=\"floor\"\]$|output\[data-amount=\"floor\"\]$|\.veil$)"
LABEL_ON_TOP = """() => [...document.querySelectorAll('.limits label, .limits output')].map((e) => { e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const b = e.getBoundingClientRect(); return [0.02, 0.5, 0.98].every((k) => e.contains(document.elementFromPoint(b.left + b.width * k, b.top + b.height / 2)) || e === document.elementFromPoint(b.left + b.width * k, b.top + b.height / 2)); })"""
# What axe can't judge in the drawing: the real colours of its price, feet, legs, line, pin and band on the page's real background.
DRAWING = r"""() => {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const back = lum(getComputedStyle(document.body).backgroundColor), on = (c) => { const l = lum(c); return (Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05); };
  return [['.price', 'fill', 4.5], ['.known', 'fill', 3], ['.pin', 'stroke', 3], ['.pin-dot', 'stroke', 3], ['.rise-l', 'stroke', 3], ['.rise-r', 'stroke', 3], ['.ring', 'stroke', 3], ['.base', 'stroke', 3], ['.ticks', 'stroke', 3], ['.limits label', 'color', 4.5], ['.limits output', 'color', 4.5], ['.veil', 'color', 4.5], ['.flow-edge', 'stroke', 3]]
    .flatMap(([s, what, min]) => [...document.querySelectorAll(s)].map((e) => [s, on(getComputedStyle(e)[what]), min]));
}"""


def accessible(r, scheme):
    for width, height in ((1280, 800), (390, 844)):
        page = r.open(color_scheme=scheme, viewport={"width": width, "height": height})
        assert page.evaluate("getComputedStyle(document.body).backgroundColor") == ("rgb(10, 10, 10)" if scheme == "dark" else "rgb(255, 255, 255)")
        for state, record in (("unchecked", "rct_short"), ("invalid", FX["altered"]), ("valid", FX["valid"]["USDC"]["record"])):
            expect(r.paste(page, record)).to_have_attribute("data-verdict", state)
            design.axe(page, f"{width} px, a receipt that is {state}", BY_HAND)
        page.get_by_label("See what the buyer sees").check()
        design.axe(page, f"{width} px, the buyer's view", BY_HAND)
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
        design.keyboard_walk(page, f"{width} px")
        page.locator("#receipt").focus()
        page.keyboard.insert_text(json.dumps(FX["valid"]["USD"]["record"]))
        page.keyboard.press("Tab")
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
  return { price: document.querySelector('.price').textContent, pin, up, left: at('.limit-l'), right: at('.limit-r'), band: [a('.known', 'x'), a('.known', 'width')], outcome: document.querySelector('#deal').dataset.outcome }; }"""
SLIDE = "([name, value]) => { const e = document.querySelector(`[name=${name}]`); e.value = value; e.dispatchEvent(new Event('input', { bubbles: true })); }"
SLIDE_AND_LOOK = f"async (a) => {{ ({SLIDE})(a); const now = ({LOOK})(); await new Promise((r) => setTimeout(r, 150)); return [now, ({LOOK})()]; }}"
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
    expect(page.locator("[data-moved]")).to_have_text(re.compile(r"^You moved the seller’s limit by ₦1,[678]00\. The price moved from ₦83,200 to ₦81,600\.$"))
    assert page.locator("[data-live]").inner_text().startswith("You moved the seller’s limit"), "the change isn't announced"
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


def the_buyer_learns_no_more(r):
    """In the buyer's view the picture itself, pixel by pixel, is the same for every hidden limit in the band, with and without a price."""
    page = r.open(viewport={"width": 1280, "height": 900})
    page.get_by_label("See what the buyer sees").check()
    parts = [".limit-l", ".rise-l", ".known", ".limit-r", ".rise-r", ".pin"]
    assert [drawn(page, q) for q in parts] == [False, False, True, True, True, True], [(q, drawn(page, q)) for q in parts]
    for most, inside, outside, ends in ((86_400, (78_500, 79_100, 80_000, 81_600), 81_700, ("₦78,400", "₦81,600")), (80_500, (80_100, 84_000, 87_300, 89_600), 80_000, ("₦80,000", "₦89,600"))):
        page.evaluate(SLIDE, ["max", most])
        page.evaluate(SLIDE, ["floor", inside[0]])
        page.evaluate("() => { window.__drawn = []; for (const e of document.querySelectorAll('.stage, [data-said]')) new MutationObserver((l) => window.__drawn.push(...l.map((m) => `${m.target.getAttribute('class')} ${m.attributeName}`))).observe(e, { subtree: true, childList: true, characterData: true, attributes: true }); }")
        for floor in inside:
            page.evaluate(SLIDE, ["floor", floor])
        wrote = page.evaluate(f"async () => {{ await {FRAME}; return window.__drawn; }}")
        assert wrote == [], f"the picture shows where in the band the seller's limit is: it writes {wrote[:3]}"
        shots, words = [], []
        for floor in (*inside, outside):
            page.evaluate(SLIDE, ["floor", floor])
            # Painted from nothing each time: Chromium's edges differ by a shade between a picture painted in pieces and one painted whole.
            page.evaluate(f"async () => {{ const e = document.querySelector('.stage'); e.hidden = true; await {FRAME}; await {FRAME}; e.hidden = false; await {FRAME}; await {FRAME}; }}")
            shots.append(page.locator(".stage").screenshot())
            words.append((page.locator("[data-said]").inner_text(), page.locator("#deal .board").get_attribute("aria-label")))
        same = len(set(shots[:-1])) == 1 and len(set(words[:-1])) == 1
        assert same, f"the picture shows where in the band the seller's limit is (the buyer's highest is {most})"
        assert shots[-1] != shots[0] and words[-1] != words[0], "a limit outside the band looks the same: the check is blind"
        assert all(end in text for end in ends for text in words[0]), words[0]
    assert page.problems == [], page.problems  # not clean(): WebKit's own screenshot adds a <style>, which the policy refuses
    page.close()


# Everything in the document, hidden parts and all, but the seller's own slider's amount.
BUYER_SEES = """() => { const all = document.documentElement.cloneNode(true);
  all.querySelector('[data-amount=floor]').textContent = ''; all.querySelector('#floor').removeAttribute('aria-valuetext');
  return all.outerHTML; }"""
EVERY_LIMIT = f"""([start, maxes]) => {{ const q = (s) => document.querySelector(s), floor = q('[name=floor]'), max = q('[name=max]'), side = q('[name=side]'), groups = [];
  const all = ({BUYER_SEES}), fire = (e, ...names) => names.forEach((n) => e.dispatchEvent(new Event(n, {{ bubbles: true }})));
  const put = (e, v) => {{ e.value = v; fire(e, 'input', 'change'); }}, view = (on) => {{ if (side.checked !== on) {{ side.checked = on; fire(side, 'change'); }} }};
  for (const most of maxes) for (const before of [true, false]) {{
    const seen = new Map();
    for (let f = +floor.min; f <= +floor.max; f += 100) {{
      view(false); put(max, most); put(floor, start);
      if (before) {{ put(floor, f); view(true); }} else {{ view(true); put(floor, f); }}
      const outcome = q('.price').textContent, sees = all(), first = seen.get(outcome);
      if (!first) {{ seen.set(outcome, {{ f, sees, n: 1 }}); continue; }}
      first.n++;
      let i = 0; while (i < sees.length && sees[i] === first.sees[i]) i++;
      if (i < sees.length || sees.length !== first.sees.length) return {{ leak: `the buyer's highest is ${{most}}, ${{outcome}}, ${{before ? 'moved, then switched' : 'switched, then moved'}}: with a seller's lowest of ${{first.f}} the page has "${{first.sees.slice(Math.max(0, i - 70), i + 30)}}", with ${{f}} "${{sees.slice(Math.max(0, i - 70), i + 30)}}"` }};
    }}
    groups.push([...seen].map(([k, s]) => [k, s.n]));
  }}
  return {{ groups }}; }}"""


def the_buyers_view_is_the_same_for_every_hidden_limit(r):
    """Two seller's limits with the same outcome give the same buyer's view: every attribute, text and data- attribute, seen or hidden, the live
    region, what a screen reader is told, and every frame after the switch. All 177 limits, moved before and after it."""
    page = r.open(viewport={"width": 1280, "height": 900})
    got = page.evaluate(EVERY_LIMIT, [80_000, [86_400, 84_900, 80_500]])
    assert "leak" not in got, f"the buyer's view tells hidden limits apart: {got['leak']}"
    for group in got["groups"]:
        counts = dict(group)
        assert counts.get("No agreement", 0) > 20 and len(counts) > 3 and max(n for k, n in counts.items() if k[0] == "₦") > 20, f"too few limits with the same outcome: the check is blind: {counts}"
    r.clean(page)
    for most, floors in ((86_400, (78_500, 81_600)), (80_500, (81_000, 89_600))):  # agreed, and no agreement
        told, frames = [], []
        for floor in floors:
            page = r.open(viewport={"width": 1280, "height": 900}, reduced_motion="no-preference")
            page.locator("#deal").scroll_into_view_if_needed()
            page.evaluate(SLIDE, ["max", most])
            page.wait_for_timeout(700)
            # The switch is pressed while the legs still move from the seller's last change; from then on, every frame is looked at.
            page.evaluate(f"""async (floor) => {{ const see = {BUYER_SEES}, side = document.querySelector('[name=side]'), f = () => {{ window.__frames.add(see()); requestAnimationFrame(f); }};
              window.__frames = new Set(); ({SLIDE})(['floor', floor]); await {FRAME}; await {FRAME}; side.click(); f(); }}""", floor)
            page.wait_for_timeout(700)
            frames.append(page.evaluate("[...window.__frames]"))
            lines = page.locator("#deal").aria_snapshot().splitlines()
            lines.remove(f"  - status: ₦{floor:,}")  # the seller's own amount, beside the seller's own slider
            told.append([line for line in lines if 'slider "Seller’s lowest' not in line])
            assert len(lines) - len(told[-1]) == 1 and any("What the buyer sees" in line for line in told[-1]), lines
            spoken = page.evaluate("[...document.querySelectorAll('#deal :is(output, [role=status], [role=alert], [aria-live])')].filter((e) => e.getAttribute('aria-live') !== 'off').map((e) => e.outerHTML)")
            assert len(spoken) == 1 and "data-live" in spoken[0], f"a live region reads out the hidden limit: {spoken}"
            r.clean(page)
        assert told[0] == told[1], f"a screen reader in the buyer's view tells hidden limits apart: {told}"
        assert frames[0] == frames[1] and len(frames[0]) == 1, f"the buyer's view starts from the hidden limit: {len(frames[0])} and {len(frames[1])} different frames after the switch"


def the_line_tells_what_happened(r):
    """The amounts in the sentence are the ones that changed, also when a slider moves with no press and no focus before it, as a screen reader can."""
    page = r.open()
    told = page.locator("[data-moved]")
    for name, value, want in (("floor", 79_100, "You moved the seller’s limit by ₦900. The price stayed at ₦83,200."),
                              ("max", 84_800, None),
                              ("floor", 86_000, None), ("max", 72_500, None)):
        before = page.evaluate("(n) => [+document.querySelector(`[name=${n}]`).value, document.querySelector('.price').textContent]", name)
        page.evaluate(SLIDE, [name, value])
        who, now = {"floor": "seller", "max": "buyer"}[name], page.evaluate(LOOK)["price"]
        assert told.inner_text().startswith(f"You moved the {who}’s limit by ₦{abs(value - before[0]):,}."), f"{name} from {before[0]} to {value}: {told.inner_text()}"
        assert want in (None, told.inner_text()), told.inner_text()
        assert ("stayed at" in told.inner_text()) == (now == before[1] != "No agreement"), f"{before[1]} to {now}: {told.inner_text()}"
    r.clean(page)


def the_buyers_view_moves_nothing(r):
    """Switching views is quiet: the drawing, the sliders and the switch stay exactly where they were, on a phone too."""
    for width in (320, 390, 1280):
        page = r.open(viewport={"width": width, "height": 900})
        where = "() => ['.stage', '[name=floor]', '[name=max]', '[name=side]'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top + scrollY, b.width]; })"
        before = page.evaluate(where)
        page.evaluate("() => { const s = document.querySelector('[name=side]'); s.checked = true; s.dispatchEvent(new Event('change', { bubbles: true })); }")
        assert page.evaluate(where) == before, f"{width} px: switching to the buyer's view moves the instrument"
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
        assert page.locator(part).evaluate(f"(e) => getComputedStyle(e).{what}") == ink, f"{part} isn't in plain ink"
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
    """On every width, a press on a slider right below its foot leaves the limit where it is."""
    for width in (320, 390, 768, 1280, 1920):
        page = r.open(viewport={"width": width, "height": 900})
        for name, side, value in (("floor", "left", 74_000), ("floor", "left", 88_300), ("max", "right", 73_500), ("max", "right", 90_900)):
            page.evaluate(SLIDE, [name, value])
            slider = page.locator(f"[name={name}]")
            slider.scroll_into_view_if_needed()
            box = slider.bounding_box()
            page.mouse.click(page.evaluate(LOOK)[side], box["y"] + box["height"] / 2)
            off = abs(int(slider.input_value()) - value)
            assert off <= max(100, 160_000 / width), f"{width} px, {name} at {value}: its thumb is ₦{off} from its foot"
        r.clean(page)


def touch_targets(r):
    """Everything that is pressed is 44 px high and wide at least, at every width; a foot by what a press there really hits."""
    for width in (320, 390, 1280):
        page = r.open(viewport={"width": width, "height": 900}, reduced_motion="no-preference")
        r.paste(page, r.deal)
        expect(page.locator("#result")).to_have_attribute("data-verdict", "valid")
        small = page.evaluate("""() => [...document.querySelectorAll('button, .btn, [role=tab], .top nav a, input[type=range], textarea, .side')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
          .map((e) => [e.textContent.trim().slice(0, 30) || e.name, e.getBoundingClientRect()]).filter(([, b]) => b.height < 43.9 || b.width < 43.9).map(([n, b]) => `${n}: ${b.width.toFixed(0)} by ${b.height.toFixed(0)}`)""")
        assert small == [], f"{width} px: too small for a finger: {small}"
        page.locator("#deal").scroll_into_view_if_needed()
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
        q = page.locator(part).evaluate("(e) => { const q = e.getBoundingClientRect(); return [q.top, q.bottom]; }")
        assert q[0] >= 0 and q[1] <= 800, f"{part} is below a phone's first screen: {q}"
    for width in (320, 390, 1280):  # and the price never leaves the page's edges
        page.set_viewport_size({"width": width, "height": 800})
        for floor, most in ((72_000, 72_000), (89_600, 91_200), (89_600, 72_000), (73_000, 72_000), (89_600, 89_500)):
            page.evaluate(SLIDE, ["floor", floor])
            page.evaluate(SLIDE, ["max", most])
            page.evaluate(FRAME)
            q = page.locator(".price").evaluate("(e) => { const q = e.getBoundingClientRect(), s = e.closest('.stage').getBoundingClientRect(); return [q.left - s.left, s.right - q.right]; }")
            assert min(q) >= -1.5, f"{width} px, limits {floor} and {most}: the price leaves the edge by {-min(q):.0f} px"
    r.clean(page)


def movement_settles_and_stops(r):
    """A step, the fall and the rise: never past the end or backwards, in the time the plan gives, and then no more frames."""
    page = r.open(reduced_motion="no-preference")
    page.wait_for_timeout(700)  # the legs stand up once
    # The drawing's own clock: a late frame counts for 32 ms at most, as it does there, so a busy computer doesn't change the answer.
    log = """async (a) => { const seen = [], t0 = performance.now(); let clock = 0, last = 0; (SLIDE)(a);
      while (performance.now() - t0 < 900) { const t = await new Promise((r) => requestAnimationFrame(r)); clock += last ? Math.min(32, t - last) : 16; last = t; const { pin, up } = (LOOK)(); seen.push([clock, pin, up]); } return seen; }""".replace("SLIDE", SLIDE).replace("LOOK", LOOK)
    page.evaluate("() => { window.__frames = 0; const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => { window.__frames++; return real(f); }; }")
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
    jump = page.evaluate("""async () => { (SLIDE)(['floor', 78400]); for (let i = 0; i < 4; i++) await FRAME; const a = (LOOK)().pin; (SLIDE)(['floor', 80000]); return [a, (LOOK)().pin]; }""".replace("SLIDE", SLIDE).replace("LOOK", LOOK).replace("FRAME", FRAME))
    assert jump[0] == jump[1] and 500 < jump[0] < 576.6, f"an interrupted movement jumps: {jump}"
    r.clean(page)


def without_javascript(r):
    page = r.open(wait=False, java_script_enabled=False)
    page.wait_for_timeout(700)  # the legs stand up once, without a script too
    for part in (".price", ".limit-l", ".limit-r", ".pin", ".pin-dot", ".rise-l", ".rise-r"):
        assert drawn(page, part), f"{part} isn't drawn without JavaScript"
    expect(page.locator(".price")).to_have_text("₦83,200")
    for part in ("[name=floor]", "[name=max]", "[name=side]", "[data-moved]"):
        expect(page.locator(part)).to_be_hidden()
    for text in ("Settlement is simulated.", "Demo: no real payment", "Seller’s lowest ₦80,000", "Buyer’s highest ₦86,400", "one price step of ₦1,600"):
        expect(page.get_by_text(text).first).to_be_visible()
    page.close()


def narrow_and_zoomed(r):
    for width, height, text in design.SIZES:
        page = r.open(viewport={"width": width, "height": height})
        design.set_text_size(page, text)
        for state, record in (("valid", FX["valid"]["USDC"]["record"]), ("invalid", FX["altered"])):
            expect(r.paste(page, record)).to_have_attribute("data-verdict", state)
            design.fits(page, f"{width} px, text at {text}")
        r.clean(page)


CASES = [served, keys_shown, receipt_by_number, four_currencies_and_version_1, refused, not_checked, hostile_title, change_one_digit, the_example, nothing_sent, checkpoint_real, log_marks, copy_buttons, three_ways, the_name_at_the_end,
         checkpoint_states_mocked, arbiter_down_mocked, another_receipt_mocked, newest_check_wins, policy_blocks, not_framed, small_screen_and_keyboard,
         a_foot_is_dragged, a_finger_drags_a_foot, the_price_holds_then_clicks, the_buyer_learns_no_more, the_buyers_view_is_the_same_for_every_hidden_limit, the_line_tells_what_happened, the_buyers_view_moves_nothing, no_agreement, instrument_by_keyboard, thumbs_under_feet, touch_targets, first_screen_on_a_phone,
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
    expect(page.locator("#mechanism")).to_have_text(re.compile(r"^open-arbiter/nash-midpoint-grid \d+\.\d+\.\d+$"))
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
        expect(box).to_contain_text(record["key_id"])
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
    ("the button doesn't stop the name", "doesn't stop the movement", the_name_at_the_end, change("/ui/page.js", ('seen && pause.getAttribute("aria-pressed") === "false"', "seen"))),
    ("the name moves where nobody sees it", "while nobody can see it", the_name_at_the_end, change("/ui/page.js", ("seen = e.isIntersecting;", "seen = true;"))),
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
    ("the price follows every movement", "changed at", a_foot_is_dragged, change("/ui/deal.js", ("price = offer ? offer.total_cents : null;", "price = offer ? (floor + max) / 2 : null;"))),
    ("the page has a price rule of its own", "expected ₦81,600", the_price_holds_then_clicks, change("/ui/mechanism.js", ("(p+h)/2n*u", "(p+h)*u/2n"))),
    ("the buyer's view shows where the hidden limit is", "shows where in the band", the_buyer_learns_no_more, change("/ui/deal.js", ('view === "buyer" ? max : (floor + max) / 2', "(floor + max) / 2"))),
    ("the hidden leg keeps the place it had", "tells hidden limits apart", the_buyers_view_is_the_same_for_every_hidden_limit, change("/ui/deal.js", ('else { legL.removeAttribute("d"); footL.removeAttribute("transform"); }', ""))),
    ("the sentence says how far the hidden limit moved", "tells hidden limits apart", the_buyers_view_is_the_same_for_every_hidden_limit, change("/ui/deal.js", ("secret ? null : ", ""))),
    ("the buyer's view glides in from the halfway point", "starts from the hidden limit", the_buyers_view_is_the_same_for_every_hidden_limit, change("/ui/deal.js", ("byKey || still.matches || e.target.checked", "byKey || still.matches"))),
    ("the hidden amount is read out as it changes", "reads out the hidden limit", the_buyers_view_is_the_same_for_every_hidden_limit, change("/", ('for="floor" aria-live="off"', 'for="floor"'))),
    ("the example isn't fetched and checked", "no such record", the_example, change("/ui/page.js", ('$("receipt").value = e.currentTarget.value;\n  $("check-form").requestSubmit();', '$("receipt").value = e.currentTarget.value;'))),
    ("the sentence measures from the wrong place", "from 80000 to 79100", the_line_tells_what_happened, change("/ui/deal.js", ("value: stood.get(input), price", "value: kobo(input), price"))),
    ("the hidden limit's note wraps", "moves the instrument", the_buyers_view_moves_nothing, change("/", ("hidden<span> from the buyer</span>", "hidden from the buyer, like every sealed limit"))),
    ("a button is too small for a finger", "too small for a finger", touch_targets, change("/ui/page.css", (".tab{min-height:", ".tab{min-height:0;--x:"))),
    ("a foot is only as large as it looks", "beside a foot misses it", touch_targets, change("/ui/page.css", ("stroke-width:56px;", "stroke-width:30px;"))),
    ("no agreement looks like an error", "isn't in plain ink", no_agreement, change("/ui/page.css", (".price{fill:var(--foreground)", ".price{fill:var(--destructive)"))),
    ("the drawing glides after a key", "glides after a key", instrument_by_keyboard, change("/ui/deal.js", ("shift(input, !byKey)", "shift(input, true)"))),
    ("a screen reader hears a bare number", "a screen reader hears", instrument_by_keyboard, change("/ui/deal.js", ('input.setAttribute("aria-valuetext", naira(value));', ""))),
    ("the sliders have another scale than the line", "from its foot", thumbs_under_feet, change("/ui/page.css", ("margin-left:calc(4% - var(--thumb) / 2)", "margin-left:0"))),
    ("the drawing starts below a phone's first screen", "below a phone's first screen", first_screen_on_a_phone, change("/ui/page.css", ("height:clamp(15rem,", "top:400px;height:clamp(15rem,"))),
    ("the price runs off the edge", "leaves the edge", first_screen_on_a_phone, change("/ui/deal.js", ("Math.max(half, Math.min(wide - half, (p / 1000) * wide))", "(p / 1000) * wide"))),
    ("the pin overshoots", "past its end, or backwards", movement_settles_and_stops, change("/ui/deal.js", ("value = to + (d + k * dt) * e;", "value = to - (d + k * dt) * e;"))),
    ("frames are drawn for ever", "frames are still drawn", movement_settles_and_stops, change("/ui/deal.js", ("raf = moving ? requestAnimationFrame(frame) : 0;", "raf = requestAnimationFrame(frame);"))),
    ("the page needs its script to draw the deal", "isn't drawn without JavaScript", without_javascript, change("/", ('<svg class="over" aria-hidden="true">', '<svg class="over" aria-hidden="true" hidden>'))),
    ("a field has no label", "fields have no label", small_screen_and_keyboard, change("/", ('<label for="receipt">A receipt number, or the whole signed receipt</label>', '<p>Receipt number</p>'))),
    ("focus can't be seen", "no visible focus", keyboard_walk, change("/ui/page.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}"))),
    ("the banner covers the skip link", "focus is on #main, which is out of view or covered", keyboard_walk, change("/ui/page.css", ("z-index:60", "z-index:10"))),
    ("the keyboard can't reach a button", "Tab reached", keyboard_walk, change("/", ('<a class="btn" href="#use">', '<a class="btn" tabindex="-1" href="#check">'))),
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
