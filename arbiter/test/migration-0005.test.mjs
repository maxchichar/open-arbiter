// Multi-currency slice 2: migration 0005_currency (docs/rpi/multi-currency/research-plan.md, ADR 0007).
// The currency rules are the database's, not only the Worker's (invariant 10), so they hold for
// simultaneous writes and for a Worker rolled back to an older release:
//  - listings, mandates and offers hold only NGN, USD, EUR or USDC;
//  - a listing's currency and a mandate's currency never change (MC3), also through the listing upsert
//    and when two writes race;
//  - an offer's currency equals its mandate's and its listing's, so no cross-currency offer can be
//    stored, whichever Worker resolved it.
// mandates.currency and offers.currency default to NGN: rows from before 0005, and rows an older
// Worker writes without naming the column, are NGN (M2). The migration refuses a database holding a
// listing in another currency, and records nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { applyMigrations, migrationNames } from "./migrate.mjs";
import { d1Over, memoryD1 } from "./sqlite-d1.mjs";
import { Arbiter, REQUIRED_MIGRATIONS } from "../src/core.js";
import { prng } from "./seeded.mjs";

const V0_SQL = readFileSync(new URL("./fixtures/v0.0-seeded.sql", import.meta.url), "utf8");
const RICE = { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_000_000, floor_cents: 8_000_000, delivery_hours: 24, stock: 5 };

function migrated() {
  const raw = new DatabaseSync(":memory:");
  applyMigrations(raw);
  raw.exec("INSERT INTO vendors (id, name, origin, key_hash, created_at) VALUES ('ven_a', 'A', NULL, 'h1', 1), ('ven_b', 'B', NULL, 'h2', 1)");
  return raw;
}
const listingSql = "INSERT INTO listings (vendor_id, sku, title, unit, currency, ask_cents, floor_cents, delivery_hours, stock, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)";
const putListing = (raw, vendor, sku, currency) => raw.prepare(listingSql).run(vendor, sku, "t", "bag", currency, 9_000_000, 8_000_000, 24, 5, 1);
const mandateSql = (cols, vals) => `INSERT INTO mandates (id, token_hash, buyer_key, terms_key, sku, quantity, max_total_cents, deliver_within_hours, state, created_at${cols}) VALUES (?, 'h-' || ?2, 'b', ?2, 'rice-50kg', 1, 9000000, 48, 'OPEN', 1${vals})`;

test("[tree] 0005_currency is required by the Worker and pinned in lock.json", () => {
  assert.ok(migrationNames().includes("0005_currency.sql"));
  assert.ok(REQUIRED_MIGRATIONS.includes("0005_currency.sql"));
  assert.ok(JSON.parse(readFileSync(new URL("../migrations/lock.json", import.meta.url), "utf8"))["0005_currency.sql"]);
});

test("v0.0-seeded database: 0005 applies; existing mandates and offers are NGN; no row lost", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(V0_SQL);
  const counts = () => Object.fromEntries(["vendors", "listings", "mandates", "offers", "receipts", "events"].map((t) => [t, raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));
  const before = counts();
  applyMigrations(raw);
  assert.deepEqual(counts(), before);
  for (const t of ["mandates", "offers"]) {
    assert.deepEqual(raw.prepare(`SELECT DISTINCT currency FROM ${t}`).all().map((r) => r.currency), before[t] ? ["NGN"] : [], t);
  }
});

test("listings: only NGN, USD, EUR or USDC can be stored", () => {
  const raw = migrated();
  for (const c of ["NGN", "USD", "EUR", "USDC"]) putListing(raw, "ven_a", `sku-${c.toLowerCase()}`, c);
  for (const c of ["GBP", "usd", "USDT", ""]) assert.throws(() => putListing(raw, "ven_a", "bad", c), /currency_unknown/, c);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM listings WHERE sku = 'bad'").get().n, 0);
});

test("listings: the currency never changes, by UPDATE or by the upsert the Worker uses; other fields still update", () => {
  const raw = migrated();
  putListing(raw, "ven_a", "rice-50kg", "USD");
  assert.throws(() => raw.prepare("UPDATE listings SET currency = 'NGN' WHERE sku = 'rice-50kg'").run(), /currency_fixed/);
  const upsert = `${listingSql} ON CONFLICT (vendor_id, sku) DO UPDATE SET currency=excluded.currency, ask_cents=excluded.ask_cents`;
  assert.throws(() => raw.prepare(upsert).run("ven_a", "rice-50kg", "t", "bag", "EUR", 7_000_000, 1, 24, 5, 2), /currency_fixed/);
  raw.prepare(upsert).run("ven_a", "rice-50kg", "t", "bag", "USD", 7_000_000, 1, 24, 5, 2);
  assert.deepEqual({ ...raw.prepare("SELECT currency, ask_cents FROM listings WHERE sku = 'rice-50kg'").get() }, { currency: "USD", ask_cents: 7_000_000 });
});

test("simultaneous writes: two sellers' tabs list the same new sku in two currencies at once; one wins, the other gets currency_fixed (200 rounds)", async () => {
  const db = memoryD1();
  const arb = new Arbiter(db, { allowGeneratedKey: true, random: prng() });
  const v = await arb.vendorByKey((await arb.createVendor({ name: "Seller" })).api_key);
  for (let i = 0; i < 200; i++) {
    const sku = `item-${i}`;
    const [a, b] = i % 2 ? ["USD", "NGN"] : ["USDC", "EUR"];
    const out = await Promise.allSettled([
      arb.upsertListing(v, { ...RICE, sku, currency: a, ask_cents: 4_500_000, floor_cents: 4_000_000 }),
      arb.upsertListing(v, { ...RICE, sku, currency: b, ask_cents: 4_500_000, floor_cents: 4_000_000 }),
    ]);
    const won = out.filter((r) => r.status === "fulfilled");
    const lost = out.filter((r) => r.status === "rejected");
    assert.equal(won.length, 1, `round ${i}: exactly one write wins (${out.map((r) => r.status)})`);
    assert.equal(lost[0].reason.code, "currency_fixed", `round ${i}: ${lost[0].reason.message}`);
    const stored = (await db.prepare("SELECT currency FROM listings WHERE vendor_id = ? AND sku = ?").bind(v.id, sku).first()).currency;
    assert.equal(stored, won[0].value.currency, `round ${i}: the stored currency is the winner's`);
    assert.match(lost[0].reason.message, new RegExp(`already in ${stored}`));
  }
  const sealed = (await db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'LISTING_SEALED'").first()).n;
  assert.equal(sealed, 200, "one LISTING_SEALED per sku: the losing write left no event");
});

test("mandates: only the four currencies; NGN when the column is not named (an older Worker); never changed", () => {
  const raw = migrated();
  raw.prepare(mandateSql("", "")).run("man_old", "t-old");
  assert.equal(raw.prepare("SELECT currency FROM mandates WHERE id = 'man_old'").get().currency, "NGN");
  raw.prepare(mandateSql(", currency", ", ?")).run("man_usdc", "t-usdc", "USDC");
  assert.throws(() => raw.prepare(mandateSql(", currency", ", ?")).run("man_bad", "t-bad", "XOF"), /currency_unknown/);
  assert.throws(() => raw.prepare("UPDATE mandates SET currency = 'USD' WHERE id = 'man_old'").run(), /currency_fixed/);
  raw.prepare("UPDATE mandates SET state = 'NO_AGREEMENT' WHERE id = 'man_old'").run(); // other updates as before
});

test("offers: the currency must equal the mandate's and the listing's, so no cross-currency offer can be stored", () => {
  const raw = migrated();
  putListing(raw, "ven_a", "rice-50kg", "NGN");
  putListing(raw, "ven_b", "rice-50kg", "USD");
  raw.prepare(mandateSql("", "")).run("man_ngn", "t1");
  raw.prepare(mandateSql(", currency", ", ?")).run("man_usd", "t2", "USD");
  const offer = (id, mandate, vendor, currency) => raw.prepare(
    `INSERT INTO offers (id, mandate_id, rank, vendor_id, sku, quantity, total_cents, list_total_cents, delivery_hours, expires_at, state${currency ? ", currency" : ""})
     VALUES (?, ?, 0, ?, 'rice-50kg', 1, 8500000, 9000000, 24, 99, 'OPEN'${currency ? ", ?" : ""})`).run(id, mandate, vendor, ...(currency ? [currency] : []));
  offer("off_1", "man_ngn", "ven_a"); // an older Worker's insert: NGN, and the mandate and listing are NGN
  offer("off_2", "man_usd", "ven_b", "USD");
  assert.throws(() => offer("off_3", "man_ngn", "ven_b"), /currency_mismatch/, "an older Worker pricing an NGN mandate against a USD listing");
  assert.throws(() => offer("off_4", "man_ngn", "ven_b", "USD"), /currency_mismatch/, "the mandate is NGN");
  assert.throws(() => offer("off_5", "man_usd", "ven_a", "USD"), /currency_mismatch/, "the listing is NGN");
  assert.throws(() => raw.prepare("UPDATE offers SET currency = 'EUR' WHERE id = 'off_2'").run(), /currency_fixed/);
  assert.deepEqual(raw.prepare("SELECT id FROM offers ORDER BY id").all().map((r) => r.id), ["off_1", "off_2"]);
});

test("the migration refuses a database holding a listing in another currency, and records nothing", () => {
  const raw = new DatabaseSync(":memory:");
  applyMigrations(raw, { upTo: "0004_seller_keys.sql" });
  raw.exec("INSERT INTO vendors (id, name, origin, key_hash, created_at) VALUES ('ven_a', 'A', NULL, 'h1', 1)");
  putListing(raw, "ven_a", "rice-50kg", "XOF"); // 3.0.0 took any three capital letters
  assert.throws(() => applyMigrations(raw), /currency_unknown_listing/);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM d1_migrations WHERE name = '0005_currency.sql'").get().n, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM pragma_table_info('mandates') WHERE name = 'currency'").get().n, 0, "rolled back: no column added");
});

test("the Worker stores each offer's currency (NGN until mandates carry one, slice 3)", async () => {
  const db = memoryD1();
  const arb = new Arbiter(db, { allowGeneratedKey: true, random: prng() });
  const v = await arb.vendorByKey((await arb.createVendor({ name: "Seller" })).api_key);
  await arb.upsertListing(v, { ...RICE });
  const m = await arb.createMandate({ sku: "rice-50kg", quantity: 1, max_total_cents: 9_000_000, deliver_within_hours: 48 }, { buyerKey: "b" });
  await arb.resolveMandate(m.mandate_id, m.buyer_token);
  assert.deepEqual((await db.prepare("SELECT DISTINCT currency FROM offers").all()).results.map((r) => r.currency), ["NGN"]);
  assert.equal((await db.prepare("SELECT currency FROM mandates").first()).currency, "NGN");
});
