"""Automated in place of the human screen-reader pass (owner, 29 Dec 2026): Oja and the arbiter's page, by keyboard,
with every change of a live region recorded. A scripted model, no real key; one simulated deal per browser.

  REPO=<checkout> SITE_URL=… ARBITER_URL=… BROWSER=chromium|firefox [LIVE=1] [OUT=result.json] python3 a11y_live_check.py
LIVE=1: a deployed site. The scripted model (fake-llm.mjs on :8799) answers for api.otari.ai, inside the browser.
QUIET: seconds to listen after the offers and after the receipt (65). PART=oja|arbiter for one part. CONTROL=<n>: break one thing.
"""
import json, os, random, re, sys, time
sys.path.insert(0, os.path.join(os.environ["REPO"], "design/tests"))
import page_checks as design  # noqa: E402
from playwright.sync_api import sync_playwright, expect  # noqa: E402

SITE, ARBITER = os.environ["SITE_URL"].rstrip("/"), os.environ["ARBITER_URL"].rstrip("/")
NAME, LIVE, QUIET = os.environ["BROWSER"], os.environ.get("LIVE") == "1", int(os.environ.get("QUIET", "65"))
PART, CONTROL = os.environ.get("PART", "oja arbiter").split(), os.environ.get("CONTROL")
KEY = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [{"id": "t", "name": "Test LLM", "key": "test-key", "model": "fake-1",
       "router": "https://api.otari.ai/v1" if LIVE else "http://127.0.0.1:8799", "runner": False, "updatedAt": ""}]}
ITEM, PRICE = {"chromium": ("garri-ijebu-50kg", 54_000), "firefox": ("beans-oloyin-50kg", 118_000)}[NAME]
HOURS = int(os.environ.get("HOURS", random.randint(100, 2160)))
results, facts = [], {"browser": NAME, "site": SITE, "arbiter": ARBITER, "hours": HOURS}

def check(ok, what, detail=""):
    results.append({"ok": bool(ok), "what": what, "detail": str(detail)})
    print(f"  {'ok  ' if ok else 'FAIL'} {NAME}: {what}" + (f" | {detail}" if detail != "" else ""), flush=True)
    return ok

# Every change inside, of, or that brings a live region: when, which one, how polite, whether it can be heard, its text after the change.
RECORD = r"""() => { const LIVE = '[aria-live], [role=status], [role=alert], [role=log], [role=timer], [role=marquee], output'; window.__live = [];
  const polite = (r) => r.getAttribute('aria-live') || ({ alert: 'assertive', timer: 'off', marquee: 'off' })[r.getAttribute('role')] || 'polite';
  const name = (r) => r.id ? '#' + r.id : r.tagName.toLowerCase() + (r.className ? '.' + r.className : '');
  new MutationObserver((all) => { const at = new Map(), add = (r, how) => { if (r) at.set(r, (at.get(r) || new Set()).add(how)); };
    for (const m of all) { const e = m.target.nodeType === 1 ? m.target : m.target.parentElement; add(e?.closest(LIVE), m.type + (m.attributeName ? ':' + m.attributeName : ''));
      for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(LIVE)) add(n, 'inserted'); for (const r of n.querySelectorAll(LIVE)) add(r, 'inserted'); } }
    for (const [r, how] of at) window.__live.push({ t: performance.now(), region: name(r), polite: polite(r), how: [...how].join(','),
      heard: r.isConnected && polite(r) !== 'off' && r.checkVisibility() && !r.closest('[aria-hidden=true]'), text: r.textContent.replace(/\s+/g, ' ').trim() });
  }).observe(document, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-live', 'role', 'hidden', 'aria-hidden', 'aria-label'] }); }"""
def take(page):
    """All changes since the last time, and those of them that a screen reader would speak."""
    all_ = page.evaluate("window.__live.splice(0)")
    return all_, [c for c in all_ if c["heard"] and c["text"]]

def names(page, where):
    """Every visible button and link has an accessible name (Playwright's computation; in Chromium also the browser's own tree)."""
    controls = page.locator("a[href], button, summary, [role=button], [role=link], input[type=submit], input[type=button]").filter(visible=True)
    n, bad = controls.count(), []
    for i in range(n):
        try: expect(controls.nth(i)).to_have_accessible_name(re.compile(r"\S"), timeout=1_000)
        except AssertionError: bad.append(controls.nth(i).evaluate("(e) => e.outerHTML.slice(0, 120)"))
    check(n > 0 and not bad, f"names, {where}: each of {n} buttons and links has one", bad or "")
    if NAME == "chromium":
        tree = page.context.new_cdp_session(page).send("Accessibility.getFullAXTree")["nodes"]
        seen = [x for x in tree if not x.get("ignored") and x.get("role", {}).get("value") in ("button", "link", "DisclosureTriangle")]
        none = [x["role"]["value"] for x in seen if not str(x.get("name", {}).get("value", "")).strip()]
        check(seen and not none, f"names, {where}: Chromium's own accessibility tree, {len(seen)} buttons and links", none or "")

FROM_TOP = "() => { scrollTo({ top: 0, behavior: 'instant' }); const b = document.body; b.tabIndex = -1; b.focus({ preventScroll: true }); b.removeAttribute('tabindex'); }"
def walk(page, where):
    page.evaluate(FROM_TOP)
    try: check(True, f"keyboard, {where}: Tab reaches every control, each with a visible focus", f"{design.keyboard_walk(page, where)} controls")
    except AssertionError as e: check(False, f"keyboard, {where}", str(e)[:300])
ACTIVE = "() => { const e = document.activeElement; return { tag: e.tagName, text: e.textContent.trim().slice(0, 40), id: e.id, dialog: e.closest('dialog')?.id ?? null }; }"

# What is broken, the check that must then fail, the change.
CONTROLS = [
    ("the list of offers is a live region too", "exactly one announcement", "/", ('<div id="negotiations">', '<div id="negotiations" aria-live="polite">')),
    ("the news is said again at every look", "nothing is repeated", "/js/news.js", ("!this.#told.has(id) && this.#told.add(id)", "true")),
    ("the news isn't a live region", "exactly one announcement", "/", ('<p id="news" role="status">', '<p id="news">')),
    ("the news leaves out the price", "names the number of offers and the best price", "/js/news.js", ("Best: ${formatAmount(best.total, best.currency)} from", "Best offer from")),
    ("the box has no name", "the box has an accessible name", "/", (' aria-labelledby="confirm-title"', "")),
    ("the box opens without the focus", "the focus moves into the box", "/js/app.js", ("dlg.showModal();", 'dlg.setAttribute("open", "");')),
    ("a link has no name", "names, Oja's market", "/", ('<a class="btn" href="#haggle">Name your maximum</a>', '<a class="btn" href="#haggle"></a>')),
    ("the keyboard can't reach a link", "keyboard, Oja's market", "/", ('<a class="btn" href="#haggle">', '<a class="btn" tabindex="-1" href="#haggle">')),
    ("focus can't be seen", "keyboard, Oja's market", "/styles.css", (":focus-visible{outline:3px solid var(--ring);outline-offset:2px}", ":focus-visible{outline:none}")),
]

def oja(browser):
    alter = None
    if CONTROL is not None:
        _, _, path, edit = CONTROLS[int(CONTROL)]
        alter = design.change(SITE, path, edit)
    v = design.Visit(browser, alter, SITE, None, [f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(KEY))});"])
    model = []
    def scripted(route):
        model.append(route.request.url)
        route.fulfill(response=route.fetch(url="http://127.0.0.1:8799" + re.sub(r"^https://[^/]+", "", route.request.url)))
    real_open = browser.new_context
    def with_model(**k):
        c = real_open(**k)
        if LIVE: c.route("https://api.otari.ai/**", scripted)
        return c
    browser.new_context = with_model
    def market():
        page = v.open("/", motion="no-preference")
        expect(page.locator(".item-card").first).to_be_visible(timeout=20_000)
        expect(page.locator("#checkpoint-status")).not_to_contain_text("Checking", timeout=20_000)
        expect(page.locator("#assistant-status")).to_contain_text("connected", timeout=20_000)
        return page
    page = market()
    walk(page, "Oja's market"); names(page, "Oja's market")
    for part in (".ns-settings", ".ns-settings-advanced"): page.locator(f"{part} > summary").first.click()
    walk(page, "Oja's market, the chat's settings open"); names(page, "Oja's market, the chat's settings open")
    v.done(page, "Oja's market")
    page = v.open("/vendor.html"); expect(page.locator("#arbiter-health")).to_contain_text("Arbiter healthy", timeout=20_000)
    walk(page, "Oja's seller page"); names(page, "Oja's seller page"); v.done(page, "Oja's seller page")

    # 1. Ask for offers, then listen.
    page = market()
    page.select_option("#h-sku", ITEM); page.fill("#h-hours", str(HOURS)); page.fill("#h-max", str(PRICE))
    page.wait_for_timeout(1_000)
    page.evaluate(RECORD)
    page.focus("#h-max"); page.keyboard.press("Tab")
    assert page.evaluate(ACTIVE)["text"] == "Seal and negotiate", page.evaluate(ACTIVE)
    asked = page.evaluate("performance.now()"); page.keyboard.press("Enter")
    try: expect(page.locator(".offers button").first).to_be_visible(timeout=20_000)
    except AssertionError: raise AssertionError(f"no offers; the page says: {page.locator('#flash').inner_text()}")
    offered = page.evaluate("performance.now()")
    page.wait_for_timeout(QUIET * 1000)
    rows = page.locator(".offers li"); n = rows.count(); first = rows.first.inner_text().replace("\n", " ")
    seller, best = rows.first.locator("strong").inner_text(), re.search(r"₦[\d,]+", first).group(0)
    changes, heard = take(page)
    facts["asking"] = {"offers": n, "best": best, "seller": seller, "asked_ms": round(asked), "offers_ms": round(offered), "listened_s": QUIET, "changes": changes}
    said = [c for c in heard if re.search(r"offer", c["text"], re.I)]
    check(len(said) >= 1 and len([c for c in heard if c["t"] <= offered + 2_000]) == 1, "exactly one announcement when the offers appear", [f"{round((c['t'] - offered) / 1000, 1)} s {c['region']}: {c['text']}" for c in heard if c["t"] <= offered + 2_000])
    check(said and re.match(rf"{n} offers? for ", said[0]["text"]) and best in said[0]["text"] and seller in said[0]["text"], "it names the number of offers and the best price", f"{n} offers, best {best} from {seller}")
    late = [c for c in changes if c["t"] > offered + 2_000]
    check(late == [], f"nothing is repeated or said for {QUIET} s; no live region changes at all", [f"+{round((c['t'] - offered) / 1000, 1)} s {c['region']} ({c['how']}): {c['text'][:90]}" for c in late])
    check(len(changes) == len(heard), "every change was one that is heard (nothing changed silently)", [f"{c['region']} {c['how']}" for c in changes if c not in heard] or "")
    names(page, "Oja with offers"); walk(page, "Oja with offers"); take(page)

    # 2. Accept by keyboard.
    page.locator(".offers button").first.focus(); page.keyboard.press("Enter")
    box = page.locator("#confirm"); expect(box).to_be_visible()
    try: expect(page.get_by_role("dialog")).to_have_accessible_name(re.compile(r"\S"), timeout=1_500); check(True, "the box has an accessible name", "Accept this offer?" if page.get_by_role("dialog", name="Accept this offer?").count() else "another name")
    except AssertionError as e: check(False, "the box has an accessible name", str(e).splitlines()[0])
    at = page.evaluate(ACTIVE); check(at["dialog"] == "confirm", "the focus moves into the box", at)
    ring = page.evaluate(design.FOCUSED); check(ring and ring["outline"] >= 2 and ring["seen"], "the focus in the box is visible", ring and {k: ring[k] for k in ("name", "outline", "seen")})
    names(page, "the box open")
    stops = []
    for _ in range(4):
        stops.append(page.evaluate(ACTIVE)); page.keyboard.press("Tab")
    check(all(s["dialog"] == "confirm" or s["tag"] == "BODY" for s in stops), "Tab stays inside the box", [s["text"] or s["tag"] for s in stops])
    for _ in range(4):
        if page.evaluate(ACTIVE)["text"] == "Accept and settle": break
        page.keyboard.press("Tab")
    at = page.evaluate(ACTIVE); assert at["text"] == "Accept and settle", f"the keyboard doesn't reach Accept and settle: {at}"
    quiet_box, _ = take(page); check(quiet_box == [], "the box changes no live region", quiet_box or "")
    pressed = page.evaluate("performance.now()"); page.keyboard.press("Enter")
    expect(page.locator(".receipt .badge").first).to_contain_text("Signature verified", timeout=20_000)
    after = page.evaluate(ACTIVE)
    page.wait_for_timeout(QUIET * 1000)
    changes, heard = take(page)
    receipt = page.locator(".receipt").first.inner_text().replace("\n", " ")
    facts["accepting"] = {"receipt": re.search(r"rct_[\w-]+", receipt).group(0), "text": receipt, "listened_s": QUIET, "focus_after": after, "changes": changes}
    check(len(heard) == 1 and heard[0]["text"].startswith("Deal: ") and best in heard[0]["text"] and seller in heard[0]["text"], f"the receipt is announced once, also after {QUIET} s", [f"+{round((c['t'] - pressed) / 1000, 1)} s {c['region']}: {c['text']}" for c in heard])
    # Can the keyboard get to the receipt? By Tab, and by scrolling with the keys.
    page.evaluate(FROM_TOP); inside, count = [], 0
    for _ in range(page.evaluate(design.REACHABLE) + 3):
        page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))"); page.keyboard.press("Tab")
        e = page.evaluate("() => { const e = document.activeElement; return e === document.body ? null : { name: e.textContent.trim().slice(0, 40), receipt: !!e.closest('.receipt') || !!e.closest('#receipts') }; }")
        if e is None: break
        count += 1; inside += [e["name"]] if e["receipt"] else []
    page.evaluate(FROM_TOP); seen_by_keys = False
    for _ in range(40):
        page.keyboard.press("PageDown"); page.wait_for_timeout(250)
        if page.locator(".receipt").first.evaluate("(e) => { const q = e.getBoundingClientRect(); return q.top >= 0 && q.bottom <= innerHeight; }"): seen_by_keys = True; break
    facts["reach"] = {"tab_stops_in_receipt": inside, "tab_stops_seen": count, "page_down_brings_it_into_view": seen_by_keys}
    check(inside, "the receipt can be reached with Tab", f"{len(inside)} of {count} Tab stops are in the receipt; after confirming, the focus is on {after['tag']} {after['text']!r}")
    check(seen_by_keys, "the receipt can be brought into view with the keyboard (Page Down)")
    names(page, "Oja with a receipt"); walk(page, "Oja with a receipt")
    check(page.problems == [] and page.evaluate("window.__csp") == [], "no page error, no policy violation", page.problems or "")
    facts["model_calls_answered_locally"] = len(model); v.close(); browser.new_context = real_open

def arbiter(browser):
    v = design.Visit(browser, None, ARBITER)
    page = v.open("/")
    for part in ("#key-list", "#checkpoint", "#mechanism"): expect(page.locator(part)).not_to_contain_text("loading", timeout=20_000)
    walk(page, "the arbiter's page"); names(page, "the arbiter's page")
    page.set_viewport_size({"width": 390, "height": 844}); walk(page, "the arbiter's page, 390 px")
    v.done(page, "the arbiter's page")

with sync_playwright() as p:
    browser = getattr(p, NAME).launch(); facts["version"] = browser.version
    for part, run in (("oja", oja), ("arbiter", arbiter)):
        if part not in PART: continue
        try: run(browser)
        except Exception as e: check(False, f"{part}: stopped", (str(e).strip().splitlines() or [repr(e)])[0][:300])
    browser.close()
bad = [r for r in results if not r["ok"]]
if os.environ.get("OUT"): json.dump({"facts": facts, "results": results}, open(os.environ["OUT"], "w"), indent=1, ensure_ascii=False)
if CONTROL is not None:
    what, want = CONTROLS[int(CONTROL)][:2]; hit = [r["what"] for r in bad if want in r["what"]]
    print(f"{'NOTICED' if hit else 'MISSED '} {NAME}: {what} -> {hit or [r['what'] for r in bad]}"); sys.exit(0 if hit else 1)
print(f"A11Y {NAME} {facts['version']}: {len(results) - len(bad)} of {len(results)} passed"); sys.exit(1 if bad else 0)
