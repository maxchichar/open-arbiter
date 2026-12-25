// Stands in for Cloudflare in front of a local site, for the load test and the sites' design checks: compresses text
// and sends the headers that the site's _headers file gives each path.
//   node design/tests/compress-proxy.mjs <target origin, or a site's folder> <port> [--headers <_headers file>] [--connect <origin>] [--plain]
// --connect adds one origin to connect-src (the scripted LLM). --plain doesn't compress (the load test's control).
// Brotli at quality 4: a server that compresses while answering uses a low level, so this is a little larger than
// the files compressed ahead of time at level 11, which design.test.mjs and page.test.mjs measure.
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { expectedHeaders } from "../../scripts/check-headers.mjs";

const [target, port, ...rest] = process.argv.slice(2);
const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : null);
const rules = option("--headers") ? readFileSync(option("--headers"), "utf8") : "";
const connect = option("--connect"), plain = rest.includes("--plain");
const TEXT = /^(text\/|application\/(json|javascript|manifest\+json|wasm)|image\/svg\+xml)/;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm" };

/** A static site's own file, from its folder. */
function file(req, answer) {
  const path = decodeURIComponent(req.url.split("?")[0]), at = resolve(join(target, path.endsWith("/") ? `${path}index.html` : path));
  let body = null;
  if (at.startsWith(resolve(target) + sep) && !/^\/(_headers|tests\/)/.test(path)) { try { body = readFileSync(at); } catch { /* 404 */ } }
  answer(body ? 200 : 404, { "content-type": body ? TYPES[extname(at)] ?? "application/octet-stream" : "text/plain" }, body ?? Buffer.from("not found"));
}

/** The answer of a running server, passed on uncompressed. */
function proxied(req, answer, fail) {
  const { hostname, port: to } = new URL(target);
  const headers = { ...req.headers, "accept-encoding": "identity" };
  const up = request({ hostname, port: to, path: req.url, method: req.method, headers }, (r) => {
    const chunks = [];
    r.on("data", (c) => chunks.push(c));
    r.on("end", () => answer(r.statusCode, r.headers, Buffer.concat(chunks)));
  });
  up.on("error", fail);
  req.pipe(up);
}

createServer((req, res) => {
  const answer = (status, headers, body) => {
    const out = { ...headers, ...expectedHeaders(rules, req.url.split("?")[0]) };
    if (connect && out["content-security-policy"]) out["content-security-policy"] = out["content-security-policy"].replace(/connect-src ([^;]*)/, `connect-src $1 ${connect}`);
    delete out["transfer-encoding"];
    if (!plain && body.length && TEXT.test(out["content-type"] ?? "") && /\bbr\b/.test(req.headers["accept-encoding"] ?? "")) {
      body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
      out["content-encoding"] = "br";
    }
    if (req.method !== "HEAD") out["content-length"] = body.length;
    res.writeHead(status, out);
    res.end(req.method === "HEAD" ? undefined : body);
  };
  if (!/^https?:/.test(target)) return file(req, answer);
  proxied(req, answer, (e) => { res.writeHead(502, { "content-type": "text/plain" }); res.end(e.message); });
}).listen(Number(port), "127.0.0.1", () => console.log(`compress-proxy: http://127.0.0.1:${port} -> ${target}`));
