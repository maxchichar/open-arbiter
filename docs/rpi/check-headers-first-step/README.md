# The headers check knows which files a first deploy step leaves out

Tier: critical (deployment tooling). Request: owner, 29 Dec 2026, after the [production run](../design-overhaul/production-results.md): "fix check-headers.mjs so a first-step check knows which files that step leaves out (no manual exception next time), with a test."

## Research

- A deploy has two steps (runbook R8). The first, `--files`, publishes the new `/v/<hash>/` folder and leaves everything else as it is live. A file at a fixed address that the live site doesn't have yet is removed from that build (`prepare` in `scripts/hashed.mjs`) and comes with the page.
- `check-headers.mjs` asked for its fixed list of addresses all the same. So a correct first step was reported as faulty: 16 problems at G5 (four files, each a 404 and three headers missing on it), one at G10 and one at G15 (`/brand/openarbiter-seal.svg`).
- It appears whenever a release adds a file at a fixed address. Staging didn't show it, because its sites had those files by the time the two steps were first tried.

## Plan

| Option | Verdict |
| --- | --- |
| Leave it, and allow named files by hand | What was done on 29 Dec. The owner doesn't want it again |
| Skip each file that the build lacks | Too weak: a file lost from a build by mistake would never be noticed |
| A `--first-step` flag with the names | Still by hand, and a wrong flag hides a fault |
| **The first step writes down what it left out, and the check reads it** | Chosen |

What must hold:

1. After a first step: no problem for the files it left out; each is listed as left out, and must answer 404.
2. Any other missing file is still a problem, and so is a left-out file that is served.
3. With the page (second step), every file must be served. An old record excuses nothing that the build has.
4. A file that the build lacks, with no record that a first step left it out, is a problem.
5. The record is never published, and it says which build it is about.

## Implementation

- `scripts/hashed.mjs`: the first step writes `dist/<site>-<env>.first-step.json`, beside the build (`dist/` is not in git), with the new folder's address and the files left out. Every new hashed build removes it first. The deploy command's "built …" line now names the files too.
- `scripts/check-headers.mjs`: reads the record and applies the rules above. Its command and its exit codes are the same.
- Runbook R8 says so.

What is deployed doesn't change: the builds have the same files as before.

## Verification

The tests are in `design/tests/hashed.test.mjs`. They make the real builds of all three sites from a "live" version that lacks exactly the files production lacked, and ask a local server that answers as Cloudflare does.

- [`red.txt`](red.txt): with the old check, the same findings as in production: 16 for the arbiter, one for each site. 7 of 10 tests failed.
- [`green.txt`](green.txt): 34 of 34 in that file.
- [`controls.txt`](controls.txt): the fix broken in seven ways, each noticed.

**Not shown:** the new check on a deployed site after a first step. The next staging list will be the first, but it shows the "left out" case only if that release adds a file at a fixed address.

**Undo:** revert the commit. Nothing deployed depends on it.
