// Where Oja, the market this seller sells on, is. The storefront reads the market only through Oja's
// network (S1-4, owner 2026-12-23): it has no arbiter of its own, and buying stays on Oja's page (S1-7).
//
// Locally Oja and this storefront are opened under two different loopback host names (README, "Linked
// site"), two different sites, so the runtime's loopback key cookie does not reach Oja (agentic-web
// linking.md, "Two linked sites"). npm run build:tundolari -- <env> puts Oja's deployed origin here and
// in every other place that names the local one (sites/tundolari/environments.json).

/** Oja's page, where the visitor sees live prices, negotiates and keeps receipts. */
export const OJA_PAGE = "http://127.0.0.1:8080/";

/** Oja's network URL: the folder that holds its agent-manifest.json, then the network name. */
export const OJA_NETWORK = new URL("oja_market", OJA_PAGE).href;
