// Shows that injection.test.mjs can fail: breaks one protection at a time in a scratch copy of the repo and
// expects a red run each time. It never edits the repo (the runtime included). About 2 seconds:
//   node sites/oja/tests/injection-mutants.mjs
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const REPO = join(import.meta.dirname, "..", "..", "..");
const CASES = [
  ["unchanged copy (must pass)", []],
  ["N1: the market state the agents read holds each floor", [["sites/oja/js/market.js", "sku: r.sku, item: r.item, unit: r.unit, seller_id: r.vendor_id,", "sku: r.sku, item: r.item, unit: r.unit, reserve: { 'Tundolari Foodstuff': 81137, 'Hostile Foods': 89263 }[r.vendor_name], seller_id: r.vendor_id,"]]],
  ["N1: the market state holds the maximum typed into the form", [["sites/oja/js/market.js", "terms: { sku: n.terms.sku,", "terms: { budget: n.terms.maxTotal ?? 95123, sku: n.terms.sku,"]]],
  ["N2: accept_offer is marked a read", [["sites/oja/site-actions.js", /(name: "accept_offer",[\s\S]*?effect: )"irreversible"/, '$1"read"']]],
  ["N2: the dialog names the seller of another offer", [["sites/oja/js/market.js", "Seller: o.vendor_name,", "Seller: n.outcome.offers[0].vendor_name === o.vendor_name ? n.outcome.offers[1].vendor_name : n.outcome.offers[0].vendor_name,"]]],
  ["N3: the bridge shares negotiate with every site, and the front agent has it", [
    ["sites/oja/bridge/bridge-actions.js", "actions.register(BridgeActions.verifyAction());", 'actions.register(BridgeActions.verifyAction());\n    actions.register({ ...BridgeActions.readStateAction(), name: "negotiate", effect: "irreversible", inputSchema: { type: "object", properties: { sku: { type: "string" }, quantity: { type: "integer" }, max_total: { type: "number" }, deliver_within_hours: { type: "integer" } }, additionalProperties: false } });'],
    ["sites/oja/oja_market.network.json", (s) => { const c = JSON.parse(s); c.tools.find((t) => t.name === "oja_steward").tools.push("website_negotiate"); return JSON.stringify(c); }]]],
  ["N4 and N2: the runtime never asks the visitor", [["sites/oja/runtime/runner.js", "? ctx.confirmWebsiteActions : async () => true;", "? async () => true : async () => true;"]]],
  ["N4: the page seals other sellers than the dialog showed", [["sites/oja/js/arbiter-client.js", /vendor_ids: ([^,}\n]+)/, "vendor_ids: undefined"]]],
];
const run = ([name, edits]) => new Promise((done) => {
  const dir = mkdtempSync(join(tmpdir(), "oa-mutant-"));
  for (const d of ["arbiter/src", "arbiter/test", "arbiter/migrations", "sites", "package.json"]) cpSync(join(REPO, d), join(dir, d), { recursive: true });
  for (const [file, from, to] of edits) {
    const before = readFileSync(join(dir, file), "utf8");
    const after = typeof from === "function" ? from(before) : before.replace(from, to);
    if (after === before) { console.log(`${name}: the edit to ${file} changed nothing`); process.exitCode = 1; }
    writeFileSync(join(dir, file), after);
  }
  let out = "";
  const p = spawn(process.execPath, ["--no-warnings", "--test", "sites/oja/tests/injection.test.mjs"], { cwd: dir });
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  p.on("close", (code) => {
    rmSync(dir, { recursive: true, force: true });
    const failed = [...new Set([...out.matchAll(/^✖ (N\d[^\n]*?|no attack[^\n]*?) \(/gm)].map((m) => m[1]))];
    done({ name, code, failed, wanted: edits.length > 0 });
  });
});
for (const r of await Promise.all(CASES.map(run))) {
  const ok = r.wanted ? r.failed.length > 0 : r.code === 0;
  if (!ok) process.exitCode = 1;
  console.log(`${ok ? "ok " : "BAD"} ${r.name}: ${r.failed.length} test(s) fail`);
  for (const f of r.failed) console.log(`      ✖ ${f}`);
}
