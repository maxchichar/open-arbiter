// Import this first in every test that runs git, itself or through one of our scripts (test-isolation.test.mjs checks it).
// From then on git, and everything this process starts, has a HOME and settings of its own in a temporary folder:
//  - a test's `git config --global` can't reach ~/.gitconfig, and what is in yours can't change a test's result;
//  - git finds a repository by its folder only. A hook in a linked worktree, or `git rebase --exec`, sets GIT_DIR and
//    friends; a test's `git commit` or `git config` then lands in the real repository (docs/rpi/pre-push-worktree/).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "git-home-"));
process.on("exit", () => { try { rmSync(home, { recursive: true, force: true }); } catch { /* a leftover temporary folder */ } });

const own = execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split("\n").filter(Boolean);
const identity = ["AUTHOR", "COMMITTER"].flatMap((who) => ["NAME", "EMAIL", "DATE"].map((what) => `GIT_${who}_${what}`));
for (const name of [...own, ...identity, "GIT_CONFIG_SYSTEM", "XDG_CONFIG_HOME"]) delete process.env[name];

process.env.HOME = home;
process.env.GIT_CONFIG_GLOBAL = join(home, ".gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.GIT_OPTIONAL_LOCKS = "0"; // `git status` on the real repository doesn't rewrite its index
writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");
