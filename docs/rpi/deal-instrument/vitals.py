"""LCP, CLS and INP of the arbiter's page on a phone profile: 390x800, CPU 4 times slower, 1.6 Mbit/s with 150 ms round trips.

    python3 docs/rpi/deal-instrument/vitals.py <arbiter url> <a signed receipt of that arbiter, as a file>

It drags, presses, types and checks a receipt as a visitor would. INP here is the slowest of those presses."""
import json, sys
from playwright.sync_api import sync_playwright
BASE, deal = sys.argv[1].rstrip("/"), json.load(open(sys.argv[2]))
INIT = """() => { window.__v = { lcp: 0, el: '', cls: 0, ev: {}, shifts: [] };
 new PerformanceObserver((l) => { for (const e of l.getEntries()) { __v.lcp = e.startTime; __v.el = (e.element?.tagName || '') + '.' + (e.element?.className?.baseVal ?? e.element?.className ?? ''); } }).observe({ type: 'largest-contentful-paint', buffered: true });
 new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { __v.cls += e.value; __v.shifts.push([e.value, e.sources.map((s) => s.node?.id || s.node?.className || s.node?.nodeName)]); } }).observe({ type: 'layout-shift', buffered: true });
 new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) __v.ev[e.interactionId] = Math.max(__v.ev[e.interactionId] || 0, e.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 }); }"""
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={"width": 390, "height": 800}, has_touch=True, is_mobile=True, device_scale_factor=2.6); page = c.new_page(); page.add_init_script(f"({INIT})()")
    cdp = c.new_cdp_session(page); cdp.send("Network.enable"); cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 150, "downloadThroughput": 1.6e6 / 8, "uploadThroughput": 750e3 / 8}); cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    page.goto(BASE + "/", wait_until="networkidle"); page.wait_for_timeout(500)
    a = page.evaluate("__v"); print("LCP", round(a["lcp"]), "ms", a["el"], "| CLS on load", round(a["cls"], 4), a["shifts"][:4])
    g = page.evaluate("() => ({ l: document.querySelector('.limit-l').getScreenCTM().e, y: (b => b.top + b.height / 2)(document.querySelector('.base').getBoundingClientRect()) })")
    t = lambda k, *q: cdp.send("Input.dispatchTouchEvent", {"type": k, "touchPoints": [{"x": x, "y": y} for x, y in q]})
    t("touchStart", (g["l"], g["y"])); [t("touchMove", (g["l"] + d, g["y"])) for d in (*range(0, 120, 4), *range(120, -60, -4))]; t("touchEnd")
    [(page.locator("[data-deal]").tap(), page.wait_for_timeout(150)) for _ in range(5)]
    page.locator("[name=floor]").focus(); [page.keyboard.press(k) for k in ("PageUp", "PageUp", "End", "Home", "ArrowRight")]
    page.locator("#receipt").fill(json.dumps(deal)); page.locator("#check-form button[type=submit]").tap(); page.wait_for_timeout(400)
    page.get_by_role("button", name="Change one digit").tap(); page.wait_for_timeout(400); page.get_by_role("button", name="Put it back").tap(); page.wait_for_timeout(300)
    page.get_by_role("tab", name="MCP").tap(); page.wait_for_timeout(200)
    for y in range(0, 9000, 600): page.evaluate(f"scrollTo({{ top: {y}, behavior: 'instant' }})"); page.wait_for_timeout(60)
    page.wait_for_timeout(500); a = page.evaluate("__v"); print("INP, worst of", len(a["ev"]), "interactions over 16 ms:", max(a["ev"].values(), default=0), "ms | CLS in all", round(a["cls"], 4), a["shifts"][:4])
    b.close()
