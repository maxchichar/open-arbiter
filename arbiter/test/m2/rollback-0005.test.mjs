// Multi-currency slice 2, rollback (ADR 0005 M2, ADR 0007): a Worker rolled back to each rollback target
// (m2-own-tree.mjs: v0.1 = production, and staging's commit; mechanism 3.0.0, no currency on mandates) keeps working on a database migrated to 0005, and the database stops it
// from doing what 3.0.0 got wrong.
//  - Its NGN deals are unchanged: same offers as HEAD, accept and receipt work, the chain verifies.
//  - Runbook step 1 (stock of non-NGN listings set to 0) means it offers nothing in other currencies.
//  - Without that step, its cross-currency offer (an NGN mandate priced against a USDC listing) is
//    refused by the database: the resolve fails, the mandate stays OPEN, nothing is written.
//  - Its listing upsert, which turns a missing currency into NGN, cannot change a USD listing's
//    currency: refused, the listing unchanged.
// It loads v0.1's own arbiter/src from the tag, so it runs with `npm run test:m2` (CI fetches tags).
import "../isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { applyMigrations } from "../migrate.mjs";
import { d1Over, memoryD1 } from "../sqlite-d1.mjs";
import { Arbiter } from "../../src/core.js";
import { prng } from "../seeded.mjs";
import { ROLLBACK_TARGETS, PRE_0005_OWN_TREE_TESTS, ownTreeTests } from "../../scripts/m2-own-tree.mjs";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const RICE = { sku: "rice-50kg", title: "Rice, 50 kg bag", unit: "bag", ask_cents: 9_000_000, floor_cents: 8_000_000, delivery_hours: 24, stock: 5 };

for (const [ref, label] of Object.entries(ROLLBACK_TARGETS)) {
  const dir = mkdtempSync(join(tmpdir(), "rollback-src-"));
  execFileSync("sh", ["-c", 'git -C "$1" archive "$3" arbiter/src | tar -x -C "$2"', "sh", REPO, dir, ref]);
  const { Arbiter: V01 } = await import(pathToFileURL(join(dir, "arbiter/src/core.js")).href);
  const { MECHANISM: V01_MECHANISM } = await import(pathToFileURL(join(dir, "arbiter/src/mechanism.js")).href);
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  const T = ref === "v0.1" ? "v0.1" : ref.slice(0, 7);


  async function rolledBack() {
    const raw = new DatabaseSync(":memory:");
    applyMigrations(raw); // HEAD's migrations, 0005 included
    const head = new Arbiter(d1Over(raw), { allowGeneratedKey: true, random: prng() });
    const old = new V01(d1Over(raw), { allowGeneratedKey: true, random: prng() });
    const v = await head.vendorByKey((await head.createVendor({ name: "Okapemi Provisions" })).api_key);
    await head.upsertListing(v, RICE);
    await head.upsertListing(v, { ...RICE, sku: "sesame-25kg", title: "Sesame (export price)", currency: "USD", ask_cents: 4_500, floor_cents: 4_000, stock: 0 });
    await head.upsertListing(v, { ...RICE, sku: "shea-1kg", title: "Shea butter (export price)", currency: "USDC", ask_cents: 12_500_000, floor_cents: 10_000_000, stock: 5 });
    return { raw, head, old, v };
  }
  const count = (raw, sql, ...a) => raw.prepare(sql).get(...a).n;

  test(`${T} (${label}) is a 3.0.0 Worker`, () => {
    assert.equal(V01_MECHANISM.version, "3.0.0");
  });

  test(`rolled back to ${T}: NGN deals are unchanged (same offers as HEAD), accept and receipt work, the chain verifies`, async () => {
    const { head, old } = await rolledBack();
    const terms = { sku: "rice-50kg", quantity: 2, max_total_cents: 18_000_000, deliver_within_hours: 48 };
    const a = await old.createMandate(terms, { buyerKey: "old" });
    const byOld = await old.resolveMandate(a.mandate_id, a.buyer_token);
    const b = await head.createMandate(terms, { buyerKey: "head" });
    const byHead = await head.resolveMandate(b.mandate_id, b.buyer_token);
    const shape = (o) => ({ vendor_id: o.vendor_id, total_cents: o.total_cents, list_total_cents: o.list_total_cents, grid_step_cents: o.grid_step_cents });
    assert.deepEqual(byOld.offers.map(shape), byHead.offers.map(shape));
    const signed = await old.acceptOffer(byOld.offers[0].offer_id, a.buyer_token);
    assert.equal(signed.receipt.currency, "NGN");
    assert.equal((await head.verifyChain()).ok, true);
  });

  test(`rolled back to ${T}, runbook followed: a non-NGN listing at stock 0 is never offered`, async () => {
    const { raw, old } = await rolledBack();
    const m = await old.createMandate({ sku: "sesame-25kg", quantity: 1, max_total_cents: 4_500, deliver_within_hours: 48 }, { buyerKey: "b" });
    const out = await old.resolveMandate(m.mandate_id, m.buyer_token);
    assert.equal(out.state, "NO_AGREEMENT");
    assert.equal(count(raw, "SELECT COUNT(*) AS n FROM offers WHERE sku = 'sesame-25kg'"), 0);
  });

  test(`rolled back to ${T}, runbook not followed: its cross-currency offer is refused by the database; nothing is written`, async () => {
    const { raw, old } = await rolledBack();
    const m = await old.createMandate({ sku: "shea-1kg", quantity: 1, max_total_cents: 12_500_000, deliver_within_hours: 48 }, { buyerKey: "b" });
    const events = count(raw, "SELECT COUNT(*) AS n FROM events");
    await assert.rejects(old.resolveMandate(m.mandate_id, m.buyer_token), (e) => /currency_mismatch/.test(`${e.message} ${e.cause?.message ?? ""}`));
    assert.equal(raw.prepare("SELECT state FROM mandates WHERE id = ?").get(m.mandate_id).state, "OPEN");
    assert.equal(count(raw, "SELECT COUNT(*) AS n FROM offers WHERE mandate_id = ?", m.mandate_id), 0);
    assert.equal(count(raw, "SELECT COUNT(*) AS n FROM events"), events, "no event either: the batch rolled back");
  });

  test(`rolled back to ${T}: its listing upsert (a missing currency means NGN) cannot change a USD listing's currency`, async () => {
    const { raw, old, v } = await rolledBack();
    // An ask v0.1's own (NGN, ₦100-step) checks accept, so it is the database that refuses the write.
    await assert.rejects(old.upsertListing(v, { ...RICE, sku: "sesame-25kg", title: "Sesame", ask_cents: 460_000, floor_cents: 400_000, stock: 0 }),
      (e) => /currency_fixed/.test(`${e.message} ${e.cause?.message ?? ""}`));
    assert.deepEqual({ ...raw.prepare("SELECT currency, ask_cents FROM listings WHERE sku = 'sesame-25kg'").get() }, { currency: "USD", ask_cents: 4_500 });
  });

  // What three of the target's own tests check, asked of its real Worker on a 0005 database. Those tests
  // assume the migrations folder is the target's own, so m2-check skips them (m2-own-tree.mjs).
  const { default: v01Worker } = await import(pathToFileURL(join(dir, "arbiter/src/index.js")).href);
  const { generateSigningKey } = await import(pathToFileURL(join(dir, "arbiter/src/crypto.js")).href);
  
  test(`rolled back to ${T}: its /health is 200 and ok on a 0005 database, latest 0004 (its own) and applied 0005`, async () => {
    const { privateJwk } = await generateSigningKey();
    const env = { DB: memoryD1(), ADMIN_TOKEN: "adm", BUYER_SALT: "s", ENVIRONMENT: "staging", ARBITER_SIGNING_JWK: JSON.stringify(privateJwk), IP_LIMIT_PER_60S: "1000000" };
    const res = await v01Worker.fetch(new Request("https://arb.test/health"), env);
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.schema, "ok");
    assert.deepEqual(data.migrations, { latest: "0004_seller_keys.sql", applied: "0005_currency.sql" });
  });

  test(`rolled back to ${T}: it still refuses writes when one of its own required migrations is missing, 0005 present or not`, async () => {
    for (const keep0005 of [true, false]) {
      const db = memoryD1();
      db.raw.exec("DELETE FROM d1_migrations WHERE name = '0004_seller_keys.sql'");
      if (!keep0005) db.raw.exec("DELETE FROM d1_migrations WHERE name = '0005_currency.sql'");
      const old = new V01(db, { allowGeneratedKey: true });
      await assert.rejects(old.createVendor({ name: "x" }), (e) => e.code === "misconfigured", `0005 ${keep0005 ? "present" : "absent"}`);
    }
  });

  test(`${T}'s own rebuild template predates 0005's triggers, and HEAD's (AC-2.6) is the one later migrations follow`, () => {
    const old = execFileSync("git", ["-C", REPO, "show", `${ref}:arbiter/test/fixtures/rebuild-mandates.sql`], { encoding: "utf8" });
    assert.doesNotMatch(old, /offers_currency_matches/);
    const head = readFileSync(join(REPO, "arbiter/test/fixtures/rebuild-mandates.sql"), "utf8");
    assert.match(head, /DROP TRIGGER offers_currency_matches/);
  });
}

test("m2-check skips only tests named exactly, each found once in each rollback target, each with a replacement here", () => {
  const commitOf = (r) => execFileSync("git", ["-C", REPO, "rev-parse", `${r}^{commit}`], { encoding: "utf8" }).trim();
  for (const ref of Object.keys(ROLLBACK_TARGETS)) {
    assert.equal(ownTreeTests(commitOf, ref), PRE_0005_OWN_TREE_TESTS, ref);
    assert.equal(ownTreeTests(commitOf, commitOf(ref).slice(0, 7)), PRE_0005_OWN_TREE_TESTS, `${ref} by short SHA`);
    const files = execFileSync("git", ["-C", REPO, "ls-tree", "-r", "--name-only", ref, "arbiter/test/"], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".test.mjs"));
    const all = files.map((f) => execFileSync("git", ["-C", REPO, "show", `${ref}:${f}`], { encoding: "utf8" })).join("\n");
    for (const t of PRE_0005_OWN_TREE_TESTS) {
      assert.equal(all.split(`test(${JSON.stringify(t.name)}`).length - 1, 1, `${ref}: "${t.name}"`);
      assert.ok(t.why && t.instead, t.name);
    }
  }
  assert.deepEqual(ownTreeTests(commitOf, "HEAD"), [], "nothing is skipped for any other ref");
});
