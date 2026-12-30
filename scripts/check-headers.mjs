// Compare what a deployed site serves with the _headers it was built with (P1.4a AC-4.2):
//   node scripts/check-headers.mjs https://oja-staging.<subdomain>.workers.dev dist/oja-staging/_headers
//   node scripts/check-headers.mjs https://tundolari-foodstuff-staging.pages.dev dist/tundolari-staging/_headers --site tundolari
//   node scripts/check-headers.mjs https://open-arbiter-staging.<subdomain>.workers.dev dist/arbiter-staging/_headers --site arbiter
// Redirects are not followed by fetch: the redirect itself is checked (307 from Workers assets, 308 from
// Pages), then its target. Files that must not be published have to be 404. After a deploy's first step (--files) the
// files that it left out, because they come with the page, have to be 404 too (firstStepRecord in hashed.mjs).
// Exits 1 on any problem, 2 on a usage error.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHeaders } from "./build-oja.mjs";
import { firstStepRecord } from "./hashed.mjs";

export const PATHS = ["/", "/index.html", "/vendor", "/vendor.html", "/agent-manifest.json", "/oja_market.network.json",
  "/links.json", "/agent-mcp.json", "/bridge/action-bridge.html", "/runtime/sandbox-worker.js", "/styles.css", "/assistant.css", "/brand/openarbiter-seal.svg",
  "/fonts/Bricolage.woff2", "/fonts/Bricolage-OFL.txt", "/fonts/Inter.woff2", "/fonts/Inter-OFL.txt"];
export const ABSENT = ["/_headers", "/.oja-build", "/.assetsignore", "/environments.json", "/wrangler.toml", "/tests/browser_check.py"];

/**
 * What to check for each site (Sprint 1 slice 4: the Tundolari storefront on Pages). dir: the built folder. Its pages'
 * files are in /v/<hash>/, one folder for each version that is kept (hashed.mjs), and each of them must be served.
 */
export function sitePaths(site, dir) {
  const { paths, ...rest } = plainPaths(site), under = site === "arbiter" ? "/ui/" : "/", at = dir && join(dir, under, "v");
  const folders = at && existsSync(at) ? readdirSync(at).sort().map((id) => `${under}v/${id}/`) : [];
  if (rest.page && dir && !existsSync(join(dir, rest.page.as))) rest.page = { ...rest.page, none: true }; // its files went first
  if (!folders.length) return { paths, ...rest };
  const later = leftOut(dir), kept = paths.filter((path) => !later.has(fileOf(path)));
  rest.later = paths.filter((path) => later.has(fileOf(path)));
  const moved = (path) => /\.(css|js|woff2)$|\/fonts\//.test(path), known = (path) => !dir || existsSync(join(dir, path));
  return {
    ...rest,
    paths: [...kept.filter((path) => !moved(path) || /^\/runtime\//.test(path)), ...folders.flatMap((folder) => paths.filter(moved).map((path) => folder + path.slice(under.length)))].filter((path) => !/\.(css|js|woff2|txt)$/.test(path) || known(path)),
  };
}

/** The file that answers at an address: a page's address has no .html. */
const fileOf = (path) => (path.endsWith("/") ? `${path}index.html` : /\.[a-z0-9]+$/.test(path) ? path : `${path}.html`);

/** The files that this build's first step left out, by its own record. One that the build has is not left out, whatever the record says. */
function leftOut(dir) {
  const at = firstStepRecord(dir);
  if (!existsSync(at)) return new Set();
  const { folder, left_out } = JSON.parse(readFileSync(at, "utf8"));
  if (!existsSync(join(dir, folder))) throw new Error(`${at} is about another build: build it again`);
  return new Set(left_out.filter((path) => !existsSync(join(dir, path))));
}

function plainPaths(site) {
  if (site === "oja") return { paths: PATHS, absent: ABSENT };
  if (site === "tundolari") {
    return {
      paths: ["/", "/index.html", "/agent-manifest.json", "/tundolari_shop.network.json", "/links.json", "/agent-mcp.json",
        "/.well-known/nsdeploy.json", "/bridge/action-bridge.html", "/runtime/sandbox-worker.js", "/styles.css", "/assistant.css", "/brand/openarbiter-seal.svg",
        "/fonts/Fraunces.woff2", "/fonts/Fraunces-OFL.txt", "/fonts/WorkSans.woff2", "/fonts/WorkSans-OFL.txt"],
      absent: ["/_headers", "/environments.json", "/tests/cross_site_check.py", "/tests/storefront.test.mjs", "/no-such-page"],
    };
  }
  // The arbiter's public page (Sprint 3): the root is the Worker's answer to a browser and must carry the files' headers.
  if (site === "arbiter") {
    return {
      paths: ["/ui/page.html", "/ui/page.js", "/ui/page.css", "/ui/verify.js", "/ui/deal.js", "/ui/mechanism.js", "/ui/name.js", "/ui/favicon.svg", "/ui/openarbiter-seal.svg", "/ui/openarbiter-seal-dark.svg", "/ui/fonts/Inter.woff2", "/ui/fonts/SpaceGrotesk.woff2"], page: { path: "/", as: "/ui/page.html" },
      absent: ["/_headers", "/ui/_headers", "/ui/", "/ui/page", "/index.html", "/wrangler.toml", "/src/index.js", "/public/ui/page.js"],
    };
  }
  throw new Error(`unknown site ${site}: oja|tundolari|arbiter`);
}

/** The headers _headers sets on a path: every matching rule, with a trailing * as a wildcard. */
export function expectedHeaders(text, path) {
  const out = {};
  for (const [rule, headers] of Object.entries(parseHeaders(text))) {
    if (rule.endsWith("*") ? path.startsWith(rule.slice(0, -1)) : path === rule) Object.assign(out, headers);
  }
  return out;
}

export async function checkHeaders(base, text, { paths = PATHS, absent = ABSENT, page = null, later = [] } = {}) {
  const problems = [], lines = [];
  const get = (path, headers = {}) => fetch(new URL(path, base), { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (page) {
    const shown = await get(page.path, { accept: "text/html" }), data = await get(page.path, { accept: "application/json" });
    if (page.none) {
      if (shown.status !== 200 || !/^application\/json/.test(shown.headers.get("content-type") ?? "")) problems.push(`${page.path} to a browser: ${shown.status} ${shown.headers.get("content-type")}, expected JSON: no page is published yet`);
    } else
    for (const [name, value] of Object.entries({ ...expectedHeaders(text, page.as), "content-type": "text/html; charset=utf-8", vary: "Accept" })) {
      if (shown.headers.get(name) !== value && !(name === "vary" && /(^|,\s*)accept(,|$)/i.test(shown.headers.get(name) ?? ""))) problems.push(`${page.path} to a browser: ${name} is ${JSON.stringify(shown.headers.get(name))}, expected ${JSON.stringify(value)}`);
    }
    if (shown.status !== 200) problems.push(`${page.path} to a browser: answered ${shown.status}`);
    if (data.status !== 200 || !/^application\/json/.test(data.headers.get("content-type") ?? "")) problems.push(`${page.path} to a program: ${data.status} ${data.headers.get("content-type")}, expected JSON`);
    lines.push(`${shown.status} ${page.path}: the page to a browser, ${data.headers.get("content-type")} to a program`);
  }
  const queue = [...paths], seen = new Set();
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const res = await get(path);
    const location = res.headers.get("location");
    const redirect = [301, 302, 307, 308].includes(res.status) && location;
    if (redirect) queue.push(new URL(location, base).pathname);
    else if (res.status !== 200) problems.push(`${path}: answered ${res.status}`);
    const want = expectedHeaders(text, path);
    for (const [name, value] of Object.entries(want)) {
      const got = res.headers.get(name);
      if (got !== value) problems.push(`${path} (${res.status}): ${name} is ${JSON.stringify(got)}, expected ${JSON.stringify(value)}`);
    }
    lines.push(`${res.status} ${path}${redirect ? ` -> ${location}` : ""}: ${Object.keys(want).join(", ") || "no rule"}`);
  }
  for (const path of later) {
    const { status } = await get(path);
    if (status !== 404) problems.push(`${path}: served (${status}), but this step leaves it out`);
    lines.push(`${status} ${path}: left out by this step, comes with the page`);
  }
  for (const path of absent) {
    const { status } = await get(path);
    if (status !== 404) problems.push(`${path}: served (${status}), must be 404`);
    lines.push(`${status} ${path}: must be absent`);
  }
  return { problems, lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, file, flag, site = "oja"] = process.argv.slice(2);
  if (!base || !file || (flag !== undefined && flag !== "--site")) { process.stderr.write("usage: check-headers.mjs <site url> <built _headers file> [--site oja|tundolari|arbiter]\n"); process.exit(2); }
  const { problems, lines } = await checkHeaders(base, readFileSync(file, "utf8"), sitePaths(site, dirname(file)));
  process.stdout.write(`${lines.join("\n")}\n`);
  for (const p of problems) process.stderr.write(`PROBLEM ${p}\n`);
  process.stdout.write(problems.length ? `check-headers: ${problems.length} problem(s)\n` : "check-headers: every rule is served\n");
  process.exit(problems.length ? 1 : 0);
}
