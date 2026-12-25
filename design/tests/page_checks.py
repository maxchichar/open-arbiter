"""What every page of the three sites must hold in a real browser (docs/rpi/design-overhaul/plan.md §8).

Used by arbiter/test/page_check.py and the sites' design checks, in Chromium, Firefox and WebKit. Each function
takes an open Playwright page and raises AssertionError with the reason. Nothing here changes a page's policy.
"""
import os
import re
import time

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


def axe(page, where, unsure_about=None):
    """0 findings from axe. What it can't decide fails too, unless it matches unsure_about (and is measured elsewhere)."""
    page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")  # else a sticky header covers what axe looks at
    page.wait_for_timeout(250)  # colours fade for 150 ms
    if not page.evaluate("'axe' in window"):
        page.evaluate(AXE)
    got = page.evaluate("""(rules) => axe.run(document, { runOnly: rules }).then((r) => ({
      bad: r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3)}`),
      unsure: r.incomplete.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')}`)), passed: r.passes.length }))""", RULES)
    assert got["bad"] == [], f"{where}: {got['bad']}"
    assert got["passed"] >= 15, f"{where}: axe looked at too little ({got['passed']} rules)"
    left = [u for u in got["unsure"] if not (unsure_about and re.search(unsure_about, u))]
    assert left == [], f"{where}: axe can't decide {left}"


FOCUSED = """() => { let e = document.activeElement; if (!e || e === document.body) return null;
  const q = e.getBoundingClientRect(), s = getComputedStyle(e), at = [q.left + Math.min(q.width / 2, 12), q.top + Math.min(q.height / 2, 12)], top = document.elementFromPoint(...at);
  return { name: e.id || e.getAttribute('href') || e.textContent.trim().slice(0, 40), order: [...document.querySelectorAll('*')].indexOf(e), outline: s.outlineStyle !== 'none' ? parseFloat(s.outlineWidth) : 0,
    box: `top ${Math.round(q.top)}, bottom ${Math.round(q.bottom)} of ${innerHeight}, under it ${top?.tagName}.${top?.className}, page at ${Math.round(scrollY)}`,
    seen: q.top >= 0 && q.left >= 0 && top !== null && (e.contains(top) || top.contains(e)) }; }"""
# What Tab must reach: every control that is visible and enabled, also one that was taken out of the order by mistake; of a radio group only one.
REACHABLE = """() => [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex="0"]')].filter((e) =>
  !e.disabled && e.checkVisibility({ visibilityProperty: true }) && !(e.type === 'radio' && !e.checked)).length"""


def keyboard_walk(page, where):
    """Tab reaches every control in reading order, and each one shows its focus and is in view."""
    want, steps = page.evaluate(REACHABLE), []
    for _ in range(want + 3):
        # Let the browser draw between presses, as it can for a real keyboard. With no gap at all, Firefox
        # sometimes drops a scroll to the focused control (5 of 77 walks; 0 of 179 with a frame between).
        page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.keyboard.press("Tab")
        f = page.evaluate(FOCUSED)
        for _ in range(20):  # WebKit scrolls to the control a moment later
            if f is None or f["seen"]:
                break
            page.wait_for_timeout(50)
            f = page.evaluate(FOCUSED)
        if f is None or (steps and f["order"] <= steps[-1]["order"]):
            break  # past the last one: the browser's own controls, or round to the start
        assert f["outline"] >= 2, f"{where}: no visible focus on {f['name']}"
        assert f["seen"], f"{where}: focus is on {f['name']}, which is out of view or covered ({f['box']})"
        steps.append(f)
    assert len(steps) == want, f"{where}: Tab reached {len(steps)} of {want}, the last was {steps[-1]['name'] if steps else None}"
    return len(steps)


def fits(page, where):
    """No sideways scrolling, and no text cut off or spilling out."""
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"{where}: scrolls sideways by {wide}px"
    cut = page.evaluate("""[...document.querySelectorAll('h1, h2, h3, p, li, dt, dd, button, a.btn')].filter((e) => e.offsetParent && !e.closest('.scroll')
      && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 40))""")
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
