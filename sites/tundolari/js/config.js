// Where Oja, the market this seller sells on, is. The storefront reads the market only through Oja's
// network (S1-4, owner 2026-12-23): it has no arbiter of its own, and buying stays on Oja's page (S1-7).
//
// Locally Oja is http://127.0.0.1:8080 and this storefront http://localhost:8081, two different sites,
// so the runtime's loopback key cookie does not reach Oja (agentic-web linking.md, "Two linked sites").
// The deployed addresses come with the storefront's build (Sprint 1 slice 4).

/** Oja's page, where the visitor sees live prices, negotiates and keeps receipts. */
export const OJA_PAGE = "http://127.0.0.1:8080/";

/** Oja's network URL: the folder that holds its agent-manifest.json, then the network name. */
export const OJA_NETWORK = new URL("oja_market", OJA_PAGE).href;
