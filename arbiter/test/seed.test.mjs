// The demo seed is idempotent: a seller is found by its seller_key (UNIQUE in the database), its API key is
// made and saved before the request, so a lost answer or a second run never makes a second seller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import worker from "../src/index.js";
import { seed, usesFixtureFloors, minorOf, CATALOG, FLOOR_RANGE } from "../scripts/seed.mjs";
import { maxFloor } from "../src/mechanism.js";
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
  const run = (over = {}) => seed({ base: "https://arb.test", fixtureFloors: true, admin: "adm", siteBase: "https://oja.test", keysFile, fetchImpl, log: () => {}, ...over });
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
    for (const l of s.listings) assert.deepEqual(Object.keys(l).filter((k) => k !== "currency"), ["sku", "title", "unit", "ask", "floor", "delivery_hours", "stock"]);
  }
});

const PRODUCTION = "https://open-arbiter-production.openarbiter.workers.dev";
const committed = new Map(CATALOG.flatMap((s) => s.listings.map((l) => [`${s.name}/${l.sku}`, minorOf(l.floor, l.currency ?? "NGN")])));

test("committed floors go only to a local or the staging arbiter; any other address gets random ones", () => {
  for (const base of ["http://localhost:8787", "http://127.0.0.1:8787", "http://[::1]:8787", "https://open-arbiter-staging.openarbiter.workers.dev"]) assert.equal(usesFixtureFloors(base), true, base);
  for (const base of [PRODUCTION, "https://arbiter.example", "https://localhost.example", "https://open-arbiter-staging.openarbiter.workers.dev.evil.example", "nonsense"]) assert.equal(usesFixtureFloors(base), false, base);
});

test("production floors: random, in range, kept on a second run, and never printed or saved", async (t) => {
  const s = setup(t);
  const lines = [];
  const run = (over) => s.run({ fixtureFloors: usesFixtureFloors(PRODUCTION), log: (x) => lines.push(x), ...over });
  lines.push(JSON.stringify(await run()));
  const rows = () => s.DB.raw.prepare("SELECT v.name || '/' || l.sku AS id, l.currency, l.ask_cents, l.floor_cents FROM listings l JOIN vendors v ON v.id = l.vendor_id ORDER BY id").all().map((r) => ({ ...r }));
  const first = rows();
  assert.equal(first.length, items);
  assert.ok(first.some((r) => r.floor_cents !== committed.get(r.id)));
  for (const r of first) {
    assert.ok(r.floor_cents >= r.ask_cents * FLOOR_RANGE[0] && r.floor_cents <= r.ask_cents * FLOOR_RANGE[1] && r.floor_cents <= maxFloor(r.ask_cents, { currency: r.currency }), r.id);
  }
  const before = s.dump();
  lines.push(JSON.stringify(await run()));
  assert.deepEqual(s.dump(), before, "a second run makes no new floors");
  // Another change keeps the floor.
  const catalog = structuredClone(CATALOG); catalog[0].listings[0].title = "New title";
  await run({ catalog });
  assert.deepEqual(rows(), first);
  // A refused write names no floor either.
  const refuse = async (url, init) => (init.method === "PUT" ? new Response(JSON.stringify({ error: "invalid", message: "no" }), { status: 400 }) : s.fetchImpl(url, init));
  const other = setup(t);
  await assert.rejects(run({ fetchImpl: async (u, i) => (i.method === "PUT" ? refuse(u, i) : other.fetchImpl(u, i)), keysFile: other.keysFile }), (e) => { lines.push(String(e.stack)); return true; });
  const text = `${lines.join("\n")}\n${readFileSync(s.keysFile, "utf8")}${JSON.stringify(s.dump().events)}`;
  // A floor as a number of its own (not inside a hex hash or a longer number), in minor or major units.
  const asNumber = (v) => new RegExp(`(?<![0-9a-f.])${String(v).replace(".", "\\.")}(?![0-9a-f])`);
  for (const r of first) {
    const major = r.floor_cents / { NGN: 100, USD: 100, EUR: 100, USDC: 1_000_000 }[r.currency];
    assert.ok(!asNumber(r.floor_cents).test(text) && !asNumber(major).test(text), `${r.id}: a floor was printed, saved or put in an event`);
  }
});

test("two production seeds do not share floors; a price cut below the old floor makes a new one", async (t) => {
  const a = setup(t), b = setup(t);
  await a.run({ fixtureFloors: false }); await b.run({ fixtureFloors: false });
  const floors = (s) => s.dump().listings.map((l) => l.floor_cents);
  assert.notDeepEqual(floors(a), floors(b));
  const catalog = structuredClone(CATALOG); catalog[0].listings[0].ask = 46000;
  await a.run({ fixtureFloors: false, catalog });
  const row = a.dump().listings.find((l) => l.ask_cents === 4600000);
  assert.ok(row.floor_cents <= 4600000 * FLOOR_RANGE[1]);
});

test("the sample request still gets two offers when every random floor is at the top of the range", async (t) => {
  const s = setup(t);
  await s.run({ fixtureFloors: false, pick: (lo, hi) => hi });
  const post = async (path, token, body) => (await s.fetchImpl(`https://arb.test${path}`, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body ?? {}) })).json();
  const m = await post("/v1/mandates", null, { sku: "rice-50kg", quantity: 2, max_total_cents: 17000000, deliver_within_hours: 48 });
  assert.equal((await post(`/v1/mandates/${m.mandate_id}/resolve`, m.buyer_token)).offers.length, 2);
});

test("the export listings are stored in their own currency, in exact minor units", async (t) => {
  const s = setup(t);
  await s.run();
  const got = s.DB.raw.prepare("SELECT currency, ask_cents FROM listings WHERE currency != 'NGN' ORDER BY currency").all().map((r) => [r.currency, r.ask_cents]);
  assert.deepEqual(got, [["USD", 4_500], ["USDC", 12_500_000]]);
  assert.equal((await s.run()).listings.unchanged, items, "a second run changes nothing, other currencies included");
});
