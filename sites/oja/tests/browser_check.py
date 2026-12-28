"""Drive the Oja page in headless Chrome against a local arbiter and the scripted LLM.

Needs: arbiter on :8787 (seeded; the site's DEFAULT_ARBITER_URL is http://localhost:8787),
site on :8080, tests/fake-llm.mjs on :8799.
    python3 tests/browser_check.py [screenshot dir]

The local file server does not send _headers, so this script applies the page CSP from _headers
to each HTML page itself, adding only the scripted LLM's origin to connect-src (it stands in for
the visitor's AI provider). Any CSP violation fails the check. CSP_DROP_STYLE_HASH=1 removes the
runtime style hash from the policy: a negative control that must fail. TT_PROBE=1 writes a plain
string to innerHTML after the market loads: a Trusted Types negative control that must fail with a
require-trusted-types-for violation. Step 9 runs Connect with
Otari, US and EU, against mocked api.otari.ai and eu.api.otari.ai (Playwright routes; every other external host is refused).

Deployed mode (P1.4 AC-4.3): OJA_URL=https://<site> OJA_DIST=dist/oja-<env> python3 browser_check.py <dir>
drives that site with the headers it really serves: nothing is injected, and every page response must
carry exactly the CSP in the build's _headers. The scripted LLM is reached through a provider the CSP
already allows (api.otari.ai), answered locally by a Playwright route.
"""
import base64
import hashlib
import html
import json
import os
import random
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1] if len(sys.argv) > 1 else None  # no directory, no screenshots (CI gives none)
LIVE = os.environ.get("OJA_URL", "").rstrip("/")
ORIGIN = LIVE or "http://127.0.0.1:8080"
SITE = f"{ORIGIN}/"
SITE_DIR = Path(os.environ["OJA_DIST"]) if LIVE else Path(os.environ.get("OJA_DIST", Path(__file__).parent.parent))
# A built page loads its files from /v/<hash>/ (scripts/hashed.mjs); more than one such folder can be there.
CONFIG = (SITE_DIR / (re.search(r'href="/?((?:v/[0-9a-f]{16}/)?)styles\.css"', (SITE_DIR / "index.html").read_text()).group(1) + "js/config.js")).read_text()
ARBITER = re.search(r'^export const DEFAULT_ARBITER_URL = "([^"]*)";$', CONFIG, re.M).group(1)
PINNED = not re.search(r"^export const ARBITER_KEYS = \[\];$", CONFIG, re.M)
# Identical terms (sku, quantity, deadline, sellers) are refused per caller for good, so repeated runs
# against one deployment draw the deadline from the whole allowed range (up to 2160 h). Every garri
# seller delivers within 48 h; rice's Tundolari (24 h) and Okapemi (6 h) always qualify, and Zuvaleko
# (72 h) adds a third offer from 72 h. A seller's price does not depend on the deadline or on the other
# sellers, so their offers compare with earlier runs seller by seller.
GARRI_HOURS, RICE_HOURS = (random.randint(48, 2160), random.randint(24, 2160)) if LIVE else (72, 48)
# The export listings (sesame USD, shea butter USDC) deliver within 120 h.
EXPORT_HOURS = random.randint(120, 2160) if LIVE else 168
# Receipts issued earlier (for example by an older arbiter, or under a retired key) that this page's own
# verifier must still call valid, by id, comma-separated. Read-only: nothing is negotiated for them.
VERIFY_RECEIPTS = [r for r in os.environ.get("VERIFY_RECEIPTS", "").split(",") if r.strip()]
# VERIFY_ONLY=1 stops after those receipts: a read-only check of a deployed page (no deal is made).
VERIFY_ONLY = os.environ.get("VERIFY_ONLY") == "1"
assert VERIFY_RECEIPTS or not VERIFY_ONLY, "VERIFY_ONLY=1 needs VERIFY_RECEIPTS"
TEST_ONLY_CONNECT = ["http://127.0.0.1:8799"]  # the scripted LLM, standing in for the AI provider


def page_policies():
    """Path -> CSP from the site's _headers file."""
    rules, current = {}, None
    for line in (SITE_DIR / "_headers").read_text().splitlines():
        if not line.strip() or line.strip().startswith("#"):
            continue
        if not line[0].isspace():
            current = rules.setdefault(line.strip(), {})
            continue
        name, _, value = line.strip().partition(":")
        current[name.strip().lower()] = value.strip()
    return {path: h["content-security-policy"] for path, h in rules.items() if "content-security-policy" in h}


POLICIES = page_policies()


def policy_for(path):
    csp = POLICIES.get(path)
    if csp is None and path.startswith("/bridge/"):
        csp = POLICIES.get("/bridge/*")
    if csp is None or LIVE:
        return csp
    csp = re.sub(r"connect-src ([^;]*)", lambda m: "connect-src " + m.group(1) + " " + " ".join(TEST_ONLY_CONNECT), csp)
    if os.environ.get("CSP_DROP_STYLE_HASH") == "1":
        csp = re.sub(r" 'sha256-[^']+'", "", csp)
    return csp


CSP_SERVED = []  # every URL this script served with the page CSP


def with_csp(route):
    path = route.request.url[len(ORIGIN):].split("?")[0]
    csp = policy_for(path)
    if csp is None:
        return route.continue_()
    CSP_SERVED.append(route.request.url)
    response = route.fetch()
    route.fulfill(response=response, headers={**response.headers, "content-security-policy": csp})


def prepare(context):
    """Local: add the CSP to each page. Deployed: only check the CSP each page really came with."""
    if not LIVE:
        # The page is fulfilled by this script (to add the CSP header), so Chrome no longer knows it came
        # from a loopback address and its Local Network Access check blocks calls to the local arbiter
        # and LLM. Grant the permission a visitor would be asked for; it does not change the CSP.
        context.grant_permissions(["local-network-access"], origin=ORIGIN)
        context.route(f"{ORIGIN}/**", with_csp)
        return

    def check(response):
        if response.request.resource_type != "document" or not response.url.startswith(ORIGIN + "/"):
            return
        path = urlparse(response.url).path
        if response.headers.get("content-security-policy") != policy_for(path):
            errors.append(f"{response.status} {response.url}: served CSP differs from _headers")
        CSP_SERVED.append(response.url)
    context.on("response", check)
    context.route("https://api.otari.ai/**", scripted_llm)


def scripted_llm(route):
    answer = route.fetch(url="http://127.0.0.1:8799" + urlparse(route.request.url).path)
    route.fulfill(response=answer)


assert POLICIES.get("/"), "no page CSP in _headers"
print("page CSP (from _headers" + (", as served" if LIVE else f", + test-only connect-src {TEST_ONLY_CONNECT}") + "):", policy_for("/"))
PROFILE = {
    "version": 1, "selectedId": "t", "updatedAt": "",
    "profiles": [{"id": "t", "name": "Test LLM", "key": "test-key", "model": "fake-1", "router": "https://api.otari.ai/v1" if LIVE else "http://127.0.0.1:8799", "runner": False, "updatedAt": ""}],
}

errors = []
csp_console = []
CSP_LISTENER = """
window.__csp = [];
document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(
  `${e.violatedDirective} blocked ${e.blockedURI || '(inline)'} at ${e.sourceFile || location.pathname}:${e.lineNumber}`));
"""


def collect_csp(page, where):
    found = page.evaluate("window.__csp || []")
    print(f"CSP violations on {where}: {len(found)}")
    return [f"{where}: {v}" for v in found]


def style_hashes_allowed(page):
    """Every <style> element in the live page must be allowed by a hash in the policy."""
    texts = page.evaluate("[...document.querySelectorAll('style')].map((s) => s.textContent)")
    allowed = set(re.findall(r"'(sha256-[^']+)'", policy_for("/")))
    live = {"sha256-" + base64.b64encode(hashlib.sha256(t.encode()).digest()).decode() for t in texts}
    print(f"<style> elements: {len(texts)}; all allowed by hash: {live <= allowed}")
    return live <= allowed


violations = []
def shot(page, name):
    if OUT:
        page.screenshot(path=f"{OUT}/{name}.png", full_page=False)


def banner(page, where):
    """The demo banner is on screen at the top and after scrolling to the end of the page."""
    b = page.locator(".demo-banner")
    expect(b).to_have_text("Demo: no real payment")
    for y in ("document.body.scrollHeight", "0"):
        page.evaluate(f"window.scrollTo(0, {y})")
        expect(b, where).to_be_in_viewport(ratio=1)


def otari_handlers(otari, issuer):
    """Route handlers for a mocked Otari region at issuer (step 9): its sign-in page, key exchange and
    model API. Any other request is refused and recorded in otari["refused"]."""

    def refuse(route):
        otari["refused"].append(route.request.url)
        route.abort()

    def otari_host(route):
        req = route.request
        if req.url.startswith(f"{issuer}/api/v1/oauth/apps/authorize"):
            otari["authorize"] = req.url
            q = parse_qs(urlparse(req.url).query)
            back = f"{q['redirect_uri'][0]}?code=test-code&state={q['state'][0]}&iss={quote(issuer, safe='')}"
            # Not a 302: Playwright does not route the request after a redirect it fulfilled, so the
            # page would come back without the CSP. A refresh makes the return a new, routed load.
            return route.fulfill(status=200, content_type="text/html",
                                 body=f'<meta http-equiv="refresh" content="0;url={html.escape(back)}">')
        if req.url == f"{issuer}/api/v1/oauth/apps/token":
            if req.method == "OPTIONS":
                return route.fulfill(status=204, headers={"access-control-allow-origin": ORIGIN,
                                                          "access-control-allow-headers": "*",
                                                          "access-control-allow-methods": "POST"})
            if req.method == "POST":
                otari["token"] = parse_qs(req.post_data or "")
                return route.fulfill(status=200, content_type="application/json",
                                     headers={"access-control-allow-origin": ORIGIN},
                                     body=json.dumps({"access_token": "otk_test_oja_key"}))
        if req.url.startswith(f"{issuer}/api/v1/"):
            # A model call with the new key: answer like an OpenAI-compatible router, never the real one.
            return route.fulfill(status=200, content_type="application/json",
                                 headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"},
                                 body=json.dumps({"data": [{"id": "alibaba/qwen3.8-flash"}]}))
        refuse(route)

    return refuse, otari_host


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    prepare(context)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: csp_console.append(m.text) if "Content Security Policy" in m.text else None)
    page.on("console", lambda m: print(f"console {m.type}: {m.text[:300]}") if m.type == "error" else None)
    page.add_init_script(CSP_LISTENER)
    page.add_init_script(f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(PROFILE))});")
    page.goto(SITE)

    # 1. Catalogue renders from the arbiter, with no floors.
    expect(page.locator(".item-card").first).to_be_visible(timeout=15000)
    cards = page.locator(".item-card").count()
    assert cards >= 4, cards
    assert "floor" not in page.locator("#catalog-body").inner_text().lower()
    expect(page.locator("#assistant-status")).to_contain_text("connected", timeout=15000)
    banner(page, "index")
    shot(page, "1-market")
    print(f"catalogue: {cards} items; assistant: {page.locator('#assistant-status').inner_text()}")
    if os.environ.get("TT_PROBE") == "1":
        # Negative control: a raw HTML write must be refused and reported under the page CSP.
        refused = page.evaluate("""() => { const d = document.createElement('div');
            try { d.innerHTML = '<b>tt probe</b>'; return false; } catch (e) { return String(e); } }""")
        print("TT_PROBE: raw innerHTML write refused:", refused)

    # 1b. Earlier receipts still verify on this page (VERIFY_RECEIPTS), before anything is negotiated.
    for rid in VERIFY_RECEIPTS:
        page.evaluate("() => { document.querySelector('#v-out').textContent = ''; }")
        page.fill("#v-id", rid.strip())
        page.click("#verify-form button")
        expect(page.locator("#v-out")).to_have_text(re.compile(r"\S"), timeout=10000)
        said = page.locator("#v-out").inner_text()
        assert said.startswith("Valid"), f"{rid}: {said}"
        print("earlier receipt:", rid.strip(), "|", said)
    if VERIFY_ONLY:
        violations += collect_csp(page, "index (earlier receipts)")
        browser.close()
        violations += [f"console: {m}" for m in csp_console]
        print("CSP violations in total:", len(violations))
        for v in violations:
            print("  ", v)
        assert not errors, errors
        assert not violations, "CSP violations"
        print(f"VERIFY ONLY OK: {len(VERIFY_RECEIPTS)} earlier receipt(s) valid; nothing was negotiated")
        sys.exit(0)

    # 2. Haggle by hand, then accept through the page's own dialog.
    page.select_option("#h-sku", "garri-ijebu-50kg")
    page.fill("#h-qty", "2")
    page.fill("#h-hours", str(GARRI_HOURS))
    page.fill("#h-max", "100000")
    print(f"manual terms: garri-ijebu-50kg x2 within {GARRI_HOURS} h, maximum 100000")
    page.click("#haggle-form button[type=submit]")
    try:
        expect(page.locator(".deal").first).to_be_visible(timeout=10000)
    except AssertionError:
        print("manual negotiation refused, page says:", page.locator("#flash").inner_text())
        raise
    first_offer = page.locator(".offers li").first.inner_text()
    print("manual offers:", " | ".join(page.locator(".offers li").all_inner_texts()).replace("\n", " "))
    page.locator(".offers li button").first.click()
    expect(page.locator("#confirm")).to_be_visible()
    shot(page, "2-confirm")
    page.click("#confirm button[value=confirm]")
    expect(page.locator(".receipt").first).to_contain_text("Signature verified", timeout=10000)
    badge = page.locator(".receipt .badge").first.inner_text()
    assert not PINNED or badge.lower() == "signature verified", badge  # no "dev key, not pinned"
    receipt_id = page.locator(".receipt .small").first.inner_text().split()[1]
    print("manual receipt:", receipt_id, "| badge:", badge)

    # 3. Verify the receipt by id with the in-browser check.
    page.fill("#v-id", receipt_id)
    page.click("#verify-form button")
    expect(page.locator("#v-out")).to_contain_text("Valid", timeout=10000)
    page.locator("#haggle").scroll_into_view_if_needed()
    shot(page, "3-settled")

    # 3b. Multi-currency (slice 3b): a USD and a USDC deal by hand, where the market lists them (the demo
    # export listings; skipped on a market that has not been seeded with them). Each amount shows in its
    # own currency, the receipt is signed and verified, and the verifier names the currency and decimals.
    for sku, currency, max_total, amount in (("sesame-25kg", "USD", "45", r"\$\d+\.\d\d"), ("shea-butter-1kg", "USDC", "12.5", r"\d+\.\d{2,6} USDC")):
        if page.locator(f'#h-sku option[value="{sku}"]').count() == 0:
            print(f"{currency} deal: {sku} is not listed on this market, skipped")
            continue
        page.select_option("#h-sku", sku)
        expect(page.locator("#h-max-currency")).to_have_text(currency)
        page.fill("#h-qty", "1")
        page.fill("#h-hours", str(EXPORT_HOURS))
        page.fill("#h-max", max_total)
        print(f"{currency} terms: {sku} x1 within {EXPORT_HOURS} h, maximum {max_total}")
        page.click("#haggle-form button[type=submit]")
        try:
            expect(page.locator(".deal").first).to_contain_text(f"1 × {sku}", timeout=10000)
        except AssertionError:
            print(f"{currency} negotiation refused, page says:", page.locator("#flash").inner_text())
            raise
        offer = page.locator(".deal").first.locator(".offers li").first
        assert re.search(amount, offer.inner_text()), offer.inner_text()
        print(f"{currency} offer:", offer.inner_text().replace("\n", " "))
        receipts_before = page.locator(".receipt").count()
        offer.locator("button").click()
        expect(page.locator("#confirm")).to_be_visible()
        assert re.search(amount, page.locator("#confirm-details").inner_text()), page.locator("#confirm-details").inner_text()
        page.click("#confirm button[value=confirm]")
        expect(page.locator(".receipt")).to_have_count(receipts_before + 1, timeout=10000)
        expect(page.locator(".receipt").first).to_contain_text("Signature verified", timeout=10000)
        assert re.search(amount, page.locator(".receipt").first.inner_text()), page.locator(".receipt").first.inner_text()
        rid = page.locator(".receipt .small").first.inner_text().split()[1]
        page.fill("#v-id", rid)
        page.click("#verify-form button")
        decimals = "6" if currency == "USDC" else "2"
        expect(page.locator("#v-out")).to_contain_text(f"currency {currency}", timeout=10000)
        expect(page.locator("#v-out")).to_contain_text(f"{decimals} decimals")
        print(f"{currency} receipt:", rid, "|", page.locator("#v-out").inner_text())

    receipts_by_hand = page.locator(".receipt").count()  # 1, or 3 with the USD and USDC deals

    # 4. The assistant: read market, negotiate (visitor confirms), show offers.
    page.locator("#assistant").scroll_into_view_if_needed()
    page.fill("#ns-input", f"I need 2 bags of rice within {RICE_HOURS} hours and won't pay more than 170,000 naira in total.")
    page.click("#ns-send")
    dialog = page.locator("dialog.assistant-review[open]")
    expect(dialog).to_be_visible(timeout=20000)
    dtext = dialog.inner_text()
    assert "Send this sealed bid" in dtext and "170,000" in dtext, dtext
    shot(page, "4-agent-bid-dialog")
    print(f"agent terms: rice-50kg x2 within {RICE_HOURS} h, maximum 170000")
    dialog.locator("button", has_text="Seal and negotiate").click()
    try:
        expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("Which one", timeout=20000)
    except AssertionError:
        said = page.locator("#ns-msgs .ns-msg.bot").last.inner_text()
        code = re.search(r"refusal code: ([a-z_]+)", said)
        print("agent got no offers; refusal code:", code.group(1) if code else "(none)", "| said:", said[:400])
        raise
    print("agent offers:", page.locator("#ns-msgs .ns-msg.bot").last.inner_text().replace("\n", " ")[:300])

    # 5. Accept the cheapest: the runtime-owned confirmation, then a signed receipt.
    page.fill("#ns-input", "Accept the cheapest offer.")
    page.click("#ns-send")
    expect(dialog).to_be_visible(timeout=20000)
    assert "Accept this offer" in dialog.inner_text()
    dialog.locator("button", has_text="Accept and settle").click()
    expect(page.locator("#ns-msgs .ns-msg.bot").last).to_contain_text("rct_", timeout=20000)
    print("agent:", page.locator("#ns-msgs .ns-msg.bot").last.inner_text())
    shot(page, "5-agent-settled")
    assert page.locator(".receipt").count() == receipts_by_hand + 1
    if not LIVE:
        # P5.1: the front agent delegated, and only the dealer negotiated and accepted.
        calls = json.loads(urllib.request.urlopen("http://127.0.0.1:8799/_calls").read())
        made = [(c["agent"], c["decision"]) for c in calls]
        assert made.count(("oja_steward", "oja_dealer")) == 2, made
        assert ("oja_dealer", "website_negotiate") in made and ("oja_dealer", "website_accept_offer") in made, made
        assert not any(d in ("website_negotiate", "website_accept_offer") and a != "oja_dealer" for a, d in made), made
        # A message has 90 seconds for all its model calls: five for a bid, five for a purchase, and only the dealer reads the market.
        assert len(made) == 10 and ("oja_steward", "website_get_market_state") not in made, made
        print("agent calls:", made)
    assert style_hashes_allowed(page), "a live <style> element is not allowed by the policy's hashes"
    violations += collect_csp(page, "index (after the full flow)")

    # 6. Phone layout.
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(SITE)
    expect(page.locator(".item-card").first).to_be_visible(timeout=15000)
    banner(page, "index (phone)")
    shot(page, "6-mobile")
    violations += collect_csp(page, "index (phone)")

    # 7. The seller console, whose script moved out of the HTML for the CSP.
    page.goto(f"{ORIGIN}/vendor.html")
    expect(page.locator("#host")).to_have_text(urlparse(ARBITER).netloc, timeout=10000)
    # P1.6: the seller console checks the arbiter's /health first.
    expect(page.locator("#arbiter-health")).to_contain_text("Arbiter healthy", timeout=10000)
    print("vendor page health line:", page.locator("#arbiter-health").inner_text())
    banner(page, "vendor")
    shot(page, "7-vendor")
    print("demo banner: visible on the market (desktop, phone) and seller pages, also after scrolling")
    violations += collect_csp(page, "vendor")

    # 7b. Sprint 1 slice 2: another site frames Oja's bridge under the bridge's real CSP (Trusted Types on).
    # http://localhost:8081 is the local storefront's origin, a different site from 127.0.0.1:8080; it
    # mirrors Oja's runtime files so its page can load the runtime's bridge client. Only it gets
    # verify_receipt; any other site (localhost:8082) gets only the catalogue.
    if not LIVE:
        def bridge_probe(caller):
            def mirror(route):
                path = urlparse(route.request.url).path
                if path == "/probe.html":
                    return route.fulfill(status=200, content_type="text/html", body="<!doctype html><title>probe</title>", headers={
                        "content-security-policy": f"default-src 'none'; script-src 'self'; connect-src 'self'; frame-src {ORIGIN}; require-trusted-types-for 'script'; trusted-types agentify-website"})
                route.fulfill(response=route.fetch(url=ORIGIN + path))
            ctx = browser.new_context()
            prepare(ctx)
            ctx.grant_permissions(["local-network-access"], origin=caller)
            ctx.route(f"{caller}/**", mirror)
            ppage = ctx.new_page()
            ppage.on("pageerror", lambda e: errors.append(f"probe {caller}: {e}"))
            ppage.add_init_script(CSP_LISTENER)
            served = []
            ppage.on("response", lambda r: served.append(r.headers.get("content-security-policy", "")) if "/bridge/action-bridge" in r.url else None)
            ppage.goto(f"{caller}/probe.html")
            got = ppage.evaluate("""async ([target, receipt]) => {
                const { ActionBridgeClient } = await import("/runtime/action-transport.js");
                const c = new ActionBridgeClient(target, "Oja");
                await c.connect();
                const shared = (await c.request("catalog")).map((a) => a.name).sort();
                const market = await c.request("execute", { name: "get_market_state", args: {}, requestId: "probe-1" });
                let verify = null;
                if (shared.includes("verify_receipt")) verify = await c.request("execute", { name: "verify_receipt", args: { receipt_id: receipt }, requestId: "probe-2" });
                return { shared, items: (market.catalog || []).length, valid: verify && verify.valid };
            }""", [f"{ORIGIN}/bridge/action-bridge.html", receipt_id])
            # The bridge frame is still attached: read violations in the probe page and in every frame.
            found = [f"bridge probe {caller} ({urlparse(f.url).path}): {v}" for f in ppage.frames for v in f.evaluate("window.__csp || []")]
            ctx.close()
            return got, served, found
        got, served, found = bridge_probe("http://localhost:8081")
        print("bridge from the local storefront (cross-site):", {k: got[k] for k in ("shared", "items", "valid")}, "| bridge CSP has Trusted Types:", all("require-trusted-types-for 'script'" in c for c in served) and bool(served))
        assert got["shared"] == ["get_market_state", "verify_receipt"] and got["items"] > 0 and got["valid"] is True, got
        assert served and all("require-trusted-types-for 'script'" in c and "trusted-types agentify-website" in c for c in served), served
        violations += found
        other, _, found = bridge_probe("http://localhost:8082")
        print("bridge from another site:", other["shared"])
        assert other["shared"] == ["get_market_state"], other
        violations += found

    # 8. A custom Provider URL the page CSP blocks: the settings panel says so and names the allowed
    # providers, before and after the browser blocks the call. Separate context; its one expected
    # violation is checked here and not counted with the others.
    blocked_ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    prepare(blocked_ctx)
    bpage = blocked_ctx.new_page()
    bpage.on("pageerror", lambda e: errors.append(f"blocked-provider page: {e}"))
    bpage.add_init_script(CSP_LISTENER)
    blocked_profile = json.loads(json.dumps(PROFILE))
    blocked_profile["profiles"][0]["router"] = "https://llm.blocked.example/v1"
    bpage.add_init_script(f"localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(blocked_profile))});")
    bpage.goto(SITE)
    expect(bpage.locator("#assistant-status")).to_contain_text("connected", timeout=15000)
    notice = bpage.locator("#oja-router-blocked")
    expect(notice).to_contain_text("blocks https://llm.blocked.example", timeout=5000)
    for name in ["Otari", "Google AI Studio", "Groq", "OpenRouter", "OpenAI", "Anthropic"]:
        assert name in notice.text_content(), name
    print("blocked provider, before sending:", notice.text_content())
    bpage.fill("#ns-input", "Hello")
    bpage.click("#ns-send")
    expect(bpage.locator("#assistant-status")).to_contain_text("security policy blocks https://llm.blocked.example", timeout=15000)
    expect(notice).to_be_visible()
    bpage.locator("#oja-router-blocked").scroll_into_view_if_needed()
    shot(bpage, "8-provider-blocked")
    expected = bpage.evaluate("window.__csp || []")
    print("blocked provider, violations (expected):", expected)
    assert expected and all(v.startswith("connect-src blocked https://llm.blocked.example") for v in expected), expected
    print("blocked provider, after sending:", bpage.locator("#assistant-status").inner_text())
    blocked_ctx.close()

    # 9. Connect with Otari, US and EU (runtime since 4eff5fc: each region signs in on its own API host, which
    # is also its model router), with that host mocked: the authorize step is a top-level navigation that the
    # mock answers with a redirect back, and the key exchange is a fetch from the page, which connect-src must
    # allow. Every other external host is refused, so nothing reaches the real network.
    for region, host, button, shot_name in (("US", "api.otari.ai", "#ns-connect-otari", "9-otari-connected"),
                                           ("EU", "eu.api.otari.ai", "#ns-connect-otari-eu", "9b-otari-eu-connected")):
        issuer = f"https://{host}"
        otari_ctx = browser.new_context(viewport={"width": 1280, "height": 900})
        otari = {"authorize": None, "token": None, "refused": []}

        # Playwright passes (route, request) to a handler that takes two parameters, so each handler
        # takes only the route and gets this region's state from otari_handlers().
        refuse, otari_host = otari_handlers(otari, issuer)

        otari_ctx.route("https://**", refuse)
        if LIVE:
            for own in (ORIGIN, ARBITER):
                otari_ctx.route(f"{own}/**", lambda route: route.continue_())
        prepare(otari_ctx)
        otari_ctx.route(f"{issuer}/**", otari_host)
        opage = otari_ctx.new_page()
        opage.on("pageerror", lambda e, region=region: errors.append(f"otari {region} page: {e}"))
        opage.on("console", lambda m, region=region: csp_console.append(f"otari {region}: {m.text}") if "Content Security Policy" in m.text else None)
        opage.add_init_script(CSP_LISTENER)
        opage.goto(SITE)
        connect = opage.locator(button)
        expect(connect).to_be_visible(timeout=15000)
        connect.click()
        opage.wait_for_function("""() => (localStorage.getItem('nsweb-byok-profiles-v1') || '').includes('otk_test_oja_key')
          || [...(window.__csp || [])].length > 0""", timeout=15000)
        print(f"otari {region}: CSP violations so far:", opage.evaluate("window.__csp || []"))
        print(f"otari {region}: authorize", otari["authorize"])
        print(f"otari {region}: token exchange", otari["token"])
        assert otari["authorize"], f"the {region} Connect button did not navigate to {host}"
        q = parse_qs(urlparse(otari["authorize"]).query)
        assert q["client_id"] == [ORIGIN] and q["redirect_uri"] == [f"{ORIGIN}/"], q
        assert q["response_type"] == ["code"] and q["code_challenge_method"] == ["S256"] and q["state"][0], q
        assert "code_verifier" not in q, "the PKCE verifier must never be in a URL"
        assert otari["token"], f"the key exchange never reached {host} (blocked by connect-src?)"
        t = otari["token"]
        assert t["grant_type"] == ["authorization_code"] and t["code"] == ["test-code"] and t["client_id"] == [ORIGIN], t
        challenge = base64.urlsafe_b64encode(hashlib.sha256(t["code_verifier"][0].encode()).digest()).decode().rstrip("=")
        assert challenge == q["code_challenge"][0], "the verifier does not match the challenge"
        returned = [u for u in CSP_SERVED if "code=test-code" in u]
        assert returned, f"the page {host} sent the visitor back to was not served with the page CSP"
        expect(opage.locator("#ns-in-use")).to_contain_text("Otari", timeout=10000)
        assert "code=" not in opage.url, opage.url
        print(f"otari {region}: returned with CSP:", returned[-1])
        print(f"otari {region}: in use:", opage.locator("#ns-in-use").text_content(), "| refused:", otari["refused"])
        assert not otari["refused"], otari["refused"]
        expect(opage.locator("#ns-msgs")).to_contain_text("Connected to Otari", timeout=5000)
        expect(opage.locator("#assistant-status")).to_contain_text("connected", timeout=5000)
        opage.evaluate("document.querySelector('details.ns-settings').open = true")
        opage.locator("#assistant").scroll_into_view_if_needed()
        shot(opage, shot_name)
        violations += collect_csp(opage, f"index (Connect with Otari, {region})")
        otari_ctx.close()
    browser.close()

violations += [f"console: {m}" for m in csp_console]
print("CSP violations in total:", len(violations))
for v in violations:
    print("  ", v)
assert not errors, errors
assert not violations, "CSP violations"
print("BROWSER CHECK OK")
