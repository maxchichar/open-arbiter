// Oja's free model (docs/rpi/llm-proxy/plan.md): the site pays for a visitor's model calls. This Worker holds the site's
// Google key and passes on calls from Oja's page, within two daily caps in money. A refusal sends nothing to Google.
// Its text is ours and plain, because the runtime shows a text/plain refusal as written, up to 300 characters.
import { addressOf, costOf, dayOf, highestCost, hold, nano, settle, tokensOf } from "./money.js";
import { providerBody, readBody, relay } from "./wire.js";

const PROVIDER = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const OWN_KEY = "add your own key in ⚙ AI model settings.";
const SAY = {
  off: [503, `The free model is off at the moment. To use the assistant, ${OWN_KEY}`],
  origin: [403, "This model is only for Oja's own page."],
  key: [400, "The free model takes no key. Your key belongs only with your own AI provider."],
  path: [404, "There is no such address here."],
  method: [405, "Use POST."],
  rate: [429, `Too many messages in a minute on the free model. Wait a minute, or ${OWN_KEY}`],
  long: [413, `This chat has grown too long for the free model. Start a New chat, or ${OWN_KEY}`],
  body: [400, "The free model can't take this request."],
  cap: [429, `Today's free allowance is used up. It starts again at 00:00 UTC. To go on now, ${OWN_KEY}`],
  busy: [503, `The free model is busy right now. Wait about a minute and send your message again, or ${OWN_KEY}`],
  failed: [502, `The free model could not answer. Send your message again, or ${OWN_KEY}`],
};
const KEYS = ["authorization", "x-api-key", "x-goog-api-key"];
const BUSY = new Set([429, 503]);

/** The site's key goes to Google and nowhere else. A local run may name a model on the same computer. */
function providerUrl(env) {
  if (env.ENVIRONMENT !== "local" || !env.PROVIDER_URL) return PROVIDER;
  return ["127.0.0.1", "localhost"].includes(new URL(env.PROVIDER_URL).hostname) ? env.PROVIDER_URL : PROVIDER;
}

/** How long the provider asks to wait, at most 15 s: the visitor's message has 90 s for all its calls. */
function waitFor(response) {
  const seconds = response.headers.get("retry-after");
  return /^\d+$/.test(seconds ?? "") ? Math.min(Number(seconds) * 1000, 15_000) : 8000;
}

export async function handle(request, env, ctx, { fetch, sleep, now, log }) {
  const started = now(), { pathname } = new URL(request.url), site = nano(env.DAILY_USD), address = nano(env.ADDRESS_DAILY_USD);
  const open = site > 0 && address > 0 && [env.PROVIDER_KEY, env.IP_SALT, env.SITE_ORIGIN, env.DB, env.CALLS].every(Boolean);
  if (pathname === "/health" && request.method === "GET") return Response.json({ service: "oja-llm", environment: env.ENVIRONMENT, git: env.GIT_SHA, open }, { headers: { "cache-control": "no-store" } });

  const fromOja = !!env.SITE_ORIGIN && request.headers.get("origin") === env.SITE_ORIGIN;
  const headers = { "cache-control": "no-store", vary: "origin", ...(fromOja ? { "access-control-allow-origin": env.SITE_ORIGIN } : {}) };
  let waited = 0, provider;
  const note = (status, code, usage) => {
    const t = tokensOf(usage);
    log({ ts: new Date(started).toISOString(), env: env.ENVIRONMENT, git: env.GIT_SHA, status, code, ms: now() - started, waited_ms: waited, ...(provider ? { provider } : {}), ...(t ? { tokens_in: t.input, tokens_out: t.output, tokens_unlisted: t.unlisted, usd: costOf(usage) / 1e9 } : {}) });
  };
  const refuse = (code, more = {}) => {
    const [status, text] = SAY[code];
    note(status, code);
    return new Response(text, { status, headers: { ...headers, "content-type": "text/plain; charset=utf-8", ...more } });
  };

  if (request.method === "OPTIONS" && fromOja) return new Response(null, { status: 204, headers: { ...headers, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "7200" } });
  if (!open) return refuse("off");
  if (!fromOja) return refuse("origin");
  if (KEYS.some((name) => request.headers.has(name))) return refuse("key");
  if (pathname !== "/v1/chat/completions") return refuse("path");
  if (request.method !== "POST") return refuse("method", { allow: "POST" });

  const who = await addressOf(request, env, started);
  // Approximate and per location, so it only spares the database. If it fails, the caps still hold.
  const { success } = await env.CALLS.limit({ key: who }).catch(() => ({ success: true }));
  if (!success) return refuse("rate", { "retry-after": "60" });
  const text = await readBody(request);
  if (text === null) return refuse("long");
  let body;
  try { body = providerBody(text); } catch { return refuse("body"); }

  let id;
  try { id = await hold(env.DB, { day: dayOf(started), who, nusd: highestCost(new TextEncoder().encode(body).length), site, address }); } catch { return refuse("off"); } // no database, no spending
  if (!id) return refuse("cap");
  // If this fails the hold stands: the cap then counts more than was spent, never less.
  const pay = (nusd) => (nusd === null ? null : settle(env.DB, id, nusd).catch(() => {}));

  let answer = null;
  try {
    const call = () => fetch(providerUrl(env), { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.PROVIDER_KEY}` }, body, redirect: "manual" });
    answer = await call();
    if (BUSY.has(answer.status)) {
      waited = waitFor(answer);
      await answer.body?.cancel();
      await sleep(waited);
      answer = await call();
    }
    provider = answer.status;
  } catch { return refuse("failed"); } // it may have been billed, so the hold stands
  if (!answer.ok || !answer.body || !/^text\/event-stream\b/.test(answer.headers.get("content-type") ?? "")) {
    await answer.body?.cancel();
    if (!answer.ok) await pay(0);
    return refuse(BUSY.has(answer.status) ? "busy" : "failed");
  }

  let ended;
  ctx.waitUntil(new Promise((resolve) => { ended = resolve; }).then(async (usage) => {
    note(200, usage ? "ok" : "uncounted", usage);
    await pay(costOf(usage));
  }));
  return new Response(relay(answer.body, ended), { headers: { ...headers, "content-type": "text/event-stream; charset=utf-8" } });
}
