// Do the verifier's tests catch a broken verifier? Each mutant is verify.js with one protection removed, in a
// throwaway copy; the tests must fail on every one.   node arbiter/test/verify-mutants.mjs
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FILE = "arbiter/public/ui/verify.js";
const code = readFileSync(join(REPO, FILE), "utf8");
const M = [ // [what is broken, the code, its replacement]
  ["signature result ignored", "if (good !== true) return", "if (false) return"],
  ["signature shape not checked", "/^[A-Za-z0-9_-]{85}[AQgw]$/.test(signature)", "signature.length > 0"],
  ["non-canonical last character accepted", "{85}[AQgw]$/", "{86}$/"],
  ["type not checked", "if (!own(payload, \"type\") || payload.type !== type)", "if (false)"],
  ["inherited type accepted", "!own(payload, \"type\") || ", ""],
  ["any key may answer for the named one", "k.kid === keyId", "true"],
  ["key listed twice accepted", "named.length === 1 ? await usable(named[0]) : null", "await usable(named[0])"],
  ["key id not checked against the key", "if (jwk.kid !== (await sha256Hex", "if (false && jwk.kid !== (await sha256Hex"],
  ["retirement ignored", "if (retired_at !== undefined && !(issuedAt(payload) < retiredAtMs(retired_at)))", "if (false)"],
  ["issued at the retirement second accepted", "issuedAt(payload) < retiredAtMs(retired_at)", "issuedAt(payload) <= retiredAtMs(retired_at)"],
  ["no issue time passes a retired key", "!(issuedAt(payload) < retiredAtMs(retired_at))", "issuedAt(payload) >= retiredAtMs(retired_at)"],
  ["unreadable retired_at treated as absent", "if (jwk.retired_at !== undefined && Number.isNaN(retiredAtMs(jwk.retired_at))) return null;", ""],
  ["31 February accepted", "Number.isFinite(ms) && new Date(ms).toISOString() === text.replace(\"Z\", \".000Z\") ? ms : NaN", "ms"],
  ["any version accepted", "if (r.version !== 1 && r.version !== 2)", "if (false)"],
  ["version 1 in any currency", "? code === \"NGN\"", "? known"],
  ["decimals not checked", "&& r.currency_decimals === known.decimals ", ""],
  ["currency id not checked", "&& r.currency_id === known.id ", ""],
  ["the receipt's own table not checked", "&& row?.id === known.id && row?.decimals === known.decimals", ""],
  ["prototype names pass as a currency", "own(CURRENCIES, code) ? CURRENCIES[code]", "CURRENCIES[code] ? CURRENCIES[code]"],
  ["both amount names accepted", "all(\"minor\") && none(\"cents\")", "all(\"minor\")"],
  ["version 1 with *_minor beside it", "all(\"cents\") && none(\"minor\")", "all(\"cents\")"],
  ["version 1 may use *_minor", "r.version === 2 && all(\"minor\")", "all(\"minor\")"],
  ["amounts not checked", "isCount(r[`${a}_${name}`])", "own(r, `${a}_${name}`)"],
  ["fields not checked", "!(at > 0 && at <= 8.64e15) || !isText(r.receipt_id)", "false && !isText(r.receipt_id)"],
  ["floating point amounts", "const digits = String(minor).padStart(decimals + 1, \"0\");", "const digits = String(Math.trunc(minor / 10 ** decimals * 10 ** decimals)).padStart(decimals + 1, \"0\");"],
  ["thousands not grouped", ".replace(/\\B(?=(\\d{3})+$)/g, \",\")", ""],
  ["hidden characters shown raw", "String(text).replace(HIDDEN,", "String(text).replace(/$^/g,"],
  ["title shown raw", "title: visible(item.title)", "title: item.title"],
  ["seller shown raw", "name: visible(vendor.name)", "name: vendor.name"],
  ["key id shown raw in a reason", "${visible(keyId).slice(0, 80) || \"(empty)\"}", "${keyId}"],
  ["mandate id shown", "receipt_id: visible(r.receipt_id), version", "mandate_id: r.mandate_id, receipt_id: visible(r.receipt_id), version"],
  ["contents shown with a refusal", ": refusal;\n}", ": { ...refusal, facts: receipt };\n}"],
  ["keys sorted wrongly", "Object.keys(value).sort()", "Object.keys(value)"],
  ["deep nesting throws", "try { bytes = enc.encode(canonicalJson(payload)); } catch { return no(`not_a_${what}`, `This is not a signed ${what}: it is nested too deeply to read.`); }", "bytes = enc.encode(canonicalJson(payload));"],
  ["checkpoint time not checked", "if (!(at(payload) > 0) || !isText(env)", "if (!isText(env)"],
  ["checkpoint hash not checked", " || !/^[0-9a-f]{64}$/.test(head_hash)", ""],
  ["long pastes accepted", "if (t.length > MAX_TEXT)", "if (false)"],
  ["currency table: USDC with 2 decimals", "bdA02913\", decimals: 6", "bdA02913\", decimals: 2"],
];
const COPY = ["arbiter/src", "arbiter/public", "arbiter/scripts", "arbiter/migrations", "arbiter/test", "sites/oja/js", "sites/oja/tests/fixtures", "sites/oja/environments.json", "package.json"];
const root = mkdtempSync(join(tmpdir(), "verify-mutants-"));
const failing = (dir) => new Promise((done) => {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const p = spawn(process.execPath, ["--no-warnings", "--test", "--test-reporter=tap", "arbiter/test/verify.test.mjs", "arbiter/test/verify-receipt-cli.test.mjs"], { cwd: dir, env });
  let out = ""; p.stdout.on("data", (d) => { out += d; });
  p.on("close", (status) => done({ status, first: out.match(/^ *not ok \d+ - (.*)$/m)?.[1] }));
});
const jobs = [["unchanged", null, null], ...M];
let bad = 0;
const lines = new Array(jobs.length);
async function worker() {
  for (let i; (i = next++) < jobs.length;) {
    const [what, from, to] = jobs[i], dir = join(root, String(i));
    for (const p of COPY) { mkdirSync(join(dir, p, ".."), { recursive: true }); cpSync(join(REPO, p), join(dir, p), { recursive: true }); }
    if (from !== null) {
      if (code.split(from).length !== 2) { lines[i] = `STALE    ${what}: its code is not there once`; bad++; continue; }
      writeFileSync(join(dir, FILE), code.replace(from, () => to));
    }
    const r = await failing(dir);
    const ok = from === null ? r.status === 0 : r.status !== 0;
    if (!ok) bad++;
    lines[i] = from === null ? `${ok ? "passes  " : "FAILS   "} ${what}` : `${ok ? "caught  " : "SURVIVED"} ${what}${r.first ? `: ${r.first.slice(0, 110)}` : ""}`;
    rmSync(dir, { recursive: true, force: true });
  }
}
let next = 0;
await Promise.all(Array.from({ length: Math.max(2, Math.floor(availableParallelism() / 2)) }, worker));
rmSync(root, { recursive: true, force: true });
console.log(lines.join("\n"));
console.log(bad ? `VERIFY MUTANTS: ${bad} problem(s)` : `VERIFY MUTANTS OK: all ${M.length} caught, and the unchanged file passes`);
process.exit(bad ? 1 : 0);
