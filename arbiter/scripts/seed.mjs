// Seed the demo sellers and their sealed listings (demo-catalog.json: invented sellers, illustrative prices).
//   node scripts/seed.mjs http://localhost:8787 <ADMIN_TOKEN> [vendor-origin-base] [--expect-unchanged]
// An empty ADMIN_TOKEN argument ("") takes the token from the ADMIN_TOKEN environment variable, so it is not in the process list.
// Idempotent: run again after any failure. A seller is found by its seller_key, and its API key is made here
// and saved to the keys file (SEED_KEYS_OUT, default .seed-keys.json, never in git) before the request, so a
// lost answer loses nothing. Only differences are written; stock that was sold is not put back.
// --expect-unchanged exits 1 if anything had to be written.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export const CATALOG = JSON.parse(readFileSync(new URL("./demo-catalog.json", import.meta.url), "utf8"));
const N = (naira) => naira * 100; // kobo

export async function seed({ base, admin, siteBase, keysFile, fetchImpl = fetch, catalog = CATALOG, log = console.log }) {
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
      reg = await call("POST", "/v1/vendors", admin, { name: s.name, origin: siteBase, seller_key: s.seller_key, api_key_hash: createHash("sha256").update(api_key).digest("hex") });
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
      const want = { sku: l.sku, title: l.title, unit: l.unit, currency: "NGN", ask_cents: N(l.ask), floor_cents: N(l.floor), delivery_hours: l.delivery_hours };
      const now = have.get(l.sku);
      if (now && Object.entries(want).every(([k, v]) => now[k] === v)) { out.listings.unchanged++; continue; }
      await call("PUT", "/v1/listings", api_key, { ...want, stock: now ? now.stock : l.stock });
      out.listings[now ? "updated" : "created"]++;
    }
    log(`${s.name}: ${reg.vendor_id} ${did} (${s.listings.length} sealed listings)`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter((a) => a !== "--expect-unchanged");
  const [base = "http://localhost:8787", adminArg, siteBase = "http://localhost:8080"] = args;
  const keysFile = process.env.SEED_KEYS_OUT || fileURLToPath(new URL("../.seed-keys.json", import.meta.url));
  try {
    const out = await seed({ base, admin: adminArg || process.env.ADMIN_TOKEN || "dev-admin-token", siteBase, keysFile });
    console.log(`seed: ${JSON.stringify(out)}`);
    const wrote = out.sellers.created + out.sellers.updated + out.listings.created + out.listings.updated;
    if (process.argv.includes("--expect-unchanged") && wrote) { console.error("seed: expected no change"); process.exit(1); }
  } catch (e) {
    console.error(`seed: ${e.message}. What was written so far stays; fix the cause and run it again.`);
    process.exit(1);
  }
}
