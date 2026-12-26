// What a screen reader is told by itself about the visitor's negotiations: each change once, and nothing when the page
// only looks again (app.js, every 30 seconds). The offers themselves are in the list, to be read when the visitor goes there.
import { formatAmount } from "./money.js";

export class News {
  #told = new Set(); // negotiations and receipts that were announced

  /** Sentences for what is new in Market.getState(). */
  since({ negotiations, receipts }) {
    const fresh = (id) => !this.#told.has(id) && this.#told.add(id);
    return [
      ...negotiations.filter((n) => fresh(n.mandate_id)).map(({ terms, offers: [best, ...more] }) => best
        ? `${more.length + 1} offer${more.length ? "s" : ""} for ${terms.quantity} × ${terms.sku}. Best: ${formatAmount(best.total, best.currency)} from ${best.seller}.`
        : `No agreement for ${terms.quantity} × ${terms.sku}: no seller could meet those terms.`),
      ...receipts.filter((r) => fresh(r.receipt_id)).map((r) => `Deal: ${r.quantity} × ${r.item} from ${r.seller} for ${formatAmount(r.total, r.currency)}. ${
        r.signature_verified_in_browser ? "The receipt is below." : "Warning: the receipt's signature did not verify."}`),
    ];
  }
}
