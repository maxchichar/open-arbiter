# Past output scanned for floors, 24 Dec 2026

Owner's request: the old rule missed amounts like `₦86,000`, so run the new one over everything that could have shown a floor. Read-only. **No seller's floor was found.**

| What was scanned | |
| --- | --- |
| Committed evidence | every version of every file under an `evidence/` folder, in every branch: 524 texts and 3 screenshots |
| Saved outputs outside the repo | `~/oa-evidence`: browser checks, seeds, deploys and API answers of today's staging runs |
| Fresh capture, staging and production | 222 responses: every published file of Oja (both) and of the storefront (staging), the arbiter's public API with its error answers, the catalogue, 15 receipts, MCP `tools/list` and `list_catalog`. Also 5 pages as a browser shows them, with the state the assistant can read. Requests that could change anything were blocked, and none was tried |

In all: 845 texts, 105 million characters, 613,807 numbers, each read by `arbiter/test/floor-leak.mjs`. The screenshots were checked by eye: list prices only.

**What counted as a match:**
- **Staging and local runs:** the exact demo floors. They are in the public repo (`arbiter/scripts/demo-catalog.json`), as is every floor written in a test or script, in any version.
- **Production:** its floors are random and only the arbiter has them. They were not read for this scan. Instead, any amount that *could* be one was a match: 80 to 92% of any of its 8 list prices.

Identifiers were masked first: hashes, UUIDs, record ids and timestamps.

**Result: 1,120 matches, all explained, 0 left over** (`evidence/past-output-scan.txt`). Most are public list prices, published offer totals, page code, and numbers that tests print. The ones that look most like a floor:

| Where | What it is |
| --- | --- |
| `phase-1/evidence/p1.5-red-redaction.txt`: "line 0 holds 73149683" | a real catch of a made-up floor. The redaction test plants ₦731,496.83 in error messages; this is its red run, before P1.5 made the log safe |
| `oja-refusal-messages/evidence/red.txt`: "the floor is 81000" | a made-up hostile message that the test sends. It is not from an arbiter |
| `arbiter-hardening/evidence/slice5.md` and `gate-review.md`: ₦81,000 and ₦84,000 | prices from a unit test whose floors are ₦78,000 and ₦82,000. They equal two demo floors by chance |
| Test names with "floor ₦75,000" and "floor ₦162,000" | worked examples in the mechanism tests |

**Limits:**
- A bare whole number under 1,000 with nothing to say it is an amount is not a match (the rule's own limit). For the demo floors that means $40 and 11 USDC.
- An agreed price still narrows a floor to one price step. That is the designed, bounded leak (ADR 0001), and this scan doesn't measure it.
- Cloudflare's own logs, and terminal output nobody saved, can't be scanned.
