# The deploy watcher says what it sees while it runs

Tier: critical (deployment tooling). Request: owner, 30 Dec 2026, after [L5](../receipt-focus/results.md): "the watcher prints each finding as it happens and a running summary, so a cut-off run still reports what it saw; the runbook says to run it without an outer time limit."

## Research

- `check-served.mjs --watch` visits the pages while a new version goes live. It printed its findings and its counts only at the end, so a run that was cut off left nothing.
- **A second loss, found here:** the findings of a visit were kept only when the visit ended. A visit that saw a missing file and then lost the connection counted as "not finished", and the missing file was forgotten. A run could then end with "every page got its own files".
- `scripts/save-output.mjs`, through which evidence is saved, writes its file when its command ends. A limit inside it, as at L5, now leaves the watcher's lines in the file. If `save-output.mjs` itself is ended, there is no file. Not changed here, but [right after](../save-output-live/README.md).

## Plan

| Option | Verdict |
| --- | --- |
| Only the runbook's rule | Too weak: a limit can also come from a tool or a closed terminal |
| Print the result when a signal comes | Not enough: nothing can be printed after `SIGKILL` |
| **Print each finding at once, and a summary every 5 seconds** | Chosen: at most the last 5 seconds are lost |

What must hold: each finding is printed once, when it is made; a finding stays even if its visit doesn't finish; the summary comes also while no visit gets an answer; a run that was cut off has no last line "check-served: …", so nobody takes it for a pass; a run that ends says the same as before, with the same exit codes.

## Implementation

`scripts/check-served.mjs` only: `watch` takes `say` and `every`, and the command prints what is said with the time in UTC. Runbook R8 has the rule. Nothing deployed changes.

## Verification

In `design/tests/hashed.test.mjs`. One test runs the real command against a server here and ends it as `timeout` does.

- [`red.txt`](red.txt): 4 of 4 failed with the old watcher.
- [`green.txt`](green.txt): 38 of 38 in that file.
- [`controls.txt`](controls.txt): the fix broken in ten ways, each noticed by the test meant for it. (At first nine: the test didn't notice a finding said twice, so it was made stricter.)

**Not shown:** the new output during a real deploy. The next deploy list will be the first.

**Undo:** revert the commit. Nothing deployed depends on it.
