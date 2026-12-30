"""A first visit on a slow phone network, against the size budgets of docs/rpi/design-overhaul/plan.md §6.

    python3 design/tests/load_check.py arbiter        (its server must be running; worker-harness.mjs does this)
    LOAD_CONTROLS=1 ...                               (uncompressed, then a far slower network: both must be noticed)
    LOAD_ENV=staging ...                              (that environment's deployed page, GET only, without the proxy;
                                                       .github/workflows/load-check.yml does this on a GitHub runner)
    LOAD_URL=https://… ...                            (the same for any address)

Chromium only: the network is slowed through its debugging protocol, to 1.6 Mbit/s down, 768 kbit/s up and 300 ms per
round trip ("3G" in WebPageTest). Cloudflare is stood in for by compress-proxy.mjs. This is an emulation: it has no
packet loss, no radio wake-up, and the round trips of a new HTTPS connection aren't in it.

The limits were set before the first measurement: the size budget; the largest thing on the first screen drawn
within 2.5 s (the "good" mark for Largest Contentful Paint); the page usable, and its assistant ready, within 5 s.
"""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from playwright.sync_api import sync_playwright, expect
import page_checks as design

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, "../..")
KB = 1024
LCP, USABLE = 2_500, 5_000  # milliseconds
DEPLOYED = {"arbiter": ("sites/oja", "arbiter_url"), "oja": ("sites/tundolari", "oja_page"), "tundolari": ("sites/tundolari", "origin")}  # who names each address


def deployed(site):
    """The address to load, or nothing for the local page: LOAD_URL, else LOAD_ENV's from environments.json."""
    env = os.environ.get("LOAD_ENV", "")
    if env and not os.environ.get("LOAD_URL"):
        folder, key = DEPLOYED[site]
        envs = json.load(open(os.path.join(REPO, folder, "environments.json")))
        assert env in envs, f"LOAD_ENV is one of {', '.join(envs)}"
        return envs[env][key].rstrip("/")
    return os.environ.get("LOAD_URL", "").rstrip("/")


G3 = {"latency": 300, "downloadThroughput": 1_600_000 / 8, "uploadThroughput": 768_000 / 8}
FAR_SLOWER = {"latency": 800, "downloadThroughput": 100_000 / 8, "uploadThroughput": 100_000 / 8}  # for the control
ASSISTANT = "#assistant-status:has-text('needs your AI provider key')"  # what a visitor without a key sees once the chat is ready
# budget: this site's own files, compressed. usable: what shows that the page's script has run and read its data.
# assistant: what shows that the chat is ready too, where the page is usable before it. The same limit holds for both.
PAGES = {
    "arbiter": {"target": "http://127.0.0.1:8787", "pages": {"/": {"budget": 80, "usable": "#checkpoint button"}}},
    "oja": {"target": os.path.join(REPO, "sites/oja"), "headers": "sites/oja/_headers", "pages": {
        "/": {"budget": 95, "usable": ".item-card", "assistant": ASSISTANT}, "/vendor.html": {"budget": 70, "usable": "#arbiter-health:has-text('healthy')"}}},
    # The page's own text needs no script, so what counts as usable is the assistant, which comes last.
    "tundolari": {"target": os.path.join(REPO, "sites/tundolari"), "headers": "sites/tundolari/_headers", "pages": {
        "/": {"budget": 75, "usable": ASSISTANT}}},
}
SIZES = """performance.getEntries().filter((e) => e.entryType === 'navigation' || e.entryType === 'resource').map((e) => [e.name, e.encodedBodySize])"""
PAINT = """window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });"""


def kind(url, base):
    if not url.startswith(base + "/"):
        return "data"
    path = design.plain(url[len(base):].split("?")[0])
    if path.startswith("/runtime/"):
        return "runtime"
    return "data" if path.startswith(("/v1/", "/.well-known/", "/health")) else "own"


def measure(browser, base, path, usable, assistant, network):
    context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    context.add_init_script(PAINT)
    page = context.new_page()
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    cdp.send("Network.emulateNetworkConditions", {"offline": False, **network})
    urls, whole, declared, failed = {}, {}, {}, []
    cdp.on("Network.requestWillBeSent", lambda e: urls.__setitem__(e["requestId"], e["request"]["url"]))
    cdp.on("Network.responseReceived", lambda e: declared.__setitem__(e["requestId"], {k.lower(): v for k, v in e["response"]["headers"].items()}.get("content-length")))
    cdp.on("Network.loadingFinished", lambda e: whole.__setitem__(e["requestId"], e["encodedDataLength"]))
    cdp.on("Network.loadingFailed", lambda e: failed.append(f"{urls.get(e['requestId'])}: {e['errorText']}"))
    page.goto(base + path, wait_until="commit", timeout=30_000)
    expect(page.locator(usable).first).to_be_visible(timeout=60_000)
    ready = chat = page.evaluate("performance.now()")
    if assistant:
        expect(page.locator(assistant)).to_be_visible(timeout=60_000)
        chat = page.evaluate("performance.now()")
    page.wait_for_load_state("networkidle", timeout=60_000)
    painted = page.evaluate("window.__lcp")
    # The page's own files: each one's compressed size without its headers, as the browser's timing API gives it. The
    # debugging protocol can't: the first bytes of a deployed file arrive with its headers, and it counts them as headers.
    own = [(url, size) for url, size in page.evaluate(SIZES) if kind(url, base) == "own"]
    context.close()
    assert not failed, failed
    asked = sorted(urls[rid] for rid in whole if kind(urls[rid], base) == "own")
    assert sorted(url for url, _ in own) == asked, f"files counted: {sorted(url for url, _ in own)}, files loaded: {asked}"
    # By request: one address can give two answers (the arbiter's root is a page to a browser and JSON to a script).
    short = [f"{url}: {size} bytes" for url, size in own if size <= 0]
    short += [f"{urls[rid]}: {n} bytes declared" for rid, n in declared.items() if n and rid in whole and kind(urls[rid], base) == "own" and (urls[rid], int(n)) not in own]
    assert not short, f"files not counted in full: {short}"
    total = {k: sum(n for rid, n in whole.items() if kind(urls[rid], base) == k) / KB for k in ("runtime", "data")}  # with their headers; no budget
    return {"own": sum(size for _, size in own) / KB, **total, "requests": len(whole), "painted": painted, "ready": ready, "chat": chat}


def round_trip(url):
    """Milliseconds for this computer to open a connection to the site: what its own network adds to the emulated one."""
    host, times = urllib.parse.urlsplit(url).hostname, []
    address = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)[0]
    for _ in range(5):
        start = time.perf_counter()
        with socket.socket(*address[:3]) as s:
            s.settimeout(10)
            s.connect(address[4])
        times.append((time.perf_counter() - start) * 1000)
    return sorted(times)[2]


def problems(got, budget):
    out = []
    if got["own"] > budget:
        out.append(f"{got['own']:.1f} KB of own files, over the budget of {budget} KB")
    if not 0 < got["painted"] <= LCP:
        out.append(f"largest content drawn after {got['painted'] / 1000:.1f} s, over {LCP / 1000} s")
    if got["ready"] > USABLE:
        out.append(f"usable after {got['ready'] / 1000:.1f} s, over {USABLE / 1000} s")
    elif got["chat"] > USABLE:
        out.append(f"assistant ready after {got['chat'] / 1000:.1f} s, over {USABLE / 1000} s")
    return out


def main():
    site, live = PAGES[sys.argv[1]], deployed(sys.argv[1])
    controls = os.environ.get("LOAD_CONTROLS") == "1"
    port = 8795
    assert not (live and controls), "controls are for a local page"
    bad = 0
    for what, network, extra in ([("nothing is compressed", G3, ["--plain"]), ("a far slower network", FAR_SLOWER, [])] if controls else [("3G", G3, [])]):
        headers = ["--headers", os.path.join(REPO, site["headers"])] if "headers" in site else []
        proxy = None if live else subprocess.Popen(["node", os.path.join(HERE, "compress-proxy.mjs"), site["target"], str(port), *headers, *extra], stdout=subprocess.DEVNULL)
        base = live or f"http://127.0.0.1:{port}"
        try:
            for _ in range(60):
                try:
                    urllib.request.urlopen(base + "/", timeout=2).read()
                    break
                except OSError:
                    time.sleep(0.1)
            if live:
                print(f"  {live}, {round_trip(live):.0f} ms per round trip from this computer, on top of the emulated {network['latency']} ms", flush=True)
            with sync_playwright() as p:
                browser = p.chromium.launch()
                for path, page in site["pages"].items():
                    # The middle one of three, so one hiccup of the computer doesn't decide. A control needs only one.
                    runs = sorted((measure(browser, base, path, page["usable"], page.get("assistant"), network) for _ in range(1 if controls else 3)), key=lambda r: r["chat"])
                    got = runs[len(runs) // 2]
                    found = problems(got, page["budget"])
                    line = (f"{sys.argv[1]} {path}: {got['own']:.1f} of {page['budget']} KB own files" + (f", {got['runtime']:.1f} KB chat runtime" if got["runtime"] else "")
                            + f", {got['data']:.1f} KB data, {got['requests']} requests; main content {got['painted'] / 1000:.2f} s, usable {got['ready'] / 1000:.2f} s"
                            + (f", assistant ready {got['chat'] / 1000:.2f} s" if "assistant" in page else ""))
                    if controls:
                        bad += not found
                        print(f"  {'NOTICED ' if found else 'MISSED  '} {what}: {line}: {'; '.join(found)}")
                    else:
                        bad += bool(found)
                        print(f"  {'FAIL' if found else 'ok  '} {what}: {line}" + (f": {'; '.join(found)}" if found else ""))
                browser.close()
        finally:
            if proxy:
                proxy.terminate()
                proxy.wait()
    print(f"LOAD {'CONTROLS' if controls else 'CHECK'} {'OK' if not bad else 'FAILED'}")
    sys.exit(1 if bad else 0)


main()
