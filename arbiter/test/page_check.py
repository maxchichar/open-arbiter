"""The arbiter's public page in real browsers (Sprint 3, slice 2; docs/rpi/sprint-3/plan.md P1 to P7).

    node arbiter/scripts/worker-harness.mjs --port 8787 page      (starts the Worker with two test keys)
    PAGE_CONTROLS=1 ...                                           (breaks the page on purpose; each must be noticed)
    PAGE_ONLY="not framed" ...                                    (one case)

A deployed arbiter, read only (GET requests; no deal, key or token):
    PAGE_LIVE=staging ARBITER_URL=https://… RECEIPTS="rct_… rct_…" python3 arbiter/test/page_check.py
compares the keys on the page with those pinned in sites/oja/environments.json and checks receipts that already
exist. PAGE_LIVE=<file> takes the keys from a file; the harness rehearses this mode with PAGE_REHEARSE=1.

BROWSERS="chromium firefox" by default. Nothing is injected: the page and its files come from the Worker with the
headers they really have. Playwright answers for the arbiter only where a case needs an answer it wouldn't give
(unreachable, a rewound log, another receipt), and page_check says so in the case's name.
"""
import json
import os
import re
import sys
import threading
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ["ARBITER_URL"].rstrip("/")
LIVE = os.environ.get("PAGE_LIVE")
FX = {} if LIVE else json.load(open(os.environ["PAGE_FIXTURES"]))
BROWSERS = os.environ.get("BROWSERS", "chromium firefox").split()
CONTROLS = os.environ.get("PAGE_CONTROLS") == "1"
ONLY = os.environ.get("PAGE_ONLY", "")  # part of a case's name
CASE_LIMIT = 40  # seconds; some browser questions have no time limit of their own
OUT = sys.argv[1] if len(sys.argv) > 1 else None
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; "
       "object-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'")
LISTEN = """window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`));"""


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
        self.browser, self.deal, self.alter = browser, deal, alter
        self.context = browser.new_context(viewport={"width": 1100, "height": 900}, reduced_motion="reduce")
        self.context.add_init_script(LISTEN)

    def open(self, routes=None, wait=True):
        page = self.context.new_page()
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
        page.locator("#text").fill(record if isinstance(record, str) else json.dumps(record))
        page.get_by_role("button", name="Check", exact=True).click()
        return page.locator("#result")

    def clean(self, page):
        assert page.problems == [], page.problems
        found = page.evaluate("window.__csp")
        assert found == [], f"CSP violations: {found}"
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
    for f in ("page.js", "verify.js", "page.css", "page.html", "favicon.svg"):
        got = page.request.get(f"{BASE}/ui/{f}")
        assert got.status == 200 and got.headers["content-security-policy"] == CSP, f
    expect(page.get_by_role("heading", level=1)).to_be_visible()
    if OUT:
        page.screenshot(path=f"{OUT}/arbiter-page-{r.browser.browser_type.name}.png", full_page=True)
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
    page.locator("#rid").fill(f"  {got['receipt_id']} ")
    page.locator("#rid").press("Enter")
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
    for text, reason in (("", "empty"), ("hello", "not JSON"), ("x" * 70_000, "64 KB")):
        box = r.paste(page, text)
        expect(box).to_contain_text(reason)
        expect(box).to_have_attribute("data-verdict", "unchecked")
    before = len(page.seen)
    for bad in ("rct_short", "../v1/catalog", "rct_AAAAAAAAAAAAAAAA/x"):
        page.locator("#rid").fill(bad)
        page.locator("#rid").press("Enter")
        expect(page.locator("#result")).to_contain_text("A receipt number is rct_")
    assert len(page.seen) == before, f"a malformed number was requested: {page.seen[before:]}"
    page.locator("#rid").fill("rct_AAAAAAAAAAAAAAAA")
    page.locator("#rid").press("Enter")
    expect(page.locator("#result")).to_contain_text("no such record")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "unchecked")
    r.clean(page)


def hostile_title(r):
    page = r.open()
    box = r.paste(page, FX["hostile"]["record"])
    expect(box).to_have_attribute("data-verdict", "valid")
    expect(box).to_contain_text(FX["hostile"]["title"])
    assert page.locator("#result img, #result script, #result a").count() == 0, "the title became HTML"
    assert page.evaluate("window.__pwned") is None
    r.clean(page)


def nothing_sent(r):
    page = r.open()
    before = len(page.seen)
    expect(r.paste(page, r.deal)).to_have_attribute("data-verdict", "valid")
    page.wait_for_timeout(200)
    assert page.seen[before:] == [], f"checking a pasted receipt made requests: {page.seen[before:]}"
    paths = sorted({u.removeprefix(BASE) for _, u, _ in page.seen})
    allowed = {"/", "/.well-known/jwks.json", "/v1/audit/checkpoint", "/ui/page.js", "/ui/page.css", "/ui/verify.js", "/ui/favicon.svg"}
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
    page.locator("#rid").fill("rct_AAAAAAAAAAAAAAAA")
    page.locator("#rid").press("Enter")
    expect(page.locator("#result")).to_contain_text("Not the receipt you asked for")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "invalid")
    r.clean(page)


def newest_check_wins(r):
    held = []
    page = r.open({f"/v1/receipts/{r.deal['receipt']['receipt_id']}": lambda route: held.append(route)})
    page.locator("#rid").fill(r.deal["receipt"]["receipt_id"])
    page.locator("#rid").press("Enter")
    expect(page.locator("#result")).to_have_attribute("data-verdict", "working")
    expect(r.paste(page, FX["altered"])).to_have_attribute("data-verdict", "invalid")
    held[0].fulfill(content_type="application/json", body=json.dumps(r.deal))
    expect(page.get_by_role("button", name="Fetch and check")).to_be_enabled()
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
    page.on("request", lambda q: seen.append(q.url.removeprefix(BASE)))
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
    assert unnamed == 0
    assert page.locator("#result").get_attribute("role") == "status"
    if OUT:
        page.screenshot(path=f"{OUT}/arbiter-page-{r.browser.browser_type.name}-340.png", full_page=True)
    r.clean(page)


CASES = [served, keys_shown, receipt_by_number, four_currencies_and_version_1, refused, not_checked, hostile_title, nothing_sent, checkpoint_real,
         checkpoint_states_mocked, arbiter_down_mocked, another_receipt_mocked, newest_check_wins, policy_blocks, not_framed, small_screen_and_keyboard]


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
        page.locator("#rid").fill(got["receipt_id"])
        page.locator("#rid").press("Enter")
        box = page.locator("#result")
        expect(box).to_contain_text(f"{got['receipt_id']} (version {got['version']})")
        expect(box).to_have_attribute("data-verdict", "valid")
        expect(box).to_contain_text(record["key_id"])
        shown = page.locator("body").inner_text()
        assert got["mandate_id"] not in shown and got["offer_id"] not in shown
        print(f"    {got['receipt_id']}: {box.locator('dd').nth(4).inner_text()}, key {record['key_id']}")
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


def small_screen(r):
    page = r.open()
    page.set_viewport_size({"width": 340, "height": 700})
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"the page scrolls sideways by {wide}px at 340px"
    r.clean(page)


LIVE_CASES = [served, live_keys, live_receipts, live_altered, nothing_sent, checkpoint_real, policy_blocks, not_framed, small_screen]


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
def change(path, *edits, csp=True):
    def alter(page):
        def go(route):
            got = route.fetch()
            text = got.text()
            for a, b in edits:
                assert text.count(a) == 1, f"control is stale: {a!r}"
                text = text.replace(a, b)
            headers = {k: v for k, v in got.headers.items() if csp or k != "content-security-policy"}
            route.fulfill(status=got.status, headers=headers, body=text)
        page.route(BASE + path, go)
    return alter


CONTROL_CASES = [
    ("the signature result is ignored", refused, change("/ui/verify.js", ("if (good !== true) return", "if (false) return"))),
    ("the page is served without its policy", policy_blocks, change("/", csp=False)),
    ("another site may frame the page", not_framed, change("/", csp=False)),
    ("a pasted receipt is sent to the server", nothing_sent, change("/ui/page.js", ("const text = $(\"text\").value;", "const text = $(\"text\").value; fetch('/v1/receipts/verify', { method: 'POST', body: text });"))),
    ("the answer's receipt number isn't compared", another_receipt_mocked, change("/ui/page.js", ("if (id !== undefined && v.facts.receipt_id !== id)", "if (false)"))),
    ("a rewound log isn't mentioned", checkpoint_states_mocked, change("/ui/page.js", ("if (status !== \"ok\")", "if (false)"))),
    ("an old answer replaces a newer one", newest_check_wins, change("/ui/page.js", ("if (mine !== turn) return;", ""))),
    ("an unreachable arbiter reads as not valid", arbiter_down_mocked, change("/ui/page.js", ("show(\"unchecked\", \"Not checked\"", "show(\"invalid\", \"Not valid\""))),
]


def too_slow(what):
    print(f"  FAIL {what}: no answer in {CASE_LIMIT} s; stopping here", flush=True)
    os._exit(1)


def main():
    if LIVE:
        assert not CONTROLS, "controls are for a local arbiter"
        deal = live_setup()
    else:
        deal = real_deal()
        if os.environ.get("RECEIPT_ID_OUT"):
            with open(os.environ["RECEIPT_ID_OUT"], "w") as f:
                f.write(deal["receipt"]["receipt_id"])
        # The cron as Cloudflare would run it at 02:00 UTC, so the page has a real checkpoint to verify.
        with urllib.request.urlopen(f"{BASE}/cdn-cgi/handler/scheduled", timeout=20) as x:
            assert x.status == 200
    assert call("GET", "/v1/audit/checkpoint")["checkpoint"], "there is no checkpoint"
    bad = total = 0
    with sync_playwright() as p:
        for name in BROWSERS:
            browser = getattr(p, name).launch()
            jobs = [(what, case, alter) for what, case, alter in CONTROL_CASES] if CONTROLS else [(c.__name__.replace("_", " "), c, None) for c in (LIVE_CASES if LIVE else CASES)]
            jobs = [j for j in jobs if ONLY in j[0]]
            assert jobs, f"no case is called {ONLY!r}"
            total += len(jobs)
            for what, case, alter in jobs:
                r = Run(browser, deal, alter)
                r.context.set_default_timeout(8_000)
                expect.set_options(timeout=2_500 if CONTROLS else 8_000)
                start = time.monotonic()
                watchdog = threading.Timer(CASE_LIMIT, too_slow, [f"{name}: {what}"])
                watchdog.daemon = True
                watchdog.start()
                try:
                    case(r)
                    failed = None
                except Exception as e:  # noqa: BLE001: any failure is reported, and counts
                    failed = str(e).strip().splitlines()[0][:220]
                finally:
                    r.context.close()
                    watchdog.cancel()
                if CONTROLS and failed and "control is stale" in failed:
                    bad += 1
                    print(f"  STALE    {name}: {what}: {failed}")
                elif CONTROLS:
                    bad += failed is None
                    print(f"  {'NOTICED ' if failed else 'MISSED  '} {name}: {what}" + (f": {failed}" if failed else ""))
                else:
                    bad += failed is not None
                    print(f"  {'FAIL' if failed else 'ok  '} {name}: {what} ({time.monotonic() - start:.1f} s)" + (f": {failed}" if failed else ""))
            browser.close()
    label = "PAGE CONTROLS" if CONTROLS else "LIVE PAGE CHECK" if LIVE else "PAGE CHECK"
    print(f"{label} {'OK' if not bad else 'FAILED'}: {total - bad} of {total}")
    sys.exit(1 if bad else 0)


main()
