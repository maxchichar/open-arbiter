// Seed the demo sellers and their sealed listings (demo-catalog.json: invented sellers, illustrative prices).
//   node scripts/seed.mjs http://localhost:8787 <ADMIN_TOKEN> [vendor-origin-base] [--seller-origin <seller_key>=<origin>]... [--expect-unchanged]
// Each seller's page (its origin, which the market shows as seller_page) is vendor-origin-base, except a seller
// named in --seller-origin, whose page is that origin (S1-6: the seller's own storefront). Leaving the flag out
// on a later run puts the market's page back.
// An empty ADMIN_TOKEN argument ("") takes the token from the ADMIN_TOKEN environment variable, so it is not in the process list.
// Idempotent: run again after any failure. A seller is found by its seller_key, and its API key is made here
// and saved to the keys file (SEED_KEYS_OUT, default .seed-keys.json, never in git) before the request, so a
// lost answer loses nothing. Only differences are written; stock that was sold is not put back.
// Floors: the ones in demo-catalog.json are public fixtures, used only for a local arbiter and for staging. Any
// other arbiter, production included, gets random floors made here, in FLOOR_RANGE of the list price. They
// are sent to the arbiter and kept nowhere else: not printed, not in the keys file. A floor already set stays.
// --expect-unchanged exits 1 if anything had to be written.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { maxFloor, unitStep, CURRENCIES } from "../src/mechanism.js";
import { toMinor } from "../src/mcp.js";

// demo-catalog.json gives each listing's currency (NGN when absent) and its amounts in major units.
export const CATALOG = JSON.parse(readFileSync(new URL("./demo-catalog.json", import.meta.url), "utf8"));
const currencyOf = (l) => l.currency ?? "NGN";
/** Major units to the currency's minor units, exactly (45.00 USD is 4500 cents; 12.50 USDC is 12,500,000). */
export const minorOf = (major, currency) => toMinor(major, currency, "amount");
/** Random floors are whole units of this many minor units: whole naira, or one cent. */
export const FLOOR_UNIT = Object.freeze({ NGN: 100, USD: 1, EUR: 1, USDC: 10_000 });
const unitOf = (currency) => {
  if (!Object.hasOwn(CURRENCIES, currency) || !Object.hasOwn(FLOOR_UNIT, currency)) throw new Error(`unknown currency ${currency}`);
  return FLOOR_UNIT[currency];
};

export const FLOOR_RANGE = [0.8, 0.92]; // of the list price

/** Committed floors only for a loopback arbiter or the staging one; anything else, or unknown, gets random floors. */
export function usesFixtureFloors(base) {
  let u;
  try { u = new URL(base); } catch { return false; }
  if (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return true;
  const staging = JSON.parse(readFileSync(new URL("../../sites/oja/environments.json", import.meta.url), "utf8")).staging.arbiter_url;
  return Boolean(staging) && u.origin === new URL(staging).origin;
}

/** A uniform whole number in [lo, hi], from crypto.getRandomValues (rejection sampling, so no bias). */
function uniform(lo, hi) {
  const span = hi - lo + 1;
  if (!(Number.isSafeInteger(span) && span >= 1 && span <= 2 ** 32)) throw new Error("bad range");
  const limit = 2 ** 32 - (2 ** 32 % span);
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return lo + (buf[0] % span);
  }
}

/**
 * A random demo floor for a list price in minor units: whole naira for NGN, whole cents otherwise
 * (FLOOR_UNIT); in FLOOR_RANGE of the list price, and never above maxFloor (mechanism 3.0.0 and later: no
 * floor in the cut-off step just under the ask). For a small list price whose maxFloor is under the
 * range, the floor is maxFloor rounded down to whole units. `pick(lo, hi)` is for tests.
 */
function floorBounds(askCents, currency) {
  const unit = unitOf(currency);
  const top = Math.floor(Math.min(maxFloor(askCents, { currency }), askCents * FLOOR_RANGE[1]) / unit);
  if (top < 1) throw new Error("this list price has no valid floor: it is below one price step");
  return { lo: Math.min(Math.ceil((askCents * FLOOR_RANGE[0]) / unit), top), top, unit };
}

export function randomFloor(askCents, pick = uniform, currency = "NGN") {
  const { lo, top, unit } = floorBounds(askCents, currency);
  return pick(lo, top) * unit;
}

/**
 * How unpredictable a random floor is at this list price: the number of whole-naira values it can take
 * and the number of price steps they span. One value (₦499 and below) means the floor is deterministic;
 * one step (₦760 and below) means the deal outcome is, since prices depend on a floor only by its step.
 */
export function floorSpread(askCents, currency = "NGN") {
  const { lo, top, unit } = floorBounds(askCents, currency);
  const u = unitStep(askCents, { currency });
  return { values: top - lo + 1, steps: Math.floor((top * unit) / u) - Math.floor((lo * unit) / u) + 1 };
}

/** Refuses a seller_key not in the catalogue, or an address that is not a bare http(s) origin. */
export function checkSellerOrigins(sellerOrigins, catalog = CATALOG) {
  const known = new Set(catalog.map((s) => s.seller_key));
  for (const [key, origin] of Object.entries(sellerOrigins)) {
    if (!known.has(key)) throw new Error(`unknown seller_key ${key}`);
    let u;
    try { u = new URL(origin); } catch { throw new Error(`${key}: ${origin} is not a URL`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`${key}: the page must be http(s)`);
    if (u.origin !== origin) throw new Error(`${key}: give a bare origin such as https://shop.example (no path, slash, user or query)`);
  }
  return sellerOrigins;
}

/** The command line: <base> [<admin>] [<site base>], then --seller-origin <seller_key>=<origin> (repeatable) and --expect-unchanged. */
export function parseSeedArgs(argv) {
  const pos = [], sellerOrigins = {};
  let expectUnchanged = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--expect-unchanged") { expectUnchanged = true; continue; }
    if (a === "--seller-origin") {
      const v = argv[++i], eq = v ? v.indexOf("=") : -1;
      if (eq < 1) throw new Error("--seller-origin needs <seller_key>=<origin>");
      const key = v.slice(0, eq);
      if (key in sellerOrigins) throw new Error(`--seller-origin names ${key} more than once`);
      sellerOrigins[key] = v.slice(eq + 1);
      continue;
    }
    if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    pos.push(a);
  }
  const [base = "http://localhost:8787", adminArg, siteBase = "http://localhost:8080"] = pos;
  return { base, adminArg, siteBase, sellerOrigins, expectUnchanged };
}

/**
 * @param fixtureFloors required: true uses the committed floors, false makes random ones
 * @param sellerOrigins { <seller_key>: <origin> } for sellers whose page is not siteBase; checked before anything is sent
 */
export async function seed({ fixtureFloors, pick, base, admin, siteBase, sellerOrigins = {}, keysFile, fetchImpl = fetch, catalog = CATALOG, log = console.log }) {
  if (typeof fixtureFloors !== "boolean") throw new Error("fixtureFloors must be true or false");
  checkSellerOrigins(sellerOrigins, catalog);
  const floorFor = (l, now) => {
    const currency = currencyOf(l), ask = minorOf(l.ask, currency);
    if (fixtureFloors) return minorOf(l.floor, currency);
    // Keep the floor the arbiter holds while it is still valid for this list price (mechanism 3.0.0).
    if (now && now.floor_cents <= maxFloor(ask, { currency })) return now.floor_cents;
    return randomFloor(ask, pick, currency);
  };
  const keys = existsSync(keysFile) ? JSON.parse(readFileSync(keysFile, "utf8")) : {};
  const save = () => {
    writeFileSync(`${keysFile}.tmp`, JSON.stringify(keys, null, 2), { mode: 0o600 });
    chmodSync(`${keysFile}.tmp`, 0o600);
    renameSync(`${keysFile}.tmp`, keysFile);
  };
  const call = async (method, path, token, body) => {
    const r = await fetchImpl(`${base}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await r.json();
    if (!r.ok) throw Object.assign(new Error(`${method} ${path}: ${r.status} ${data.error}: ${data.message}`), { code: data.error });
    return data;
  };
  const out = { sellers: { created: 0, updated: 0, unchanged: 0 }, listings: { created: 0, updated: 0, unchanged: 0 } };

  for (const s of catalog) {
    const isNew = !keys[s.seller_key];
    if (isNew) { keys[s.seller_key] = { api_key: `vk_${randomBytes(24).toString("base64url")}` }; save(); }
    const { api_key } = keys[s.seller_key];
    let reg;
    try {
      reg = await call("POST", "/v1/vendors", admin, { name: s.name, origin: sellerOrigins[s.seller_key] ?? siteBase, seller_key: s.seller_key, api_key_hash: createHash("sha256").update(api_key).digest("hex") });
    } catch (e) {
      // Refused: the seller exists with a key that is not in this file. Keep no useless key; restore the file.
      if (isNew && e.code === "seller_key_taken") { delete keys[s.seller_key]; save(); }
      throw e;
    }
    if (keys[s.seller_key].vendor_id !== reg.vendor_id) { keys[s.seller_key].vendor_id = reg.vendor_id; save(); }
    const did = reg.created ? "created" : reg.changed ? "updated" : "unchanged";
    out.sellers[did]++;

    const have = new Map((await call("GET", "/v1/listings", api_key)).listings.map((l) => [l.sku, l]));
    for (const l of s.listings) {
      const now = have.get(l.sku);
      const want = { sku: l.sku, title: l.title, unit: l.unit, currency: currencyOf(l), ask_cents: minorOf(l.ask, currencyOf(l)), floor_cents: floorFor(l, now), delivery_hours: l.delivery_hours };
      if (now && Object.entries(want).every(([k, v]) => now[k] === v)) { out.listings.unchanged++; continue; }
      await call("PUT", "/v1/listings", api_key, { ...want, stock: now ? now.stock : l.stock });
      out.listings[now ? "updated" : "created"]++;
    }
    log(`${s.name}: ${reg.vendor_id} ${did} (${s.listings.length} sealed listings)`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const keysFile = process.env.SEED_KEYS_OUT || fileURLToPath(new URL("../.seed-keys.json", import.meta.url));
  try {
    const { base, adminArg, siteBase, sellerOrigins, expectUnchanged } = parseSeedArgs(process.argv.slice(2));
    const fixtureFloors = usesFixtureFloors(base);
    console.log(`floors: ${fixtureFloors ? "committed fixtures (local or staging)" : "random, kept only by the arbiter"}`);
    for (const [k, o] of Object.entries(sellerOrigins)) console.log(`seller page: ${k} -> ${o}`);
    const out = await seed({ fixtureFloors, base, admin: adminArg || process.env.ADMIN_TOKEN || "dev-admin-token", siteBase, sellerOrigins, keysFile });
    console.log(`seed: ${JSON.stringify(out)}`);
    const wrote = out.sellers.created + out.sellers.updated + out.listings.created + out.listings.updated;
    if (expectUnchanged && wrote) { console.error("seed: expected no change"); process.exit(1); }
  } catch (e) {
    console.error(`seed: ${e.message}. What was written so far stays; fix the cause and run it again.`);
    process.exit(1);
  }
}
