// What passes through the proxy, in both directions: only fields that are named here.
import { MAX_OUTPUT_TOKENS } from "./money.js";

/** The model that Oja's network names, and the only one. Its prices are in money.js. */
export const MODEL = "gemini-3.5-flash-lite";
/** The largest request, in bytes. A call of a deal has about 8 KB. */
export const MAX_BYTES = 64 * 1024;

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const need = (ok) => { if (!ok) throw new TypeError("not a request of the runtime's"); };
/** The named fields that are there. */
const pick = (from, ...names) => Object.fromEntries(names.filter((n) => from[n] !== undefined).map((n) => [n, from[n]]));

/** The request's text, or null when it is longer than MAX_BYTES, whatever its headers say. */
export async function readBody(request) {
  const parts = [], reader = request.body?.getReader();
  let size = 0;
  for (let got; reader && !(got = await reader.read()).done;) {
    if ((size += got.value.byteLength) > MAX_BYTES) { await reader.cancel(); return null; }
    parts.push(got.value);
  }
  return new Blob(parts).text();
}

function toolCall(call) {
  need(isObject(call) && call.type === "function" && typeof call.function?.name === "string" && typeof call.function.arguments === "string");
  const signature = call.extra_content?.google?.thought_signature; // Gemini refuses the call without it
  return { ...pick(call, "id"), type: "function", function: pick(call.function, "name", "arguments"), ...(typeof signature === "string" ? { extra_content: { google: { thought_signature: signature } } } : {}) };
}

function message(m) {
  // Text only: a picture's address is short and its tokens are not, so the held money wouldn't cover it.
  need(isObject(m) && ["system", "user", "assistant", "tool"].includes(m.role) && (m.content == null || typeof m.content === "string"));
  need(m.tool_calls === undefined || Array.isArray(m.tool_calls));
  return { role: m.role, content: m.content ?? null, ...pick(m, "name", "tool_call_id"), ...(m.tool_calls ? { tool_calls: m.tool_calls.map(toolCall) } : {}) };
}

function tool(t) {
  need(isObject(t) && t.type === "function" && typeof t.function?.name === "string"); // the provider's own tools are billed apart
  return { type: "function", function: pick(t.function, "name", "description", "parameters") };
}

/** The provider's request for the runtime's. Throws a TypeError when it isn't one. */
export function providerBody(text) {
  let body;
  try { body = JSON.parse(text); } catch { need(false); }
  need(isObject(body) && body.model === MODEL && body.stream === true && Array.isArray(body.messages) && body.messages.length > 0);
  need(body.tools === undefined || Array.isArray(body.tools));
  return JSON.stringify({
    model: MODEL, messages: body.messages.map(message), ...(body.tools?.length ? { tools: body.tools.map(tool), tool_choice: "auto" } : {}),
    stream: true, stream_options: { include_usage: true }, max_tokens: MAX_OUTPUT_TOKENS,
  });
}

/** One line of the provider's answer as the visitor gets it, and its usage; null for a line that isn't passed on. */
function line(text) {
  if (!text.startsWith("data:")) return null;
  const data = text.slice(5).trim();
  if (data === "[DONE]") return { out: "data: [DONE]\n\n", complete: true };
  let chunk;
  try { chunk = JSON.parse(data); } catch { return null; }
  if (!isObject(chunk)) return null;
  if (chunk.error) throw new Error("the provider broke off");
  if (!Array.isArray(chunk.choices) && !isObject(chunk.usage)) return null;
  const usage = isObject(chunk.usage) ? pick(chunk.usage, "prompt_tokens", "completion_tokens", "total_tokens") : undefined;
  const choices = (chunk.choices ?? []).map((c) => ({ index: c?.index ?? 0, delta: pick(c?.delta ?? {}, "role", "content", "tool_calls"), ...pick(c ?? {}, "finish_reason") }));
  return { usage, out: `data: ${JSON.stringify({ object: "chat.completion.chunk", model: MODEL, choices, ...(usage ? { usage } : {}) })}\n\n` };
}

/**
 * The provider's stream, line by line. `ended` is called once: with the usage at [DONE], else with null (the provider
 * broke off or stopped before it, or the visitor left: a count seen until then may be an interim one). A broken answer ends in an error, so the chat doesn't take half
 * a reply for a whole one.
 */
export function relay(body, ended) {
  const reader = body.getReader(), decoder = new TextDecoder(), encoder = new TextEncoder();
  let rest = "", usage = null, over = false;
  const end = (value) => { if (!over) { over = true; ended(value); } };
  return new ReadableStream({
    async pull(controller) {
      try {
        for (let out = ""; !out;) {
          const { value, done } = await reader.read();
          const lines = (rest + (done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true }))).split("\n");
          rest = lines.pop();
          for (const got of lines.map((l) => line(l.trim()))) if (got) { out += got.out; usage = got.usage ?? usage; if (got.complete) end(usage); }
          if (out) controller.enqueue(encoder.encode(out));
          if (done) { end(null); controller.close(); return; }
        }
      } catch {
        end(null);
        reader.cancel().catch(() => {});
        controller.error(new Error("The answer broke off."));
      }
    },
    cancel(reason) { end(null); return reader.cancel(reason); },
  });
}
