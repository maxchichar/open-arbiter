// The arbiter's public page (Sprint 3, ADR 0008): static files in arbiter/public/, shown at the root to a
// browser. Programs keep reading JSON there. The page is read-only and uses only public addresses.

/**
 * The page's policy: stricter than Oja's, since it needs no AI provider, frame or HTML write. No Trusted Types
 * policy is allowed at all, so any write of HTML fails. Cloudflare applies public/_headers to the files it
 * serves itself, but not to a Worker's answer, so the Worker sets these on the page (page.test.mjs keeps both equal).
 */
export const PAGE_HEADERS = Object.freeze({
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
});

/** The weight an Accept header gives a type named in full: 0 if absent, or if its q can't be read. */
function weight(accept, type) {
  for (const part of accept.toLowerCase().split(",")) {
    const [name, ...params] = part.split(";").map((s) => s.trim());
    if (name !== type) continue;
    const q = params.find((p) => p.startsWith("q="));
    return q === undefined ? 1 : /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(q.slice(2)) ? Number(q.slice(2)) : 0;
  }
  return 0;
}

/** Only a caller that names text/html, and doesn't prefer JSON, gets the page: browsers do, programs don't. */
export function wantsPage(accept) {
  const html = weight(accept ?? "", "text/html");
  return html > 0 && html >= weight(accept ?? "", "application/json");
}

/** The page, or null when its file can't be read; the caller then answers with the JSON. */
export async function page(req, env) {
  if (!env.ASSETS) return null;
  let file;
  try { file = await env.ASSETS.fetch(new Request(new URL("/ui/page.html", req.url))); } catch { return null; }
  if (file.status !== 200) return null;
  return new Response(req.method === "HEAD" ? null : file.body, {
    headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", vary: "Accept" },
  });
}
