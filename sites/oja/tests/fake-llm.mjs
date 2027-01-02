// A scripted OpenAI-compatible LLM for browser tests: no key, no network, deterministic.
// It plays Oja's two agents (the front agent delegates, the dealer negotiates, then accepts) and the
// Tundolari storefront's agent, which asks Oja as a partner (Sprint 1 slice 3).
//   node tests/fake-llm.mjs [port]
import http from "node:http";

const port = Number(process.argv[2] || 8799);
export const seen = [];
const decisions = [];

// P5.1: two agents. The front agent (offered oja_dealer) reads and delegates; the dealer (offered
// website_negotiate) is the only one that negotiates or accepts. A call is told apart by its tools.
function decide(messages, tools) {
  const last = messages[messages.length - 1];
  const userTurns = messages.filter((m) => m.role === "user");
  const lastUser = String(userTurns[userTurns.length - 1]?.content || "");
  const toolsSinceUser = [];
  for (let i = messages.length - 1; i >= 0 && messages[i].role !== "user"; i--) if (messages[i].role === "tool") toolsSinceUser.unshift(messages[i]);
  const called = (name) => messages.slice(messages.lastIndexOf(userTurns[userTurns.length - 1])).some((m) => (m.tool_calls || []).some((c) => c.function.name === name));
  const call = (name, args) => ({ tool: { name, args } });
  // A refused negotiation names its code ({ok: false, reason, code}); the dealer's answer passes it on
  // as "refusal code: …", so the front agent and the browser check can print it.
  const noAgreement = (text) => {
    const code = (text.match(/\\*"code\\*":\s*\\*"([a-z_]+)/) || text.match(/refusal code: ([a-z_]+)/) || [])[1];
    return { text: `No agreement this time${code ? ` (refusal code: ${code})` : ""}. ${text.slice(0, 120)}` };
  };
  /** What the market read gave this agent since the last user message. */
  const state = () => { for (const t of toolsSinceUser) { try { const s = JSON.parse(t.content).result; if (s?.catalog) return s; } catch { /* another tool */ } } return { catalog: [], negotiations: [] }; };
  // "2 bags of rice within 48 hours … more than 170,000 naira": the visitor's terms, from their last message that names them.
  const asked = userTurns.map((m) => String(m.content).match(/(\d+) bags? of ([a-z]+) within (\d+) hours .*?([\d,]+) naira/i)).filter(Boolean).at(-1);
  const money = (n) => Number(String(n).replace(/[^\d.]/g, ""));

  // Sprint 1 slice 3: the Tundolari storefront's agent, offered the partner tool oja_market. It reads the
  // shop's facts, asks Oja (after the visitor's card) for today's rice listing, and passes the answer on.
  if (tools.includes("oja_market")) {
    if (!called("website_get_shop_facts")) return call("website_get_shop_facts", {});
    const ojaPage = (toolsSinceUser.map((t) => t.content).join("\n").match(/"oja_page":\s*"([^"]+)"/) || [])[1] || "(no link)";
    if (!/price|today|stock/i.test(lastUser)) return { text: `We sell rice, beans and garri in 50 kg bags. Prices and buying are on Oja: ${ojaPage}` };
    if (!called("oja_market")) return call("oja_market", { request: "What does Tundolari Foodstuff list today for rice: price per bag, stock and delivery time?" });
    let answer = String(last.content);
    try { answer = JSON.parse(answer).text ?? answer; } catch {}
    if (!answer || /^(The user declined|Skipped|Error from)/.test(answer)) return { text: `Oja did not answer: ${answer.slice(0, 90) || "(empty)"}. Our prices are on Oja: ${ojaPage}` };
    return { text: `From Oja: ${answer} Buy there: ${ojaPage}` };
  }
  // Oja's front agent when the storefront calls it (a partner run: only the bridge's shared reads).
  if (tools.includes("oja_dealer") && /list today/i.test(lastUser)) {
    if (!called("website_get_market_state")) return call("website_get_market_state", {});
    const state = toolsSinceUser.map((t) => t.content).join("\n");
    const page = (state.match(/"oja_page":\s*"([^"]+)"/) || [])[1] || "(no link)";
    const rice = [...state.matchAll(/\{[^{}]*"seller":\s*"Tundolari Foodstuff"[^{}]*\}/g)].map((m) => m[0]).find((x) => /"sku":\s*"rice-50kg"/.test(x));
    if (!rice) return { text: `Tundolari Foodstuff lists no rice on Oja today. See ${page}` };
    const n = (k) => (rice.match(new RegExp(`"${k}":\\s*(\\w+)`)) || [])[1];
    return { text: `Tundolari Foodstuff lists rice-50kg at NGN ${Number(n("list_price")).toLocaleString("en-US")} per bag, delivery within ${n("delivery_hours")} hours, in stock: ${n("in_stock")}. Negotiating and buying are on Oja's page: ${page}` };
  }

  if (tools.includes("website_negotiate")) {
    // The dealer: its only user message is the front agent's request.
    if (!called("website_get_market_state")) return call("website_get_market_state", {});
    // "The visitor picked the offer from <seller>: <quantity> × <item>, total <total> naira." One OPEN offer must fit.
    const picked = lastUser.match(/picked the offer from ([^:]+): (\d+) × ([^,]+), total (\d+)/);
    if (picked) {
      const [, seller, quantity, item, total] = picked;
      const fits = state().negotiations.flatMap((n) => n.offers.filter((o) => o.state === "OPEN" && o.seller === seller && o.quantity === Number(quantity) && o.total === Number(total) && `${n.terms.sku} ${o.item}`.toLowerCase().includes(item)));
      if (!called("website_accept_offer")) return fits.length === 1 ? call("website_accept_offer", { offer_id: fits[0].offer_id }) : { text: `Nothing was accepted: ${fits.length} open offers fit.` };
      return { text: `Accepted. Receipt ${(last.content.match(/rct_[\w-]+/) || ["(none)"])[0]}; the signature was checked in the browser.` };
    }
    const max = Number(lastUser.match(/maximum (\d+)/)?.[1]);
    if (!max) return { text: "Nothing was sent: the total maximum is missing." };
    if (!called("website_negotiate")) return call("website_negotiate", { sku: state().catalog.find((r) => r.sku.startsWith(lastUser.match(/Negotiate ([\w-]+)/)?.[1]))?.sku, quantity: Number(lastUser.match(/quantity (\d+)/)?.[1]), max_total: max, deliver_within_hours: Number(lastUser.match(/within (\d+) hours/)?.[1]) });
    const offers = [...last.content.matchAll(/"seller":\s*"([^"]+)"[^}]*?"total":\s*(\d+)[^}]*?"saving":\s*(\d+)[^}]*?"delivery_hours":\s*(\d+)/g)];
    if (!offers.length) return noAgreement(String(last.content));
    return { text: offers.map((o) => `${o[1]}: total ${o[2]}, saving ${o[3]}, delivery ${o[4]} hours`).join("; ") };
  }

  if (/accept/i.test(lastUser)) {
    // The cheapest offer of the last table it showed. A message that failed isn't in the chat's history: then the market read has the offers.
    const table = messages.filter((m) => m.role === "assistant" && /\| Seller \|/.test(m.content ?? "")).at(-1)?.content ?? "";
    let offers = [...table.matchAll(/^\| ([^|]+) \| (₦[\d,]+) \|/gm)].map((m) => ({ seller: m[1], quantity: Number(asked?.[1]), item: asked?.[2], total: money(m[2]) }));
    if (!offers.length && !called("website_get_market_state")) return call("website_get_market_state", {});
    if (!offers.length) offers = state().negotiations.slice(0, 1).flatMap((n) => n.offers.filter((o) => o.state === "OPEN").map((o) => ({ ...o, item: n.terms.sku.split("-")[0] })));
    const best = offers.sort((a, b) => a.total - b.total)[0];
    if (!best) return { text: "There is no open offer to accept." };
    if (!called("oja_dealer")) return call("oja_dealer", { request: `The visitor picked the offer from ${best.seller}: ${best.quantity} × ${best.item}, total ${best.total} naira. Accept it.` });
    const receipt = (last.content.match(/rct_[\w-]+/) || ["(none)"])[0];
    return { text: `Done. Receipt ${receipt}; the arbiter's signature was checked in your browser.` };
  }
  if (asked && lastUser.includes(asked[0])) {
    const [, quantity, item, within, most] = asked;
    if (!called("oja_dealer")) return call("oja_dealer", { request: `Negotiate ${item}, quantity ${quantity}, total maximum ${money(most)} naira, within ${within} hours.` });
    const offers = [...last.content.matchAll(/([^;:"]+): total (\d+), saving (\d+), delivery (\d+)/g)];
    if (!offers.length) return noAgreement(String(last.content));
    return { text: `| Seller | Total | Saving | Delivery |\n|---|---|---|---|\n${offers.map((o) => `| ${o[1].trim()} | ₦${Number(o[2]).toLocaleString()} | ₦${Number(o[3]).toLocaleString()} | ${o[4]} hours |`).join("\n")}\n\nWhich one would you like?` };
  }
  return { text: "I can find foodstuff and negotiate a fair price for you." };
}

function sse(res, chunks) {
  res.writeHead(200, { "content-type": "text/event-stream", "access-control-allow-origin": "*" });
  for (const c of chunks) res.write(`data: ${JSON.stringify({ model: "fake-1", choices: [c] })}\n\n`);
  if (process.env.FAKE_USAGE === "1") res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 9000, completion_tokens: 80, total_tokens: 9120 } })}\n\n`); // made-up numbers, for a rehearsal
  res.end("data: [DONE]\n\n");
}

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, GET, OPTIONS" });
    return res.end();
  }
  // The calls so far, for browser_check.py: which agent (told by its tools) made each decision.
  if (req.method === "GET" && req.url === "/_calls") { res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); return res.end(JSON.stringify(decisions)); }
  if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); return res.end(JSON.stringify({ data: [{ id: "fake-1" }] })); }
  let raw = "";
  for await (const c of req) raw += c;
  const body = JSON.parse(raw);
  seen.push(body);
  const names = (body.tools || []).map((t) => t.function.name);
  const d = decide(body.messages, names);
  decisions.push({ agent: names.includes("oja_market") ? "tundolari_assistant" : names.includes("website_negotiate") ? "oja_dealer" : names.includes("oja_dealer") ? "oja_steward" : "other", decision: d.tool ? d.tool.name : "text" });
  console.log(JSON.stringify({ tools: names, decision: d.tool ? d.tool.name : "text" }));
  if (d.tool) {
    sse(res, [
      { index: 0, delta: { tool_calls: [{ index: 0, id: `call_${seen.length}`, type: "function", function: { name: d.tool.name, arguments: JSON.stringify(d.tool.args) } }] } },
      { index: 0, delta: {}, finish_reason: "tool_calls" },
    ]);
  } else {
    sse(res, [{ index: 0, delta: { content: d.text } }, { index: 0, delta: {}, finish_reason: "stop" }]);
  }
}).listen(port, () => console.log(`fake LLM on http://127.0.0.1:${port}`));
