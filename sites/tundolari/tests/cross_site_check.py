"""Sprint 1 slice 3, plan criterion 9: the storefront calls Oja, two sites on loopback.

The Tundolari storefront is opened as http://localhost:8081 and Oja as http://127.0.0.1:8080, two
different sites, so the runtime's loopback key cookie does not cross (agentic-web linking.md, "Two
linked sites"). Needs: the arbiter on :8787 (seeded), Oja on :8080 served with serve_site.mjs --log
$OJA_LOG, the storefront on :8081, tests/fake-llm.mjs (Oja's) on :8799.
    OJA_LOG=<oja request log> python3 sites/tundolari/tests/cross_site_check.py [screenshot dir]
BROWSERS="chromium firefox" by default (WebKit needs system packages this machine lacks).
CSP_DROP_OJA_FRAME=1 takes Oja out of the storefront's frame-src: a negative control that must fail.

What it shows, in each browser:
- the consent card names Oja and its host, and appears before any request reaches Oja's origin
  (Oja's server log and the browser's own request list both stay empty);
- Decline sends nothing to Oja, and the answer says Oja did not answer;
- Allow loads Oja's files and its bridge, Oja's network answers with Tundolari's live rice listing
  through the bridge's shared catalogue, and the answer gives Oja's link;
- no request to Oja's origin carries an Authorization header or the visitor's key, in any header, the
  URL or the body; the model calls go to the visitor's provider only;
- 0 CSP violations on the storefront page and in Oja's bridge frame, under each site's _headers CSP
  (injected here, since serve_site.mjs does not send _headers), with Trusted Types on in both.
"""
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1] if len(sys.argv) > 1 else None
SHOP = "http://localhost:8081"
OJA = "http://127.0.0.1:8080"
LLM = "http://127.0.0.1:8799"
KEY = "test-key-tundolari-visitor"
ROOT = Path(__file__).resolve().parents[3]
OJA_LOG = Path(os.environ["OJA_LOG"])
BROWSERS = os.environ.get("BROWSERS", "chromium firefox").split()


def policies(site_dir):
    """Path -> CSP from a site's _headers file."""
    rules, current = {}, None
    for line in (site_dir / "_headers").read_text().splitlines():
        if not line.strip() or line.strip().startswith("#"):
            continue
        if not line[0].isspace():
            current = rules.setdefault(line.strip(), {})
            continue
        name, _, value = line.strip().partition(":")
        current[name.strip().lower()] = value.strip()
    return {p: h["content-security-policy"] for p, h in rules.items() if "content-security-policy" in h}


CSP = {SHOP: policies(ROOT / "sites/tundolari"), OJA: policies(ROOT / "sites/oja")}


def policy_for(origin, path):
    table = CSP[origin]
    csp = table.get(path) or (table.get("/bridge/*") if path.startswith("/bridge/") else None)
    if csp is None:
        return None
    # The scripted LLM stands in for the visitor's AI provider: the one test-only connect-src origin.
    csp = re.sub(r"connect-src ([^;]*)", lambda m: f"connect-src {m.group(1)} {LLM}", csp)
    if os.environ.get("CSP_DROP_OJA_FRAME") == "1" and origin == SHOP:
        # Negative control: without Oja in frame-src the bridge frame is refused, and this check must fail.
        csp = csp.replace(f"frame-src {OJA}", "frame-src 'none'")
    return csp


SERVED = []  # (url, csp) for every document this script gave a CSP


def csp_route(origin):
    def handle(route):
        path = urlparse(route.request.url).path
        csp = policy_for(origin, path)
        if csp is None:
            return route.continue_()
        SERVED.append((route.request.url, csp))
        response = route.fetch()
        route.fulfill(response=response, headers={**response.headers, "content-security-policy": csp})
    return handle


# Runs in the page and in every frame. The runtime removes Oja's bridge frame once the call is done, so
# each violation is also logged, and the page's console listener keeps it.
CSP_LISTENER = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', (e) => {
  const v = `${e.violatedDirective} blocked ${e.blockedURI || '(inline)'} at ${location.origin}${e.sourceFile ? ' ' + e.sourceFile : location.pathname}:${e.lineNumber}`;
  window.__csp.push(v);
  console.warn('CSP-VIOLATION ' + v);
});
"""
PROFILE = {"version": 1, "selectedId": "t", "updatedAt": "", "profiles": [
    {"id": "t", "name": "Test LLM", "key": KEY, "model": "fake-1", "router": LLM, "runner": False, "updatedAt": ""}]}


def oja_log():
    if not OJA_LOG.exists():
        return []
    return [json.loads(l) for l in OJA_LOG.read_text().splitlines() if l.strip()]


def calls():
    return json.loads(urllib.request.urlopen(f"{LLM}/_calls").read())


def run(p, name):
    errors, to_oja, to_llm = [], [], []
    launch = {"chromium": lambda: p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"]),
              "firefox": lambda: p.firefox.launch(),
              "webkit": lambda: p.webkit.launch()}[name]
    browser = launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    if name == "chromium":
        # This script fulfils the pages (to add the CSP), so Chrome no longer knows they came from
        # loopback; grant the Local Network Access permission a visitor would be asked for.
        for origin in (SHOP, OJA):
            ctx.grant_permissions(["local-network-access"], origin=origin)
    ctx.route(f"{SHOP}/**", csp_route(SHOP))
    ctx.route(f"{OJA}/**", csp_route(OJA))

    def seen(req):
        if req.url.startswith(OJA + "/"):
            to_oja.append({"url": req.url, "headers": req.headers, "body": req.post_data or ""})
        elif req.url.startswith(LLM + "/"):
            to_llm.append(req.url)
    ctx.on("request", seen)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name} pageerror: {e}"))
    violations, frame_urls = [], []
    page.on("console", lambda m: violations.append(f"{name}: {m.text[len('CSP-VIOLATION '):]}") if m.text.startswith("CSP-VIOLATION ") else None)
    page.on("framenavigated", lambda f: frame_urls.append(f.url))
    page.add_init_script(CSP_LISTENER)
    page.add_init_script(f"if (location.origin === {json.dumps(SHOP)}) localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(PROFILE))});")
    log_start = len(oja_log())
    page.goto(f"{SHOP}/")
    expect(page.locator("#assistant-status")).to_contain_text("connected", timeout=20000)
    expect(page.locator("#oja-link")).to_have_attribute("href", f"{OJA}/")
    print(f"[{name}] storefront: {page.locator('#assistant-status').inner_text()}")
    assert not to_oja and len(oja_log()) == log_start, f"{name}: Oja was contacted before any question: {to_oja[:3]}"

    def ask():
        page.fill("#ns-input", "What is your rice price on Oja today?")
        page.click("#ns-send")
        card = page.locator("#ns-msgs .ns-consent").last
        expect(card.locator(".ns-consent-actions")).to_be_visible(timeout=20000)
        return card

    # 1. The card comes first, and declining sends nothing.
    card = ask()
    text = card.inner_text()
    print(f"[{name}] card: {text.replace(chr(10), ' | ')}")
    assert "Oja market" in text and "127.0.0.1:8080" in text and "Tundolari Foodstuff list today for rice" in text, text
    assert not to_oja and len(oja_log()) == log_start, f"{name}: a request reached Oja before the visitor answered: {to_oja[:3]}"
    if OUT:
        page.screenshot(path=f"{OUT}/{name}-1-card.png")
    card.locator("button[data-d=decline]").click()
    answer = page.locator("#ns-msgs .ns-msg.bot").last
    expect(answer).to_contain_text("Oja did not answer", timeout=20000)
    print(f"[{name}] after Decline: {answer.inner_text()[:160]}")
    assert not to_oja and len(oja_log()) == log_start, f"{name}: Decline still contacted Oja: {to_oja[:3]}"

    # 2. Allow: Oja's files and bridge load, and Oja's network answers from its shared catalogue.
    card = ask()
    card.locator("button[data-d=allow]").click()
    answer = page.locator("#ns-msgs .ns-msg.bot").last
    expect(answer).to_contain_text("From Oja:", timeout=30000)
    said = answer.inner_text()
    print(f"[{name}] after Allow: {said[:300]}")
    assert "Tundolari Foodstuff lists rice-50kg at NGN 92,000 per bag" in said, said
    assert f"{OJA}/" in said, "the answer must give Oja's link"
    if OUT:
        page.screenshot(path=f"{OUT}/{name}-2-answer.png")
    paths = sorted({urlparse(r["url"]).path for r in to_oja})
    print(f"[{name}] requests to Oja's origin: {paths}")
    for need in ("/agent-manifest.json", "/oja_market.network.json", "/links.json", "/bridge/action-bridge.html", "/bridge/bridge-actions.js"):
        assert need in paths, f"{name}: no request for {need}"

    # 3. Nothing the visitor owns reached Oja's origin: no Authorization, no key anywhere.
    leaks = [r["url"] for r in to_oja if "authorization" in {k.lower() for k in r["headers"]} or KEY in json.dumps(r)]
    logged = oja_log()[log_start:]
    print(f"[{name}] Oja's server log: {len(logged)} requests, Authorization sent on {sum(1 for l in logged if l.get('authorization'))}, cookies {sorted({c for l in logged for c in (l.get('cookies') or [])})}")
    assert not leaks, f"{name}: the visitor's key or an Authorization header reached Oja: {leaks}"
    assert logged and not any(l.get("authorization") for l in logged), f"{name}: Oja's log shows an Authorization header"
    assert to_llm, f"{name}: no model call reached the visitor's provider"

    # 4. The bridge frame ran under Oja's bridge CSP, with Trusted Types; no violation on either site.
    bridge_csp = [c for u, c in SERVED if u.startswith(OJA + "/bridge/action-bridge")]
    assert bridge_csp and all("require-trusted-types-for 'script'" in c and "trusted-types agentify-website" in c for c in bridge_csp), bridge_csp
    shop_csp = [c for u, c in SERVED if u.startswith(SHOP + "/") and urlparse(u).path in ("/", "/index.html")]
    assert shop_csp and all(f"frame-src {OJA}" in c and "require-trusted-types-for 'script'" in c for c in shop_csp), shop_csp
    frames = sorted({urlparse(u).netloc + urlparse(u).path for u in frame_urls})
    print(f"[{name}] frames loaded: {frames}")
    assert "127.0.0.1:8080/bridge/action-bridge.html" in frames, f"{name}: Oja's bridge frame never loaded"
    violations += [f"{name} (still in page): {v}" for v in page.evaluate("window.__csp || []") if f"{name}: {v}" not in violations]
    print(f"[{name}] CSP violations (page and every frame): {len(violations)}")
    browser.close()
    return errors + violations


def main():
    failures = []
    with sync_playwright() as p:
        for name in BROWSERS:
            failures += run(p, name)
    by_agent = {}
    for c in calls():
        by_agent.setdefault(c["agent"], []).append(c["decision"])
    print("scripted model calls by agent:", json.dumps(by_agent))
    assert "oja_dealer" not in by_agent, "the partner run must not reach Oja's dealer (no negotiate or accept is shared)"
    for f in failures:
        print("FAIL:", f)
    if failures:
        sys.exit(1)
    print("CROSS-SITE CHECK OK")


main()
