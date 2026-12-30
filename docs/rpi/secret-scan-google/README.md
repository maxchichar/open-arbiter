# The secret scan recognises Google's keys

Tier: critical (it guards every commit, push and saved output). Owner's request, 30 Dec 2026, before a Google key is used for the [free model](https://github.com/maxchichar/open-arbiter/pull/80).

## Before

| Text | Found |
| --- | --- |
| A Google API key, older (`AIza…`) or newer (`AQ.…`) | nothing |
| A service account's key file | its private key, by the PEM rule |
| Only the file's `private_key_id` | nothing |

**A fault found on the way:** when two findings overlapped, `redact` replaced the inner one first and then cut at the outer one's old end. A private key without its last line, with another finding inside, kept its last characters in the "redacted" text. No file in the history shows it. It had to be fixed here, because a Google key given to `PROVIDER_KEY` is two findings in one place.

## Now

| Rule | Why so |
| --- | --- |
| `AIza` and exactly 35 more characters | [Google's own example](https://docs.cloud.google.com/docs/authentication/api-keys) has this shape, and [Microsoft's classifier](https://learn.microsoft.com/purview/sit-defn-google-api-key) describes it. In a longer run it is chance: one checksum in `package-lock.json` has `AIza` in it |
| `AQ.` and at least 30 more | the newer kind. **Google doesn't document its length**; the prefix is from [Google's forum](https://discuss.ai.google.dev/t/request-to-restore-standard-aiza-api-key-format-for-my-account/170773) |
| Any value given with `=` to `PROVIDER_KEY`, `GEMINI_API_KEY` or `GOOGLE_API_KEY` | so that a key is found under these names even if its shape is new. The made-up key of #80's tests is allowed by its exact value |
| `private_key_id` with 40 hex digits | finds the file even where the private key is cut out. Google [advises looking for this name](https://cloud.google.com/blog/products/identity-security/help-keep-your-google-cloud-service-account-keys-safe) |
| Overlapping findings are replaced as one | the fault above |

The commit hook, the push hook, CI and `save-output.mjs` all use these rules from one place.

## Shown

- Red first: 6 of the new checks failed ([output](red.txt)); then all pass ([output](green.txt)).
- 17 deliberate breakages of the rules, each noticed ([output](controls.txt)).
- The whole history, every branch on this computer included (354 commits, 2,313 file versions): no findings.

The keys in the tests are made up and put together while the test runs, so no file holds one.

## Not found by it

- A key file encoded as base64, or a key split over lines.
- A newer key shorter than 33 characters, without one of the three names.
- Google's OAuth client secrets and refresh tokens. We use none.
- Anything that never goes through a commit or `save-output.mjs`: a chat, a screenshot, a terminal.

## Undo

Revert the merge. No deployed file changes.
