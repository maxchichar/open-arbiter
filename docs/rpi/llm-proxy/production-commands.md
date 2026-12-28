# The free model on production: command list

**Draft, not approved, nothing of it done.** It is completed with staging's results. The steps are those of [the staging list](staging-commands.md), with these differences:

| Part | Difference |
| --- | --- |
| **G** | A second Google project with its own key, in `~/.config/open-arbiter/production/provider-key`. **Prepayment:** the balance is the last limit on spending. At $2 a day, judging of `n` days costs at most `2n` dollars |
| **Backup (R1)** | **You:** `~/backup-keys.sh` after the key and `ip-salt` are made and before L3; stop unless it ends `BACKUP OK` |
| **One more pull request** | `free_model` for production in `sites/oja/environments.json` (null today) and the database's id in `llm-proxy/wrangler.toml`. The test that says "production has none until its own list" changes with it |
| Commands | `--env production`, `oja-llm-production`, `deploy:llm` and `deploy:oja` with `--confirm-production` |
| L3 | the empty Worker must answer with nothing sensitive before L4 |
| L11 | **No deal by me:** production's public log gets no test deals without your word. You make the one real deal, or tell me to |
| L12 | not repeated: the switch was tried on staging, and L4 deploys production switched off first |

**During judging, each day:** the day's spend (`SELECT day, nusd / 1e9 FROM spend WHERE who = 'site'`), and the log for `cap`, `busy` and `uncounted`. **After judging:** `--off`, or a lower cap; your decision.
