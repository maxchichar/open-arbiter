# Sprint 2: proving the spec's §6 interoperability checks

**Tier:** critical (consent, the visitor's key, private context, cross-site rules). **Status:** research and plan, 25 Dec 2026. No code yet. Covers P5.4 to P5.6 and P5.8 (subset).

**In short:** of the seven §6 checks, three are proven on production, three are proven in part, and one (visible failures) has only upstream's tests behind it. The gaps can be closed with one browser check that alters what a peer serves, inside the browser. That needs no new site, no deploy and no Cloudflare change. The research also found one gap in the runtime itself: it accepts a network with a duplicate agent name.

Sources: spec §3.1, §3.2, §4, §5 and §6 at the pin `4eff5fc`; the runtime copy in `sites/oja/runtime/`; upstream's `tests/linking` and `conformance`; our production run of 24 Dec (`docs/rpi/sprint-1/evidence/production-2026-12-24/`, PR #48). Upstream's `main` was 24 commits ahead on 24 Dec, and only `docs/agentic_websites.md` differs, so the pin is current for this work.

## 1. Research

### 1.1 What each check needs, and what we have

| # | §6 check | Proven today | By | Still missing |
| --- | --- | --- | --- | --- |
| 1 | Publish a two-agent HOCON network and a manifest from an ordinary HTTPS host | **Yes**, production Oja: "2 agents: oja_steward, oja_dealer" | conformance M1 to M5, N1 to N12 (Q27) | nothing |
| 2 | Load and run it in a browser with the published default router and model; with BYOK, also the visitor's choice | **In part.** The page sent 9 model requests to `api.otari.ai` with both agents' instructions; a script stood in for the model. One real run is on record: 21 Dec, staging, the visitor's own Groq key, when Oja had one agent | conformance P1 (Q27); `p1.4o-real-model.md` | a real model on the two-agent network, on the published default (`alibaba/qwen3.8-flash` on Otari), and on a model the visitor picks |
| 3 | Call an internal agent and a grounded capability | **Yes**, production: steward → dealer → `negotiate` and `accept_offer`, with receipts | browser check (Q24); conformance P3 | nothing (a real model is check 2) |
| 4 | After approval, load an exact named network from a second origin and run it in the caller's browser | **Yes**, production storefront → Oja, in Chromium and Firefox: card first, Decline sends nothing, Allow runs Oja's network | two-site check (Q21); conformance P5 | a test that a name Oja doesn't publish is refused, not swapped for another network |
| 5 | The second site never gets the visitor's key and can't change the caller's router | **First half yes**: 0 of 31 requests to Oja carried the key or `Authorization`. **Second half no**: both manifests name the same router, so the run can't tell "ignored" from "happened to match" | two-site check (Q21) | a peer whose manifest names another router and model |
| 6 | Private context is absent at the peer unless a named field is allowed | **In part.** Neither site uses private context (`sly_data`), so there is nothing to leak and nothing to show | upstream's `sly-data` and linking L1 tests, in our CI on the same runtime | two private fields, one allowed: the peer gets that one only |
| 7 | An invalid network, a composition cycle, an over-budget request and a denied origin stop with visible errors | **Not on our sites.** Upstream's Node tests cover the refusals | linking L6, L7, L9; `consent-limits`, `link-policy` (CI). `cycle-check` is not in our CI list | all four, in a browser, on our two sites, with what the visitor sees |

CI proves our `runtime/` is byte for byte the pinned one, so upstream's tests do apply to our code. They don't show our networks, our manifests, a deployed origin or the visitor's view.

### 1.2 What the runtime does in each failure (read from the pinned code)

| Case | What happens | What reaches the visitor |
| --- | --- | --- |
| Invalid network at the peer | `engine.js` `_compile` throws "Network '…' failed validation: …" before any model call for it | The calling agent gets "Error from tool …" and must pass it on. The developer trace shows a red row |
| Duplicate agent name | **Accepted, with no error or warning** (`evidence/claims-probe.txt`), although §3.1 says to reject it. Upstream's build script and conformance check do catch it in a site's own files | nothing |
| Unpublished name | "No published network named '…'; refusing to run a different network." | same |
| Invalid network on the page itself | The boot fails | "The assistant could not load. You can still use the page directly." |
| Denied origin | "Policy: … is not in …'s allowed_peers; refusing to contact it." The consent card comes **before** this check (upstream's L7 says the same) | card, then the same as an invalid network. Nothing is sent to the peer |
| Over budget | Limits per message: 4 third-party calls, 1 per partner network, 24 agent runs, 90 s. The call is skipped before its card: "Skipped …: that network was already consulted for this query" | the agent's answer, and a trace row |
| Composition cycle | The peer is **not offered** the tool that calls back. The runtime writes a `composition_skip` note in the trace. A call that gets further gets "Skipped …: that network is already in this request's call chain" | **only the trace row** when the tool is withheld: no agent is told |

So "visible" often depends on the model repeating an error. The chat's developer trace shows every refusal whatever the model says. The proof should check both, and say which is which.

### 1.3 Two obstacles

- **Conformance's real-model check (P2) doesn't work from the owner's machine.** It warns "The page sent no model request in the real-request visit", for the storefront on staging and on production, while GitHub's runner behaves normally. Until the cause is known, that machine can't produce P2 evidence with a real key.
- **Check 2's default path needs the visitor's key.** Oja publishes a default router and model, but Otari asks for a key. A keyless default is the P5.7 proxy, which is planned and not built. The proof below is honest about that: "published default router and model, with the visitor's own key".

### 1.4 Alternatives

| Option | Verdict |
| --- | --- |
| Rely on upstream's tests and say so | True, but weak for judging: it shows the runtime works, not our sites |
| Run upstream's Chrome linking harness on our sites (P5.4 as written) | Its cases use its own example sites and scripted requests, and its guesthouse and tour roles. Adapting it costs more than extending our own two-site check, which already drives both sites |
| Publish a "faulty peer" site | A new public site and Cloudflare project for test data. More approvals, no extra proof |
| **Extend our two-site check, altering what the peer or caller serves inside the test browser (recommended)** | The deployed page, runtime, headers and origins are real. Only the named file differs, and the evidence prints which one and how |

## 2. Plan

### 2.1 The proof runs

New file `sites/tundolari/tests/interop_check.py`. It shares the two-site check's set-up: two sites, real `_headers`, a scripted model, every request recorded. Each run prints one line per case: what was altered, what was refused, what the visitor saw, and how many requests reached the peer.

| ID | §6 | Altered in the test browser | Must hold |
| --- | --- | --- | --- |
| X1 | 4 | The storefront's network asks for `…/oja_market_v2`, which Oja doesn't publish | Oja's manifest is read after Allow, no network file is loaded, no agent of Oja runs, the visitor is told |
| X2 | 5 | Oja's manifest names router `https://router.peer.example/v1`, and its network names another model | 0 requests to that host. Every model call, Oja's agents' included, goes to the visitor's provider with the visitor's model |
| X3 | 5 | nothing (as Q21) | 0 requests to Oja carry the key, an `Authorization` header or the key's cookie |
| X4 | 6 | The storefront gains a test action that writes two private fields, and an allow rule that names one. Oja's bridge gains a test read that asks for both | Oja's read gets the allowed field only. Neither value is in any model request, any request to Oja's server, the card or the chat. With no rule, it gets neither |
| X5 | 7 | Oja's network names an agent that doesn't exist; then has no agents | No model call for Oja's network, a visible error |
| X5b | 7 | Oja's network has two agents with one name | **Fails today.** Recorded as an upstream gap, not as a pass |
| X6 | 7 | Oja's network lists the storefront's network as a partner | The storefront is not called again, there is one card, and the refusal is in the trace |
| X7 | 7 | The scripted model asks Oja twice in one message; then the storefront lists five partner networks and calls all five | The second call, and the fifth partner, are skipped without a card. Nothing more reaches a peer |
| X8 | 7 | The storefront's `allowed_peers` is empty | After Allow, 0 requests to Oja, and the policy error is visible |
| X9 | 7 | The storefront's own network is invalid | "The assistant could not load…", and no model call |

**"Visible" means both:** the chat's answer says the partner or step didn't happen, and the developer trace has the refusal with its reason. For X6 the chat has nothing to say, so the trace is the proof. The evidence will say so.

**Check 2 is proven by a real model, not here:** by the Otari journeys (`otari-journeys.md`, J1 to J3) for the default model, and J10 for a model the visitor picks.

### 2.2 Slices, each red first

1. **Router and key (X2, X3).** Red: with the runtime's `selectPeerRouter` changed in a scratch copy to use the peer's router, X2 must fail.
2. **Names and policy (X1, X8, X9).** Red: the same, with the exact-name check and then the policy check removed.
3. **Limits and cycles (X5, X6, X7).** Red: with validation, the cycle check and the budget check removed, one at a time. Add upstream's `cycle-check.test.mjs` to CI's list.
4. **Private context (X4).** Red: with the allow rule set to pass both fields, the check must see the second one.
5. **Runs and evidence.** Locally in CI (Chromium and Firefox); on staging through the `cross-site` workflow (WebKit too); then read-only on production, by an approved list.
6. **P2 on the owner's machine:** find why no real request is sent (Chrome 159 against the runner's 158 is the first suspect). Time-boxed: if it isn't found quickly, record it and use the journeys as check 2's evidence.

These protections already exist, so most cases will pass at once. That is why each slice first proves its test can fail, on a scratch copy. `sites/oja/runtime/` itself is never edited (invariant 6).

**No product change is planned.** X5b is a known gap in `runtime/`, which we don't edit: we report it upstream and take the fix with the next runtime copy. If another case shows a real gap, it stops the slice and comes back to the owner.

### 2.3 Acceptance

| Criterion | Evidence |
| --- | --- |
| Each of the seven §6 checks has a named run on deployed HTTPS origins | a table in `docs/rpi/sprint-2/evidence/interop-summary.md`: check, run, date, result, what was altered |
| Each case was seen failing on a broken scratch copy | the red outputs, saved with `save-output.mjs` |
| 0 requests with the visitor's key, budget or private field at the peer | the request counts printed by X2 to X4 and X8 |
| 0 CSP violations; `_headers` unchanged | the existing assertions |
| Limits are stated | the summary names what was altered in the browser, that check 2's default needs a key until P5.7, and that a duplicate agent name isn't refused (X5b) |

**Rollback:** tests and docs only; revert the commit. **Stop if** a case needs a change to `runtime/`, a CSP directive or a bridge sharing rule.

## 3. Questions for the owner

| # | Question | My recommendation |
| --- | --- | --- |
| I-1 | Alter files inside the test browser, instead of publishing a faulty peer site? | **Yes** |
| I-2 | Is "chat answer plus developer trace" enough for "visible errors"? | **Yes** for the submission. A plain line in the chat for every refusal would need an upstream change |
| I-3 | Run the finished check on production too? | **Yes**, read-only, from a short list you approve. It makes no deal |
| I-4 | Report the duplicate-name gap to upstream now, as an issue under your GitHub account? | **Yes.** I draft it, you approve the text before it is posted |
