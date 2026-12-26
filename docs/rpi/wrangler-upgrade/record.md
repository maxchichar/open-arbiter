# wrangler 4.166.0 → 4.172.1, for the `ws` advisory

**Tier:** standard; it is the tool that deploys, so the staging checks run again with it before production uses it. **Status:** 25 Dec 2026: upgraded and checked locally. **Nothing deployed with it yet.**

## The advisory

`npm audit` counted 3 high-severity findings. They are one advisory, counted for `ws` and for the two packages that bring it in, `miniflare` and `wrangler`: [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) (CVE-2026-140009, 7.5). The other side of a WebSocket sends pings without reading the replies; the replies pile up until the process runs out of memory. Fixed in `ws` 8.23.0. It can only stop a process: it reads and changes nothing.

## Did it affect us?

| Where | Affected? | Why |
| --- | --- | --- |
| The deployed arbiter, Oja and the storefront | **No** | None of this code is deployed. The arbiter's built Worker contains no `ws` or `miniflare` code, and our code uses no WebSocket |
| `wrangler deploy`, `d1`, `secret`, `rollback`, `pages deploy` | **No** | They talk to Cloudflare over HTTPS, without a WebSocket |
| `wrangler tail` (runbook, live logs) | Hardly | It opens a WebSocket to Cloudflare, which would have to be the attacker. Worst case: the log viewer on this computer stops |
| `wrangler dev`, locally and in CI | Hardly | `ws` accepts connections only on this computer's own address (the debugger port and wrangler's internal server). A web page can't send pings, so it would take a program already running here. Worst case: the local test server stops, with its throwaway data |

`wrangler` also carries a second copy of `ws` inside its own file, which `npm audit` can't see. It was 8.21.0 as well; after the upgrade it is 8.23.1.

## Why 4.172.1 and not the newest

The fix came in 4.171.0. 4.172.1 also stops other websites from using a running `wrangler dev` remote preview, which we don't use. From 4.173.0 on, wrangler changes its HTTP library to a new major version and asks for Node 22.19; the newest, 4.177.0, was three days old. Close to the deadline, the smaller step is the better one.

What the release notes from 4.167.0 to 4.172.1 say about commands we use:

- 4.169.0: a D1 binding is sent to Cloudflare as `database_id` instead of `id`. No configuration change. The staging deploy shows it.
- 4.171.0: source maps are uploaded only where `observability` is on. It is on in both environments, so they still are.
- Nothing about `_headers`, static assets, `pages deploy`, `d1 migrations` or `rollback`.

## Checks

| Check | Result |
| --- | --- |
| [`npm audit`](evidence/audit.txt) | 0 vulnerabilities (3 before) |
| The staging Worker built by each version, compared | `index.js` byte for byte the same; the same bindings and the same 14 entries |
| wrangler's own functions for D1 migrations, compared between the versions | All the same, the migrations table's text included |
| Unit tests | 607 pass (the output is 3 MB of request logs, so it is not kept here; the pre-push hook and CI run the same tests) |
| [Seed, whole deal and concurrency on `wrangler dev`](evidence/worker.txt) | Pass |
| [Migrations through wrangler's local D1](evidence/migrations-d1.txt) | Pass |
| [The release tags' tests on today's database](evidence/m2.txt) | Pass |

**Still to do, with the owner's approval:** the staging checks with the new version. They are V0 to V6 of [the next staging list](../design-overhaul/staging-commands.md), before 7 January.

## Undo

Revert the PR and run `npm ci`. No configuration or data depends on it.
