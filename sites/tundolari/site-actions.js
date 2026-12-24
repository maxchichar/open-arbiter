// The storefront's one website action. agent-manifest.json loads this module through "actions.module".
// The shop has no basket, order or payment: buying happens on Oja (S1-7), so there is no write.
import { Shop } from "./js/shop.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.shopFactsAction());
  }

  static shopFactsAction() {
    return {
      name: "get_shop_facts",
      description: "Read this shop's own facts: what it sells, where it delivers, how to buy, how to reach it, and oja_page, the link to the market where its live prices are and where visitors buy. Has no prices, stock or offers. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.shopFacts,
    };
  }

  static shopFacts() {
    return Shop.facts();
  }
}

export const registerActions = SiteActions.registerActions;
