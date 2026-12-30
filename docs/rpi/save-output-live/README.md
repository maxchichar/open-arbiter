# Saved output is in its file line by line, and a cut-off run says so

Tier: critical (every production record is saved through this script, and it keeps secrets out of them). Request: owner, 30 Dec 2026, after [the watcher](../watcher-reports/README.md): "make save-output.mjs write each line to its file as it comes (and mark a cut-off run as incomplete), red test first".

## Research

- `scripts/save-output.mjs` kept all output in memory and wrote the file when the command ended. If the script itself was ended, there was no file, or still the file of an earlier run under the same name, with its `exit: 0`.
- It redacted the whole text at once. Line by line that isn't enough: a private key has many lines, and the name of a token, or `"d":`, can stand on another line than its value.

## Plan

| Option | Verdict |
| --- | --- |
| Catch the signals and write the file then | Nothing can be caught after `SIGKILL` or a power cut |
| Write the raw lines, redact at the end | A cut-off run would leave secrets in the file |
| "INCOMPLETE" as the first line, taken away at the end | The whole file must be written again at the end, with a moment in which it is empty |
| **"INCOMPLETE" as the last line, which each new line and the end replace** | Chosen |

What must hold:

1. Each whole line is in the file as soon as it comes.
2. Until the command has ended, the last line is "INCOMPLETE: …" and there is no "exit:" line, however the run was cut off.
3. A command that was itself cut off, by a signal or by `timeout` (124 or 137), gets an "INCOMPLETE: …" line before its "exit:" line.
4. No secret is in the file, not even for a moment. So an unfinished line is never written while the command runs: half a secret can't be recognised.
5. After a normal end the file is the same as before, byte for byte.

## Implementation

- `scripts/save-output.mjs` only. For each new line it reads the last three lines with text again, or everything since a private key began, and gives that to the same `redact` as before. The patterns stay in one place, `scripts/secret-scan.mjs`.
- **New:** the file is made, and an earlier run's file emptied, before the command starts. If the file can't be written, the command isn't run. Before, a deploy would have run and its evidence been lost.
- **To know:** a file inside the repository is now there while the command runs, so a command that looks at `git status` sees it. The deploy lists save outside the repository.

## Verification

In `arbiter/test/save-output.test.mjs`.

- [`red.txt`](red.txt): with the old script, 9 of 17 failed. One test is left out there: the old script holds it up for 40 seconds, and it had failed too.
- [`green.txt`](green.txt): 18 of 18. One test gives a text with every kind of secret in 300 different ways of cutting it into pieces, and expects the same result as for the whole. Another reads the file after each line of a private key.
- [`controls.txt`](controls.txt): the script broken in 14 ways, each noticed. At first 13: the made-up key had only two lines, so nothing showed that a longer one is followed to its end. It has eight now.
- The old and the new script gave the same file for 150 of 150 saved outputs of the production and staging runs of 29 Dec. An output of 5.5 MB takes no longer than before.

**Limits:** a last line that was cut off isn't in the file; the terminal has it. As before, a secret whose shape isn't among the patterns isn't recognised.

**Undo:** revert the commit. Nothing deployed depends on it.
