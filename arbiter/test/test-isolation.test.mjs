// The tests never touch the real repository or your git settings. On 28 Dec 2026, and on 25 Dec unnoticed, throwaway
// repositories made by tests wrote 41 commits and three settings into the real one (docs/rpi/pre-push-worktree/).
//  - Every test that runs git, itself or through one of our scripts, first imports isolate-git.mjs: a HOME and git
//    settings of its own, in a temporary folder.
//  - `npm test` and `npm run test:m2` go through scripts/run-tests.mjs, which fails when ~/.gitconfig, the repository's
//    own settings or its HEAD are not what they were at the start.
// Everything here works on a throwaway repository and a throwaway HOME: "your" settings below are never the real ones.
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

const REPO = new URL("../../", import.meta.url).pathname;
const SCRIPTS = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).scripts;
const ISOLATE = new URL("isolate-git.mjs", import.meta.url).href;
const { NODE_TEST_CONTEXT, ...ENV } = process.env; // a nested run must report its own exit code

/** A repository and a HOME standing in for the real ones; `run` is package.json's own `test` command there, on one test file. */
function machine(body) {
  const base = mkdtempSync(join(tmpdir(), "isolation-")), home = join(base, "home"), repo = join(base, "repo");
  for (const d of [home, repo]) mkdirSync(d);
  const env = { ...ENV, HOME: home, GIT_CONFIG_GLOBAL: undefined, GIT_CONFIG_NOSYSTEM: "1", XDG_CONFIG_HOME: undefined, REAL_HOME: home, REAL_REPO: repo, ISOLATE };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const g = (...a) => execFileSync("git", a, { cwd: repo, env, encoding: "utf8" }).trim();
  writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = owner\n\temail = owner@example.invalid\n");
  g("init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.test.mjs"), `import { test } from "node:test";\nimport { execFileSync } from "node:child_process";\nimport { writeFileSync, appendFileSync, mkdirSync } from "node:fs";\nconst { REAL_HOME, REAL_REPO } = process.env;\ntest("a", async () => {\n${body}\n});\n`);
  g("add", "-A"); g("commit", "-q", "-m", "base");
  const words = SCRIPTS.test.split(" ").filter((w) => !w.includes("*")).map((w) => (/^[\w./-]+\.mjs$/.test(w) ? join(REPO, w) : w));
  const run = () => spawnSync(words[0] === "node" ? process.execPath : words[0], [...words.slice(1), "a.test.mjs"], { cwd: repo, env, encoding: "utf8" });
  return { base, home, repo, env, g, run, done: () => rmSync(base, { recursive: true, force: true }) };
}

const CHANGES = {
  "~/.gitconfig gains a setting": ['appendFileSync(REAL_HOME + "/.gitconfig", "[x]\\n\\ty = SECRET-VALUE\\n");', /\.gitconfig/],
  "~/.config/git/config appears": ['mkdirSync(REAL_HOME + "/.config/git", { recursive: true }); writeFileSync(REAL_HOME + "/.config/git/config", "[x]\\n\\ty = SECRET-VALUE\\n");', /\.config\/git\/config/],
  "the repository's core.bare is set": ['execFileSync("git", ["config", "--file", REAL_REPO + "/.git/config", "core.bare", "true"]);', /\.git\/config/],
  "the repository gets a commit": ['execFileSync("git", ["-C", REAL_REPO, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "junk"]);', /HEAD/],
};
for (const [what, [body, named]] of Object.entries(CHANGES)) {
  test(`npm test fails when a test, itself green, leaves a change behind: ${what}`, () => {
    const m = machine(body);
    try {
      const r = m.run(), out = r.stdout + r.stderr;
      assert.match(out, /pass 1\b/, "the test itself passes");
      assert.notEqual(r.status, 0, `npm test must fail\n${out}`);
      assert.match(r.stderr, named, "it names what changed");
      assert.ok(!out.includes("SECRET-VALUE"), "and never prints a setting's value");
    } finally { m.done(); }
  });
}

test("npm test keeps the tests' own result: 0 when all pass and nothing changed, not 0 when one fails", () => {
  for (const [body, ok] of [["", true], ['throw new Error("red");', false]]) {
    const m = machine(body);
    try { const r = m.run(); assert.equal(r.status === 0, ok, r.stdout + r.stderr); } finally { m.done(); }
  }
});

test("under npm test, git settings that a test writes \"for the user\" don't reach the user's", () => {
  const m = machine('execFileSync("git", ["config", "--global", "user.name", "test"]);');
  try {
    const r = m.run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(readFileSync(join(m.home, ".gitconfig"), "utf8"), /test/);
  } finally { m.done(); }
});

test("isolate-git.mjs alone: HOME and git's settings are in a temporary folder, removed at the end; no variable leads to the real repository", () => {
  const m = machine("");
  try {
    const show = `await import(process.env.ISOLATE);
      const { execFileSync } = await import("node:child_process");
      const g = (...a) => execFileSync("git", a, { cwd: process.env.HOME, encoding: "utf8" });
      g("config", "--global", "user.name", "test");
      const { HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM } = process.env;
      console.log(JSON.stringify({ HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, seen: g("config", "--list", "--show-origin"), left: Object.keys(process.env).filter((k) => /^(GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|AUTHOR_NAME|AUTHOR_EMAIL|COMMITTER_NAME|COMMITTER_EMAIL|CONFIG_SYSTEM|CONFIG_COUNT)|XDG_CONFIG_HOME)$/.test(k)) }));`;
    const env = { ...m.env, GIT_DIR: join(m.repo, ".git"), GIT_WORK_TREE: m.repo, GIT_INDEX_FILE: "x", GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "x", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "x", XDG_CONFIG_HOME: join(m.home, ".config"), GIT_CONFIG_GLOBAL: join(m.home, ".gitconfig"), GIT_CONFIG_SYSTEM: join(m.home, ".gitconfig"), GIT_CONFIG_NOSYSTEM: "0" };
    const before = readFileSync(join(m.repo, ".git/config"), "utf8") + readFileSync(join(m.home, ".gitconfig"), "utf8");
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", show], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const got = JSON.parse(r.stdout);
    assert.ok(got.HOME.startsWith(tmpdir()) && got.HOME !== m.home, got.HOME);
    assert.equal(dirname(got.GIT_CONFIG_GLOBAL), got.HOME);
    assert.equal(got.GIT_CONFIG_NOSYSTEM, "1");
    assert.deepEqual(got.left, []);
    assert.deepEqual(got.seen.trim().split("\n"), [`file:${got.GIT_CONFIG_GLOBAL}\tuser.name=test`]);
    assert.equal(readFileSync(join(m.repo, ".git/config"), "utf8") + readFileSync(join(m.home, ".gitconfig"), "utf8"), before);
    assert.ok(!existsSync(got.HOME), "the temporary HOME is removed");
  } finally { m.done(); }
});

/** Every .mjs file of ours under `dirs`, as [path from the repository's root, text]. */
const files = (...dirs) => dirs.filter((d) => existsSync(join(REPO, d))).flatMap((d) => readdirSync(join(REPO, d), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith(".mjs") && !/node_modules|[/\\]runtime([/\\]|$)/.test(e.parentPath)).map((e) => join(e.parentPath, e.name)))
  .map((p) => [relative(REPO, p), readFileSync(p, "utf8")]);

test("every test that runs git, itself or through one of our scripts, imports isolate-git.mjs before anything else", () => {
  const all = files("arbiter/test", "arbiter/scripts", "scripts", "sites", "design", "llm-proxy");
  const isTest = (p) => p.endsWith(".test.mjs"), code = (text) => text.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  const runs = (text) => /\(\s*"git"\s*,|["'`]git -C /.test(code(text));
  // It imports or starts one of our scripts: the file's name ends a quoted path, outside a comment.
  const uses = (text) => { const t = code(text); return [...git].some((f) => new RegExp(`["'\`][^"'\`\\s]*/${f.replaceAll(".", "\\.")}["'\`]`).test(t)); };
  const git = new Set(all.filter(([p, text]) => !isTest(p) && basename(p) !== "isolate-git.mjs" && runs(text)).map(([p]) => basename(p)));
  for (let n = -1; n !== git.size;) { n = git.size; for (const [p, text] of all) if (!isTest(p) && uses(text)) git.add(basename(p)); }
  assert.ok(git.has("secret-scan.mjs") && git.has("m2-check.mjs"), [...git].join(" "));
  const needing = all.filter(([p, text]) => isTest(p) && (runs(text) || uses(text)));
  assert.ok(needing.length >= 6, needing.map(([p]) => p).join(" "));
  const missing = needing.filter(([, text]) => !/^import "(\.{1,2}\/)[\w./-]*isolate-git\.mjs";$/.test(text.split("\n").find((l) => l.startsWith("import ")) ?? "")).map(([p]) => p);
  assert.deepEqual(missing, []);
});

test("npm test and test:m2 both go through the guard", () => {
  for (const name of ["test", "test:m2"]) assert.match(SCRIPTS[name], /^node scripts\/run-tests\.mjs /, name);
});

test("m2-check never adds a worktree to the real repository", () => {
  assert.doesNotMatch(readFileSync(join(REPO, "arbiter/scripts/m2-check.mjs"), "utf8"), /"worktree"/);
});
