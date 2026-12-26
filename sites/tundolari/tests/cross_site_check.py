"""Sprint 1 slices 3 and 4, plan criteria 9 and 12: the Tundolari storefront calls Oja.

Local (slice 3): the storefront is opened as http://localhost:8081 and Oja as http://127.0.0.1:8080,
two different sites, so the runtime's loopback key cookie does not cross (agentic-web linking.md, "Two
linked sites"). Needs: the arbiter on :8787 (seeded), Oja on :8080 served with serve_site.mjs --log
$OJA_LOG, the storefront on :8081, tests/fake-llm.mjs (Oja's) on :8799. worker-harness.mjs crosssite
starts all of them.
    OJA_LOG=<oja request log> python3 sites/tundolari/tests/cross_site_check.py [screenshot dir]
Each page gets its site's _headers CSP from this script, since serve_site.mjs does not send _headers,
with the scripted model's origin added to connect-src.

Deployed (slice 4): SHOP_URL=https://<project>.pages.dev OJA_URL=https://oja-<env>...workers.dev
SHOP_DIST=dist/tundolari-<env> OJA_DIST=dist/oja-<env> python3 sites/tundolari/tests/cross_site_check.py
drives the two deployed sites with the headers they really serve: nothing is injected, and every page
and bridge document must carry exactly the CSP in its build's _headers. This script starts the scripted
model on :8799 and answers the visitor's provider (api.otari.ai, which both CSPs allow) from it with a
Playwright route. Oja's server log is not available there, so the request checks rely on the browser's
own request list, which includes the bridge frame's requests.

BROWSERS="chromium firefox" by default; add webkit where its system libraries are installed.
CSP_DROP_OJA_FRAME=1 (local only) takes Oja out of the storefront's frame-src: a negative control
that must fail.

What it shows, in each browser:
- the consent card names Oja and its host, and appears before any request reaches Oja's origin;
- Decline sends nothing to Oja, and the answer says Oja did not answer;
- Allow loads Oja's files and its bridge, Oja's network answers with Tundolari's live rice listing
  through the bridge's shared catalogue, and the answer gives Oja's link;
- no request to Oja's origin carries an Authorization header or the visitor's key, in any header, the
  URL or the body; the model calls go to the visitor's provider only;
- 0 CSP violations on the storefront page and in Oja's bridge frame, with Trusted Types on in both.
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1] if len(sys.argv) > 1 else None
ROOT = Path(__file__).resolve().parents[3]
DEPLOYED = bool(os.environ.get("SHOP_URL") or os.environ.get("OJA_URL"))
if DEPLOYED:
    SHOP = os.environ["SHOP_URL"].rstrip("/")
    OJA = os.environ["OJA_URL"].rstrip("/")
    SHOP_DIR, OJA_DIR = ROOT / os.environ["SHOP_DIST"], ROOT / os.environ["OJA_DIST"]
    assert urlparse(SHOP).scheme == urlparse(OJA).scheme == "https", "deployed mode needs two https sites"
    OJA_LOG = None
else:
    SHOP, OJA = "http://localhost:8081", "http://127.0.0.1:8080"
    # The harness serves copies with their files at hashed addresses, as a deploy publishes them, and says where they are.
    SHOP_DIR, OJA_DIR = ROOT / os.environ.get("SHOP_DIST", "sites/tundolari"), ROOT / os.environ.get("OJA_DIST", "sites/oja")
    OJA_LOG = Path(os.environ["OJA_LOG"])
LLM = "http://127.0.0.1:8799"  # the scripted model
PROVIDER = "https://api.otari.ai" if DEPLOYED else LLM  # where the visitor's model calls go
KEY = "test-key-tundolari-visitor"
BROWSERS = os.environ.get("BROWSERS", "chromium firefox").split()
OJA_HOST = urlparse(OJA).netloc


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


CSP = {SHOP: policies(SHOP_DIR), OJA: policies(OJA_DIR)}


def policy_for(origin, path):
    table = CSP[origin]
    csp = table.get(path) or (table.get("/bridge/*") if path.startswith("/bridge/") else None)
    if csp is None or DEPLOYED:
        return csp
    # The scripted LLM stands in for the visitor's AI provider: the one test-only connect-src origin.
    csp = re.sub(r"connect-src ([^;]*)", lambda m: f"connect-src {m.group(1)} {LLM}", csp)
    if os.environ.get("CSP_DROP_OJA_FRAME") == "1" and origin == SHOP:
        # Negative control: without Oja in frame-src the bridge frame is refused, and this check must fail.
        csp = csp.replace(f"frame-src {OJA}", "frame-src 'none'")
    return csp


SERVED = []  # (url, csp) for every page or bridge document, as injected (local) or as served (deployed)
HEADER_ERRORS = []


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


def check_served(response):
    """Deployed: each page and bridge document must come with exactly its build's CSP."""
    if response.request.resource_type != "document":
        return
    for origin in (SHOP, OJA):
        if response.url.startswith(origin + "/") and 200 <= response.status < 300:
            want = policy_for(origin, urlparse(response.url).path)
            if want is None:
                return
            got = response.headers.get("content-security-policy")
            if got != want:
                HEADER_ERRORS.append(f"{response.status} {response.url}: served CSP differs from the build's _headers")
            SERVED.append((response.url, got or ""))


def scripted_provider(route):
    answer = route.fetch(url=LLM + urlparse(route.request.url).path)
    route.fulfill(response=answer)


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
    {"id": "t", "name": "Test LLM", "key": KEY, "model": "fake-1", "router": f"{PROVIDER}/v1" if DEPLOYED else LLM, "runner": False, "updatedAt": ""}]}


def oja_log():
    if OJA_LOG is None or not OJA_LOG.exists():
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
    if DEPLOYED:
        ctx.on("response", check_served)
        ctx.route(f"{PROVIDER}/**", scripted_provider)
    else:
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
        elif req.url.startswith(PROVIDER + "/"):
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
    expect(page.locator("#assistant-status")).to_contain_text("connected", timeout=30000)
    expect(page.locator("#oja-link")).to_have_attribute("href", f"{OJA}/")
    print(f"[{name}] storefront {SHOP}: {page.locator('#assistant-status').inner_text()}")
    assert not to_oja and len(oja_log()) == log_start, f"{name}: Oja was contacted before any question: {to_oja[:3]}"

    def ask():
        page.fill("#ns-input", "What is your rice price on Oja today?")
        page.click("#ns-send")
        card = page.locator("#ns-msgs .ns-consent").last
        expect(card.locator(".ns-consent-actions")).to_be_visible(timeout=30000)
        return card

    # 1. The card comes first, and declining sends nothing.
    card = ask()
    text = card.inner_text()
    print(f"[{name}] card: {text.replace(chr(10), ' | ')}")
    assert "Oja market" in text and OJA_HOST in text and "Tundolari Foodstuff list today for rice" in text, text
    assert not to_oja and len(oja_log()) == log_start, f"{name}: a request reached Oja before the visitor answered: {to_oja[:3]}"
    if OUT:
        page.screenshot(path=f"{OUT}/{name}-1-card.png")
    card.locator("button[data-d=decline]").click()
    answer = page.locator("#ns-msgs .ns-msg.bot").last
    expect(answer).to_contain_text("Oja did not answer", timeout=30000)
    print(f"[{name}] after Decline: {answer.inner_text()[:160]}")
    assert not to_oja and len(oja_log()) == log_start, f"{name}: Decline still contacted Oja: {to_oja[:3]}"

    # 2. Allow: Oja's files and bridge load, and Oja's network answers from its shared catalogue.
    card = ask()
    card.locator("button[data-d=allow]").click()
    answer = page.locator("#ns-msgs .ns-msg.bot").last
    expect(answer).to_contain_text("From Oja:", timeout=60000)
    said = answer.inner_text()
    print(f"[{name}] after Allow: {said[:300]}")
    assert re.search(r"Tundolari Foodstuff lists rice-50kg at NGN [\d,]+ per bag", said), said
    if not DEPLOYED:
        assert "NGN 92,000 per bag" in said, said  # the seeded demo catalogue
    assert f"{OJA}/" in said, "the answer must give Oja's link"
    if OUT:
        page.screenshot(path=f"{OUT}/{name}-2-answer.png")
    paths = sorted({urlparse(r["url"]).path for r in to_oja})
    print(f"[{name}] requests to Oja's origin: {paths}")
    for need in ("/agent-manifest.json", "/oja_market.network.json", "/links.json", "/bridge/action-bridge.html", "/bridge/bridge-actions.js"):
        assert need in paths, f"{name}: no request for {need}"

    # 3. Nothing the visitor owns reached Oja's origin: no Authorization, no key anywhere.
    leaks = [r["url"] for r in to_oja if "authorization" in {k.lower() for k in r["headers"]} or KEY in json.dumps(r)]
    assert not leaks, f"{name}: the visitor's key or an Authorization header reached Oja: {leaks}"
    print(f"[{name}] requests to Oja's origin with Authorization or the key: 0 of {len(to_oja)}")
    if OJA_LOG is not None:
        logged = oja_log()[log_start:]
        print(f"[{name}] Oja's server log: {len(logged)} requests, Authorization sent on {sum(1 for l in logged if l.get('authorization'))}, cookies {sorted({c for l in logged for c in (l.get('cookies') or [])})}")
        assert logged and not any(l.get("authorization") for l in logged), f"{name}: Oja's log shows an Authorization header"
    assert to_llm, f"{name}: no model call reached the visitor's provider"

    # 4. The bridge frame ran under Oja's bridge CSP, with Trusted Types; no violation on either site.
    bridge_csp = [c for u, c in SERVED if u.startswith(OJA + "/bridge/action-bridge")]
    assert bridge_csp and all("require-trusted-types-for 'script'" in c and "trusted-types agentify-website" in c for c in bridge_csp), bridge_csp
    shop_csp = [c for u, c in SERVED if u.startswith(SHOP + "/") and urlparse(u).path in ("/", "/index.html")]
    assert shop_csp and all(f"frame-src {OJA}" in c and "require-trusted-types-for 'script'" in c for c in shop_csp), shop_csp
    frames = sorted({urlparse(u).netloc + urlparse(u).path for u in frame_urls})
    print(f"[{name}] frames loaded: {frames}")
    assert any(f.startswith(f"{OJA_HOST}/bridge/action-bridge") for f in frames), f"{name}: Oja's bridge frame never loaded"
    violations += [f"{name} (still in page): {v}" for v in page.evaluate("window.__csp || []") if f"{name}: {v}" not in violations]
    print(f"[{name}] CSP violations (page and every frame): {len(violations)}")
    browser.close()
    return errors + violations


def main():
    llm = None
    if DEPLOYED:
        llm = subprocess.Popen(["node", str(ROOT / "sites/oja/tests/fake-llm.mjs"), "8799"], stdout=subprocess.DEVNULL)
        for _ in range(40):
            try:
                urllib.request.urlopen(f"{LLM}/_calls")
                break
            except OSError:
                time.sleep(0.25)
    print(f"mode: {'deployed' if DEPLOYED else 'local'}; storefront {SHOP}, Oja {OJA}; browsers {BROWSERS}")
    try:
        failures = []
        with sync_playwright() as p:
            for name in BROWSERS:
                failures += run(p, name)
        by_agent = {}
        for c in calls():
            by_agent.setdefault(c["agent"], []).append(c["decision"])
        print("scripted model calls by agent:", json.dumps(by_agent))
        assert "oja_dealer" not in by_agent, "the partner run must not reach Oja's dealer (no negotiate or accept is shared)"
    finally:
        if llm:
            llm.terminate()
    failures += HEADER_ERRORS
    for f in failures:
        print("FAIL:", f)
    if failures:
        sys.exit(1)
    print("CROSS-SITE CHECK OK")


if __name__ == "__main__":  # interop_check.py imports the set-up above
    main()
