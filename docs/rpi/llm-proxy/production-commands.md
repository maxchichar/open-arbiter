# The free model on production: command list

**Draft, not approved, nothing of it done.** It is completed with staging's results, and needs its own approval. The steps are those of [the staging list](staging-commands.md), with these differences:

| Part | Difference |
| --- | --- |
| Y1 to Y4 | **A second Google project with a key of its own**, its own budget alert and its own monthly spend cap; the key in `~/.config/open-arbiter/production/provider-key`. Before F8, `cmp -s` must say that it differs from staging's. **How high the cap: your decision.** With $10 a month, the free model stops after five days at the full $2, until the next month begins. **The prepaid balance is shared with staging** if both projects use one billing account: at $0 both stop. At $2 a day, judging of `n` days costs at most `2n` dollars, plus staging's if that is on |
| **Backup (R1)** | **You:** `~/backup-keys.sh` after the key and `ip-salt` are made and before F8; stop unless it ends `BACKUP OK` |
| **One more pull request** | `free_model` for production in `sites/oja/environments.json` (null today) and the database's id in `llm-proxy/wrangler.toml`. The test that says "production has none until its own list" changes with it |
| Commands | `--env production`, `oja-llm-production`, `deploy:llm` and `deploy:oja` with `--confirm-production` |
| F5 | the undo target is Oja `66542367-41b1-4a9a-8ffe-3a38c5d281bd` (live since 29 Dec 2026) unless something newer is live by then |
| F8 | the empty Worker must answer with nothing sensitive before F9 |
| F19 | you make the one real deal: production's public log gets no test deals without your word |
| F21 | left out: the free model stays on for the judges |
| F22 | left out: it makes four simulated deals |

**During judging, each day:** the day's spend (`SELECT day, nusd / 1e9 FROM spend WHERE who = 'site'`), and the log for `cap`, `busy` and `uncounted`. **After judging:** `--off`, or a lower cap; your decision.
