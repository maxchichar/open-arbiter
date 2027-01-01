// What the page says when a message to the assistant fails. The chat then shows only the failure (the runtime gives a
// message 90 seconds, and never repeats a call the provider refused), though the bid or the purchase may have gone through.
// This names what the page holds, from the page's own state, and claims nothing when it holds nothing.

const NOTHING = { negotiations: [], receipts: [] };
const FAILED = "The assistant's reply failed";
const open = (negotiations) => negotiations.flatMap((n) => n.offers).filter((o) => o.state === "OPEN");
const toOffers = { link: "See your offers", href: "#negotiations" }, toReceipts = { link: "See your receipt", href: "#receipts" };

/** The notice after a failed message, from Market.getState() before and after it: { text, link, href }, or null. */
export function afterFailure(before, after) {
  const known = new Set([...before.receipts.map((r) => r.receipt_id), ...before.negotiations.map((n) => n.mandate_id)]);
  const receipt = after.receipts.find((r) => !known.has(r.receipt_id));
  if (receipt) {
    return { ...toReceipts, text: `${FAILED}, but your purchase went through. ${receipt.signature_verified_in_browser ? "Its signed receipt is on this page."
      : "Warning: its receipt's signature did not verify."} Don't buy again.` };
  }
  if (after.negotiations.some((n) => n.offers.some((o) => o.state === "UNKNOWN"))) {
    return { ...toOffers, text: `${FAILED}, and it isn't known yet whether your purchase went through. Don't accept again: look at the offer on this page first.` };
  }
  const bid = after.negotiations.find((n) => !known.has(n.mandate_id));
  if (bid) {
    const n = open([bid]).length;
    return { ...toOffers, text: `${FAILED}, but your bid went through. ${n ? `Its ${n} offer${n > 1 ? "s are" : " is"} on this page, and you can accept ${n > 1 ? "one" : "it"} there.`
      : "No seller could meet those terms."} Don't send the same bid again.` };
  }
  const held = [open(after.negotiations).length && "offers", after.receipts.length && "receipts"].filter(Boolean);
  if (!held.length) return null;
  return { ...(held[0] === "offers" ? toOffers : toReceipts), text: `${FAILED}. ${held.length === 1 && held[0] === "receipts" ? "Your receipts" : `The ${held.join(" and ")}`} on this page still stand.` };
}

/**
 * What became of a purchase from the page's own button whose answer was lost, from Market.getState() after looking
 * again: { text, error }, or null while nobody knows.
 */
export function afterLookingAgain(state, offerId) {
  const deal = state.negotiations.find((n) => n.offers.some((o) => o.offer_id === offerId));
  const now = deal?.offers.find((o) => o.offer_id === offerId).state;
  if (!deal || now === "UNKNOWN") return null;
  return now === "ACCEPTED" ? { text: `Your purchase went through after all. Receipt ${deal.receipt_id} is on this page.`, error: false }
    : { text: "That purchase didn't go through: the arbiter has no deal for this offer. Nothing was bought.", error: true };
}

/**
 * Follow the runtime's own events (runtime/trace.js): a "run" is one message, from its start to its end.
 *
 * :param trace: The engine's trace.
 * :param state: Gives Market.getState().
 * :param show: Gets the notice when a message failed, and null when one starts.
 * :param settle: Asks the arbiter again about a purchase whose answer was lost (Market.refreshCatalog).
 */
export function watchTurns(trace, state, show, settle = async () => {}) {
  let before = NOTHING, message = 0;
  const unknown = () => state().negotiations.some((n) => n.offers.some((o) => o.state === "UNKNOWN"));
  trace.addEventListener("event", ({ detail: { kind, phase, status } }) => {
    if (kind !== "run") return;
    if (phase === "start") {
      before = state();
      message += 1;
      show(null);
    } else if (phase === "end" && status === "error") {
      const failed = message;
      show(afterFailure(before, state()));
      if (unknown()) settle().then(() => { if (message === failed && !unknown()) show(afterFailure(before, state())); });
    }
  });
}

/** Write the notice into its place on the page: a live region that is there, empty, from the start. */
export function writeNotice(place, notice) {
  place.replaceChildren();
  if (!notice) return;
  const link = document.createElement("a");
  link.href = notice.href;
  link.textContent = notice.link;
  place.append(`${notice.text} `, link);
}
