// What a call costs, and the two daily caps. Amounts are whole nano-dollars (a billionth of a dollar), because a token
// costs less than a millionth of one. The database decides: see migrations/0000_spend.sql.

// gemini-3.5-flash-lite, paid tier, per token: $0.30 per million in, $2.50 per million out, thinking included
// (https://aistudio.google.com/docs/pricing, read 28 Dec 2026).
const IN = 300, OUT = 2500;
/** The highest output length of one call, thinking included. The runtime sends none. */
export const MAX_OUTPUT_TOKENS = 1024;

/** "0.20" as nano-dollars. Anything but a plain amount up to 99.99 is 0, which means off. */
export function nano(amount) {
  const m = typeof amount === "string" && /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(amount);
  return m ? (Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))) * 10_000_000 : 0;
}

/** The most a call can cost: no token is shorter than a byte. */
export const highestCost = (bytes) => bytes * IN + MAX_OUTPUT_TOKENS * OUT;

/** The tokens the provider reports, or null. Thinking may be missing from completion_tokens, but not from the total. */
export function tokensOf(usage) {
  const { prompt_tokens: input, completion_tokens: said, total_tokens: total = 0 } = usage ?? {};
  if (![input, said, total].every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  return { input, output: Math.max(said, total - input), unlisted: Math.max(0, total - input - said) };
}
export function costOf(usage) {
  const t = tokensOf(usage);
  return t && t.input * IN + t.output * OUT;
}

export const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

/** An IPv4 address, or an IPv6 /64: one household has a whole /64 to choose from. */
function network(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::").map((part) => (part ? part.split(":") : []));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail] : head;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** The address as the database knows it: a salted hash, another one every day. Only Cloudflare can set cf-connecting-ip. */
export async function addressOf(request, env, now) {
  const text = `${env.IP_SALT}:${dayOf(now)}:${network(request.headers.get("cf-connecting-ip") ?? "unknown")}`;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hold the money for one call. Its id, or null when a cap (site, address) leaves no room: then nothing is written. */
export async function hold(db, { day, who, nusd, site, address }) {
  const id = crypto.randomUUID();
  const { meta } = await db.prepare(`INSERT INTO calls (id, day, who, held_nusd) SELECT ?1, ?2, ?3, ?4
    WHERE COALESCE((SELECT nusd FROM spend WHERE day = ?2 AND who = 'site'), 0) + ?4 <= ?5
      AND COALESCE((SELECT nusd FROM spend WHERE day = ?2 AND who = ?3), 0) + ?4 <= ?6`).bind(id, day, who, nusd, site, address).run();
  return meta.changes > 0 ? id : null;
}

/** Replace the hold by the cost. Only the first settlement counts. */
export const settle = (db, id, nusd) => db.prepare("UPDATE calls SET cost_nusd = ?2 WHERE id = ?1 AND cost_nusd IS NULL").bind(id, nusd).run();
