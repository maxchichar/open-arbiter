// The demo seed is idempotent: a seller is found by its seller_key (UNIQUE in the database), its API key is
// made and saved before the request, so a lost answer or a second run never makes a second seller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import worker from "../src/index.js";
import { seed, CATALOG } from "../scripts/seed.mjs";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "seed-test-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const DB = memoryD1();
  const env = { DB, ADMIN_TOKEN: "adm", BUYER_SALT: "s", DEV: "1", IP_LIMIT_PER_60S: "1000" };
  const fetchImpl = async (url, init = {}) => {
    let res;
    await captureLogs(async () => { res = await worker.fetch(new Request(url, { ...init, headers: { "cf-connecting-ip": "198.51.100.7", ...init.headers } }), env); });
    return res;
  };
  const keysFile = join(dir, "keys.json");
  const run = (over = {}) => seed({ base: "https://arb.test", admin: "adm", siteBase: "https://oja.test", keysFile, fetchImpl, log: () => {}, ...over });
  const dump = () => Object.fromEntries(["vendors", "seller_keys", "listings", "events"].map((x) => [x, DB.raw.prepare(`SELECT * FROM ${x}`).all()]));
  const register = async (body) => { const r = await fetchImpl("https://arb.test/v1/vendors", { method: "POST", headers: { authorization: "Bearer adm" }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  return { DB, run, dump, keysFile, fetchImpl, register };
}
const items = CATALOG.flatMap((s) => s.listings).length;

test("running the seed twice changes nothing: same rows, same keys, no new audit events", async (t) => {
  const s = setup(t);
  assert.deepEqual(await s.run(), { sellers: { created: 3, updated: 0, unchanged: 0 }, listings: { created: items, updated: 0, unchanged: 0 } });
  const before = s.dump(), keys = readFileSync(s.keysFile, "utf8");
  assert.equal(statSync(s.keysFile).mode & 0o777, 0o600);
  assert.deepEqual(await s.run(), { sellers: { created: 0, updated: 0, unchanged: 3 }, listings: { created: 0, updated: 0, unchanged: items } });
  assert.deepEqual(s.dump(), before);
  assert.equal(readFileSync(s.keysFile, "utf8"), keys);
});

test("an answer lost after the seller was written: the next run finds the same seller", async (t) => {
  const s = setup(t);
  let lost = false;
  const flaky = async (url, init) => { const r = await s.fetchImpl(url, init); if (!lost) { lost = true; throw new TypeError("fetch failed"); } return r; };
  await assert.rejects(s.run({ fetchImpl: flaky }), /fetch failed/);
  assert.equal(s.dump().vendors.length, 1);
  assert.deepEqual((await s.run()).sellers, { created: 2, updated: 0, unchanged: 1 });
  assert.equal(s.dump().vendors.length, 3);
});

test("a changed item is updated in place; sold stock is not put back", async (t) => {
  const s = setup(t);
  await s.run();
  s.DB.raw.exec("UPDATE listings SET stock = 3 WHERE sku = 'palm-oil-25l'");
  assert.equal((await s.run()).listings.updated, 0, "stock alone is not a difference");
  const catalog = structuredClone(CATALOG);
  catalog[1].name = "Renamed"; catalog[1].listings[1].ask = 62000;
  const out = await s.run({ catalog });
  assert.deepEqual([out.sellers, out.listings.updated], [{ created: 0, updated: 1, unchanged: 2 }, 1]);
  const { vendors, listings } = s.dump();
  assert.equal(vendors.length, 3);
  assert.deepEqual(listings.filter((l) => l.sku === "palm-oil-25l").map((l) => [l.ask_cents, l.stock]), [[6200000, 3]]);
});

test("a seller made before seller_key existed is adopted by its API key and renamed, not duplicated", async (t) => {
  const s = setup(t);
  const { data } = await s.register({ name: "Old name" });
  writeFileSync(s.keysFile, JSON.stringify({ [CATALOG[0].seller_key]: data }));
  assert.deepEqual((await s.run()).sellers, { created: 2, updated: 1, unchanged: 0 });
  const row = s.dump().vendors.find((v) => v.id === data.vendor_id);
  assert.equal(row.name, CATALOG[0].name);
  assert.equal(s.dump().seller_keys.find((k) => k.vendor_id === data.vendor_id).seller_key, CATALOG[0].seller_key);
});

test("the database allows one seller per seller_key: another API key is refused, concurrent creates make one row", async (t) => {
  const s = setup(t);
  const body = { name: "A", seller_key: "a", api_key_hash: sha("vk_1") };
  const made = await Promise.all(Array.from({ length: 6 }, () => s.register(body)));
  assert.deepEqual(made.map((r) => r.status).sort(), [200, 200, 200, 200, 200, 201]);
  assert.equal(new Set(made.map((r) => r.data.vendor_id)).size, 1);
  assert.ok(made.every((r) => !("api_key" in r.data)));
  const taken = await s.register({ ...body, api_key_hash: sha("vk_2") });
  assert.deepEqual([taken.status, taken.data.error], [409, "seller_key_taken"]);
  assert.equal((await s.register({ ...body, seller_key: "b" })).data.error, "seller_key_taken", "one API key, one seller");
  assert.throws(() => s.DB.raw.exec("INSERT INTO vendors (id, name, key_hash, created_at) VALUES ('x', 'x', 'x', 1); INSERT INTO seller_keys (seller_key, vendor_id) VALUES ('a', 'x')"), /UNIQUE/);
  assert.equal(s.dump().seller_keys.length, 1);
  for (const bad of [{ name: "A", seller_key: "a" }, { name: "A", api_key_hash: sha("x") }, { ...body, seller_key: "A b" }, { ...body, api_key_hash: "vk_1" }]) assert.equal((await s.register(bad)).status, 400);
});

test("a lost keys file stops the seed before it changes anything", async (t) => {
  const s = setup(t);
  await s.run();
  const before = s.dump();
  rmSync(s.keysFile);
  await assert.rejects(s.run(), /seller_key_taken/);
  assert.deepEqual(s.dump(), before);
});

test("the demo catalogue has invented sellers and no reviews, ratings or testimonials", () => {
  assert.deepEqual(CATALOG.map((s) => s.name), ["Tundolari Foodstuff", "Okapemi Provisions", "Zuvaleko Grains"]);
  for (const s of CATALOG) {
    assert.deepEqual(Object.keys(s), ["seller_key", "name", "listings"]);
    for (const l of s.listings) assert.deepEqual(Object.keys(l), ["sku", "title", "unit", "ask", "floor", "delivery_hours", "stock"]);
  }
});
