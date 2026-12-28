// Import this first in a test that makes git repositories of its own. A git hook in a linked worktree, or `git rebase
// --exec`, sets GIT_DIR and friends; git then ignores the folder it is started in, and a test's `git commit` or
// `git config` lands in the real repository (28 Dec 2026: 24 test commits on a branch, core.bare set for every checkout).
import { execFileSync } from "node:child_process";

for (const name of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split("\n").filter(Boolean)) delete process.env[name];
