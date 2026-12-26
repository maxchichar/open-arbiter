"""The page of docs/quickstart.md section 4, in real browsers: another site that uses the arbiter.

    node arbiter/scripts/worker-harness.mjs --port 8787 quickstart     (starts the Worker with the demo sellers)
    PAGE_CONTROLS=1 ...                                               (breaks the page on purpose; each must be noticed)
    PAGE_ONLY="refused" ...                                           (one case)

The files come out of the document, unchanged, and are served with the document's own command. The harness's arbiter is at the
address that the document names. Playwright answers for the arbiter only where a case needs it to be silent.
"""
import itertools
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "design/tests"))
import page_checks as design  # noqa: E402

DOC = (ROOT / "docs/quickstart.md").read_text()
BLOCKS = {name: code for name, code in re.findall(r"^```\w+ ([\w.-]+)\n(.*?)^```$", DOC, re.M | re.S)}
ARBITER = "http://127.0.0.1:8787"
BROWSERS = os.environ.get("BROWSERS", "chromium firefox webkit").split()
CONTROLS = os.environ.get("PAGE_CONTROLS") == "1"
OUT = sys.argv[1] if len(sys.argv) > 1 else None
for needed in ("index.html", "shop.js", "serve"):
    if needed not in BLOCKS:
        sys.exit(f"QUICKSTART CHECK FAILED: docs/quickstart.md has no block called {needed}")
BASE = re.search(r"open `(http://[^`]+?)/`", DOC).group(1)
BAGS = itertools.count(1)  # the same terms can't be asked twice from one address, so each question has its own number of bags


class Visit(design.Visit):
    """A visit that notes every request the page makes."""

    def __init__(self, browser, alter):
        super().__init__(browser, alter, BASE, OUT)
        self.sent = []

    def open(self, base=BASE, **options):
        self.base, self.sent = base, []
        page = super().open("/about-to-open.txt", **options)  # an address with nothing at it, to listen from the first request on
        page.on("request", lambda r: self.sent.append((r.method, r.url, r.headers, r.post_data or "")))
        page.goto(base + "/")
        return page

    def reached(self, end):
        return [s for s in self.sent if s[1].startswith(ARBITER) and s[1].endswith(end) and s[0] == "POST"]


def ask(page, bags, most):
    page.get_by_label("Bags").fill(str(bags))
    page.get_by_label("The most I will pay").fill(str(most))
    page.get_by_role("button", name="Ask for a price").click()


def said(page):
    return page.get_by_role("status")


def buy(page):
    return page.get_by_role("button", name=re.compile("^Buy"))


def a_person_buys_and_gets_a_valid_receipt(v):
    page, bags = v.open(), next(BAGS)
    expect(buy(page)).to_have_count(0)
    ask(page, bags, bags * 88_000)
    expect(said(page)).to_have_text(re.compile(rf"offers {bags} for NGN [\d,.]+\.$"))
    price = re.search(r"NGN [\d,.]+\d", said(page).inner_text()).group(0)
    expect(buy(page)).to_have_text(f"Buy {bags} for {price}")
    page.wait_for_timeout(300)
    assert v.reached("/accept") == [], "something was bought before the person clicked"
    design.axe(page, "an offer")
    design.fits(page, "an offer")
    buy(page).dblclick()
    expect(said(page)).to_have_text(re.compile(r"^Receipt rct_[\w-]{16}: valid\. This is a demo: no money moved\.$"))
    assert len(v.reached("/accept")) == 1, f"one click bought {len(v.reached('/accept'))} times"
    receipt = json.load(urllib.request.urlopen(f"{ARBITER}/v1/receipts/{re.search(r'rct_[^:]+', said(page).inner_text()).group(0)}", timeout=10))["receipt"]
    assert receipt["item"]["quantity"] == bags and f"NGN {receipt['total_minor'] / 100:,.0f}" == price.removesuffix(".00"), f"the page said {price}, the receipt {receipt['total_minor']}"
    # What left the page, and what stayed on it.
    others = sorted({u for _, u, _, _ in v.sent if not u.startswith((BASE + "/", ARBITER + "/"))})
    assert others == [], f"it called {others}"
    secrets = {h["authorization"].removeprefix("Bearer ") for _, _, h, _ in v.sent if "authorization" in h}
    assert len(secrets) == 1, "every call for this purchase uses one secret"
    kept = page.evaluate("document.documentElement.outerHTML + JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + document.cookie + location.href")
    assert not any(s in kept for s in secrets), "the buyer's secret is on the page"
    assert str(bags * 88_000) not in page.url, "the maximum is in the address"
    v.done(page, "a purchase", "quickstart")


def the_same_from_another_site_by_keyboard(v):
    page, bags = v.open("http://localhost:" + BASE.rsplit(":", 1)[1]), next(BAGS)
    page.get_by_label("Bags").focus()
    page.keyboard.press("ControlOrMeta+A")
    page.keyboard.type(str(bags))
    page.keyboard.press("Tab")
    page.keyboard.type(str(bags * 88_000))
    page.keyboard.press("Enter")
    expect(buy(page)).to_be_visible()
    for _ in range(2):  # past "Ask for a price", to the button that buys
        page.keyboard.press("Tab")
    expect(buy(page)).to_be_focused()
    page.keyboard.press("Enter")
    expect(said(page)).to_have_text(re.compile(": valid"))
    v.done(page, "by keyboard")


def refused_and_no_agreement_are_said(v):
    page, bags = v.open(), next(BAGS)
    ask(page, bags, bags * 20_000)
    expect(said(page)).to_have_text(re.compile("no agreement|no seller", re.I))
    expect(buy(page)).to_have_count(0)
    ask(page, bags, bags * 88_000)  # the same terms with more money
    expect(said(page)).to_have_text(re.compile("already negotiated", re.I))
    expect(buy(page)).to_have_count(0)
    assert v.reached("/accept") == []
    v.done(page, "a refusal")


def a_new_question_takes_the_old_offer_away(v):
    page, bags, more = v.open(), next(BAGS), next(BAGS)
    ask(page, bags, bags * 88_000)
    expect(buy(page)).to_be_visible()
    page.route(f"{ARBITER}/**", lambda r: r.abort())
    ask(page, more, more * 88_000)
    expect(said(page)).to_have_text(re.compile("No answer|could not be reached"))
    expect(buy(page)).to_have_count(0)
    v.done(page, "a new question")


def no_answer_to_the_purchase_is_not_called_a_failure(v):
    page, bags = v.open(), next(BAGS)
    ask(page, bags, bags * 88_000)
    expect(buy(page)).to_be_visible()
    page.route(f"{ARBITER}/v1/offers/**", lambda r: r.abort())
    buy(page).click()
    expect(said(page)).to_have_text(re.compile("may have bought it"))
    expect(buy(page)).to_have_count(0)
    v.done(page, "no answer")


CASES = [a_person_buys_and_gets_a_valid_receipt, the_same_from_another_site_by_keyboard, refused_and_no_agreement_are_said,
         a_new_question_takes_the_old_offer_away, no_answer_to_the_purchase_is_not_called_a_failure]


def broken(path, *edits):
    return design.change(BASE, path, *edits)


CLICK = 'at("accept").addEventListener("click", async () => {\n  at("accept").hidden = true; // one click, one purchase\n'
CONTROL_CASES = [  # (what is broken, what the check must then say, the case, the change)
    ("the policy without the arbiter's address", "to have text 're.compile('offers", CASES[0], broken("/", (f"connect-src {ARBITER}; ", ""))),
    ("it buys by itself", "before the person clicked", CASES[0], broken("/shop.js", ('  at("accept").hidden = false;\n', '  at("accept").hidden = false;\n  arbiter.accept(offer.offer_id);\n'))),
    ("the button stays after a click", "one click bought 2 times", CASES[0], broken("/shop.js", (CLICK, 'at("accept").addEventListener("click", async () => {\n'))),
    ("the button names another price", "to have text 'Buy ", CASES[0], broken("/shop.js", ("= `Buy ${offer.quantity} for ${price}`", "= `Buy ${offer.quantity} for ${offer.currency} ${offer.list_total}`"))),
    ("a page that doesn't say its language", "html-has-lang", CASES[0], broken("/", ('<html lang="en">', "<html>"))),
    ("the old offer stays", "to have count '0'", CASES[3], broken("/shop.js", ('  offer = null;\n  at("accept").hidden = true;\n', ""))),
    ("a lost answer called a failure", "may have bought", CASES[4], broken("/shop.js", ("You may have bought it, so don't buy it again yet.", "It failed. Try again."))),
    ("refusals not said", "already negotiated", CASES[2], broken("/shop.js", ("  if (!asked.ok) return say(asked.reason);\n", "  if (!asked.ok) return;\n"))),
]


def serve():
    """The document's files in a folder of their own, served as the document says."""
    folder = Path(tempfile.mkdtemp(prefix="quickstart-site-"))
    for name in ("index.html", "shop.js"):
        (folder / name).write_text(BLOCKS[name])
    shutil.copy(ROOT / "sites/oja/js/arbiter-client.js", folder)
    server = subprocess.Popen(shlex.split(BLOCKS["serve"].strip()), cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/", timeout=2)
            return folder, server
        except OSError:
            time.sleep(0.1)
    server.terminate()
    sys.exit(f"QUICKSTART CHECK FAILED: `{BLOCKS['serve'].strip()}` did not answer at {BASE}/")


def restock():
    """Enough rice for every case. The harness's arbiter is thrown away afterwards."""
    key = json.load(open(os.environ["SEED_KEYS"]))["tundolari-foodstuff"]["api_key"]
    def call(method, body=None):
        req = urllib.request.Request(f"{ARBITER}/v1/listings", method=method, data=body and json.dumps(body).encode(), headers={"content-type": "application/json", "authorization": f"Bearer {key}"})
        return json.load(urllib.request.urlopen(req, timeout=10))
    rice = next(x for x in call("GET")["listings"] if x["sku"] == "rice-50kg")
    call("PUT", {**{k: rice[k] for k in ("sku", "title", "unit", "currency", "ask_cents", "floor_cents", "delivery_hours")}, "stock": 9_999})


restock()
folder, server = serve()
try:
    bad = design.run("QUICKSTART PAGE", BROWSERS, CASES, Visit, CONTROL_CASES if CONTROLS else None, os.environ.get("PAGE_ONLY", ""))
finally:
    server.terminate()
    shutil.rmtree(folder)
sys.exit(1 if bad else 0)
