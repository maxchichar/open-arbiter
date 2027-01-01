// Records for the public page's browser check (page_check.py), signed when the check runs by two throwaway keys:
// the arbiter's current one and one that has retired. worker-harness.mjs gives the Worker both keys.
import { pair, sign, deals, v1, iso, T0 } from "./signed-receipts.mjs";
import { signPayload, CHECKPOINT_TYPE } from "../src/crypto.js";

export async function pageFixtures() {
  const now = await pair(), old = await pair(), stranger = await pair();
  // The old key retired in the past, as published keys do; its receipts are from before and after that.
  const retired = 1_790_000_000, retired_at = iso(retired);
  const real = await deals(now);
  const eur = structuredClone(real.find((d) => d.currency === "EUR").record);
  const altered = structuredClone(eur); altered.receipt.total_minor = 1; altered.receipt.item.title = "Altered title";
  const hostile = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>${String.fromCodePoint(0x202e)}gab`;
  const payload = { type: CHECKPOINT_TYPE, v: 1, env: "local", head_hash: "ab".repeat(32), event_count: 41, last_seq: 41, at: iso(T0), prev_checkpoint_hash: "genesis" };
  const checkpoint = { payload, signature: await signPayload(now.jwk, payload), key_id: now.pub.kid };
  return {
    env: { ARBITER_SIGNING_JWK: JSON.stringify(now.jwk), ARBITER_VERIFY_KEYS: JSON.stringify([now.pub, { ...old.pub, retired_at }]) },
    data: {
      kids: { now: now.pub.kid, old: old.pub.kid }, retired_at,
      valid: Object.fromEntries(real.map(({ currency, record }) => [currency, { record, list_total: { NGN: "180,000.00", USD: "90.00", EUR: "90.00", USDC: "25.00" }[currency] }])),
      v1_by_retired_key: await sign(old, v1({ issued_at: retired - 1 })),
      after_retirement: await sign(old, v1({ issued_at: retired })),
      by_a_stranger: await sign(stranger, v1()),
      altered, hostile: { record: await sign(now, v1({ item: { sku: "rice", title: hostile, unit: "bag", quantity: 1 } })), title: hostile.replace(/\u202e/u, "⟨U+202E⟩") },
      // The page's example exists only on production. This stands in for it: the same number, signed by this run's own key.
      example: await sign(now, { ...real.find((d) => d.currency === "NGN").record.receipt, receipt_id: "rct_KF7Qt8z4X2JKeTrT" }),
      checkpoint, checkpoint_altered: { ...checkpoint, payload: { ...payload, event_count: 40 } },
      checkpoint_as_receipt: { receipt: payload, signature: checkpoint.signature, key_id: checkpoint.key_id },
    },
  };
}
