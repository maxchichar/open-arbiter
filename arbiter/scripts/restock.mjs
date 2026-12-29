// Put the stock of every demo listing at one number. Nothing else changes: no price, no sealed limit, no title.
//   SEED_KEYS_OUT=<keys file> node arbiter/scripts/restock.mjs <arbiter url> --stock <1..1000> [--dry-run]
// seed.mjs never puts sold stock back, on purpose. Here each seller reads its own listings with its own key and writes
// them back with only the stock changed. Before the first write every seller's listings must be exactly those of
// demo-catalog.json; after the last one they are read again and compared. Sealed limits and keys are never printed, and
// of a refusal only its status and code. Each listing written adds one LISTING_SEALED record to the audit log.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CATALOG, minorOf } from "./seed.mjs";

const USAGE = "usage: SEED_KEYS_OUT=<keys file> node arbiter/scripts/restock.mjs <arbiter url> --stock <1..1000> [--dry-run]";
const FIELDS = ["sku", "title", "unit", "currency", "ask_cents", "floor_cents", "delivery_hours"];

export function parseRestockArgs(argv) {
  const [base, flag, stock, ...rest] = argv;
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(base ?? "");
  if ((!local && !/^https:\/\/[^/]+\/?$/.test(base ?? "")) || flag !== "--stock" || !/^[1-9]\d{0,3}$/.test(stock ?? "") || Number(stock) > 1000) throw new Error(USAGE);
  if (rest.length > 1 || (rest.length && rest[0] !== "--dry-run")) throw new Error(USAGE);
  return { base: base.replace(/\/$/, ""), stock: Number(stock), dryRun: rest.length === 1 };
}

export async function restock({ base, stock, dryRun = false, keysFile, fetchImpl = fetch, catalog = CATALOG, log = console.log }) {
  const keys = JSON.parse(readFileSync(keysFile, "utf8"));
  const call = async (method, key, body) => {
    const r = await fetchImpl(`${base}/v1/listings`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} /v1/listings: ${r.status} ${/^[a-z_]+$/.test(data.error) ? data.error : "error"}`);
    return data;
  };

  const sellers = [];
  for (const s of catalog) { // read and compare everything before the first write
    const key = keys[s.seller_key]?.api_key;
    if (!key) throw new Error(`no key for ${s.seller_key} in the keys file`);
    const { listings } = await call("GET", key);
    for (const l of listings) if (!s.listings.some((x) => x.sku === l.sku)) throw new Error(`${s.name}: ${l.sku} is listed, but not in the catalogue`);
    for (const x of s.listings) {
      const now = listings.find((l) => l.sku === x.sku), currency = x.currency ?? "NGN";
      if (!now) throw new Error(`${s.name}: ${x.sku} isn't listed`);
      const want = { title: x.title, unit: x.unit, currency, ask_cents: minorOf(x.ask, currency), delivery_hours: x.delivery_hours };
      const other = Object.keys(want).filter((k) => now[k] !== want[k]);
      if (other.length) throw new Error(`${s.name}: ${x.sku} isn't as in the catalogue: ${other.join(", ")}`);
    }
    sellers.push({ name: s.name, key, listings });
  }

  let written = 0;
  for (const s of sellers) for (const l of s.listings) {
    log(`${s.name}: ${l.sku}: ${l.stock} -> ${stock}${l.stock === stock ? ", nothing to do" : dryRun ? ", not written (dry run)" : ""}`);
    if (l.stock === stock || dryRun) continue;
    await call("PUT", s.key, { ...Object.fromEntries(FIELDS.map((k) => [k, l[k]])), stock });
    written++;
  }

  if (written) for (const s of sellers) {
    const { listings } = await call("GET", s.key);
    for (const l of s.listings) {
      const now = listings.find((x) => x.sku === l.sku);
      if (!now || FIELDS.some((k) => now[k] !== l[k])) throw new Error(`${s.name}: ${l.sku} changed in more than its stock`);
      if (now.stock !== stock) log(`${s.name}: ${l.sku}: ${now.stock} now: sold meanwhile?`);
    }
  }
  return { listings: sellers.reduce((n, s) => n + s.listings.length, 0), written };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = parseRestockArgs(process.argv.slice(2));
    if (!process.env.SEED_KEYS_OUT) throw new Error(USAGE);
    const out = await restock({ ...args, keysFile: process.env.SEED_KEYS_OUT });
    console.log(`restock: ${out.listings} listings, ${out.written} written${args.dryRun ? " (dry run)" : "; only stock changed"}`);
  } catch (e) {
    console.error(`restock: ${e.message}. What was written so far stays; find the cause before running it again.`);
    process.exit(1);
  }
}
