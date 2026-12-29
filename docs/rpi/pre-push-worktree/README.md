# A push from a linked worktree wrote test commits into the real repository (28 Dec 2026)

**What happened.** `git push` from a linked worktree runs `.githooks/pre-push`, and git sets `GIT_DIR` for it. The hook runs `npm test`. Three test files make throwaway repositories; with `GIT_DIR` set, their `git init`, `config`, `add` and `commit` worked on this repository: 24 test commits on the branch that was checked out there, and `core.bare=true` and a test author in the settings that all checkouts share. From the main checkout git doesn't set the variable (checked in a throwaway repository).

**It had happened before, unnoticed.** The local store also held 17 test commits of 25 December 2026, on top of the tip of `s3-quickstart`. No branch, tag or reflog reached them; they were removed too (28 objects that nothing else used).

**What it didn't reach.** GitHub: every branch there was the same as before, and its activity log shows no push or deletion. The other checkouts' files and branches were unchanged.

**Repaired** by setting `core.bare` back, removing `user.name` and `user.email` of the test (three settings in all), and moving the local branch back to its real commit. The 24 commits were then removed from the local store as well, with their reflog lines: 25 objects that nothing else used. None of the 41 test commits is on GitHub (asked one by one).

**Until this is in `main`,** a branch without this commit still has the old hook: push it from the main checkout, not from a linked worktree.

**Fixed.** The hook unsets git's own variables before it runs anything, and the test files do so themselves, for any other way they are set, such as `git rebase --exec`. `red.txt` shows the leak, `green.txt` the fix.

## Complete isolation (29 Dec 2026)

- **Every test that runs git,** itself or through one of our scripts, first imports `arbiter/test/isolate-git.mjs`: `HOME`, `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM` of its own in a temporary folder, and none of git's variables. `test-isolation.test.mjs` finds the tests that need it and fails if one doesn't.
- **The guard:** `npm test` and `npm run test:m2` run through `scripts/run-tests.mjs`. It fails, naming what changed but no value, when `~/.gitconfig`, `~/.config/git/config`, the repository's own settings or its `HEAD` differ after the tests. Changing your settings or committing in the same checkout while the tests run also fails it.
- **`m2-check.mjs` no longer adds worktrees to the real repository.** It checks each release out in a temporary clone.

`isolation-red.txt` shows the tests failing before, `isolation-green.txt` passing, `isolation-m2.txt` the M2 run.
