// The README's "Try it in two minutes" and the video script tell people what they will see. These tests
// hold the texts to the code: the example bids get those offers whatever lowest prices production's seed
// drew, and the dialogs, buttons and model have those names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "../../../arbiter/src/mechanism.js";
import { randomFloor } from "../../../arbiter/scripts/seed.mjs";
import { AssistantMount } from "../site.js";

const ROOT = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const guide = () => read("README.md").split(/^## Try it in two minutes$/m)[1]?.split(/^## /m)[0] ?? "";
const catalog = JSON.parse(read("arbiter/scripts/demo-catalog.json"));
const naira = (text) => Number(text.replaceAll(",", ""));

/** The lowest and the highest total each seller of rice can offer, over every floor the seed can draw, and how often there is none. */
function offers(quantity, hours, most) {
  return catalog.flatMap((seller) => seller.listings.filter((l) => l.sku === "rice-50kg" && l.delivery_hours <= hours && l.stock >= quantity).map((l) => {
    let range;
    randomFloor(l.ask * 100, (low, high) => { range = [low, high]; return low; });
    const seen = { seller: seller.name, low: Infinity, high: 0, none: 0 };
    for (let floor = range[0]; floor <= range[1]; floor++) {
      const result = resolve({ sku: l.sku, quantity, max_total_cents: most * 100, deliver_within_hours: hours },
        [{ vendor_id: "v", sku: l.sku, ask_cents: l.ask * 100, floor_cents: floor * 100, stock: l.stock, delivery_hours: l.delivery_hours }]);
      if (!result.agreement) { seen.none++; continue; }
      seen.low = Math.min(seen.low, result.offers[0].total_cents / 100);
      seen.high = Math.max(seen.high, result.offers[0].total_cents / 100);
    }
    return seen;
  }));
}

function promised(terms, range, where) {
  const got = offers(...terms);
  assert.equal(got.length, 2, `${where}: two sellers can deliver`);
  assert.deepEqual(got.filter((o) => o.none), [], `${where}: some lowest price gives no offer`);
  assert.deepEqual([Math.min(...got.map((o) => o.low)), Math.max(...got.map((o) => o.high))], range, `${where}: the range of the offers`);
}

test("README: both example bids always get two offers in the range it names", () => {
  const byHand = guide().match(/\*\*(\d+)\*\* bags?, within \*\*(\d+)\*\* hours, at most \*\*([\d,]+)\*\* naira.*?₦([\d,]+) and ₦([\d,]+)/s);
  const byChat = guide().match(/I need (\d+) bags of rice within (\d+) hours and won't pay more than ([\d,]+) naira in total.*?₦([\d,]+) and ₦([\d,]+)/s);
  assert.ok(byHand && byChat, "both examples are in the README");
  for (const [m, where] of [[byHand, "by hand"], [byChat, "in the chat"]]) promised([Number(m[1]), Number(m[2]), naira(m[3])], [naira(m[4]), naira(m[5])], where);
  assert.notDeepEqual(byHand.slice(1, 3), byChat.slice(1, 3), "the same terms are refused the second time");
});

test("README: the dialogs, the buttons and the model are the page's own", () => {
  for (const { title, confirm } of Object.values(AssistantMount.DIALOGS)) {
    assert.ok(guide().includes(`"${title}"`), title);
    assert.ok(guide().includes(`**${confirm}**`), confirm);
  }
  assert.ok(guide().includes(`\`${read("sites/oja/js/provider-guard.js").match(/"Google AI Studio": "models\/([^"]+)"/)[1]}\``), "the model for a Google key");
  for (const text of ["Haggle by hand", "Seal and negotiate"]) assert.ok(read("sites/oja/index.html").includes(text) && guide().includes(text), text);
});

test("README: its addresses are the deployed ones, and its files exist", () => {
  const oja = JSON.parse(read("sites/oja/environments.json")).production;
  for (const url of [...oja.bridge_callers, oja.arbiter_url]) assert.ok(guide().includes(url), url);
  const files = [...guide().matchAll(/node (\S+\.mjs)/g)].map((m) => m[1]);
  assert.ok(files.length, "the offline command");
  for (const file of files) assert.ok(existsSync(new URL(file, ROOT)), file);
});

test("the video script: every take gets the offers it names, and no two takes share their terms", () => {
  const rows = [...read("docs/submission/video-script.md").matchAll(/^\| \d \| I need (\d+) bags of rice within (\d+) hours and won't pay more than ([\d,]+) naira in total\. \| (?:Two offers, ₦([\d,]+) to ₦([\d,]+)|As take 1) \|$/gm)];
  assert.equal(rows.length, 3);
  for (const [i, m] of rows.entries()) promised([Number(m[1]), Number(m[2]), naira(m[3])], [naira(m[4] ?? rows[0][4]), naira(m[5] ?? rows[0][5])], `take ${i + 1}`);
  assert.equal(new Set(rows.map((m) => `${m[1]} ${m[2]}`)).size, rows.length);
});

test("the submission's links into this repository exist", () => {
  for (const file of ["devpost", "video-script", "screenshots"]) {
    for (const [, path] of read(`docs/submission/${file}.md`).matchAll(/github\.com\/maxchichar\/open-arbiter\/blob\/main\/([^)#\s]+)/g)) assert.ok(existsSync(new URL(path, ROOT)), `${file}: ${path}`);
  }
});
