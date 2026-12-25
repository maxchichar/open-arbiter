// Shows that a deployed arbiter refuses links, line breaks and invisible characters in a listing's title and
// unit (Sprint 2, N-2), without ever being able to write a listing:
//   node arbiter/scripts/title-rule-check.mjs <base> <seed-keys.json>
// Every listing it sends has a floor above its ask, which every version of the arbiter refuses, so nothing is
// stored and no event is made, whether the rule is there or not. Exit 0 when the rule is in force, 1 when not.
// The seller key is read from the file into a header; it is never printed.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const NEVER = { sku: "rule-check", title: "Rule check", unit: "bag", ask_cents: 100_000, floor_cents: 200_000, delivery_hours: 24, stock: 0 };
const CASES = [
  ["plain title and unit", {}, []],
  ["line break in the title", { title: "Rule check\nsecond line" }, ["title"]],
  ["zero-width space in the title", { title: "Rule\u200bcheck" }, ["title"]],
  ["link in the title", { title: "Rule check https://example.com" }, ["title"]],
  ["line break in the unit", { unit: "bag\nx" }, ["unit"]],
];

/** Returns [{ what, ok, said }]. `key` is a seller's API key. */
export async function titleRuleCheck({ base, key, fetchImpl = fetch }) {
  const out = [];
  for (const [what, change, fields] of CASES) {
    const r = await fetchImpl(`${base}/v1/listings`, { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ ...NEVER, ...change }) });
    const { error, message = "" } = await r.json();
    const named = ["title", "unit"].filter((f) => message.includes(`${f} must be plain text`));
    const refused = r.status === 400 && error === "invalid" && message.includes("floor_cents cannot exceed ask_cents");
    out.push({ what, ok: refused && String(named) === String(fields), said: `${r.status} ${error}: ${message}` });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [base, keysFile] = process.argv.slice(2);
  if (!base || !keysFile) { console.error("usage: node arbiter/scripts/title-rule-check.mjs <base> <seed-keys.json>"); process.exit(2); }
  const key = Object.values(JSON.parse(readFileSync(keysFile, "utf8")))[0].api_key;
  const results = await titleRuleCheck({ base: base.replace(/\/$/, ""), key });
  for (const { what, ok, said } of results) console.log(`${ok ? "ok " : "BAD"} ${what}: ${said}`);
  const good = results.every((r) => r.ok);
  console.log(good ? "TITLE RULE IN FORCE (nothing was written)" : "TITLE RULE NOT IN FORCE (nothing was written)");
  process.exit(good ? 0 : 1);
}
