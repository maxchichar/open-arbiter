// The staging list's requests that the free model must refuse, each before Google is asked (steps F10 and F17).
//   node docs/rpi/llm-proxy/refusals.mjs <proxy's address> <Oja's origin> <off|on>
// Prints each answer and exits 1 if one isn't as expected. Sends no key but a made-up one.
const [proxy, oja, state] = process.argv.slice(2);
if (!proxy || !oja || !["off", "on"].includes(state)) { console.error("usage: refusals.mjs <proxy> <oja> <off|on>"); process.exit(2); }
const message = JSON.stringify({ model: "gemini-3.5-flash-lite", stream: true, messages: [{ role: "user", content: "Hello" }] });
const cases = [
  ["another origin", { origin: "https://example.com" }, message, 403, "This model is only for Oja's own page.", false],
  ["no origin", {}, message, 403, "This model is only for Oja's own page.", false],
  ["a made-up key", { origin: oja, authorization: "Bearer made-up" }, message, 400, "The free model takes no key.", true],
  ["over 64 KB", { origin: oja }, "a".repeat(70_000), 413, "This chat has grown too long for the free model.", true],
];
// Switched on, Oja's own origin would be answered by Google, for money: that is the real deal's part, not this one's.
if (state === "off") cases.unshift(["Oja's own origin", { origin: oja }, message, 0, "", true]);

let bad = 0;
const check = (name, ok, said) => { bad += !ok; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}: ${said}`); };
const health = await (await fetch(`${proxy}/health`, { signal: AbortSignal.timeout(20_000) })).json();
check("health", health.service === "oja-llm" && health.open === (state === "on"), JSON.stringify(health));
// A proxy that is on when it should be off would pass Oja's own message to Google, so nothing is sent then.
if (bad) { console.log("REFUSALS FAILED: not in the expected state; nothing was sent"); process.exit(1); }
for (const [name, headers, body, status, text, readable] of cases) {
  const r = await fetch(`${proxy}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, signal: AbortSignal.timeout(20_000) });
  const said = await r.text(), [want, start] = state === "off" ? [503, "The free model is off at the moment."] : [status, text];
  const allowed = r.headers.get("access-control-allow-origin"), leak = /goog|gemini|AIza/i.test(JSON.stringify([...r.headers]) + said);
  check(name, r.status === want && said.startsWith(start) && allowed === (readable ? oja : null) && !leak, `${r.status}, readable by ${allowed ?? "no page"}: ${said}`);
}
console.log(bad ? `REFUSALS FAILED: ${bad}` : "REFUSALS OK");
process.exit(bad ? 1 : 0);
