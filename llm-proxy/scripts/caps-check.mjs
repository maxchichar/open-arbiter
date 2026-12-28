// 50 calls at once on a running local Worker with small caps: together they may never hold more than the cap.
//   node llm-proxy/scripts/caps-check.mjs http://127.0.0.1:8788 0.05
// The scripted provider reports no tokens, so every hold stands and the sum is known from here.
import { highestCost, nano } from "../src/money.js";
import { MODEL, providerBody } from "../src/wire.js";

const [base, cap] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? "") || !nano(cap)) { console.error("usage: caps-check.mjs http://127.0.0.1:<port> <cap in dollars>"); process.exit(2); }
const body = JSON.stringify({ model: MODEL, stream: true, messages: [{ role: "user", content: "Hello" }] });
const held = highestCost(new TextEncoder().encode(providerBody(body)).length), room = Math.floor(nano(cap) / held);
const ask = async () => { const r = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", origin: "http://127.0.0.1:8080" }, body }); return { status: r.status, text: await r.text() }; };
const all = await Promise.all(Array.from({ length: 50 }, ask)), count = (s) => all.filter((r) => r.status === s).length;
const last = await ask(), good = room < 50 && count(200) === room && count(429) === 50 - room && last.status === 429 && /free allowance is used up/.test(last.text);
console.log(`  ${good ? "ok  " : "FAIL"} 50 calls at once, room for ${room}: ${count(200)} answered, ${count(429)} refused, then ${last.status}: ${last.text.slice(0, 80)}`);
process.exit(good ? 0 : 1);
