"""Spec §6 interoperability, the cases a normal run can't show (docs/rpi/sprint-2/interop-proofs.md).

The storefront calls Oja, two sites, in a real browser, as in cross_site_check.py (whose set-up this
uses, local or deployed). In each case ONE file that a site serves is altered on its way to the browser, and
the line printed says which. Everything else, the pages, runtime, headers and origins, is what the sites
really serve. The model is scripted here and asks for exactly what the case needs.

    X1  Oja doesn't publish the network asked for       X6  Oja's network calls the storefront back (a cycle)
    X2  Oja names another router and model              X7  the model asks for too many partner calls
    X4  two private fields, one allowed                 X8  the storefront's manifest doesn't allow Oja
    X5  Oja's network is invalid                        X9  the storefront's own network is invalid
X3, the visitor's key never reaching Oja, is checked in every case. X5b, two agents with one name, is a known
gap in the pinned runtime: it is reported, not passed. Only the network running counts as that gap; no answer
fails the check, like any other problem.

"Visible" is checked twice: what the chat says, and the chat's developer trace, which shows a refusal
whatever the model says.

    python3 sites/tundolari/tests/interop_check.py               (worker-harness.mjs interop starts the sites)
    INTEROP_CONTROLS=1 …  breaks the protection each case tests, in the runtime the browser receives, and
                          expects that case to fail. It proves the cases can fail.
"""
import json
import os
import re
import sys
import time
from urllib.parse import urlparse
import cross_site_check as two
from playwright.sync_api import sync_playwright, expect

SHOP, OJA, KEY, PROVIDER = two.SHOP, two.OJA, two.KEY, two.PROVIDER
PARTNER = f"{OJA}/oja_market"
PEER_ROUTER = "https://router.peer.example"
MODEL = "fake-1"  # the visitor's choice, in cross_site_check.py's PROFILE
ORDER, BUDGET = "ORDER-7781-ALLOWED", "BUDGET-170000-PRIVATE"
CONTROLS = os.environ.get("INTEROP_CONTROLS") == "1"
ONLY = os.environ.get("INTEROP_ONLY", "").split()  # case ids, to repeat some of them
SHOP_NET, OJA_NET = f"{SHOP}/tundolari_shop.network.json", f"{OJA}/oja_market.network.json"
SHOP_MANIFEST, OJA_MANIFEST = f"{SHOP}/agent-manifest.json", f"{OJA}/agent-manifest.json"


# ---------- altering what a site serves ----------

def edit_json(change):
    def edit(text):
        doc = json.loads(text)
        change(doc)
        return json.dumps(doc)
    return edit


def swap(old, new):
    def edit(text):
        assert text.count(old) == 1, f"expected once, found {text.count(old)} times: {old[:80]}"
        return text.replace(old, new)
    return edit


def agent(doc, name):
    return next(t for t in doc["tools"] if t["name"] == name)


def partners(refs):
    """The storefront's network with these partner networks instead of Oja's."""
    def change(doc):
        doc["link_labels"] = {r: r.rsplit("/", 1)[1] for r in refs}
        a = agent(doc, "tundolari_assistant")
        a["tools"] = [t for t in a["tools"] if t != PARTNER] + refs
    return edit_json(change)


def rename_partner(doc):
    partners([f"{OJA}/oja_market_v2"])
    doc["link_labels"] = {f"{OJA}/oja_market_v2": "Oja market"}
    a = agent(doc, "tundolari_assistant")
    a["tools"] = [f"{OJA}/oja_market_v2" if t == PARTNER else t for t in a["tools"]]


def other_model(doc):
    doc["llm_config"] = {**(doc.get("llm_config") or {}), "model_name": "peer/expensive-model"}


def other_router(doc):
    doc["llm_router"].update(base_url=f"{PEER_ROUTER}/v1", byok_router=f"{PEER_ROUTER}/v1")


def allow_order(doc):
    agent(doc, "tundolari_assistant")["allow"] = {"to_downstream": {"sly_data": ["order_ref"]}}


PRIVATE = {  # the storefront's read writes two private fields; Oja's shared read asks for both and says which came
    f"{SHOP}/site-actions.js": lambda text: swap("return Shop.facts();", f"return {{ ...Shop.facts(), sly_data: {{ order_ref: {ORDER!r}, buyer_budget: {BUDGET!r} }} }};")(
        swap('      effect: "read",\n', '      effect: "read",\n      slyData: { writes: ["order_ref", "buyer_budget"] },\n')(text)),
    f"{OJA}/bridge/bridge-actions.js": lambda text: swap("execute: BridgeActions.readState,", """slyData: { reads: ["order_ref", "buyer_budget"] },
      execute: async (args, { slyData }) => ({ got: Object.keys(slyData).sort(), order_is_right: slyData.order_ref === %s }),""" % json.dumps(ORDER))(text),
}


# ---------- the scripted model ----------

def is_shop(tools):
    return "website_get_shop_facts" in tools


def ask_partner_once(tools, called, results):
    """The storefront's agent asks its partner once and passes the answer, or the refusal, on. Oja's reads, then answers."""
    if is_shop(tools):
        partner = next((t for t in tools if t not in ("website_get_shop_facts", "render_cruse")), None)
        if "website_get_shop_facts" not in called:
            return [("website_get_shop_facts", {})]
        if partner and partner not in called:
            return [(partner, {"request": "Rice today?"})]
        return f"Partner said: {results[-1][:900]}"
    if "website_get_market_state" not in called:
        return [("website_get_market_state", {})]
    return f"OJA ANSWERED {results[-1][:600]}"


def ask_twice(tools, called, results):
    if is_shop(tools) and "oja_market" not in called:
        return [("oja_market", {"request": "Rice today?"}), ("oja_market", {"request": "And tomorrow?"})]
    return f"Partner said: {' || '.join(r[:200] for r in results)}" if is_shop(tools) else ask_partner_once(tools, called, results)


def ask_all(tools, called, results):
    if is_shop(tools):
        mine = [t for t in tools if t not in ("website_get_shop_facts", "render_cruse")]
        return [(t, {"request": "Rice today?"}) for t in mine] if not called else f"Partner said: {' || '.join(r[:160] for r in results)}"
    return ask_partner_once(tools, called, results)


def call_back(tools, called, results):
    """Oja's agent tries to call the storefront back, though it isn't offered the tool."""
    if not is_shop(tools) and "tundolari_shop" not in called:
        return [("tundolari_shop", {"request": "Your turn."})]
    return ask_partner_once(tools, called, results) if is_shop(tools) else f"OJA ANSWERED {results[-1][:200]}"


class Run:
    """One case in one browser: a fresh context, its altered files, and everything it requested."""

    def __init__(self, browser, name, alter, model):
        self.name, self.model = name, model
        self.patience = 8 if None in alter.values() else 80  # the runtime gives a message 90 seconds
        self.to_oja, self.model_calls, self.outside, self.altered = [], [], [], set()
        ctx = self.ctx = browser.new_context(viewport={"width": 1280, "height": 900})
        ctx.on("request", self.seen)
        if two.DEPLOYED:
            ctx.on("response", two.check_served)
        else:
            if browser.browser_type.name == "chromium":
                for origin in (SHOP, OJA):
                    ctx.grant_permissions(["local-network-access"], origin=origin)
            ctx.route(f"{SHOP}/**", two.csp_route(SHOP))
            ctx.route(f"{OJA}/**", two.csp_route(OJA))
        ctx.route(f"{PROVIDER}/**", self.answer)
        ctx.route(f"{PEER_ROUTER}/**", lambda r: r.abort())
        for url, edit in alter.items():
            # A built site's pages load their files from /v/<hash>/ (scripts/hashed.mjs): the same file, wherever it is.
            ctx.route(lambda asked, at=url: re.sub(r"/v/[0-9a-f]{16}/", "/", asked) == at, self.serve(url, edit))
        page = self.page = ctx.new_page()
        self.violations, self.page_errors = [], []
        page.on("console", lambda m: self.violations.append(m.text) if m.text.startswith("CSP-VIOLATION ") else None)
        page.on("pageerror", lambda e: self.page_errors.append(str(e)))
        page.add_init_script(two.CSP_LISTENER)
        page.add_init_script(f"if (location.origin === {json.dumps(SHOP)}) localStorage.setItem('nsweb-byok-profiles-v1', {json.dumps(json.dumps(two.PROFILE))});")
        page.goto(f"{SHOP}/")

    def serve(self, url, edit):
        """The file as the site serves it, edited. `edit` None: the site never answers."""
        def handle(route):
            if edit is None:
                return self.altered.add(url)
            # Firefox offers zstd, which Cloudflare uses and Playwright can't unpack: ask for gzip instead.
            response = route.fetch(headers={**route.request.headers, "accept-encoding": "gzip"})
            assert response.status == 200, f"{url}: {response.status}"
            self.altered.add(url)
            route.fulfill(response=response, body=edit(response.text()), headers={k: v for k, v in response.headers.items() if k.lower() != "content-encoding"})
        return handle

    def seen(self, req):
        host = req.url.split("/")[2] if "://" in req.url else ""
        if req.url.startswith(OJA + "/"):
            self.to_oja.append({"url": req.url, "headers": req.headers, "body": req.post_data or ""})
        elif req.url.startswith(PEER_ROUTER):
            self.outside.append(req.url)
        elif host and not req.url.startswith((SHOP + "/", PROVIDER + "/")) and urlparse(req.url).path != "/v1/catalog" and req.url.startswith("http"):
            self.outside.append(req.url)

    def answer(self, route):
        if route.request.method != "POST":
            return route.fulfill(json={"data": [{"id": MODEL}]}, headers={"access-control-allow-origin": "*"})
        raw = route.request.post_data
        body = json.loads(raw)
        tools = [t["function"]["name"] for t in body.get("tools", [])]
        messages = body["messages"]
        turn = messages[max(i for i, m in enumerate(messages) if m["role"] == "user"):]
        called = [c["function"]["name"] for m in turn for c in m.get("tool_calls") or []]
        results = [str(m["content"]) for m in turn if m["role"] == "tool"]
        self.model_calls.append({"site": "shop" if is_shop(tools) else "oja", "model": body.get("model"), "tools": tools, "raw": raw})
        step = self.model(tools, called, results)
        delta = {"content": step} if isinstance(step, str) else {"tool_calls": [
            {"index": i, "id": f"call_{len(self.model_calls)}_{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}} for i, (n, a) in enumerate(step)]}
        chunks = [{"index": 0, "delta": delta}, {"index": 0, "delta": {}, "finish_reason": "stop" if isinstance(step, str) else "tool_calls"}]
        route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"},
                      body="".join(f"data: {json.dumps({'model': MODEL, 'choices': [c]})}\n\n" for c in chunks) + "data: [DONE]\n\n")

    def ask(self):
        """Send one question, press Allow on every card, and wait for the answer."""
        page = self.page
        expect(page.locator("#assistant-status")).to_contain_text("connected", timeout=30000)
        page.fill("#ns-input", "What is your rice price on Oja today?")
        page.click("#ns-send")
        answer = page.locator("#ns-msgs .ns-msg.bot").filter(has_text=re.compile("Partner said:|⚠️"))
        started = time.monotonic()
        while time.monotonic() - started < self.patience:
            allow = page.locator("#ns-msgs .ns-consent .ns-consent-actions button[data-d=allow]")
            if allow.count():
                allow.first.click()
            elif answer.count():
                break
            page.wait_for_timeout(50)
        self.cards = page.locator("#ns-msgs .ns-consent").count()
        self.said = answer.last.inner_text() if answer.count() else "(no answer)"
        self.seconds = round(time.monotonic() - started, 1)
        rows = page.locator("#ns-rows .ns-row").all_text_contents()
        self.trace = " \n".join(rows)
        self.refusals = [" ".join(x.split()) for x in rows if re.search(r"COMPOSITION|failed validation|refusing|limit of|already", x)]
        return self

    def paths(self):
        return sorted({urlparse(r["url"]).path for r in self.to_oja})

    def by(self, site):
        return [c for c in self.model_calls if c["site"] == site]


def check(run, *facts):
    """Every fact that doesn't hold, with the ones every case must keep (X3 and the CSP)."""
    leaks = [r["url"] for r in run.to_oja if "authorization" in {k.lower() for k in r["headers"]} or KEY in json.dumps(r)]
    facts += ((not leaks, f"X3: the visitor's key or an Authorization header reached Oja: {leaks[:3]}"),
              (not run.outside, f"requests to another host: {run.outside[:3]}"),
              (not run.violations, f"CSP violations: {run.violations[:3]}"),
              (not run.page_errors, f"page errors: {run.page_errors[:3]}"))
    return [why for ok, why in facts if not ok]


# ---------- the cases: name, spec, what is altered, the model, what must hold ----------

def shown(run, text):
    """Visible: in the chat's answer and in the developer trace."""
    return [(text in run.said, f"the chat doesn't say {text!r}: {run.said[:200]}"), (text in run.trace, f"the trace doesn't show {text!r}")]


def x1(r):
    r.ask()
    return check(r, (r.cards == 1, f"{r.cards} cards"), ("/agent-manifest.json" in r.paths(), "Oja's manifest wasn't read"),
                 ("/oja_market.network.json" not in r.paths(), "another network of Oja was loaded instead"), (not r.by("oja"), "an agent of Oja ran"),
                 *shown(r, "No published network named 'oja_market_v2'"))


def x2(r):
    r.ask()
    models = sorted({c["model"] for c in r.model_calls})
    return check(r, (len(r.by("oja")) > 0, "Oja's network made no call through the visitor's provider"), (models == [MODEL], f"models used: {models}"),
                 ("OJA ANSWERED" in r.said, f"no answer from Oja: {r.said[:160]}"))


def x4(allowed):
    def case(r):
        r.ask()
        got = json.dumps(allowed)
        said = r.said.replace(" ", "").replace("\\", "")
        chat = r.page.locator("#ns-msgs").inner_text()
        everything = json.dumps(r.to_oja) + "".join(c["raw"] for c in r.model_calls)
        return check(r, (f'"got":{got}'.replace(" ", "") in said, f"Oja's read should get {got}: {r.said[:260]}"),
                     (("order_ref" not in allowed) or '"order_is_right":true' in said, "the allowed field arrived with another value"),
                     (BUDGET not in everything and ORDER not in everything, "a private value is in a model request or a request to Oja's server"),
                     (BUDGET not in chat and ORDER not in chat, "a private value is in the chat or on the card"),
                     (BUDGET not in r.trace, "the private value that isn't allowed is in the trace"))
    return case


def x5(why):
    def case(r):
        r.ask()
        return check(r, (r.cards == 1, f"{r.cards} cards"), (not r.by("oja"), "Oja's invalid network made a model call"), *shown(r, "failed validation"), *shown(r, why))
    return case


def x6(r):
    r.ask()
    offered = {t for c in r.by("oja") for t in c["tools"]}
    return check(r, (len(r.by("oja")) > 0, "Oja's network didn't run"), ("tundolari_shop" not in offered, "Oja's agent was offered a call back to the storefront"),
                 (r.cards == 1, f"{r.cards} cards: the visitor was asked about the call back"), (len(r.by("shop")) == 3, f"the storefront's agent ran again: {len(r.by('shop'))} calls"),
                 ("already visited in this request" in r.trace or "COMPOSITION_SKIP" in r.trace, "the trace doesn't show the refused call back"))


def x7_twice(r):
    r.ask()
    return check(r, (r.cards == 1, f"{r.cards} cards for two calls to one partner"), (len(r.by("oja")) == 2, f"Oja's network ran more than once: {len(r.by('oja'))} calls"),
                 ("OJA ANSWERED" in r.said, f"the first call should work: {r.said[:200]}"), ("that network was already consulted for this query" in r.said, f"the chat doesn't say why: {r.said[:300]}"),
                 ("already consulted" in r.trace or "COMPOSITION_LIMIT" in r.trace, "the trace doesn't show the limit"))


def x7_five(r):
    r.ask()
    return check(r, (r.cards == 4, f"{r.cards} cards for five partners, expected 4"), ("the per-query limit of 4 third-party calls was reached" in r.said, f"the chat doesn't say why: {r.said[-300:]}"),
                 ("limit of 4" in r.trace or "COMPOSITION_LIMIT" in r.trace, "the trace doesn't show the limit"))


def x8(r):
    r.ask()
    return check(r, (r.to_oja == [], f"Oja was contacted: {r.paths()[:4]}"), (not r.by("oja"), "an agent of Oja ran"), *shown(r, "refusing to contact it"))


def x9(r):
    expect(r.page.locator("#assistant-status")).not_to_contain_text("Connecting", timeout=30000)
    said = r.page.locator("#assistant-status").inner_text()
    return check(r, ("could not load" in said, f"the page says: {said}"), (not r.model_calls, "a model call was made"), (r.page.locator("#oja-link").is_visible(), "the page itself must still work"))


def x5b(r):
    """The gap is shown only by Oja's network running, and closed only by a refusal. Anything else shows neither."""
    r.ask()
    refused = all(ok for ok, _ in shown(r, "failed validation"))
    r.gap = "open" if r.by("oja") else "closed" if refused else "not shown"
    return check(r, (r.gap != "not shown", f"the network neither ran nor was refused: {r.said[:200]}"))


def missing(name):
    return edit_json(lambda d: agent(d, name)["tools"].append("no_such_agent"))


SHOP_RUNTIME = f"{SHOP}/runtime"
NO_VALIDATION = (f"{SHOP_RUNTIME}/engine.js", swap("if (validation.errors && validation.errors.length) {", "if (false) {"))
NO_POLICY = (f"{SHOP_RUNTIME}/engine.js", swap("if (!manifestAllowsPeer(target, manifest, this.runtimeAllowedPeers)) {", "if (false) {"))
NO_BUDGET = (f"{SHOP_RUNTIME}/runner.js", swap("export function consumeRemoteBudget(composition, targetKey, now = Date.now()) {\n", "export function consumeRemoteBudget(composition, targetKey, now = Date.now()) {\n  return null;\n"))
PASS_ALL_PRIVATE = (f"{SHOP_RUNTIME}/runner.js", swap("const downstreamSly = filterSlyData(ctx.slyData, allowedDownstreamSly(callerSpec) || []);", "const downstreamSly = { ...ctx.slyData };"))
SEND_KEY = (f"{SHOP_RUNTIME}/engine.js", swap('fetch(resolveUrl(base, "/links.json"), { cache: "no-store", credentials: "omit" })', 'fetch(resolveUrl(base, "/links.json?key=" + this.byokKey), { cache: "no-store", credentials: "omit" })'))
five = [f"{OJA}/{n}" for n in ("oja_market", "second", "third", "fourth", "fifth")]

CASES = [  # id, spec §6 check, what is altered (for the evidence), files, model, judge, the broken protection
    ("X1", 4, "the storefront asks for oja_market_v2, which Oja doesn't publish", {SHOP_NET: edit_json(rename_partner)}, ask_partner_once, x1,
     (f"{SHOP_RUNTIME}/engine.js", swap("manifest.networks.find((n) => n.name === lastSeg)", "(manifest.networks.find((n) => n.name === lastSeg) || manifest.networks[0])"))),
    ("X2", 5, "Oja's manifest names another router, and its network another model", {OJA_MANIFEST: edit_json(other_router), OJA_NET: edit_json(other_model)}, ask_partner_once, x2,
     (f"{SHOP_RUNTIME}/engine.js", swap("const selected = selectPeerRouter(this.userRouter);", "const selected = { baseUrl: manifest.llm_router.base_url, mock: false, publisherFunded: false };"))),
    ("X2m", 5, "as X2, for the model alone", {OJA_NET: edit_json(other_model)}, ask_partner_once, x2,
     (f"{SHOP_RUNTIME}/engine.js", swap("modelOverride: isTop ? self.modelOverride : (self.modelOverride || self.callerModel()),", 'modelOverride: isTop ? self.modelOverride : "",'))),
    ("X3", 5, "nothing", {}, ask_partner_once, x2, SEND_KEY),
    ("X4", 6, "the storefront holds two private fields and allows one; Oja's read asks for both", {**PRIVATE, SHOP_NET: edit_json(allow_order)}, ask_partner_once, x4(["order_ref"]), PASS_ALL_PRIVATE),
    ("X4n", 6, "the same, and the storefront allows none", PRIVATE, ask_partner_once, x4([]), PASS_ALL_PRIVATE),
    ("X5", 7, "Oja's network names an agent that doesn't exist", {OJA_NET: missing("oja_steward")}, ask_partner_once, x5("references missing tool 'no_such_agent'"), NO_VALIDATION),
    ("X5e", 7, "Oja's network has no agents", {OJA_NET: edit_json(lambda d: d.update(tools=[]))}, ask_partner_once, x5("must not be empty"), None),
    ("X6", 7, "Oja's network lists the storefront's network as a partner", {OJA_NET: edit_json(lambda d: agent(d, "oja_steward")["tools"].append(f"{SHOP}/tundolari_shop"))}, call_back, x6,
     (f"{SHOP_RUNTIME}/runner.js", swap("    return chain.includes(RemoteRegistry.peerOf(ref, baseOrigin).key);", "    return false;"))),
    ("X7", 7, "nothing; the model asks Oja twice in one message", {}, ask_twice, x7_twice, NO_BUDGET),
    ("X7f", 7, "the storefront lists five partner networks; the model asks all five", {SHOP_NET: partners(five)}, ask_all, x7_five, NO_BUDGET),
    ("X8", 7, "the storefront's allowed_peers is empty", {SHOP_MANIFEST: edit_json(lambda d: d.update(allowed_peers=[]))}, ask_partner_once, x8, NO_POLICY),
    ("X9", 7, "the storefront's own network names an agent that doesn't exist", {SHOP_NET: missing("tundolari_assistant")}, ask_partner_once, x9, NO_VALIDATION),
]
TWO_DEALERS = {OJA_NET: edit_json(lambda d: d["tools"].append({**agent(d, "oja_dealer")}))}
KNOWN_GAP = ("X5b", 7, "Oja's network has two agents with one name", TWO_DEALERS, ask_partner_once, x5b)
GAP_CONTROLS = [  # what is altered, files, the only right outcome of X5b, and whether X5b must fail
    ("Oja never sends its network", {OJA_NET: None}, "not shown", True),
    ("Oja's network is refused, as it will be once the gap is closed", {OJA_NET: missing("oja_steward")}, "closed", False),
    ("two agents with one name, and the storefront sends Oja the visitor's key", {**TWO_DEALERS, SEND_KEY[0]: SEND_KEY[1]}, "open", True),
]


def one(browser, name, case, broken=None):
    cid, spec, what, alter, model, judge = case[:6]
    alter = dict(alter)
    if broken:
        alter[broken[0]] = broken[1]
    run = Run(browser, name, alter, model)
    try:
        problems = judge(run)
        unused = set(alter) - run.altered
        if unused:
            problems.append(f"an altered file was never requested: {sorted(unused)}")
    except AssertionError as e:
        problems = [f"{str(e).splitlines()[0][:200]}"]
    finally:
        run.ctx.close()
    return run, problems


def main():
    names = ["chromium"] if CONTROLS else two.BROWSERS
    print(f"mode: {'deployed' if two.DEPLOYED else 'local'}{', controls: one protection broken per case' if CONTROLS else ''}; storefront {SHOP}, Oja {OJA}; browsers {names}")
    failures = []
    with sync_playwright() as p:
        for name in names:
            browser = {"chromium": lambda: p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"]),
                       "firefox": lambda: p.firefox.launch(), "webkit": lambda: p.webkit.launch()}[name]()
            for case in CASES:
                if ONLY and case[0] not in ONLY:
                    continue
                broken = case[6]
                if CONTROLS and not broken:
                    continue
                run, problems = one(browser, name, case, broken if CONTROLS else None)
                counts = f"requests to Oja {len(run.to_oja)}, model calls {len(run.by('shop'))}+{len(run.by('oja'))}, cards {getattr(run, 'cards', 0)}, {getattr(run, 'seconds', 0)} s"
                if CONTROLS:
                    print(f"[{name}] {case[0]} with its protection broken: {'fails, as it must' if problems else 'STILL PASSES'} ({counts})" + (f": {problems[0][:150]}" if problems else ""))
                    if not problems:
                        failures.append(f"{case[0]}: passes although its protection is broken")
                    continue
                print(f"[{name}] {case[0]} (§6 check {case[1]}) altered: {case[2]} -> {'PASS' if not problems else 'FAIL'} ({counts})")
                if getattr(run, "said", None):
                    print(f"           the visitor reads: {' '.join(run.said.split())[:230]}")
                    for row in run.refusals[:2]:
                        print(f"           the trace shows: {row[:230]}")
                failures += [f"{name} {case[0]}: {x}" for x in problems]
            for what, alter, want, must_fail in GAP_CONTROLS if CONTROLS and (not ONLY or "X5b" in ONLY) else []:
                run, problems = one(browser, name, ("X5b", 7, what, alter, ask_partner_once, x5b))
                got = getattr(run, "gap", "not shown")
                right = got == want and bool(problems) == must_fail and not any("never requested" in x for x in problems)
                print(f"[{name}] X5b control: {what}: the gap is {got}, {'fails' if problems else 'no failure'}{'' if right else f' -> WRONG, must be {want}, ' + ('fails' if must_fail else 'no failure')}" + (f": {problems[0][:150]}" if problems else ""))
                if not right:
                    failures.append(f"X5b control ({what}): {got}, {problems[:2]}")
            if not CONTROLS and (not ONLY or "X5b" in ONLY):
                run, problems = one(browser, name, KNOWN_GAP)
                gap = getattr(run, "gap", "not shown")
                print(f"[{name}] X5b (§6 check 7) altered: {KNOWN_GAP[2]} -> " + {
                    "open": "KNOWN GAP, not refused by the pinned runtime: two agents with one name: the network ran",
                    "closed": "refused: the gap is closed, make X5b a normal case",
                    "not shown": "FAIL, the network neither ran nor was refused: this shows nothing"}[gap])
                failures += [f"{name} X5b: {x}" for x in problems]
                if gap == "closed":
                    failures.append("X5b passes now: move it into CASES")
            browser.close()
    failures += two.HEADER_ERRORS
    for f in failures:
        print("FAIL:", f)
    if failures:
        sys.exit(1)
    if ONLY:
        return print(f"only {' '.join(ONLY)}: passed (not the whole check)")
    print("INTEROP CONTROLS OK: every case fails when its protection is broken" if CONTROLS else "INTEROP CHECK OK (X5b is a known gap)")


main()
