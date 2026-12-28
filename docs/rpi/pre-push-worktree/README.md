# A push from a linked worktree wrote test commits into the real repository (28 Dec 2026)

**What happened.** `git push` from a linked worktree runs `.githooks/pre-push`, and git sets `GIT_DIR` for it. The hook runs `npm test`. Three test files make throwaway repositories; with `GIT_DIR` set, their `git init`, `config`, `add` and `commit` worked on this repository: 24 test commits on the branch that was checked out there, and `core.bare=true` and a test author in the settings that all checkouts share. From the main checkout git doesn't set the variable, so it never showed before.

**What it didn't reach.** GitHub: every branch there was the same as before, and its activity log shows no push or deletion. The other checkouts' files and branches were unchanged.

**Repaired** by setting `core.bare` back, removing the test author, and moving the local branch back to its real commit.

**Fixed.** The hook unsets git's own variables before it runs anything, and the three test files do so themselves (`arbiter/test/no-git-env.mjs`), for any other way they are set, such as `git rebase --exec`. `red.txt` shows the leak, `green.txt` the fix.
