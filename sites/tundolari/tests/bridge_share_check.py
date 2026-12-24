"""Slice 4 check after S8: which actions Oja's staging bridge shares with each storefront origin.

For each origin, open the deployed storefront page there (its real headers, nothing injected), then from
that page connect the runtime's bridge client to Oja's staging bridge and ask for its catalogue. The
bridge decides by the page's origin. Expected: the production-branch address gets get_market_state and
verify_receipt, and verify_receipt checks a staging receipt; the per-deploy preview address gets only
get_market_state (shared with every site), and verify_receipt is refused there.
    python3 sites/tundolari/tests/bridge_share_check.py <oja> <receipt id> <production-branch origin> [<preview origin> ...]
"""
import json
import sys
from playwright.sync_api import sync_playwright

OJA, RECEIPT, ORIGINS = sys.argv[1].rstrip("/"), sys.argv[2], [o.rstrip("/") for o in sys.argv[3:]]
PROBE = """async ([bridge, receipt]) => {
  const { ActionBridgeClient } = await import("/runtime/action-transport.js");
  const c = new ActionBridgeClient(bridge, "Oja");
  await c.connect();
  const shared = (await c.request("catalog")).map((a) => a.name).sort();
  const market = await c.request("execute", { name: "get_market_state", args: {}, requestId: "share-1" });
  let verify;
  try { verify = await c.request("execute", { name: "verify_receipt", args: { receipt_id: receipt }, requestId: "share-2" }); }
  catch (e) { verify = { refused: String(e && e.message || e).slice(0, 160) }; }
  return { shared, items: (market.catalog || []).length, verify };
}"""
results, ok = {}, True
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
    for origin in ORIGINS:
        page = browser.new_context().new_page()
        violations = []
        page.on("console", lambda m: violations.append(m.text) if "Content Security Policy" in m.text or "Trusted Type" in m.text else None)
        r = page.goto(f"{origin}/")
        got = page.evaluate(PROBE, [f"{OJA}/bridge/action-bridge.html", RECEIPT])
        got["page_status"] = r.status
        got["csp_console"] = violations
        results[origin] = got
        print(origin, json.dumps(got))
        page.context.close()
    browser.close()
main, preview = ORIGINS[0], ORIGINS[1:]
m = results[main]
if not (m["shared"] == ["get_market_state", "verify_receipt"] and m["items"] > 0 and isinstance(m["verify"], dict) and m["verify"].get("valid") is True):
    ok = False; print("FAIL: the production-branch address did not get both reads with a valid receipt")
for o in preview:
    r = results[o]
    if not (r["shared"] == ["get_market_state"] and r["items"] > 0 and "valid" not in r["verify"]):
        ok = False; print(f"FAIL: {o} got more than the catalogue")
if any(r["csp_console"] for r in results.values()):
    ok = False; print("FAIL: CSP or Trusted Types messages in the console")
print("BRIDGE SHARE CHECK OK" if ok else "BRIDGE SHARE CHECK FAILED")
sys.exit(0 if ok else 1)
