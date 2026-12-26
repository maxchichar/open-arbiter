# Staging run V0 to V16 ([the list](staging-commands.md)): results so far

26 Dec 2026, `D` = `45ae5f7`. Outputs are kept outside the repository, in `~/oa-evidence/staging-sites/`.

| Step | Result |
| --- | --- |
| V0 | Pass: HEAD = origin/main = `D`, clean, CI green, wrangler 4.172.1, 0 advisories, built files match |
| V1 | Pass: git `0252a99`, 4.0.0, 0005/0005, kid `07b28474641bdfb3`; full verify `ok`, 190 events |
| V2 | Pass. Undo targets: arbiter `41204d2e`, Oja `05c0745e`, storefront deployment `ad76820a` |
| V3 | Pass: 14 entries, the same bindings, no production address in either build |
| V4 | Deployed: arbiter version `2a6f097c-eda4-4701-831b-e09f1780e865`, settled on `D` |
| V5 | Pass: root, key set and catalogue byte for byte as before; every header rule served |
| V6 | Pass: 9 of 9 in Chromium, Firefox and WebKit. 9 earlier tries failed on this computer's connection only (it was down for hours and then lost packets); all kept |
| V7 | **Not run:** the deploy command was blocked here by the automatic approval check while the owner was away |
| V8 to V16 | Not run: they need V7 |

Staging now: the arbiter is at `D`; Oja and the storefront are still the versions before the redesign. Nothing failed and nothing was undone.
