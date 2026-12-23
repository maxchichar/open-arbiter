# Create the storefront's Pages projects (proposed 23 Dec 2026, for the owner's approval)

The owner approved planning a staging Pages project and asked to claim both names now: "show me the exact commands to create both Pages projects (staging and production names) … nothing deployed to them yet. Only the production branch address goes on the verify_receipt list, never per-deploy preview addresses."

Names. A lookup on 23 Dec found that none of them resolves; claimed `pages.dev` names such as `demo` and `app` do:
- staging: `tundolari-foodstuff-staging` → `https://tundolari-foodstuff-staging.pages.dev`
- production: `tundolari-foodstuff` → `https://tundolari-foodstuff.pages.dev`

Run from the repo root (it has no wrangler config), with `CLOUDFLARE_ACCOUNT_ID` exported (private, not written here). It is the same account as the Workers.

| # | Command | Effect | If it fails |
| --- | --- | --- | --- |
| P0 | `npx wrangler pages project list` | read | stop and report |
| P1 | `npx wrangler pages project create tundolari-foodstuff-staging --production-branch main` | **creates** a Pages project (no deployment) | first run P3. If the project exists, do not retry. If Cloudflare gave another subdomain (a suffix added), stop and report |
| P2 | `npx wrangler pages project create tundolari-foodstuff --production-branch main` | **creates** a Pages project (no deployment) | as P1 |
| P3 | `npx wrangler pages project list` | read: record each project's name and `*.pages.dev` subdomain | stop and report |

Recorded afterwards: project names and their production addresses only. Nothing is deployed, and `environments.json` is not changed yet.

Rules for later slices:
- `bridge_callers` gets only `https://<subdomain>`, the production-branch address. It never gets a per-deploy `<hash>.<project>.pages.dev` address or a branch alias.
- Deploys use `--branch main` only.
- Staging's `bridge_callers` holds the staging Pages address and the staging Worker `tundolari-staging` (same-site check, S1-3), if that Worker is created.
- Production's holds only the production Pages address, and only through a production list the owner approves.
- A project with no deployment serves nothing. Deleting a project needs separate approval.
