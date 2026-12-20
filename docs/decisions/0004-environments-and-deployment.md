# ADR 0004: Two environments, one signing key each, Oja on Workers static assets

- **Status:** accepted, 2026-12-20 (owner decision 1; plan decisions E1, E2, K1)
- **Evidence:** `docs/rpi/phase-1/evidence/p1.4b-summary.md`

**Environments.** `staging` and `production` are separate Workers with their own D1, KV, secrets and signing key. The top level of each `wrangler.toml` is local only, and deploy scripts refuse to run without a named environment. Only commits on `main` are deployed.

**Oja** is an assets-only Worker on its own origin (`sites/oja/wrangler.toml`). The open question was whether `_headers` reaches every page. On staging it does, on 200s and on the 307s from `.html` paths, so the Pages fallback (AC-4.4) is not needed. `scripts/check-headers.mjs` repeats the check after each deploy.

**Keys.** `sites/oja/environments.json` is the one list of public keys per environment. Oja pins it, and `deploy:arbiter` passes the retired ones to the Worker. A retired key verifies only records issued before its `retired_at`. The issue time is the signer's claim, so a stolen key must be removed, not retired. Rotation follows runbook R5; AC-4.12 removes its dependence on order before production.

**Cost.** Oja deploys need `CLOUDFLARE_ACCOUNT_ID`, because an assets-only Worker has no resource id that would stop a deploy to the wrong account.
