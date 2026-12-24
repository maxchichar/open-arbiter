// A database created a minute ago has nothing to check: production's first migration must not be refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { premigrateFindings, sqliteQuery } from "../scripts/premigrate-check.mjs";

test("a database with no tables has no findings; Cloudflare's own _cf_ tables do not count", async () => {
  const db = new DatabaseSync(":memory:");
  assert.deepEqual(await premigrateFindings(sqliteQuery(db)), []);
  db.exec("CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB)");
  assert.deepEqual(await premigrateFindings(sqliteQuery(db)), []);
});

test("any other table means the database is not new, so a missing schema is still a finding", async () => {
  for (const name of ["d1_migrations", "listings", "other", "xcf_a"]) {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE ${name} (id INTEGER${name === "listings" ? ", vendor_id, sku, currency" : ""})`);
    if (name !== "listings") db.exec("CREATE TABLE IF NOT EXISTS listings (id, vendor_id, sku, currency)");
    db.exec("CREATE TABLE mandates (id, state); CREATE TABLE receipts (id, mandate_id, payload); CREATE TABLE offers (id, mandate_id, state); CREATE TABLE events (hash)");
    assert.equal((await premigrateFindings(sqliteQuery(db))).length, 3, name);
  }
  const lone = new DatabaseSync(":memory:");
  lone.exec("CREATE TABLE d1_migrations (id INTEGER)");
  await assert.rejects(premigrateFindings(sqliteQuery(lone)), /no such table/);
});
