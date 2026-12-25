// The best offer's price counts down once from the list price, when the offer arrives (NumberFlow, js/number-flow.js).
// This is only for show. The plain price is in the page from the start and is what a screen reader hears; the counting
// number is drawn over it and then removed. Whatever goes wrong, the plain price is what stays.
import { amountFormat, formatAmount } from "./money.js";

const LIMIT_MS = 1500; // the count takes 900 ms

export class PriceCount {
  #ready = false;
  #counted;

  /** `shown`: the ids of offers whose price the page has already shown. They never count. */
  constructor({
    shown = new Set(),
    load = () => import("./number-flow.js"),
    still = () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    doc = document, frame = (f) => requestAnimationFrame(f), later = (f, ms) => setTimeout(f, ms),
  } = {}) {
    this.#counted = shown;
    Object.assign(this, { load, still, doc, frame, later });
  }

  /** Fetch the counter ahead of the first offer. Without it, or with less motion asked for, prices simply don't count. */
  async prepare() {
    if (this.#ready || this.still()) return;
    try { await this.load(); this.#ready = true; } catch { /* the plain price needs nothing */ }
  }

  /** The element for an offer's price. An offer counts at most once, however often the page draws it. */
  show(offer, best) {
    const plain = this.doc.createElement("span");
    plain.className = "plain";
    plain.textContent = formatAmount(offer.total, offer.currency);
    const price = this.doc.createElement("span");
    price.className = "price";
    price.append(plain);
    if (!best || this.#counted.has(offer.offer_id)) return price;
    this.#counted.add(offer.offer_id);
    if (this.#ready && !this.still() && !this.doc.hidden && offer.list_total > offer.total) this.#count(price, offer);
    return price;
  }

  #count(price, offer) {
    const flow = this.doc.createElement("number-flow");
    flow.setAttribute("aria-hidden", "true");
    Object.assign(flow, amountFormat(offer.currency));
    flow.update(offer.list_total);
    price.append(flow);
    price.classList.add("counting");
    const done = () => { flow.remove(); price.classList.remove("counting"); };
    flow.addEventListener("animationsfinish", done, { once: true });
    this.later(done, LIMIT_MS);
    this.frame(() => flow.update(offer.total)); // once it is on the page: it can't measure itself before
  }
}
