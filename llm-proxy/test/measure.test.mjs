// The owner's measurement (scripts/measure.mjs): the key is never shown, and what is saved is numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hiddenLine, Tally } from "../scripts/measure.mjs";

function terminal() {
  const input = Object.assign(new EventEmitter(), { isTTY: true, raw: [], setRawMode(on) { this.raw.push(on); }, resume() {}, pause() {} }), shown = [];
  return { input, output: { write: (s) => shown.push(s) }, shown };
}
const KEY = "AQ.made-up_key-0123456789";

test("the key is read without being shown, typed or pasted, and the terminal is put back", async () => {
  for (const typed of [[...KEY, "\r"], [`${KEY}x`, "\u007f", "\n"], [`\x1b[200~${KEY}\x1b[201~`, "\r"]]) {
    const { input, output, shown } = terminal(), key = hiddenLine("Key: ", input, output);
    for (const t of typed) input.emit("data", Buffer.from(t));
    assert.equal(await key, KEY);
    assert.deepEqual(shown, ["Key: ", "\n"]);
    assert.deepEqual(input.raw, [true, false]);
    assert.equal(input.listenerCount("data"), 0);
  }
});

test("no terminal, Ctrl-C or something that isn't a key: stops, and doesn't repeat what was typed", async () => {
  assert.throws(() => hiddenLine("Key: ", { isTTY: false }), /in a terminal/);
  for (const [typed, says] of [["\u0003", /stopped/], ["short\r", /isn't a Google key/], ["a secret with spaces in it\r", /isn't a Google key/]]) {
    const { input, output } = terminal(), key = hiddenLine("Key: ", input, output);
    input.emit("data", Buffer.from(typed));
    await assert.rejects(key, (e) => says.test(e.message) && !/short|secret/.test(e.message));
    assert.deepEqual(input.raw, [true, false]);
  }
});

test("the report adds up the calls; one that failed is counted and named", () => {
  const t = new Tally(), line = { code: "ok", provider: 200, ms: 1500, waited_ms: 0, tokens_in: 12_000, tokens_out: 300, tokens_unlisted: 40, usd: 0.00435 };
  assert.equal(t.ok, false, "no call is no measurement");
  assert.match(t.add(line), /^call 1: ok, provider 200, 1\.5 s, 12,000 tokens in, 300 out \(40 of them only in the total\), \$0\.00435$/);
  t.add({ ...line, waited_ms: 8000, ms: 9500 });
  assert.equal(t.ok, true);
  assert.match(t.report(), /2 calls, 0 of them not answered in full\ntokens: 24,000 in, 600 out, 80 .*\ntime: 11\.0 s .* slowest 9\.5 s\ncost: \$0\.00870; \$0\.20 a day is 22 such runs, \$2 is 229/);
  assert.match(t.add({ code: "busy", provider: 503, ms: 900, waited_ms: 0 }), /call 3: busy, provider 503, 0\.9 s$/);
  assert.equal(t.ok, false);
  const dir = mkdtempSync(join(tmpdir(), "oja-measure-"));
  try { assert.match(readFileSync(t.save(dir), "utf8"), /3 calls, 1 of them not answered in full/); } finally { rmSync(dir, { recursive: true }); }
});
