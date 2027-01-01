// Minimal MCP server (Streamable HTTP, JSON responses) for Open Arbiter.
// Lets any MCP-capable agent, including an open-agentic-web network that lists
// this URL as a tool, negotiate through the arbiter.
import { ArbiterError } from "./core.js";
import { MECHANISM } from "./mechanism.js";

export const PROTOCOL_VERSION = "2025-06-18";

const money = {
  type: "number", exclusiveMinimum: 0,
  description: "Amount in major units of the item's currency (naira for NGN, dollars for USD, euros for EUR, USDC for USDC), with at most that currency's decimals.",
};

export const TOOLS = [
  {
    name: "list_catalog",
    description: "List items sellers offer through the arbiter, with public list prices and delivery times. Never shows sellers' private minimum prices.",
    inputSchema: { type: "object", additionalProperties: false, properties: { sku: { type: "string", description: "Optional item id such as rice-50kg." }, after: { type: "string", maxLength: 512, description: "Optional: the `next` value of the previous page, for the page after it." } } },
  },
  {
    name: "negotiate",
    description: "Ask the arbiter to negotiate a purchase. The buyer's maximum is sealed: sellers never see it. Returns ranked offers (or no agreement) and a buyer_token needed to accept. Each set of terms can be negotiated once; re-trying with only a different budget is refused.",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["sku", "quantity", "max_total", "deliver_within_hours"],
      properties: {
        sku: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 10000, description: "How many units. This arbiter may allow fewer per negotiation: quantity_over_limit then says how many." },
        max_total: { ...money, description: "Most the buyer will pay for the whole quantity, in major units of the item's currency, with at most its decimals (2, or 6 for USDC)." },
        currency: { type: "string", enum: Object.keys(MECHANISM.currencies), description: "The currency to negotiate in: the item's currency in the catalogue. Optional; NGN when left out. A deal is only ever with listings in this currency." },
        deliver_within_hours: { type: "integer", minimum: 0, maximum: 2160 },
        vendor_ids: { type: "array", items: { type: "string" }, maxItems: 50, description: "Optional: only negotiate with these sellers." },
      },
    },
  },
  {
    name: "accept_offer",
    description: "Accept one offer from a negotiation. This is binding: it reserves stock and issues a signed receipt. Only call after the human has explicitly agreed to this seller and price.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["offer_id", "buyer_token"],
      properties: { offer_id: { type: "string" }, buyer_token: { type: "string" } },
    },
  },
  {
    name: "get_receipt",
    description: "Fetch a signed receipt by id.",
    inputSchema: { type: "object", additionalProperties: false, required: ["receipt_id"], properties: { receipt_id: { type: "string" } } },
  },
  {
    name: "verify_receipt",
    description: "Check that a receipt was signed by this arbiter and has not been altered.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["receipt", "signature"],
      properties: { receipt: { type: "object" }, signature: { type: "string" }, key_id: { type: "string" } },
    },
  },
];

const decimalsOf = (currency) => MECHANISM.currencies[currency]?.decimals ?? 2;

/**
 * Major units to minor units, exactly: through the number's decimal digits, never `x × 10^d` in
 * floating point (45.01 USD is 4501 cents, not 4500.999…). More decimals than the currency has, an
 * exponent or anything not a positive amount is refused. An unknown currency is left to checkMandate.
 */
export function toMinor(major, currency, field = "max_total") {
  const d = decimalsOf(currency);
  const s = typeof major === "number" && Number.isFinite(major) ? String(major) : typeof major === "string" ? major : "";
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new ArbiterError("invalid", `${field} must be a plain positive amount in major units of the item's currency`);
  const frac = m[2] ?? "";
  if (frac.length > d) throw new ArbiterError("invalid", `${field} has more decimals than ${currency} allows (at most ${d})`);
  const v = BigInt(m[1]) * 10n ** BigInt(d) + BigInt(frac.padEnd(d, "0") || "0");
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new ArbiterError("invalid", `${field} is too large`);
  return Number(v);
}
/** Minor units to major units, for display: exact for every amount the mechanism allows (at most 1e13). */
export const toMajor = (minor, currency) => minor / 10 ** decimalsOf(currency);

/** Present amounts in major units for agents; minor units stay internal. */
export function presentOutcome(o) {
  return {
    mandate_id: o.mandate_id,
    state: o.state,
    agreement: o.agreement,
    message: o.message,
    mechanism: `${o.mechanism.name} ${o.mechanism.version}`,
    offers: o.offers.map((x) => ({
      offer_id: x.offer_id, vendor_id: x.vendor_id, vendor_name: x.vendor_name, vendor_origin: x.vendor_origin,
      item: x.title, unit: x.unit, quantity: x.quantity, currency: x.currency, currency_decimals: decimalsOf(x.currency),
      total: toMajor(x.total_cents, x.currency), list_total: toMajor(x.list_total_cents, x.currency), saving: toMajor(x.saving_cents, x.currency),
      price_step: toMajor(x.grid_step_cents, x.currency),
      delivery_hours: x.delivery_hours, expires_at: new Date(x.expires_at * 1000).toISOString(), state: x.state,
    })),
    receipt_id: o.receipt_id,
  };
}

export function presentCatalog(rows) {
  return rows.map((r) => ({
    vendor_id: r.vendor_id, vendor_name: r.vendor_name, vendor_origin: r.vendor_origin,
    sku: r.sku, item: r.title, unit: r.unit, currency: r.currency, currency_decimals: decimalsOf(r.currency),
    list_price: toMajor(r.ask_cents, r.currency), delivery_hours: r.delivery_hours, in_stock: r.in_stock,
  }));
}

/** Refuse arguments of the wrong shape before they reach the database. Amounts and lists are checked where they are used. */
function checkArguments(name, args) {
  const schema = TOOLS.find((t) => t.name === name)?.inputSchema;
  if (!schema) return; // unknown_tool, below
  if (typeof args !== "object" || Array.isArray(args)) throw new ArbiterError("invalid", "arguments must be an object.");
  for (const [field, { type }] of Object.entries(schema.properties)) {
    if (type !== "string" || args[field] === null) continue;
    if (args[field] === undefined ? schema.required?.includes(field) : typeof args[field] !== "string") throw new ArbiterError("invalid", `${field} must be a string.`);
  }
}

export async function callTool(arb, name, args, ctx) {
  args = args ?? {};
  checkArguments(name, args);
  switch (name) {
    case "list_catalog":
      const { items, next } = await arb.catalogPage({ sku: args.sku, after: args.after });
      return { items: presentCatalog(items), next };
    case "negotiate": {
      const m = await arb.createMandate({
        sku: args.sku, quantity: args.quantity, currency: args.currency,
        max_total_cents: toMinor(args.max_total, args.currency === undefined ? "NGN" : args.currency),
        deliver_within_hours: args.deliver_within_hours, vendor_ids: args.vendor_ids,
      }, ctx);
      const out = await arb.resolveMandate(m.mandate_id, m.buyer_token);
      return { buyer_token: m.buyer_token, ...presentOutcome(out) };
    }
    case "accept_offer":
      return arb.acceptOffer(args.offer_id, args.buyer_token);
    case "get_receipt":
      return arb.getReceipt(args.receipt_id);
    case "verify_receipt":
      return arb.verifyReceipt(args);
    default:
      throw new ArbiterError("unknown_tool", `Unknown tool ${name}.`);
  }
}

const RPC_METHODS = new Set(["initialize", "ping", "tools/list", "tools/call", "notifications/initialized"]);
const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

/**
 * Handle one JSON-RPC message. Returns the response object, or null for notifications.
 * ctx.trace, if given, receives {method, tool?, code} for the request's log line (P1.5). Only
 * names this server knows are passed on; anything else a caller sends is logged as "unknown".
 */
export async function handleRpc(arb, msg, ctx) {
  const trace = (entry) => ctx?.trace?.({ code: null, ...entry });
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id: msg?.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") { trace({ method: "invalid" }); return fail(-32600, "Invalid request"); }
  const isNotification = msg.id === undefined;
  if (msg.method !== "tools/call" || isNotification) trace({ method: RPC_METHODS.has(msg.method) ? msg.method : "unknown" });
  // Nobody reads the answer to a message without an id, so a bid would lose its buyer_token and a purchase its receipt.
  if (isNotification) return null;
  switch (msg.method) {
    case "initialize":
      return reply({
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "open-arbiter", version: "1.0.0" },
        instructions: "Deterministic negotiation: sealed buyer maximums and seller minimums, Nash-midpoint prices on a price step of the currency's base × 2^k per unit (₦100 for NGN; 1 cent for USD, EUR and USDC), the largest at most 2.5% of list, one currency per deal (no exchange rates), signed receipts. Get human approval before accept_offer.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const { name, arguments: args } = msg.params || {};
      const tool = TOOL_NAMES.has(name) ? name : "unknown";
      try {
        const data = await callTool(arb, name, args, ctx);
        trace({ method: "tools/call", tool });
        return reply({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
      } catch (e) {
        if (e instanceof ArbiterError) {
          trace({ method: "tools/call", tool, code: e.code });
          return reply({ content: [{ type: "text", text: `${e.code}: ${e.message}` }], isError: true });
        }
        trace({ method: "tools/call", tool, code: "internal" });
        throw e;
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
