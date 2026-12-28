// What the proxy's tests need: the database look-alike with this Worker's migrations, a provider that answers from a
// script, and a request as Oja's page sends it.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { d1Over } from "../../arbiter/test/sqlite-d1.mjs";
import { handle } from "../src/proxy.js";

const MIGRATIONS = new URL("../migrations/", import.meta.url);
export const SITE = "https://oja.example";
export const PROVIDER_KEY = "made-up-provider-key-0123456789";
export const NOON = Date.parse("2027-01-12T12:00:00Z");

export function database(options) {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
  return d1Over(db, options);
}

/** An answer as Google's OpenAI-style address streams it. usage: what the last chunk reports, or null for none. */
export function answer(text = "Hello", usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 }) {
  const chunks = [{ object: "chat.completion.chunk", model: "gemini-3.5-flash-lite", choices: [{ index: 0, delta: { role: "assistant", content: text } }] },
    { object: "chat.completion.chunk", model: "gemini-3.5-flash-lite", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], ...(usage ? { usage } : {}) }];
  return stream(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n");
}
export const stream = (text, init = {}) => new Response(text, { status: 200, headers: { "content-type": "text/event-stream" }, ...init });

/** The proxy with everything around it replaced. replies: the provider's answers in order; the last one repeats. */
export function proxy({ env = {}, replies = [() => answer()], now = () => NOON, db = database() } = {}) {
  const sent = [], waits = [], lines = [], pending = [];
  const full = { ENVIRONMENT: "staging", GIT_SHA: "0".repeat(40), DB: db, PROVIDER_KEY, IP_SALT: "salt", SITE_ORIGIN: SITE, DAILY_USD: "2", ADDRESS_DAILY_USD: "0.20",
    CALLS: { limit: async () => ({ success: true }) }, ...env };
  const deps = {
    now, log: (line) => lines.push(line), sleep: async (ms) => { waits.push(ms); },
    fetch: async (url, init) => { sent.push({ url: String(url), ...init, headers: new Headers(init.headers) }); return replies[Math.min(sent.length, replies.length) - 1](init); },
  };
  const ctx = { waitUntil: (p) => pending.push(p) };
  return {
    sent, waits, lines, db, env: full,
    send: (request) => handle(request, full, ctx, deps),
    /** Send, read the whole answer, and wait for what the Worker does afterwards. */
    async ask(request = ask()) {
      const response = await handle(request, full, ctx, deps), text = await response.text().catch((e) => `(cut: ${e.message})`);
      await Promise.all(pending.splice(0));
      return { status: response.status, headers: response.headers, text };
    },
    spent: (who = "site") => db.raw.prepare("SELECT nusd FROM spend WHERE day = '2027-01-12' AND who = ?").get(who)?.nusd ?? 0,
    calls: () => db.raw.prepare("SELECT * FROM calls").all(),
  };
}

export const BODY = { model: "gemini-3.5-flash-lite", stream: true, messages: [{ role: "system", content: "You are Oja's steward." }, { role: "user", content: "What rice is there?" }] };
export function ask({ body = BODY, headers = {}, ip = "203.0.113.7", origin = SITE, path = "/v1/chat/completions", method = "POST" } = {}) {
  return new Request(`https://oja-llm.example${path}`, { method, headers: { "content-type": "application/json", ...(origin ? { origin } : {}), "cf-connecting-ip": ip, ...headers },
    ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
}
