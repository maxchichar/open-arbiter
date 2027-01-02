// The short guide to a free Google key, in the chat's settings and in the README (docs/rpi/free-key-guide/README.md).
// What it says about Google comes from Google's own pages, read on 2 Jan 2027; the README there has the links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { API_KEY_PROVIDERS, providerForApiKey } from "../runtime/ui.js";
import * as guard from "../js/provider-guard.js";

const google = API_KEY_PROVIDERS.find((p) => p.name === "Google AI Studio");
const words = () => [guard.FREE_KEY_GUIDE.title, ...guard.FREE_KEY_GUIDE.steps, guard.FREE_KEY_GUIDE.note].join(" ");
const readme = () => readFileSync(new URL("../../../README.md", import.meta.url), "utf8").split(/^## /m).find((s) => s.startsWith("No key? Get a free Google AI Studio key")) ?? "";

test("the guide is short: a title, three steps and one note", () => {
  const guide = guard.FREE_KEY_GUIDE;
  assert.equal(guide?.title, "No key? Get a free Google AI Studio key");
  assert.equal(guide.steps.length, 3);
  assert.ok(words().length <= 800, `${words().length} characters`);
});

test("it leads to Google's key page, the one the runtime's own button opens, and to the model this page fills in", () => {
  const mine = [{ ...google }]; guard.preferFastModels(mine);
  const model = mine[0].model.replace("models/", "");
  assert.match(model, /flash-lite/);
  assert.equal(guard.FREE_KEY_GUIDE.url, google.keyUrl); assert.equal(google.keyUrl, "https://aistudio.google.com/apikey");
  assert.ok(words().includes(model), `the guide doesn't name ${model}`);
  for (const text of [google.keyUrl, model]) assert.ok(readme().includes(text), `the README's guide doesn't name ${text}`);
});

test("the settings panel recognises the keys that Google makes now, and the older ones", () => {
  for (const key of ["AQ." + "x".repeat(50), "AIza" + "x".repeat(35)]) assert.equal(providerForApiKey(key)?.name, "Google AI Studio");
});

test("it says what a free key costs the visitor: who may read it, its limits, its age limit, and where it may not be used", () => {
  for (const [where, text] of [["the page", words()], ["the README", readme()]]) {
    for (const says of [/18 or older/, /daily limits/, /improve its products/, /people/, /personal details/, /EEA, Switzerland or the UK/, /a minute/]) assert.match(text, says, where);
    assert.doesNotMatch(text, /credit card|unlimited|always free|forever/i, `${where} promises what Google's pages don't`);
  }
});
