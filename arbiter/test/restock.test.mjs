// restock.mjs puts every demo listing's stock at one number and changes nothing else: not a price, a sealed floor, a
// title or a currency. It never prints a floor or a key, and it writes nothing if what is listed isn't what it expects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import worker from "../src/index.js";
import { CATALOG, seed } from "../scripts/seed.mjs";
import { parseRestockArgs, restock } from "../scripts/restock.mjs";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";

const COUNT = CATALOG.flatMap((s) => s.listings).length;
let setups = 0;
async function setup(t) {
  const ip = `198.19.0.${++setups}`, dir = mkdtempSync(join(tmpdir(), "restock-test-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const DB = memoryD1(), env = { DB, ADMIN_TOKEN: "adm", BUYER_SALT: "s", DEV: "1", IP_LIMIT_PER_60S: "1000" }, sent = [];
  const fetchImpl = async (url, init = {}) => {
    sent.push(`${init.method ?? "GET"} ${new URL(url).pathname}`);
    let res;
    await captureLogs(async () => { res = await worker.fetch(new Request(url, { ...init, headers: { "cf-connecting-ip": ip, ...init.headers } }), env); });
    return res;
  };
  const keysFile = join(dir, "keys.json"), base = "https://arb.test";
  await seed({ base, fixtureFloors: false, admin: "adm", siteBase: "https://oja.test", keysFile, fetchImpl, log: () => {} }); // random floors, as on production
  DB.raw.prepare("UPDATE listings SET stock = 0 WHERE sku = 'sesame-25kg'").run();
  sent.length = 0;
  const said = [], rows = () => DB.raw.prepare("SELECT * FROM listings ORDER BY vendor_id, sku").all().map((r) => ({ ...r }));
  const events = () => DB.raw.prepare("SELECT kind, payload FROM events ORDER BY seq").all().map((r) => ({ ...r }));
  const run = (over = {}) => restock({ base, stock: 200, keysFile, fetchImpl, log: (l) => said.push(l), ...over });
  return { DB, run, rows, events, sent, said, keysFile, fetchImpl };
}
const but = (rows, ...fields) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !fields.includes(k))));

test("every listing's stock is the number asked for, and nothing else changed", async (t) => {
  const s = await setup(t), before = s.rows(), events = s.events().length;
  assert.deepEqual(await s.run(), { listings: COUNT, written: COUNT });
  assert.ok(s.rows().every((r) => r.stock === 200));
  assert.deepEqual(but(s.rows(), "stock", "updated_at"), but(before, "stock", "updated_at"));
  const made = s.events().slice(events);
  assert.equal(made.length, COUNT, "one record in the audit log per listing");
  assert.ok(made.every((e) => e.kind === "LISTING_SEALED"));
  assert.deepEqual([...new Set(s.sent)], ["GET /v1/listings", "PUT /v1/listings"], "only the sellers' own listings are asked for or written");
});

test("a second run writes nothing; one after a sale writes only that listing", async (t) => {
  const s = await setup(t);
  await s.run();
  const before = s.rows(), events = s.events().length;
  assert.deepEqual(await s.run(), { listings: COUNT, written: 0 });
  assert.deepEqual(s.rows(), before);
  assert.equal(s.events().length, events);
  s.DB.raw.prepare("UPDATE listings SET stock = 198 WHERE rowid = 1").run();
  assert.deepEqual(await s.run(), { listings: COUNT, written: 1 });
});

test("--dry-run reads and says what it would do, and writes nothing", async (t) => {
  const s = await setup(t), before = s.rows();
  assert.deepEqual(await s.run({ dryRun: true }), { listings: COUNT, written: 0 });
  assert.deepEqual(s.rows(), before);
  assert.deepEqual([...new Set(s.sent)], ["GET /v1/listings"]);
  assert.ok(s.said.some((l) => /sesame-25kg: 0 -> 200/.test(l)), s.said.join("\n"));
});

test("no floor and no key is ever printed, also when something fails", async (t) => {
  const s = await setup(t), floors = s.rows().map((r) => String(r.floor_cents)), keys = Object.values(JSON.parse(readFileSync(s.keysFile, "utf8"))).map((k) => k.api_key);
  const clean = (text) => { for (const secret of [...floors, ...keys]) assert.ok(!text.includes(secret), "a sealed value was printed"); assert.doesNotMatch(text, /floor/i); };
  await s.run();
  clean(s.said.join("\n"));
  s.DB.raw.prepare("UPDATE listings SET stock = 5").run();
  const refuse = async (url, init = {}) => (init.method === "PUT" ? Response.json({ error: "invalid", message: `floor_cents must not be ${JSON.parse(init.body).floor_cents}` }, { status: 400 }) : s.fetchImpl(url, init));
  await assert.rejects(s.run({ fetchImpl: refuse }), (e) => { clean(e.message); assert.match(e.message, /400 invalid/); return true; });
  const changed = async (url, init = {}) => { // the arbiter's answer after the write shows another floor
    const r = await s.fetchImpl(url, init), body = await r.json();
    if (init.method !== "PUT" && s.sent.filter((x) => x === "PUT /v1/listings").length > COUNT) body.listings[0].floor_cents += 1;
    return Response.json(body, { status: r.status });
  };
  await assert.rejects(s.run({ fetchImpl: changed }), (e) => { clean(e.message); assert.match(e.message, /changed in more than its stock/); return true; });
});

test("nothing is written when the market isn't the one it expects, for any seller", async (t) => {
  const s = await setup(t), before = s.rows();
  const last = CATALOG.at(-1).listings.at(-1);
  for (const [sql, back, why] of [
    [`UPDATE listings SET ask_cents = ask_cents - 100 WHERE sku = '${last.sku}'`, `UPDATE listings SET ask_cents = ask_cents + 100 WHERE sku = '${last.sku}'`, /isn't as in the catalogue: ask_cents/],
    [`UPDATE listings SET title = title || '!' WHERE sku = '${last.sku}'`, `UPDATE listings SET title = rtrim(title, '!') WHERE sku = '${last.sku}'`, /isn't as in the catalogue: title/],
  ]) {
    s.DB.raw.prepare(sql).run();
    await assert.rejects(s.run(), why);
    s.DB.raw.prepare(back).run();
    assert.deepEqual(s.rows(), before);
  }
  const catalog = structuredClone(CATALOG);
  catalog.at(-1).listings.push({ ...last, sku: "not-listed" });
  await assert.rejects(s.run({ catalog }), /not-listed isn't listed/);
  await assert.rejects(s.run({ catalog: CATALOG.map((c, i) => (i ? c : { ...c, listings: c.listings.slice(1) })) }), /is listed, but not in the catalogue/);
  const keys = JSON.parse(readFileSync(s.keysFile, "utf8"));
  delete keys[CATALOG.at(-1).seller_key];
  writeFileSync(s.keysFile, JSON.stringify(keys));
  await assert.rejects(s.run(), /no key for/);
  assert.deepEqual(s.rows(), before);
  assert.ok(!s.sent.includes("PUT /v1/listings"));
});

test("the command line: an address and a whole number, nothing guessed", () => {
  assert.deepEqual(parseRestockArgs(["https://arb.test", "--stock", "200"]), { base: "https://arb.test", stock: 200, dryRun: false });
  assert.deepEqual(parseRestockArgs(["https://arb.test/", "--stock", "200", "--dry-run"]), { base: "https://arb.test", stock: 200, dryRun: true });
  for (const bad of [[], ["https://arb.test"], ["https://arb.test", "--stock"], ["https://arb.test", "--stock", "0"], ["https://arb.test", "--stock", "2e2"], ["https://arb.test", "--stock", "1.5"], ["https://arb.test", "--stock", "1001"], ["http://arb.test", "--stock", "200"], ["https://arb.test", "--stock", "200", "--force"]]) assert.throws(() => parseRestockArgs(bad), /usage/, bad.join(" "));
  assert.equal(parseRestockArgs(["http://127.0.0.1:8787", "--stock", "9"]).base, "http://127.0.0.1:8787");
});
