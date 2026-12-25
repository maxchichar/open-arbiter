// Stands in for Cloudflare in front of a local site, for the load test and the sites' design checks: compresses text
// and sends the headers that the site's _headers file gives each path.
//   node design/tests/compress-proxy.mjs <target origin> <port> [--headers <_headers file>] [--connect <origin>] [--plain]
// --connect adds one origin to connect-src (the scripted LLM). --plain doesn't compress (the load test's control).
// Brotli at quality 4: a server that compresses while answering uses a low level, so this is a little larger than
// the files compressed ahead of time at level 11, which design.test.mjs and page.test.mjs measure.
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { expectedHeaders } from "../../scripts/check-headers.mjs";

const [target, port, ...rest] = process.argv.slice(2);
const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : null);
const rules = option("--headers") ? readFileSync(option("--headers"), "utf8") : "";
const connect = option("--connect"), plain = rest.includes("--plain");
const TEXT = /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg\+xml)/;

createServer((req, res) => {
  const { hostname, port: to } = new URL(target);
  const headers = { ...req.headers, "accept-encoding": "identity" };
  const up = request({ hostname, port: to, path: req.url, method: req.method, headers }, (r) => {
    const chunks = [];
    r.on("data", (c) => chunks.push(c));
    r.on("end", () => {
      let body = Buffer.concat(chunks);
      const out = { ...r.headers, ...expectedHeaders(rules, req.url.split("?")[0]) };
      if (connect && out["content-security-policy"]) out["content-security-policy"] = out["content-security-policy"].replace(/connect-src ([^;]*)/, `connect-src $1 ${connect}`);
      delete out["transfer-encoding"];
      if (!plain && body.length && TEXT.test(out["content-type"] ?? "") && /\bbr\b/.test(req.headers["accept-encoding"] ?? "")) {
        body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
        out["content-encoding"] = "br";
      }
      if (req.method !== "HEAD") out["content-length"] = body.length;
      res.writeHead(r.statusCode, out);
      res.end(req.method === "HEAD" ? undefined : body);
    });
  });
  up.on("error", (e) => { res.writeHead(502, { "content-type": "text/plain" }); res.end(e.message); });
  req.pipe(up);
}).listen(Number(port), "127.0.0.1", () => console.log(`compress-proxy: http://127.0.0.1:${port} -> ${target}`));
