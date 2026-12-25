// Sprint 3, slice 1: `node arbiter/scripts/verify-receipt.mjs`, the offline verifier (plan §4, C1 and C2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pair, sign, deals, v1 } from "./signed-receipts.mjs";

const SCRIPT = fileURLToPath(new URL("../scripts/verify-receipt.mjs", import.meta.url));
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const STAGING = [...read("../../sites/oja/tests/fixtures/staging-receipts.json").v1, ...read("./fixtures/staging-receipts-v2.json").receipts];
const dir = mkdtempSync(join(tmpdir(), "verify-receipt-"));
const file = (name, data) => { const p = join(dir, name); writeFileSync(p, typeof data === "string" ? data : JSON.stringify(data)); return p; };
const A = await pair(), B = await pair();
const keys = file("keys.json", { keys: [A.pub] });
const { record } = (await deals(A)).find((d) => d.currency === "EUR");
const eur = file("eur.json", record);

// (Port 45123: fetch refuses low ports such as 9 by itself, which would prove nothing.)
/** Node denies child processes, workers and every write (and from Node 25 on the network); no-network.mjs ends the process on any use of the network. */
const LOCKED = ["--permission", `--allow-fs-read=${REPO}`, `--allow-fs-read=${dir}`, "--import", new URL("./no-network.mjs", import.meta.url).href];
const run = (args, { input, node = LOCKED, cwd = dir } = {}) => spawnSync(process.execPath, [...node, SCRIPT, ...args], { encoding: "utf8", input, cwd, env: { PATH: process.env.PATH } });

test("the lock works: any use of the network, even one whose error is caught, ends the process", () => {
  const code = {
    fetch: 'await fetch("http://127.0.0.1:45123/").catch(() => {});',
    "node:net": 'import net from "node:net"; try { net.connect(45123, "127.0.0.1").on("error", () => {}); } catch {}',
    "node:https": 'import https from "node:https"; https.get("https://127.0.0.1:45123/").on("error", () => {}); await new Promise((r) => setTimeout(r, 200));',
    "a name lookup": 'import { lookup } from "node:dns/promises"; import dns from "node:dns"; await dns.promises.lookup("localhost").catch(() => {});',
  };
  for (const [what, js] of Object.entries(code)) {
    const r = spawnSync(process.execPath, [...LOCKED, "--input-type=module", "-e", `${js} console.log("REACHED");`], { encoding: "utf8", cwd: dir });
    assert.equal(r.status, 97, `${what}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /NETWORK USED/, what);
  }
  const quiet = spawnSync(process.execPath, [...LOCKED, "--input-type=module", "-e", 'console.log("fine")'], { encoding: "utf8", cwd: dir });
  assert.deepEqual([quiet.status, quiet.stdout], [0, "fine\n"], "and a program that stays offline isn't disturbed");
});

test("with the network denied: a valid receipt exits 0 and says who, what, how much and which key", () => {
  const r = run([eur, "--keys", keys]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, "");
  assert.match(r.stdout, /^VALID\b/);
  for (const text of [record.receipt.receipt_id, "2027-01-15T08:00:00.000Z", "Iya Basira", "Rice, 50 kg bag", "2 × ", "EUR", "90.00", A.pub.kid, "simulated", keys]) assert.ok(r.stdout.includes(text), `${text}\n${r.stdout}`);
  assert.doesNotMatch(r.stdout, /man_|off_|caller/i, "nothing about the mandate or the caller");
});

test("with the network denied: real staging receipts verify against the keys pinned in this repository", () => {
  for (const [i, r] of STAGING.entries()) {
    const out = run([file(`s${i}.json`, r), "--env", "staging"]);
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /^VALID\b[\s\S]*pinned in this repository for staging/);
  }
  const wrong = run([join(dir, "s0.json")]);
  assert.equal(wrong.status, 1, "without --env it is checked against production's keys");
  assert.match(wrong.stdout, /^NOT VALID \(unknown_key\)[\s\S]*production/);
});

test("a receipt on standard input", () => {
  const r = run(["-", "--keys", keys], { input: JSON.stringify(record) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^VALID\b/);
});

test("an altered receipt exits 1, gives the reason and shows none of its contents", () => {
  const bad = structuredClone(record); bad.receipt.total_minor = 1; bad.receipt.item.title = "Gold bar";
  const r = run([file("bad.json", bad), "--keys", keys]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^NOT VALID \(bad_signature\)/);
  assert.doesNotMatch(r.stdout, /Gold|0\.01|Iya Basira/);
  assert.equal(run([eur, "--keys", file("other.json", [B.pub])]).status, 1);
});

test("--json prints one JSON object with the same verdict", () => {
  const ok = JSON.parse(run([eur, "--keys", keys, "--json"]).stdout);
  assert.deepEqual([ok.valid, ok.code, ok.facts.currency, ok.facts.list_total, ok.key.kid], [true, "valid", "EUR", "90.00", A.pub.kid]);
  const r = run([join(dir, "bad.json"), "--keys", keys, "--json"]);
  assert.equal(r.status, 1);
  assert.deepEqual([JSON.parse(r.stdout).valid, JSON.parse(r.stdout).code], [false, "bad_signature"]);
});

test("exit 2, never 0 or 1, when it could not check at all", () => {
  const cases = [
    [[], /usage/i], [["--help"], /usage/i], [[eur, eur], /usage/i], [[eur, "--key", keys], /usage/i], [[eur, "--keys"], /usage/i], [[eur, "--env", "dev"], /staging|production/], [[eur, "--env", "constructor"], /staging|production/],
    [[eur, "--env", "staging", "--keys", keys], /not both/i], [[join(dir, "none.json")], /can't read/i], [[file("x.txt", "hello"), "--keys", keys], /not JSON/], [[file("empty.txt", ""), "--keys", keys], /empty/],
    [[eur, "--keys", file("k.txt", "hello")], /key/i], [[eur, "--keys", file("k0.json", { keys: [] })], /no usable key/i], [[eur, "--keys", file("k1.json", { keys: [{ ...A.pub, kid: B.pub.kid }] })], /no usable key/i],
  ];
  for (const [args, why] of cases) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, why, args.join(" "));
    assert.doesNotMatch(r.stdout, /VALID/);
    assert.doesNotMatch(r.stderr, /\n\s+at /, "no stack trace");
  }
});

test("a title can't drive the terminal, in a valid receipt or in a reason", async () => {
  const esc = String.fromCharCode(27);
  const r = run([file("esc.json", await sign(A, v1({ item: { sku: "rice", title: `Rice${esc}[2J${esc}]0;owned\u0007`, unit: "bag", quantity: 1 } }))), "--keys", keys]);
  assert.equal(r.status, 0, r.stderr);
  const odd = run([file("odd.json", { ...record, key_id: `${esc}[2J` }), "--keys", keys]);
  assert.equal(odd.status, 1);
  const odder = run([join(dir, `no${esc}[2J.json`)]);
  for (const x of [r, odd, odder]) assert.ok(!(x.stdout + x.stderr).includes(esc), "an escape character reached the terminal");
});

test("it imports only Node's file functions and the shared verifier", () => {
  const code = readFileSync(SCRIPT, "utf8");
  const from = [...code.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(from, ["../public/ui/verify.js", "node:fs"]);
  assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm, ""), /\bfetch\b|import\(|require\(/);
});
