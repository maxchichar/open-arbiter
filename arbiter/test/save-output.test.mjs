// scripts/save-output.mjs keeps the command's exit status, never writes a secret to evidence, and leaves an honest file
// when it is cut off (docs/rpi/save-output-live/README.md).
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import * as saver from "../../scripts/save-output.mjs";
import { redact } from "../../scripts/secret-scan.mjs";

const SCRIPT = new URL("../../scripts/save-output.mjs", import.meta.url).pathname;
const out = () => { const f = join(mkdtempSync(join(tmpdir(), "save-")), "evidence", "out.txt"); mkdirSync(dirname(f), { recursive: true }); return f; };
const save = (file, code) => spawnSync(process.execPath, [SCRIPT, file, "--", process.execPath, "-e", code], { encoding: "utf8" });

test("a failing command: non-zero exit, output saved with its exit code", () => {
  const f = out();
  const r = save(f, 'console.log("1 failing"); console.error("boom"); process.exit(3)');
  assert.equal(r.status, 3);
  assert.equal(readFileSync(f, "utf8"), "1 failing\nboom\nexit: 3\n");
  assert.match(r.stdout, /1 failing/, "still shown on the terminal");
});

test("a failing node --test run exits non-zero", () => {
  const f = out();
  const t = join(dirname(f), "..", "red.test.mjs");
  writeFileSync(t, 'import { test } from "node:test"; test("t", () => { throw new Error("red"); });\n');
  // Under `node --test`, NODE_TEST_CONTEXT makes a child test run report to this runner and exit 0.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const r = spawnSync(process.execPath, [SCRIPT, f, "--", process.execPath, "--test", "--test-reporter=tap", t], { encoding: "utf8", env });
  assert.notEqual(r.status, 0);
  assert.match(readFileSync(f, "utf8"), /not ok 1 - t[\s\S]*exit: 1\n$/);
});

test("a passing command exits 0", () => {
  const f = out();
  assert.equal(save(f, 'console.log("ok")').status, 0);
  assert.equal(readFileSync(f, "utf8"), "ok\nexit: 0\n");
});

test("a killed command is a failure", () => {
  const f = out();
  const r = save(f, 'process.kill(process.pid, "SIGTERM")');
  assert.equal(r.status, 1);
  assert.match(readFileSync(f, "utf8"), /exit: 1 \(signal SIGTERM\)\n$/);
});

test("a missing command is a failure", () => {
  const f = out();
  const r = spawnSync(process.execPath, [SCRIPT, f, "--", "/nonexistent/cmd"], { encoding: "utf8" });
  assert.equal(r.status, 127);
  assert.match(readFileSync(f, "utf8"), /^exit: 127 \(.*ENOENT.*\)\n$/);
});

test("secret-shaped output is redacted in the file, exit code unchanged", () => {
  const f = out();
  const d = "FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAK";
  const r = save(f, `console.log(JSON.stringify({kty:"EC",d:${JSON.stringify(d)}})); process.exit(1)`);
  assert.equal(r.status, 1);
  const text = readFileSync(f, "utf8");
  assert.ok(!text.includes(d));
  assert.match(text, /REDACTED: private JWK/);
  assert.match(r.stderr, /redacted/);
});

test("usage errors exit 2", () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT, "x.txt", "node"], { encoding: "utf8" }).status, 2);
});

test("a Cloudflare account id in an API path is replaced", () => {
  const f = out();
  const r = save(f, 'console.log("A request to the Cloudflare API (/accounts/0123456789abcdef0123456789abcdef/d1/database/x/query) failed.")');
  assert.equal(r.status, 0);
  assert.equal(readFileSync(f, "utf8"), "A request to the Cloudflare API (/accounts/[account-id]/d1/database/x/query) failed.\nexit: 0\n");
});

// The production run of 29 Dec 2026: the file was written only when the command ended, so a run that was cut off left none.
const NO_RESULT = /^INCOMPLETE: .*no result.*\n$/m, BODY = Array.from({ length: 8 }, (_, k) => `RkFLRUtFWUxJTkU${k}FAKE`), KEY = ["-----BEGIN " + "PRIVATE KEY-----", ...BODY, "-----END " + "PRIVATE KEY-----"], D = "FAKE".repeat(10) + "FAK";
/** Runs `steps` (what to print, one after another): the next one only once `seen(file's text)` is true for the last. Then kills or ends it. */
async function live(steps, { file = out(), signal } = {}) {
  const go = `${file}.go`, code = `const fs = require("node:fs"), steps = ${JSON.stringify(steps)}; let k = 0; const end = Date.now() + 20000;
    const next = () => { if (k === steps.length || Date.now() > end) return process.exit(0); if (k === 0 || fs.existsSync(${JSON.stringify(go)} + k)) process.stdout.write(steps[k++]); setTimeout(next, 5); }; next();`;
  const child = spawn(process.execPath, [SCRIPT, file, "--", process.execPath, "-e", code], { detached: true, stdio: "ignore" }), closed = new Promise((r) => child.on("close", (code, sig) => r({ code, sig })));
  const now = () => (existsSync(file) ? readFileSync(file, "utf8") : ""), states = [];
  return {
    file, now, states,
    async until(want) { for (let k = 0; k < 600; k++) { const text = now(); if (states.at(-1) !== text) states.push(text); if (want.test(text)) return text; await new Promise((r) => setTimeout(r, 5)); } return now(); },
    step: (k) => writeFileSync(go + k, ""),
    async kill() { child.kill(signal ?? "SIGKILL"); const got = await closed; try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ } return got; },
    end: () => closed,
  };
}

test("each line is in the file as it comes, and the last line says that there is no result yet", async () => {
  const run = await live(["one\n", "two\n", "three"]);
  const first = await run.until(/one\n/);
  assert.match(first, /^one\nINCOMPLETE: .*no result.*\n$/, "while the command still runs");
  run.step(1);
  assert.match(await run.until(/two\n/), /^one\ntwo\nINCOMPLETE: .*\n$/);
  run.step(2);
  await run.end();
  assert.equal(run.now(), "one\ntwo\nthree\nexit: 0\n", "after the end, the same file as always");
});

for (const signal of ["SIGKILL", "SIGTERM", "SIGINT"]) test(`cut off by ${signal}, the file has every line so far, says it is incomplete, and has no exit line`, async () => {
  const run = await live(["ok 1\nok 2\n", "never\n"], { signal });
  await run.until(/ok 2\n/);
  const got = await run.kill();
  assert.ok(got.sig === signal || got.code !== 0, "never a success");
  assert.match(run.now(), /^ok 1\nok 2\nINCOMPLETE: .*no result.*\n$/);
  assert.doesNotMatch(run.now(), /^exit:/m);
});

test("an earlier run's file can't pass for this one", async () => {
  const file = out();
  writeFileSync(file, `${"an old and much longer line of an earlier run\n".repeat(20)}exit: 0\n`);
  const run = await live(["new\n", "never\n"], { file });
  await run.until(/new\n/);
  await run.kill();
  assert.match(run.now(), /^new\nINCOMPLETE: .*\n$/);
  writeFileSync(file, `${"an old and much longer line of an earlier run\n".repeat(20)}exit: 1\n`);
  save(file, 'console.log("new")');
  assert.equal(readFileSync(file, "utf8"), "new\nexit: 0\n");
});

test("a command that is cut off, by a signal or by `timeout`, is marked as incomplete too; others aren't", () => {
  const f = out();
  save(f, 'console.log("so far"); process.kill(process.pid, "SIGKILL")');
  assert.match(readFileSync(f, "utf8"), /INCOMPLETE: the command was cut off.*\nexit: 1 \(signal SIGKILL\)\n$/);
  const fake = join(dirname(f), "timeout"), run = (code) => { writeFileSync(fake, `#!/bin/sh\necho so far\nexit ${code}\n`); chmodSync(fake, 0o755); return spawnSync(process.execPath, [SCRIPT, f, "--", fake, "5", "x"], { encoding: "utf8" }).status; };
  for (const code of [124, 137]) {
    assert.equal(run(code), code);
    assert.match(readFileSync(f, "utf8"), new RegExp(`^so far\\nINCOMPLETE: the command was cut off.*\\nexit: ${code}\\n$`));
  }
  assert.equal(run(1), 1);
  assert.equal(readFileSync(f, "utf8"), "so far\nexit: 1\n");
  save(f, "process.exit(124)");
  assert.equal(readFileSync(f, "utf8"), "exit: 124\n", "another command's own 124");
});

test("nothing is run if the file can't be written", () => {
  const dir = dirname(out()), ran = join(dir, "ran");
  const r = spawnSync(process.execPath, [SCRIPT, dir, "--", process.execPath, "-e", `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "")`], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.equal(existsSync(ran), false);
});

test("a secret is never in the file, not even for a moment, however its lines arrive", async () => {
  const parts = ["before\n", ...KEY.slice(0, -1).map((line) => `${line}\n`), `${KEY.at(-1)}\nbetween\n`, '{"d":\n', `"${D.slice(0, 35)}`, `${D.slice(35)}"}\nafter\n`, "never\n"];
  const run = await live(parts), seen = [/before/, ...KEY.slice(0, -1).map(() => /PEM private key/), /between\n/, /"d":\n/, /"d":\n/, /after\n/];
  for (const [k, want] of seen.entries()) { await run.until(want); await new Promise((r) => setTimeout(r, 30)); await run.until(want); run.step(k + 1 < seen.length ? k + 1 : 99); }
  await run.kill();
  assert.match(run.now(), /^before\n\[REDACTED: PEM private key\]\nbetween\n\{"d":\n"\[REDACTED: private JWK \("d"\)\]"\}\nafter\nINCOMPLETE/);
  for (const text of run.states.filter(Boolean)) assert.match(text, /(^|\n)INCOMPLETE: .*\n$/, "on a line of its own, also inside a key");
  for (const text of run.states) for (const secret of [...BODY, D.slice(0, 35)]) assert.ok(!text.includes(secret), text);
});

test("a letter whose bytes come in two pieces is kept, and half a letter at the end isn't dropped silently", () => {
  const f = out();
  save(f, 'const b = Buffer.from("₦1\\n"); process.stdout.write(b.subarray(0, 1)); setTimeout(() => { process.stdout.write(b.subarray(1)); process.stdout.write(b.subarray(0, 2)); }, 50)');
  assert.equal(readFileSync(f, "utf8"), "₦1\n\ufffd\nexit: 0\n");
});

test("piece by piece gives exactly what the whole text gives, for any pieces", () => {
  const GOOGLE = "AI" + "za" + "FAKEfake0123456789-_FAKEfake0123456", KEY_ID = "89abcdef01234567".repeat(3).slice(0, 40); // made up
  const token = "f".repeat(40), id = "0123456789abcdef".repeat(2), whole = (text) => redact(text).replace(/\/accounts\/[0-9a-f]{32}/g, "/accounts/[account-id]");
  const text = ["start", ...KEY, `a ${KEY[0]} on one line ${KEY.at(-1)} b`, "", '"d"', ":", "", `"${D}"`, `{"kty":"EC","d":"${D}"}`, "ADMIN_TOKEN" + "=", "", "", "hunter2-hunter2", "BUYER_SALT", "=", "salt-salt", `PROVIDER_KEY=${GOOGLE} tail`, "PROVIDER_KEY", "=", GOOGLE, `{"private_key_id":`, "", `"${KEY_ID}",`, `"private_key": "${KEY[0]}\\n${BODY[0]}\\n${KEY.at(-1)}\\n"}`, "ADMIN_TOKEN" + "=dev", "api" + "_token", "", ` : ${token}`,
    `/accounts/${id}/d1`, "é ₦ 🔗", "plain ".repeat(50), ...KEY, "tail", ...KEY.slice(0, -1), "an end that never comes"].join("\n");
  let seed = 11; const dice = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const c = saver.cleaner(), size = [1, 7, 40, 400][round % 4]; let got = "";
    for (let at = 0; at < text.length;) {
      const n = 1 + dice(size), piece = c.add(text.slice(at, at + n)); at += n; got += piece;
      assert.ok(got === "" || got.endsWith("\n") || got.endsWith("[REDACTED: PEM private key]"), "whole lines only");
      for (const [n, secret] of [...BODY, D.slice(0, 20), token.slice(0, 20), "hunter2", "salt-salt", id.slice(0, 20), GOOGLE.slice(0, 20), KEY_ID.slice(0, 36)].entries()) assert.ok(!got.includes(secret), `the value of secret ${n} is in the file`); // not the value itself: this output is saved too
    }
    assert.equal(got + c.end(), whole(text), `round ${round}`);
  }
  assert.ok(whole(text).includes("REDACTED: Cloudflare API token") && whole(text).includes("ADMIN_TOKEN assigned a value") && whole(text).includes("PROVIDER_KEY=[REDACTED: PROVIDER_KEY assigned a value] tail") && whole(text).includes("Google service-account key"), "the text has these secrets");
});
