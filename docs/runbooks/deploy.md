# Runbook: deploy and migrations (DRAFT: P1.11 completes it)

Status: started 2026-11-27 with rules already decided. P1.11 adds the full step-by-step procedures (deploy, rollback, restore, key rotation, incident) and drills each one on staging (AC-11.4). Until then this file is incomplete: don't run a production step from it.

## Rules recorded so far

### R1. Key and token backup (owner, 2026-11-27; method changed 2026-12-22; plan AC-11.6)
- **Production** material is backed up when it is made: the signing key (`ARBITER_SIGNING_JWK`), the admin token and the buyer salt **before** `wrangler secret put … --env production`, and the seller keys (`seed-keys.json`) right after the seed. It must never exist only on one laptop.
- Method (the owner has no password manager): `~/backup-keys.sh` writes a gpg-encrypted archive of `~/.config/open-arbiter/production/`. It then decrypts the archive into `/dev/shm`, `cmp`s every file against the original, and prints `same` for each and `BACKUP OK`. The archive is copied to a USB drive and to cloud storage. The passphrase is on paper only. The archive also holds the Cloudflare 2FA recovery codes; Cloudflare 2FA (authenticator app) is on.
- Check before going on: every file `same` and `BACKUP OK`, and both copies made. Who: the owner. Claude waits for the owner's "same".
- Generate with `node arbiter/scripts/keygen.mjs --out <path outside the repo>` (it refuses a path in the repo or a terminal). Never paste a value into a terminal, an evidence file or a commit message.
- Staging material may live in `~/.config/open-arbiter/staging/` (directory 0700, files 0600).

### R2. Table rebuilds in a migration (ADR 0005 point 8; measured 2026-11-27)
A migration that rebuilds a table (create new, copy, drop, rename) **must** do all four of these, in this order:
1. `PRAGMA defer_foreign_keys = true;`
2. the rebuild;
3. the guard, which fails the migration (and rolls it back) if any reference is broken:
   ```sql
   CREATE TABLE _fk_check (orphans INTEGER NOT NULL CHECK (orphans = 0));
   INSERT INTO _fk_check (orphans) SELECT COUNT(*) FROM pragma_foreign_key_check;
   DROP TABLE _fk_check;
   ```
4. `PRAGMA defer_foreign_keys = false;`
5. Since 0005: dropping a table drops its triggers, so create them again after the rename. Drop `offers_currency_matches` before dropping `mandates` or `listings` (it reads both, and the rename fails while it exists), and create it again afterwards. The template does this; AC-2.6 compares the triggers before and after.

**Why the guard is required:**
- On hosted D1, `wrangler d1 migrations apply --remote` **committed** a rebuild that orphaned rows when the guard was left out. It recorded the migration and left 2 orphaned offers (`docs/rpi/phase-1/evidence/p1.2-hosted-h4-unguarded-orphaning.txt`).
- Turning defer off discards outstanding violations, real ones included. Leaving it on makes the commit fail even when every reference holds again.

Template and tests: `arbiter/test/fixtures/rebuild-mandates.sql`, `arbiter/test/migrations.test.mjs` (AC-2.6), `npm run test:migrations-d1`.

### R3. Before any migration on a database with data (ADR 0005 points 5, 6, 9)
1. `npm run migrate:arbiter -- <env>` is the only way to migrate a hosted database; never run `wrangler d1 migrations apply --remote` by hand. In one run it takes a Time Travel bookmark, records it in `~/.config/open-arbiter/<env>/bookmarks.log`, runs `premigrate-check.mjs`, and applies. It stops at the first failure and applies nothing without a bookmark from that run. On staging on 2026-12-20 a bookmark call timed out unseen and the migration ran anyway.
2. Try it first with `--dry-run`: everything except the apply.
3. `npm run test:m2` passes on the commit being deployed.
4. Migrate, then deploy (never the reverse).
5. Production: owner approval at this step, manual, never from CI.

### R3a. Roll back the arbiter Worker after 0005_currency (multi-currency, ADR 0007)
0005 is expand-only, so a rollback leaves the database as it is: nothing to undo there. A Worker older than 0005 runs on it (`npm run test:m2`), and the database refuses what it would get wrong. Its cross-currency offer fails the resolve, and its upsert cannot make a non-NGN listing NGN. Even so, do this, in order:
1. Set every non-NGN listing's stock to 0 (the seller's upsert with `stock: 0`, same currency). An older Worker then never offers them and no resolve fails.
2. Wait 15 minutes, the offer lifetime, so no non-NGN offer is still open to accept.
3. Roll the Worker back to its previous version.

A database restore uses the Time Travel bookmark that `migrate:arbiter` recorded before 0005 (R7). It needs separate approval.

### R4. Check the Cloudflare account first (P1.4, 2026-12-20)
`npx wrangler whoami` must show the Open Arbiter account, and `npx wrangler secret list --env <env>` in `arbiter/` must list the three secrets. Set `CLOUDFLARE_ACCOUNT_ID` to that account for every command. `npm run deploy:oja -- <env>` refuses without it.

### R5. Rotate the signing key (A → B)
1. Make B outside the repo (`keygen.mjs --out …`; production: back it up first, R1). Add B's public half to `sites/oja/environments.json`, without a `retired_at` on A. PR, CI, merge.
2. Deploy Oja, then the arbiter. Both accept A and B; A still signs.
3. `npx wrangler secret put ARBITER_SIGNING_JWK --env <env> < <key B>`. There is no deadline.
4. `/health` shows B's `kid`. A receipt from before the switch and a new one both verify in the page. After the next 02:00 UTC run the checkpoint is signed by B and `/health` is still 200.
5. In a second PR, give A a `retired_at` later than the switch. Deploy Oja and the arbiter. A's older records still verify; anything it signs from then on does not.

**Never skip step 2:** a key in neither side's list verifies nothing, so signing with B before both sides list it makes its receipts fail. If A signs past its own `retired_at` (a secret put back by mistake), the arbiter refuses (503 `key_retired`).

A compromised key is different: its holder can backdate `issued_at`. Remove the key instead of retiring it, and expect its old receipts to stop verifying.

### R6. Stop at the first failure
Run each step on its own and read its exit status, or put the steps in a file that starts with `set -euo pipefail` and run it with `bash`. Never decide a step passed from output piped through `grep` or `tail`. **A timeout does not mean nothing happened.** Before repeating a step that changes state, check what is there: `d1 migrations list` for a migration, `secret list` for a secret, `kv namespace list` or `d1 list` for a create. Repeat only if it did not happen. Code deploys may be repeated as they are; `wrangler deployments list` shows the live version.

### R7. Restore D1 to a bookmark (drilled on staging, 2026-12-21)
A restore puts the whole database back to a bookmark. Everything written after it is lost: deals, receipts already given to buyers (their signatures still verify, but `GET /v1/receipts/<id>` returns 404), sellers and listings. Workers KV is not restored.

**Rewind detection.** The KV anchor (`checkpoint:latest`) holds the last checkpoint the cron signed. A restore leaves it alone, so:
- If the bookmark is newer than the last 02:00 UTC checkpoint, the anchor's event is still in D1. The restore raises no alarm, and the lost events leave no trace in the chain. Record the restore in the incident notes yourself.
- If the bookmark is older than that checkpoint, the next cron run finds the anchor's event missing or changed (`anchor_event_missing`, `anchor_hash_mismatch` or `checkpoints_behind_anchor`; new events reuse the lost `seq` numbers). `/v1/audit/checkpoint` then says `rewound` until an admin calls `POST /v1/audit/acknowledge-rewind`, which writes the incident into the chain and points the anchor back at D1's checkpoint. That alarm is intended: a restore past a published checkpoint must be on record.
- Don't restore between 01:55 and 02:10 UTC. A cron run mid-restore can anchor an event that then disappears.

**Schema.** The Worker checks the migration level once per instance. If the bookmark is older than a migration, first deploy the Worker built for that level (M2 makes it safe on the newer schema), then restore, then deploy again, so no instance keeps the old check.

Steps (staging names; production needs owner approval for step 3):
1. Read and record the bookmark: `npx wrangler d1 time-travel info <db> --env <env> --json`, then append `<time> <env> <bookmark> <reason>` to `~/.config/open-arbiter/<env>/bookmarks.log`. `migrate:arbiter` records one before every migration.
2. Before restoring, read what will be lost: `SELECT COUNT(*)` from `events`, `mandates` and `receipts`, and `MAX(seq)` from `events`, with `d1 execute --remote`.
3. `npx wrangler d1 time-travel restore <db> --env <env> --bookmark=<id> --json`. Record its `previous_bookmark` in the log: restoring to that undoes the restore.
4. Check: the counts and the head match the bookmark, `GET /v1/audit/verify?full=1` (admin) says `ok: true` and `done: true`, `/health` is 200, and `/v1/audit/checkpoint` says `ok` (or `rewound`, as above).
5. **Retry rule (R6):** if step 3 times out, rerun step 2 before doing anything else. If the counts match the bookmark, the restore happened.

Drill, staging, 2026-12-21: bookmark `00000015-00000000-00005148-a4e4a2cd3bd4e5d3e21dfe43f4de63eb` at 79 events. Added a marker row in `audit_state` and one chain event (a mandate), giving 80 events and the marker. After the restore: 79 events, no marker, no mandate, full verify ok (79 events), `/health` 200, checkpoint `ok`. Evidence: `docs/rpi/phase-1/evidence/p1.4n-summary.md`.

### R8. Deploy a page in two steps (hashed files, 2026-12-26)
For some seconds after a deploy, the old and the new version answer by turns. A page's stylesheets, fonts and scripts are therefore in a folder named after their contents, `/v/<hash>/` (`/ui/v/<hash>/` on the arbiter), and both versions must have both pages' files. For each site:

1. `npm run deploy:<arbiter|oja|tundolari> -- <env> --files`. Every page stays as it is live; the new folder is added. (For the arbiter, the new Worker code comes now, with the old page.)
2. Wait a minute. Check: `node scripts/check-served.mjs <site> <env>` (every file as built, the pages as before), and `check-headers.mjs` on the built folder. It must report no problem: the files that this step leaves out, because the live site doesn't have them yet, are listed as "left out by this step" (the deploy writes them to `dist/<site>-<env>.first-step.json`), and nothing else may be missing.
3. `npm run deploy:<…> -- <env>`. The new page. It refuses if the site doesn't answer with the new files ten times in a row. Start `node scripts/check-served.mjs <site> <env> --watch` 5 seconds before it: it visits the pages during the change and names any file that is missing or of another version. **Run it without an outer time limit** (no `timeout`, and in the background if your tool has a limit of its own). It ends by itself: after ten visits in a row on the new page, or within about 10 minutes. It prints each finding as it happens and a line "so far: …" every 5 seconds. Without a last line "check-served: …" there is no result, and the change can't be watched again: report it, and let step 4 and the owner decide.
4. `check-served.mjs` again, then the checks after a deploy.

**Roll back to step 1's version** (its tag ends in `-files`), never past it in one go: that version has the old page and both pages' files. **Don't deploy one site from two places at once.** The files of the page before are kept, not of older ones.

**If a step says that a file "differs from the live one and has no hash"**: the runtime was replaced while a page from before this change is still live. Publish the hashed page with the old runtime first.

### R9. The free model's kill switch (P5.7, 2026-12-28)
`oja-llm-<env>` spends the owner's money on visitors' messages, up to `DAILY_USD` a day. To stop it: `npm run deploy:llm -- <env> --off` (production also `--confirm-production`). Without this computer: Cloudflare dashboard, the Worker, Settings, `DAILY_USD` = `0`, or delete the key in Google AI Studio. Check: `/health` of the Worker says `"open": false`. Visitors are told to add their own key; Oja needs no deploy. To start it again: the same command without `--off`.

## After a deploy

1. `curl -s https://<arbiter origin>/health` must answer **200** with `"ok": true`. Check that `version.git` is the commit you deployed, that `version.worker` is the new version id (`wrangler deployments list --env <env>`), that `key.kid` is the `kid` pinned in that environment's Oja (`sites/oja/environments.json`), and that `migrations.applied` is the latest file in `arbiter/migrations/`. A **503** names what is wrong in `error`:
   - `db_unavailable`: D1 is not answering `SELECT 1`. Check the D1 binding and the Cloudflare status page.
   - `schema_outdated`: the database was never migrated. Run the migrations (R3 above), then recheck.
   - `migrations_pending`: a migration this Worker needs is not applied, so writes are refused. Migrate (R3), then recheck. Never roll the Worker back instead (ADR 0005).
   - `key_missing`: `ARBITER_SIGNING_JWK` is not set: `wrangler secret put ARBITER_SIGNING_JWK --env <env>`.
   - `key_invalid`: the secret is not a private P-256 JWK (put the right one, R1 backup), or `ARBITER_VERIFY_KEYS` is malformed (redeploy with `deploy:arbiter`).
   - `key_retired`: the signing key's `retired_at` has passed. Finish the rotation (R5 step 3).
   - `key_dev_in_deployed_env`: `DEV=1` is set in a deployed environment. Remove it at once (`wrangler secret delete DEV --env <env>`) and redeploy.
2. Oja's seller console (`/vendor`) shows the same check in its status line: "Arbiter healthy · signing key <kid> · database at <migration>".
3. Then the environment's smoke test (P1.4b).

Also check `rate_limit` in the `/health` body. `"binding+instance"` means the Workers rate-limiting binding is live. `"instance"` means it isn't bound, and only the per-instance window limits each IP. The Cloudflare docs don't say whether the binding is on the Free plan (checked 2026-11-27). If `wrangler deploy` refuses the `[[ratelimits]]` binding, stop: don't remove it to get the deploy through. That decision is the owner's (P1.7). A log line with `"rate_limit": "binding_error"` means the binding threw, and the request went through on the instance window alone.

Per-IP limit: 100 requests per 60 s in staging and production (`IP_LIMIT_PER_60S` and the `IP_RATE_LIMIT` binding, which must agree; `wrangler-env.test.mjs` checks this). Refusals are `429 rate_limited_ip` with `retry-after: 60`. In the log, `reason` is `ip_limit_instance` or `ip_limit_binding`. Chain verification (`GET /v1/audit/verify`) needs the admin token.

`/health` makes at most 3 queries, reads no business table and is never cached by clients or the edge (`cache-control: no-store`). Each Worker instance reuses its checks for 10 s (`checked_at` says when they ran), so a burst costs at most 3 queries per instance per 10 s. A failure is held for those 10 s as well: after a fix, wait 10 s before rechecking.

## Logs

Workers Logs is on in both environments (`[env.X.observability]`, sampling 1), with Cloudflare's own invocation logs **off** (`invocation_logs = false`): the docs don't say whether they leave out headers such as `Authorization` or the caller IP. Every request writes one JSON object (`arbiter/src/log.js`):

```json
{"ts": "…", "level": "info|error", "request_id": "…", "env": "staging", "version": "3.0.0", "method": "POST", "route": "/v1/mandates/:id/resolve", "status": 404, "code": "not_found", "duration_ms": 12}
```

Optional fields: `mcp` (`[{method, tool, code}]`), `reason` on `misconfigured` (`signing_key_missing`, `migrations_missing`), and `error_class` plus `error_fingerprint` on `internal`. A line never holds a body, a header, a raw path, a query or an error message, so a floor, a maximum, a token, a key or an IP cannot appear in it (`arbiter/test/redaction.test.mjs`).

- Live: `npx wrangler tail --env staging --format json` or `npx wrangler tail --env production --format json`, run in `arbiter/`. Add `--status error` for failures only.
- Stored: Cloudflare dashboard, Workers & Pages → the Worker → Logs. Free plan: 200,000 log events per day, kept 3 days (Workers Logs docs, 2026-11-18; Cloudflare Observability pricing from 1 Dec 2026).
- From a user report: every response carries `x-request-id`, and every error body has `request_id`. Search the logs for it.
- An `internal` with the same `error_fingerprint` is the same failure path. The fingerprint is a hash of the stack's function names, not the message, so reproduce it locally to see the message.
