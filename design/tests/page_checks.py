"""What every page of the three sites must hold in a real browser (docs/rpi/design-overhaul/plan.md §8).

Used by arbiter/test/page_check.py and the sites' design checks, in Chromium, Firefox and WebKit. Each function
takes an open Playwright page and raises AssertionError with the reason. Nothing here changes a page's policy.
"""
import os
import re
import sys
import threading
import time
from playwright.sync_api import sync_playwright, expect

HERE = os.path.dirname(os.path.abspath(__file__))
AXE = open(os.path.join(HERE, "../../node_modules/axe-core/axe.min.js")).read()  # a development dependency; never on a page
LISTEN = """window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`));"""

RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]


def no_violations(page, where):
    found = page.evaluate("window.__csp")
    assert found == [], f"{where}: policy violations: {found}"


def picture(page, folder, name, full_page=True):
    """Call it after no_violations: in WebKit, Playwright's own screenshot adds a <style> that the policy refuses."""
    if folder:
        page.screenshot(path=f"{folder}/{name}.png", full_page=full_page)


# Firefox 159 (Playwright's build) ends a page with a segmentation fault when a script reads ariaLabelledByElements on some
# pages, such as Oja after a deal, before its redesign too. axe reads it; no page of ours does. In the check only, Firefox gets
# a replacement that answers from the attribute.
LABELLED_BY = """() => Object.defineProperty(Element.prototype, 'ariaLabelledByElements', { configurable: true, get() {
  const ids = this.getAttribute('aria-labelledby'); return ids === null ? null : ids.split(/\\s+/).map((id) => document.getElementById(id)).filter(Boolean); } })"""


def axe(page, where, unsure_about=None):
    """0 findings from axe. What it can't decide fails too, unless it matches unsure_about (and is measured elsewhere)."""
    if page.context.browser.browser_type.name == "firefox":
        page.evaluate(LABELLED_BY)
    page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")  # else a sticky header covers what axe looks at
    page.wait_for_timeout(250)  # colours fade for 150 ms
    if not page.evaluate("'axe' in window"):
        page.evaluate(AXE)
    got = page.evaluate("""(rules) => axe.run(document, { runOnly: rules }).then((r) => ({
      bad: r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`),
      unsure: r.incomplete.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')}`)), passed: r.passes.length }))""", RULES)
    if any(".scroll" in u or "nth-child" in u for u in got["unsure"]) and page.locator(".scroll").count():
        # Cells outside a sideways-scrolling table's view can't be judged from here: scroll to its end and ask about it again.
        again = page.evaluate("""() => { for (const e of document.querySelectorAll('.scroll')) e.scrollLeft = e.scrollWidth;
          return axe.run('.scroll', { runOnly: { type: 'rule', values: ['color-contrast'] } }).then((r) => {
            const name = (v) => v.nodes.map((n) => `color-contrast ${n.target.join(' ')}`), out = { bad: r.violations.flatMap(name), sure: r.passes.flatMap(name) };
            for (const e of document.querySelectorAll('.scroll')) e.scrollLeft = 0; return out; }); }""")
        got["bad"] += again["bad"]
        got["unsure"] = [u for u in got["unsure"] if u not in again["sure"]]
    if got["unsure"] and page.locator("dialog[open]").count():
        # In a box that scrolls, its two buttons stay in view and lie over some of the text: scroll to its end and ask about that text again.
        again = page.evaluate("""() => { const d = document.querySelector('dialog[open]'), at = d.scrollTop; d.scrollTop = d.scrollHeight;
          return axe.run(d, { runOnly: { type: 'rule', values: ['color-contrast'] } }).then((r) => { d.scrollTop = at;
            const name = (v) => v.nodes.map((n) => `color-contrast ${n.target.join(' ')}`); return { bad: r.violations.flatMap(name), sure: r.passes.flatMap(name) }; }); }""")
        got["bad"] += again["bad"]
        got["unsure"] = [u for u in got["unsure"] if u not in again["sure"]]
    assert got["bad"] == [], f"{where}: {got['bad']}"
    assert got["passed"] >= 15, f"{where}: axe looked at too little ({got['passed']} rules)"
    left = [u for u in got["unsure"] if not (unsure_about and re.search(unsure_about, u))]
    assert left == [], f"{where}: axe can't decide {left}"


def long_chat_by_keyboard(page):
    """From the box where the visitor types, Shift+Tab goes to the conversation and the arrow keys scroll it. Each site's site.js
    asks for this, because Safari leaves a scrolling area out of the Tab order unless the page asks and the runtime doesn't."""
    top = "document.querySelector('#ns-msgs').scrollTop"
    page.evaluate("""() => { const m = document.querySelector('#ns-msgs'), last = [...m.querySelectorAll('.ns-msg')].at(-1);
      for (let i = 0; i < 40 && m.scrollHeight < m.clientHeight + 200; i++) m.append(last.cloneNode(true));
      m.scrollTo({ top: m.scrollHeight, behavior: 'instant' }); }""")
    before = page.evaluate(top)
    assert before > 0, "the conversation is too short to scroll: this checks nothing"
    page.focus("#ns-input")
    for _ in range(page.locator("#ns-msgs a").count() + 1):  # the links in the answers come first
        page.keyboard.press("Shift+Tab")
        if page.evaluate("document.activeElement.id") == "ns-msgs":
            break
    page.wait_for_timeout(100)
    assert page.evaluate("document.activeElement.id") == "ns-msgs", "the keyboard can't reach the conversation"
    assert page.evaluate(FOCUSED)["outline"] >= 2, "the conversation doesn't show that it has the focus"
    for _ in range(3):
        page.keyboard.press("ArrowUp")
    page.wait_for_timeout(500)
    assert page.evaluate(top) < before, "the arrow keys don't scroll the conversation"


FOCUSED = """(standIns) => { let e = document.activeElement; if (!e || e === document.body) return null;
  // A control that lies unseen under a drawing names the part of it that shows the focus: that part must be in view and on top, at its middle.
  const s = getComputedStyle(e), own = e, part = standIns?.[e.id]; if (part) e = document.querySelector(part);
  const q = part ? e.getBoundingClientRect() : e.getClientRects()[0] ?? e.getBoundingClientRect(), at = part ? [q.left + q.width / 2, q.top + q.height / 2] : [q.left + Math.min(q.width / 2, 12), q.top + Math.min(q.height / 2, 12)], top = document.elementFromPoint(...at);
  return { name: own.id || own.getAttribute('href') || own.textContent.trim().slice(0, 40), order: [...document.querySelectorAll('*')].indexOf(own), outline: s.outlineStyle !== 'none' ? parseFloat(s.outlineWidth) : 0,
    box: `top ${Math.round(q.top)}, bottom ${Math.round(q.bottom)} of ${innerHeight}, under it ${top?.tagName}.${top?.className}, page at ${Math.round(scrollY)}`,
    seen: q.top >= 0 && q.left >= 0 && top !== null && (e.contains(top) || top.contains(e)) }; }"""
# What Tab must reach: every control that is visible and enabled, also one that was taken out of the order by mistake; of a radio group only one.
REACHABLE = """() => [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex="0"]')].filter((e) =>
  !e.disabled && e.checkVisibility({ visibilityProperty: true }) && !(e.type === 'radio' && !e.checked)).length"""


def keyboard_walk(page, where, stand_ins=None):
    """Tab reaches every control in reading order, and each one shows its focus and is in view. stand_ins: the id of a control that
    can't be seen itself, and the part of the page that shows its focus."""
    want, steps = page.evaluate(REACHABLE), []
    for _ in range(want + 3):
        # Let the browser draw between presses, as it can for a real keyboard. With no gap at all, Firefox
        # sometimes drops a scroll to the focused control (5 of 77 walks; 0 of 179 with a frame between).
        page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.keyboard.press("Tab")
        f = page.evaluate(FOCUSED, stand_ins or {})
        for _ in range(20):  # WebKit scrolls to the control a moment later
            if f is None or f["seen"]:
                break
            page.wait_for_timeout(50)
            f = page.evaluate(FOCUSED, stand_ins or {})
        if f is None or (steps and f["order"] <= steps[-1]["order"]):
            break  # past the last one: the browser's own controls, or round to the start
        assert f["outline"] >= 2, f"{where}: no visible focus on {f['name']}"
        assert f["seen"], f"{where}: focus is on {f['name']}, which is out of view or covered ({f['box']})"
        steps.append(f)
    assert len(steps) == want, f"{where}: Tab reached {len(steps)} of {want}, the last was {steps[-1]['name'] if steps else None}"
    return len(steps)


def fits(page, where):
    """No sideways scrolling, and no text cut off or spilling out (but for text that is only for screen readers)."""
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"{where}: scrolls sideways by {wide}px"
    cut = page.evaluate("""[...document.querySelectorAll('h1, h2, h3, p, li, dt, dd, button, a.btn')].filter((e) => e.offsetParent && !e.closest('.scroll')
      && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).clipPath !== 'inset(50%)' && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 40))""")
    assert cut == [], f"{where}: text is cut off or spills out: {cut}"


# 320 px is also a 1280 px window at 400% zoom; 640 px is the same window at 200%.
SIZES = ((320, 640, "100%"), (640, 400, "100%"), (1280, 800, "200%"))


def set_text_size(page, size):
    page.evaluate(f"document.documentElement.style.fontSize = '{size}'")


def banner_in_view(page, where):
    for spot in ("0", "document.documentElement.scrollHeight / 2", "document.documentElement.scrollHeight"):
        page.evaluate(f"window.scrollTo({{ top: {spot}, behavior: 'instant' }})")
        shown = page.evaluate("""() => { const b = document.querySelector('.demo-banner'), q = b.getBoundingClientRect();
          return b.textContent === 'Demo: no real payment' && q.top >= 0 && q.bottom <= innerHeight && document.elementFromPoint(innerWidth / 2, (q.top + q.bottom) / 2) === b; }""")
        assert shown, f"{where}: the demo banner is out of view, scrolled to {spot}"


def fonts_loaded(page, families):
    page.evaluate("document.fonts.ready.then(() => 0)")
    got = page.evaluate("[...document.fonts].map((f) => `${f.family.replaceAll('\"', '')} ${f.status}`).sort()")
    assert got == sorted(f"{f} loaded" for f in families), f"fonts: {got}"


def badge(page, arbiter, where):
    """The two sites' badge: white in light and dark, with the seal, leading to the arbiter's page."""
    link = page.get_by_role("link", name="Prices by OpenArbiter")
    expect(link).to_be_visible()
    assert link.get_attribute("href") == arbiter + "/", f"{where}: the badge leads to {link.get_attribute('href')}"
    assert link.locator("img").evaluate("(i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width") == 48, f"{where}: the seal isn't drawn at 48 px"
    assert link.evaluate("(e) => getComputedStyle(e).backgroundColor") == "rgb(255, 255, 255)", f"{where}: the badge isn't white"


MOVING = "document.getAnimations().filter((a) => a.playState === 'running').length"


def still(page, where):
    """Nothing moves, and scrolling jumps, for a visitor who asked for less motion."""
    assert page.evaluate(MOVING) == 0, f"{where}: something moves for a visitor who asked for less motion"
    assert page.evaluate("getComputedStyle(document.documentElement).scrollBehavior") == "auto", f"{where}: scrolling glides"


def settles(page, where, within=1.5):
    """With motion allowed, everything that moves on arrival has stopped after `within` seconds."""
    end = time.monotonic() + within
    while time.monotonic() < end and page.evaluate(MOVING):
        page.wait_for_timeout(50)
    assert page.evaluate(MOVING) == 0, f"{where}: still moving after {within} s"


class Visit:
    """One case's visits to a site: every page gets a context of its own; page errors and policy violations are collected."""

    def __init__(self, browser, alter, base, out=None, scripts=()):
        self.browser, self.alter, self.base, self.out, self.scripts = browser, alter, base, out, scripts
        self.name, self.contexts = browser.browser_type.name, []

    def open(self, path="/", scheme="light", size=(1280, 800), motion="reduce", clock=False):
        """clock: the page's own clock can then be moved on with page.clock.run_for(ms)."""
        context = self.browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme, reduced_motion=motion)
        self.contexts.append(context)
        context.set_default_timeout(8_000)
        if self.alter and self.name == "chromium":
            # A page that Playwright answers for doesn't come from this machine in Chromium's eyes, which then blocks its calls to the local arbiter.
            context.grant_permissions(["local-network-access"], origin=self.base)
        for script in (LISTEN, *self.scripts):
            context.add_init_script(script)
        page = context.new_page()
        page.problems = []
        page.on("pageerror", lambda e: page.problems.append(f"page error: {e}"))
        if self.alter:
            self.alter(page)
        if clock:
            page.clock.install()
        page.goto(self.base + path)
        return page

    def done(self, page, where, name=None):
        assert page.problems == [], f"{where}: {page.problems}"
        no_violations(page, where)
        if name:
            picture(page, self.out, f"{name}-{self.name}")
        page.context.close()
        self.contexts.remove(page.context)

    def close(self):
        for context in self.contexts:
            context.close()


def within_view(page, locator, where):
    """A dialog is whole on the screen, or scrolls inside itself."""
    box, view = locator.bounding_box(), page.viewport_size
    assert box["x"] >= 0 and box["y"] >= 0 and box["x"] + box["width"] <= view["width"] and box["y"] + box["height"] <= view["height"], f"{where}: {box} doesn't fit {view}"


def buttons_in_view(page, dialog, where):
    """Both choices of a box can be seen and pressed as soon as it opens, without scrolling inside it."""
    hidden = dialog.evaluate("""(d) => [...d.querySelectorAll('button')].filter((b) => { const q = b.getBoundingClientRect();
      return [q.top + 2, (q.top + q.bottom) / 2, q.bottom - 2].some((y) => document.elementFromPoint((q.left + q.right) / 2, y) !== b); }).map((b) => b.textContent)""")
    assert hidden == [], f"{where}: out of sight when the box opens: {hidden}"
    # Where the box scrolls, nothing of its text may show in the strip between the buttons and its lower edge.
    below = dialog.evaluate("""(d) => { const box = d.getBoundingClientRect(), low = Math.max(...[...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)), got = new Set();
      if (d.scrollHeight > d.clientHeight + 1) for (let y = low + 1; y < box.bottom - 2; y += 2) for (const x of [0.1, 0.3, 0.6]) {
        const e = document.elementFromPoint(box.left + box.width * x, y); if (e !== d && !e?.closest('.assistant-review-actions')) got.add(e?.tagName); }
      const last = document.elementFromPoint(box.left + box.width / 2, box.bottom - 6); if (d.scrollHeight > d.clientHeight + 1 && !last?.closest('.assistant-review-actions')) got.add('the box itself');
      return [...got]; }""")
    assert below == [], f"{where}: text shows below the buttons: {below}"


def plain(url):
    """An address without the hash of a built page: /v/<hash>/js/app.js is /js/app.js (scripts/hashed.mjs)."""
    return re.sub(r"/v/[0-9a-f]{16}/", "/", url)


def change(base, path, *edits, csp=True, policy=None):
    """Breaks one served file on purpose, for a control. Fails as stale if the text to replace is no longer there."""
    def alter(page):
        def go(route):
            if path == "/" and "text/html" not in route.request.headers.get("accept", ""):
                return route.continue_()  # the arbiter's JSON at the same address
            got = route.fetch()
            text = got.text()
            for a, b in edits:
                assert text.count(a) == 1, f"control is stale: {a!r}"
                text = text.replace(a, b)
            headers = {k: v for k, v in got.headers.items() if csp or k != "content-security-policy"}
            if policy:
                assert policy[0] in headers.get("content-security-policy", ""), f"control is stale: {policy[0]!r}"
                headers["content-security-policy"] = headers["content-security-policy"].replace(*policy)
            route.fulfill(status=got.status, headers=headers, body=text)
        page.route(lambda url: plain(url) == base + path, go)
    return alter


def run(label, browsers, cases, make, controls=None, only="", limit=40):
    """Runs every case in every browser, prints a line for each and returns how many failed.

    make(browser, alter) gives the object that each case gets; it has close(). controls, instead of the cases: (what is
    broken, what the check must then say, the case, the change); one counts only if the check fails for that reason.
    limit, in seconds, stops the whole run: some browser questions have no time limit of their own."""
    def too_slow(what):
        print(f"  FAIL {what}: no answer in {limit} s; stopping here", flush=True)
        os._exit(1)

    jobs = [j for j in (controls or [(c.__name__.replace("_", " "), None, c, None) for c in cases]) if only in j[0]]
    assert jobs, f"no case is called {only!r}"
    bad = 0
    with sync_playwright() as p:
        for name in browsers:
            browser = getattr(p, name).launch()
            for what, reason, case, alter in jobs:
                expect.set_options(timeout=2_500 if controls else 8_000)
                start, failed = time.monotonic(), None
                watchdog = threading.Timer(limit, too_slow, [f"{name}: {what}"])
                watchdog.daemon = True
                watchdog.start()
                r = make(browser, alter)
                try:
                    case(r)
                except Exception as e:  # noqa: BLE001: any failure is reported, and counts
                    failed = str(e).strip().splitlines()[0][:220]
                finally:
                    r.close()
                    watchdog.cancel()
                if not controls:
                    bad += failed is not None
                    print(f"  {'FAIL' if failed else 'ok  '} {name}: {what} ({time.monotonic() - start:.1f} s)" + (f": {failed}" if failed else ""))
                    continue
                stale, noticed = failed is not None and "control is stale" in failed, failed is not None and reason in failed
                bad += stale or not noticed
                print(f"  {'STALE   ' if stale else 'NOTICED ' if noticed else 'MISSED  '} {name}: {what}" + (f": {failed}" if failed else "") + (f" (expected: {reason})" if failed and not noticed else ""))
            browser.close()
    total = len(jobs) * len(browsers)
    print(f"{label} {'CONTROLS' if controls else 'CHECK'} {'OK' if not bad else 'FAILED'}, {' '.join(browsers)}: {total - bad} of {total}")
    sys.stdout.flush()
    return bad
