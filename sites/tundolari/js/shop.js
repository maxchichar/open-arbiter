// The shop's own facts: what the storefront page shows and what website_get_shop_facts returns.
// One copy, so the page and the assistant say the same. Prices, stock and delivery times are not
// here: they are the market's, read through Oja (S1-4).
import { OJA_PAGE } from "./config.js";

export class Shop {
  static FACTS = Object.freeze({
    name: "Tundolari Foodstuff",
    demo: true,
    about: "A Lagos foodstuff seller. This is a demo storefront: no real goods, orders or payments.",
    sells: [
      { kind: "rice", what: "Local parboiled rice, in 50 kg bags" },
      { kind: "beans", what: "Oloyin honey beans, in 50 kg bags" },
      { kind: "garri", what: "Ijebu garri, in 50 kg bags" },
    ],
    delivery: "Within Lagos. The delivery time for each item is listed on Oja.",
    how_to_buy: "We sell on Oja, a fair-price market. Live prices and stock are on Oja, and you buy there: you seal your maximum on Oja's page and confirm the deal. This page takes no orders.",
    contact: "This demo seller has no phone line or email. Deals and receipts are on Oja.",
    oja_page: OJA_PAGE,
  });

  /** A fresh copy of the facts, so no caller can change the page's own. */
  static facts() {
    return structuredClone({ ...Shop.FACTS, sells: Shop.FACTS.sells.map((s) => ({ ...s })) });
  }

  /** Fill the page's facts list from FACTS (the HTML already holds the same text without script). */
  static render(doc) {
    const list = doc.getElementById("shop-sells");
    if (!list) return;
    list.replaceChildren(...Shop.FACTS.sells.map((s) => {
      const li = doc.createElement("li");
      li.textContent = s.what;
      return li;
    }));
    doc.getElementById("shop-delivery").textContent = Shop.FACTS.delivery;
    doc.getElementById("shop-contact").textContent = Shop.FACTS.contact;
    doc.getElementById("oja-link").href = Shop.FACTS.oja_page;
  }
}

if (typeof window !== "undefined") Shop.render(document);
