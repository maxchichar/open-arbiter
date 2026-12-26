# Hashed file addresses, and a deploy in two steps

**Asked (owner, 26 Dec 2026):** content-hashed CSS/JS file names on all three sites, so mixed versions during a deploy can never serve a page with the wrong styling. **Tier:** critical (deployment, CSP rules).

## What is true

- For some seconds after a deploy, Cloudflare answers with the old and the new version by turns (seen in Y11). Each request can hit either one.
- Today `/styles.css` is the same address in both, so a new page can get the old stylesheet, and the other way round.
- **Hashed names alone aren't enough.** The new page would ask the old version for `/v/<new>/styles.css`. That version doesn't have it and answers 404, so the page has *no* styling instead of the wrong one. The old page has the same problem with the new version.
- So both versions must hold the files of both pages for as long as either can answer.

## What changes

1. **Addresses.** The build puts everything a page loads by name (stylesheets, fonts, scripts, `runtime/`) in one folder, `/v/<hash>/`. The hash is of the contents of all of it. The files in it are byte for byte the ones in the repository, `runtime/` too: scripts and stylesheets name each other relative to themselves, so nothing in them is rewritten. Only the pages' own links change, and the imports of Oja's `bridge-actions.js`, whose address is fixed. The site's own address stays the root: `site.js` takes it from the page instead of from its own location.
   The assistant finds the site's actions through the manifest, which has a fixed address, so a page can get another version's manifest. The built manifest therefore names `page-actions.js`: the same few lines in every version, which load the actions from the folder that the page's own scripts came from.
2. **Two steps.** `npm run deploy:<site> -- <env> --files` publishes everything that is live now, unchanged and with its own policy, plus the new folder (and the manifest's new name for the actions script). `npm run deploy:<site> -- <env>` then publishes the new page, still with the live page's files. It refuses unless the site already answers with the new files, ten times in a row.
3. **What stays where it is:** manifests, network files, `links.json`, `.well-known`, `bridge/`, `/runtime/` (the bridge page's address for it, and upstream's checker's), images, and the arbiter's `/v1`, `/mcp` and root.

`sites/*` and `arbiter/public/` stay plain files, served as they are in development.

| Requirement | Evidence |
| --- | --- |
| In every state of a deploy, a page from one version gets exactly its own files from the other | `design/tests/hashed.test.mjs`: every file each page loads, for every pair of versions that can answer together, from today's plain site to hashed, and hashed to hashed |
| The new page can't go out first | the same test: the second step refuses |
| Nothing in `runtime/` changes; no policy gets wider; the sandbox worker keeps its own policy at its new address | the same test |
| The built pages work in Chromium, Firefox and WebKit | the design checks of all three pages run on the hashed build |

**Two designs that failed, and what caught them.** (1) Moving `site-actions.js` like the rest: the runtime loads it by the manifest's address, and the assistant didn't start (Oja's design check). (2) A copy of the manifest in the folder, so that the page starts from it: the site then had another address in the runtime's eyes, and it no longer noticed a loop back to itself (spec check, case X6).

**Not included:** a longer cache time. It would be safe for these addresses, but a wrongly cached 404 would last as long; a separate decision.

**Limits:** the files of the one page before are kept, not of older ones. A tab left open across two deploys may miss a script it loads late; the page handles that (prices stay plain). "Ten times in a row" is seen from one place, so the list waits a minute more.

**Undo:** roll back to the first step's version: it has the old page and its files.
