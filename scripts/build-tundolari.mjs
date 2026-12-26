// Build the Tundolari storefront for one environment (Sprint 1 slice 4):
//   npm run build:tundolari -- <staging|production> [--out <dir>]      (default dist/tundolari-<env>/)
//
// sites/tundolari/ stays the local site, which asks Oja at http://127.0.0.1:8080. Each deployed
// environment's Cloudflare Pages project, its production-branch address and Oja's page there live in
// sites/tundolari/environments.json. The build copies the site and puts Oja's deployed origin wherever
// the local one was: js/config.js OJA_PAGE, the partner in the network (tools and link_labels), the
// manifest's allowed_peers, the page's Oja link and the _headers connect-src and frame-src. The network
// file is the build_network.mjs output from the .hocon; only the partner's origin changes, so the tool
// name (oja_market, from the URL's path) and the instructions stay right. Then it checks the output: no
// loopback address left, the runtime's validator accepts the network, and every place agrees.
// Oja's bridge_callers for the environment must be exactly this storefront's address (S1-5).
// The badge "Prices by OpenArbiter" links to the public page of the arbiter that Oja uses there
// (sites/oja/environments.json). It is only a link: the page's policy names no arbiter (S1-4).
import { readFileSync, writeFileSync, cpSync, existsSync, rmSync, mkdtempSync, renameSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { dirname, join, resolve, relative, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parseHeaders, directives } from "./build-oja.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(REPO, "sites", "tundolari");
const ENVS = ["staging", "production"];
const LOCAL_OJA = "http://127.0.0.1:8080";
const BADGE = /(<a class="arbiter-badge" href=")([^"]*)(">)/g;
const PAGE_RULES = ["/", "/index.html"];
const NETWORK = "tundolari_shop";
const FRONT = "tundolari_assistant";
const LOOPBACK = /127\.0\.0\.1|localhost|\[::1\]/;

/** Top-level entries of sites/tundolari/ that are not published. Dotfiles are left out too, but .well-known. */
export const BUILD_EXCLUDES = ["tests", "environments.json"];

const fail = (msg) => { throw new Error(msg); };

/**
 * Structural checks on sites/tundolari/environments.json. origin must be the project's own
 * production-branch address, https://<pages_project>.pages.dev: never a per-deploy <hash>.<project>
 * address or a branch alias. oja_page is Oja's https origin followed by "/", or null while the
 * environment is not configured.
 */
export function validateStorefrontEnvironments(envs) {
  if (!envs || typeof envs !== "object" || !isDeepStrictEqual(Object.keys(envs).sort(), [...ENVS].sort())) fail("environments.json: needs exactly staging and production");
  for (const name of ENVS) {
    const env = envs[name];
    if (!isDeepStrictEqual(Object.keys(env ?? {}).sort(), ["oja_page", "origin", "pages_project"])) fail(`${name}: needs exactly pages_project, origin and oja_page`);
    if (typeof env.pages_project !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/.test(env.pages_project)) fail(`${name}: pages_project must be a Pages project name (lower case, digits, hyphens)`);
    if (typeof env.origin !== "string" || !env.origin.startsWith("https://")) fail(`${name}: origin must be https`);
    if (env.origin !== `https://${env.pages_project}.pages.dev`) fail(`${name}: origin must be the project's production-branch address, https://${env.pages_project}.pages.dev`);
    if (env.oja_page !== null) {
      let u;
      try { u = new URL(env.oja_page); } catch { fail(`${name}: oja_page is not a URL`); }
      if (u.protocol !== "https:" || LOOPBACK.test(u.hostname) || env.oja_page !== `${u.origin}/`) fail(`${name}: oja_page must be Oja's public https origin followed by "/"`);
    }
  }
}

const textFiles = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === "runtime" ? [] : textFiles(p);
  return /\.(html|js|mjs|json|css|hocon|svg|md|txt)$|^_headers$/.test(n) ? [p] : [];
});

/** The tripwire on a built storefront: Oja's origin is the environment's in every place, nothing local is left. */
export async function checkBuiltStorefront(dir, env, arbiter) {
  const oja = new URL(env.oja_page).origin;
  for (const f of textFiles(dir)) {
    if (LOOPBACK.test(readFileSync(f, "utf8"))) fail(`${relative(dir, f)}: a loopback address is left`);
  }
  const config = readFileSync(join(dir, "js", "config.js"), "utf8");
  if (config.match(/^export const OJA_PAGE = "([^"]*)";$/m)?.[1] !== env.oja_page) fail("js/config.js: OJA_PAGE differs from environments.json");
  const net = JSON.parse(readFileSync(join(dir, `${NETWORK}.network.json`), "utf8"));
  const front = net.tools.find((t) => t.name === FRONT);
  const partner = `${oja}/oja_market`;
  if (!front || !isDeepStrictEqual(front.tools, ["website_get_shop_facts", partner])) fail(`network: ${FRONT} must list website_get_shop_facts and ${partner}`);
  if (!isDeepStrictEqual(Object.keys(net.link_labels ?? {}), [partner])) fail("network: link_labels must name only Oja");
  const { AgentNetwork, validateNetwork } = await import(pathToFileURL(join(dir, "runtime", "kernel.js")).href);
  const { errors } = validateNetwork(new AgentNetwork(net, NETWORK));
  if (errors.length) fail(`network: the runtime refuses it: ${errors.join("; ")}`);
  const manifest = JSON.parse(readFileSync(join(dir, "agent-manifest.json"), "utf8"));
  if (!isDeepStrictEqual(manifest.allowed_peers, [oja])) fail("agent-manifest.json: allowed_peers must be exactly Oja");
  if (manifest.peer_policy?.mode !== "closed") fail("agent-manifest.json: peer_policy must stay closed");
  if (!readFileSync(join(dir, "index.html"), "utf8").includes(`id="oja-link" href="${env.oja_page}"`)) fail("index.html: the Oja link differs from oja_page");
  const badges = [...readFileSync(join(dir, "index.html"), "utf8").matchAll(BADGE)].map((m) => m[2]);
  if (!isDeepStrictEqual(badges, [`${arbiter}/`])) fail(`index.html: the badge must lead to ${arbiter}/`);
  const rules = parseHeaders(readFileSync(join(dir, "_headers"), "utf8"));
  for (const r of PAGE_RULES) {
    const d = directives(rules[r]?.["content-security-policy"] ?? "");
    if (!isDeepStrictEqual(d["frame-src"], [oja])) fail(`_headers ${r}: frame-src must be exactly ${oja}`);
    if (!(d["connect-src"] ?? []).includes(oja)) fail(`_headers ${r}: connect-src lacks ${oja}`);
    if (Object.values(d).flat().includes(arbiter)) fail(`_headers ${r}: names the arbiter (S1-4)`);
  }
  if (!existsSync(join(dir, "404.html"))) fail("404.html is missing: Pages would answer every unknown path with index.html");
}

/** Build one environment into outDir. Writes nothing unless the environment is valid and configured. */
export async function buildTundolari(name, { environments, outDir } = {}) {
  if (!ENVS.includes(name)) fail(`name an environment: ${ENVS.join("|")}`);
  const envs = environments ?? JSON.parse(readFileSync(join(SITE, "environments.json"), "utf8"));
  validateStorefrontEnvironments(envs);
  const env = envs[name];
  if (env.oja_page === null) fail(`${name} is not configured: set oja_page in sites/tundolari/environments.json`);
  const out = resolve(outDir ?? join(REPO, "dist", `tundolari-${name}`));
  if (out === SITE || !relative(SITE, out).startsWith("..")) fail("the output must be outside sites/tundolari");
  // Pages uploads every file in the folder, so the build marker sits next to it, not in it.
  const marker = join(dirname(out), `.${basename(out)}.tundolari-build`);
  if (existsSync(out) && readdirSync(out).length && !existsSync(marker)) fail(`${out} exists and is not a storefront build; not replacing it`);

  mkdirSync(dirname(out), { recursive: true });
  const tmp = mkdtempSync(join(dirname(out), `.${basename(out)}-`));
  try {
    cpSync(SITE, tmp, {
      recursive: true,
      filter: (src) => {
        const rel = relative(SITE, src);
        if (rel === "") return true;
        const top = rel.split(/[\\/]/)[0];
        return !BUILD_EXCLUDES.includes(top) && !(top.startsWith(".") && top !== ".well-known");
      },
    });
    const oja = new URL(env.oja_page).origin;
    let swapped = 0;
    for (const f of textFiles(tmp)) {
      const text = readFileSync(f, "utf8");
      if (!text.includes(LOCAL_OJA)) continue;
      swapped += text.split(LOCAL_OJA).length - 1;
      writeFileSync(f, text.split(LOCAL_OJA).join(oja));
    }
    const arbiter = JSON.parse(readFileSync(join(REPO, "sites", "oja", "environments.json"), "utf8"))[name].arbiter_url;
    const page = join(tmp, "index.html");
    writeFileSync(page, readFileSync(page, "utf8").replace(BADGE, `$1${arbiter}/$3`));
    if (swapped < 8) fail(`only ${swapped} places named the local Oja; expected config, network, manifest, page and CSP`);
    await checkBuiltStorefront(tmp, env, arbiter);
    rmSync(out, { recursive: true, force: true });
    renameSync(tmp, out);
    writeFileSync(marker, `${name}\n`);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, ...rest] = process.argv.slice(2);
  const outDir = rest[0] === "--out" && rest.length === 2 ? rest[1] : rest.length ? null : undefined;
  if (outDir === null) { process.stderr.write("usage: npm run build:tundolari -- <staging|production> [--out <dir>]\n"); process.exit(2); }
  try {
    const dir = await buildTundolari(name, { outDir }), { hashFiles } = await import("./hashed.mjs");
    process.stdout.write(`${dir}: its pages' files are in ${hashFiles(dir, "tundolari")}\n`);
  } catch (e) {
    process.stderr.write(`build:tundolari: ${e.message}\n`);
    process.exit(2);
  }
}
