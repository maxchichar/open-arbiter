// M2 check (P1.2 AC-2.3, ADR 0005): every migration stays compatible with the previous Worker
// version, because a rollback does not roll back D1 and migrations are applied before the Worker
// that needs them is deployed. For each release ref, run that release's own arbiter tests against
// a database migrated to HEAD (plus any --extra-migration):
//   node arbiter/scripts/m2-check.mjs                       every v* release tag not at HEAD, and each
//                                                           deployed rollback target (m2-own-tree.mjs)
//   node arbiter/scripts/m2-check.mjs --ref v0.0 [--extra-migration <file.sql>]...
// Each release runs in a temporary clone checked out at its tag, so its tests find the files they read
// outside arbiter/ (README, scripts/, sites/, .githooks, docs/) and the history they run git on, and
// nothing is written to this repository (the clone only reads its objects). The clone is always removed
// afterwards; a failing release keeps its test output next to it.
// A schema.sql-era release (v0.0) gets, as its schema.sql, the schema of an empty database migrated
// to HEAD (migrate.mjs schemaScriptOf). A release with migrations/ gets HEAD's migrations in place
// of its own, and its "[tree]" tests (which check its own files, not compatibility) are skipped.
// A release's per-minute limit tests use the real clock, and a tag can't be edited: they run on their own, begun with
// room left in the clock minute (m2-own-tree.mjs msUntilRoom).
// Prints "<ref>: PASS" or "<ref>: FAIL" per ref; exits 1 if any failed, 2 on a usage error.
import "../test/isolate-git.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync, rmSync, existsSync, readdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { applyMigrations, migrationNames, schemaScriptOf, MIGRATIONS_DIR } from "../test/migrate.mjs";
import { msUntilRoom, ownTreeTests, PER_MINUTE_TESTS, ROLLBACK_TARGETS } from "./m2-own-tree.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" }).trim();
const usage = (msg) => { process.stderr.write(`m2-check: ${msg}\nusage: m2-check.mjs [--ref <tag>]... [--extra-migration <file.sql>]...\n`); process.exit(2); };

const refs = [], extraFiles = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (argv[i] === "--ref" && argv[i + 1]) refs.push(argv[i + 1]);
  else if (argv[i] === "--extra-migration" && argv[i + 1]) extraFiles.push(argv[i + 1]);
  else usage(`unknown argument ${argv[i]}`);
}
const head = git("rev-parse", "HEAD");
if (!refs.length) {
  for (const t of git("tag", "-l", "v*", "--sort=v:refname").split("\n").filter(Boolean)) {
    if (git("rev-parse", `${t}^{commit}`) !== head) refs.push(t);
  }
  if (!refs.length) usage("no release tags found (CI: check out with fetch-depth: 0)");
  // The deployed Workers a rollback could return to (m2-own-tree.mjs), unless a tag already names one.
  const seen = new Set(refs.map((r) => git("rev-parse", `${r}^{commit}`)));
  for (const t of Object.keys(ROLLBACK_TARGETS)) {
    const c = git("rev-parse", `${t}^{commit}`);
    if (!seen.has(c) && c !== head) { refs.push(t.slice(0, 12)); seen.add(c); }
  }
}
for (const r of refs) {
  if (spawnSync("git", ["-C", REPO, "rev-parse", "--verify", "--quiet", `${r}^{commit}`]).status !== 0) usage(`unknown ref ${r}`);
}
// Extra migrations run after HEAD's, numbered after them, as a later release would add them.
const next = migrationNames().length;
const extra = extraFiles.map((f, i) => ({ name: `${String(next + i).padStart(4, "0")}_${basename(f).replace(/^\d+_/, "")}`, sql: readFileSync(f, "utf8") }));

const { NODE_TEST_CONTEXT, ...env } = process.env; // a nested run must report its own exit code
let failed = false;
for (const ref of refs) {
  const tmp = join(mkdtempSync(join(tmpdir(), `m2-${ref}-`)), "tree");
  execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", REPO, tmp]);
  execFileSync("git", ["-C", tmp, "checkout", "--quiet", "--detach", git("rev-parse", `${ref}^{commit}`)]);
  symlinkSync(join(REPO, "node_modules"), join(tmp, "node_modules"));
  const oldMigrations = join(tmp, "arbiter", "migrations");
  const testArgs = ["--test", "--test-reporter=spec"];
  if (existsSync(oldMigrations)) {
    for (const f of readdirSync(oldMigrations)) rmSync(join(oldMigrations, f));
    for (const n of migrationNames()) copyFileSync(new URL(n, MIGRATIONS_DIR), join(oldMigrations, n));
    const lock = JSON.parse(readFileSync(new URL("lock.json", MIGRATIONS_DIR), "utf8"));
    for (const x of extra) {
      writeFileSync(join(oldMigrations, x.name), x.sql);
      lock[x.name] = createHash("sha256").update(x.sql).digest("hex");
    }
    writeFileSync(join(oldMigrations, "lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
    testArgs.push("--test-skip-pattern", "\\[tree\\]");
    for (const t of ownTreeTests((r) => git("rev-parse", `${r}^{commit}`), ref)) testArgs.push("--test-skip-pattern", `^${escapeRe(t.name)}$`);
  } else {
    const db = new DatabaseSync(":memory:");
    applyMigrations(db, { extra });
    writeFileSync(join(tmp, "arbiter", "schema.sql"), schemaScriptOf(db));
  }
  const tests = readdirSync(join(tmp, "arbiter", "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => join("arbiter", "test", f));
  const run = (files) => spawnSync(process.execPath, ["--no-warnings", ...testArgs, ...files], { cwd: tmp, env, encoding: "utf8", maxBuffer: 64 << 20 });
  const perMinute = tests.filter((f) => PER_MINUTE_TESTS.includes(basename(f)));
  const runs = [run(tests.filter((f) => !perMinute.includes(f)))];
  if (perMinute.length) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, msUntilRoom(Date.now()));
    runs.push(run(perMinute));
  }
  const log = runs.map((r) => `${r.stdout}${r.stderr}`).join("");
  const out = join(tmp, "..", "m2-test-output.txt");
  writeFileSync(out, log);
  rmSync(tmp, { recursive: true, force: true });
  const summary = ["tests", "pass", "fail"].map((k) => `ℹ ${k} ${[...log.matchAll(new RegExp(`^ℹ ${k} (\\d+)$`, "gm"))].reduce((n, m) => n + Number(m[1]), 0)}`).join(", ");
  const ok = runs.every((r) => r.status === 0);
  failed ||= !ok;
  process.stdout.write(`${ref}: ${ok ? "PASS" : "FAIL"} (${summary}; migrations: ${[...migrationNames(), ...extra.map((x) => x.name)].join(", ")})\n`);
  for (const t of ownTreeTests((r) => git("rev-parse", `${r}^{commit}`), ref)) process.stdout.write(`  skipped (own tree): ${t.name}: ${t.why}; instead: ${t.instead}\n`);
  if (ok) rmSync(join(tmp, ".."), { recursive: true, force: true });
  else {
    const failing = log.split("\n").filter((l) => /^✖ /.test(l) && !/failing tests/.test(l));
    process.stdout.write(`${[...new Set(failing)].slice(0, 15).map((l) => `  ${l}`).join("\n")}\n  full output: ${out}\n`);
  }
}
process.exit(failed ? 1 : 0);
