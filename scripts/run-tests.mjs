// `npm test` and `npm run test:m2`: node's test runner on the given files, and then a check that they left your git
// settings and this repository alone. It fails, whatever the tests say, when one of these is not what it was at the start:
//   ~/.gitconfig, ~/.config/git/config (and GIT_CONFIG_GLOBAL's file); the repository's config and config.worktree; its HEAD
// It names what changed and never prints a setting. The tests themselves run with a temporary HOME (isolate-git.mjs).
//   node scripts/run-tests.mjs <test files>...
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const env = { ...process.env }; // yours, from before the isolation below
const git = (...a) => { const r = spawnSync("git", a, { env, encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null; };
const content = (path) => {
  try { return createHash("sha256").update(readFileSync(path)).digest("hex"); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return "no file"; throw e; }
};

const home = homedir();
const paths = new Set([join(home, ".gitconfig"), join(env.XDG_CONFIG_HOME || join(home, ".config"), "git/config")]);
if (env.GIT_CONFIG_GLOBAL) paths.add(env.GIT_CONFIG_GLOBAL);
const dir = git("rev-parse", "--absolute-git-dir"), shared = git("rev-parse", "--path-format=absolute", "--git-common-dir");
if (dir) for (const p of [join(shared, "config"), join(dir, "config.worktree")]) paths.add(p);
else process.stderr.write("run-tests: not a git checkout, so only your own git settings are watched\n");
const state = () => new Map([...[...paths].map((p) => [p, content(p)]),
  ...(dir ? [["HEAD", `${git(`--git-dir=${dir}`, "symbolic-ref", "-q", "HEAD") ?? "detached"} ${git(`--git-dir=${dir}`, "rev-parse", "HEAD")}`]] : [])]);

const before = state();
await import("../arbiter/test/isolate-git.mjs");
const run = spawnSync(process.execPath, ["--no-warnings", "--test", ...process.argv.slice(2)], { stdio: "inherit" });
const after = state(), changed = [...before].filter(([what, was]) => after.get(what) !== was);

if (run.error) process.stderr.write(`run-tests: ${run.error.message}\n`);
if (changed.length) {
  process.stderr.write(`\nrun-tests: FAILED. While the tests ran, this changed outside their temporary folders:\n${changed.map(([what, was]) =>
    `  ${what}${what === "HEAD" ? `: was ${was}, is ${after.get(what)}` : was === "no file" ? ": new" : after.get(what) === "no file" ? ": gone" : ": changed"}`).join("\n")}
If you didn't do it yourself in that time, a test isn't isolated (arbiter/test/isolate-git.mjs). See: git config --list --show-origin\n`);
}
process.exitCode = changed.length ? 1 : run.status ?? 1;
