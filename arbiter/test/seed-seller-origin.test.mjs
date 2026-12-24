// Sprint 1 S1-6 (owner, 23 Dec): a seller's seller_page can point at its own storefront while the other
// sellers keep the market's page. seed({ sellerOrigins: { <seller_key>: <origin> } }) and the CLI flag
// --seller-origin <seller_key>=<origin>. The change is one VENDOR_UPDATED event for that seller and nothing
// else; running the seed again with the same flag writes nothing; running it without the flag puts the
// market's page back (the undo). A bad flag is refused before anything is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import worker from "../src/index.js";
import { seed, parseSeedArgs, CATALOG } from "../scripts/seed.mjs";
import { memoryD1 } from "./sqlite-d1.mjs";
import { captureLogs } from "./log-capture.mjs";

const SHOP = "https://tundolari-foodstuff-staging.pages.dev";
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "seed-origin-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const DB = memoryD1();
  const env = { DB, ADMIN_TOKEN: "adm", BUYER_SALT: "s", DEV: "1", IP_LIMIT_PER_60S: "1000" };
  let calls = 0;
  const fetchImpl = async (url, init = {}) => {
    calls++;
    let res;
    await captureLogs(async () => { res = await worker.fetch(new Request(url, { ...init, headers: { "cf-connecting-ip": "198.51.100.9", ...init.headers } }), env); });
    return res;
  };
  const run = (over = {}) => seed({ base: "https://arb.test", fixtureFloors: true, admin: "adm", siteBase: "https://oja.test", keysFile: join(dir, "keys.json"), fetchImpl, log: () => {}, ...over });
  const origins = () => Object.fromEntries(DB.raw.prepare("SELECT s.seller_key, v.origin FROM vendors v JOIN seller_keys s ON s.vendor_id = v.id").all().map((r) => [r.seller_key, r.origin]));
  const events = () => DB.raw.prepare("SELECT kind, payload FROM events ORDER BY seq").all();
  return { run, origins, events, calls: () => calls };
}
const items = CATALOG.flatMap((s) => s.listings).length;

test("one seller's page points at its storefront; the others keep the market's page; one VENDOR_UPDATED, no listing writes", async (t) => {
  const s = setup(t);
  await s.run();
  const before = s.events().length;
  const out = await s.run({ sellerOrigins: { "tundolari-foodstuff": SHOP } });
  assert.deepEqual(out, { sellers: { created: 0, updated: 1, unchanged: 2 }, listings: { created: 0, updated: 0, unchanged: items } });
  assert.deepEqual(s.origins(), { "tundolari-foodstuff": SHOP, "okapemi-provisions": "https://oja.test", "zuvaleko-grains": "https://oja.test" });
  const added = s.events().slice(before);
  assert.deepEqual(added.map((e) => e.kind), ["VENDOR_UPDATED"]);
  assert.equal(JSON.parse(added[0].payload).origin, SHOP);
  assert.equal(JSON.parse(added[0].payload).seller_key, "tundolari-foodstuff");
});

test("the same flag again writes nothing; without the flag the market's page comes back (the undo)", async (t) => {
  const s = setup(t);
  await s.run({ sellerOrigins: { "tundolari-foodstuff": SHOP } });
  const n = s.events().length;
  assert.deepEqual((await s.run({ sellerOrigins: { "tundolari-foodstuff": SHOP } })).sellers, { created: 0, updated: 0, unchanged: 3 });
  assert.equal(s.events().length, n);
  assert.deepEqual((await s.run()).sellers, { created: 0, updated: 1, unchanged: 2 });
  assert.equal(s.origins()["tundolari-foodstuff"], "https://oja.test");
  assert.deepEqual(s.events().slice(n).map((e) => e.kind), ["VENDOR_UPDATED"]);
});

test("an unknown seller or an address that is not a bare http(s) origin is refused before anything is sent", async (t) => {
  const s = setup(t);
  for (const [sellerOrigins, why] of [
    [{ "no-such-seller": SHOP }, /unknown seller_key no-such-seller/],
    [{ "tundolari-foodstuff": `${SHOP}/` }, /bare origin/],
    [{ "tundolari-foodstuff": `${SHOP}/shop` }, /bare origin/],
    [{ "tundolari-foodstuff": "ftp://tundolari.example" }, /http\(s\)/],
    [{ "tundolari-foodstuff": "not a url" }, /not a URL/],
    [{ "tundolari-foodstuff": "https://u:p@tundolari.example" }, /bare origin/],
  ]) {
    await assert.rejects(() => s.run({ sellerOrigins }), why, JSON.stringify(sellerOrigins));
  }
  assert.equal(s.calls(), 0, "nothing reached the arbiter");
});

test("the CLI: --seller-origin <seller_key>=<origin>, repeatable, once per seller", () => {
  assert.deepEqual(parseSeedArgs(["https://arb", "", "https://oja", "--seller-origin", `tundolari-foodstuff=${SHOP}`, "--expect-unchanged"]),
    { base: "https://arb", adminArg: "", siteBase: "https://oja", sellerOrigins: { "tundolari-foodstuff": SHOP }, expectUnchanged: true });
  assert.deepEqual(parseSeedArgs(["https://arb", "tok"]),
    { base: "https://arb", adminArg: "tok", siteBase: "http://localhost:8080", sellerOrigins: {}, expectUnchanged: false });
  assert.throws(() => parseSeedArgs(["https://arb", "", "https://oja", "--seller-origin"]), /--seller-origin needs <seller_key>=<origin>/);
  assert.throws(() => parseSeedArgs(["https://arb", "", "https://oja", "--seller-origin", SHOP]), /--seller-origin needs <seller_key>=<origin>/);
  assert.throws(() => parseSeedArgs(["a", "", "b", "--seller-origin", `x=${SHOP}`, "--seller-origin", `x=${SHOP}`]), /more than once/);
  assert.throws(() => parseSeedArgs(["a", "", "b", "--force"]), /unknown option --force/);
});
