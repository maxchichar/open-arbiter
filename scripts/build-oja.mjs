// Build Oja for one environment (P1.1 AC-1.5):
//   npm run build:oja -- <staging|production> [--out <dir>]      (default dist/oja-<env>/)
//
// sites/oja/ stays the local-development site: a loopback arbiter and no pinned keys. Each deployed
// environment's arbiter URL and pinned public keys live in sites/oja/environments.json. The build
// copies the site, then sets that URL and those keys in js/config.js, agent-manifest.json
// "open_arbiter", the "Prices by OpenArbiter" badge's link in index.html and every _headers
// connect-src (replacing the local arbiter origin), and finally
// runs the same tripwire on the output. It also sets js/config.js BRIDGE_CALLERS, the storefronts
// that may call verify_receipt through the bridge, from the environment's bridge_callers, and
// NEGOTIATIONS_PER_ITEM_PER_DAY, the daily cap the assistant is told, from the arbiter's own
// configuration (arbiter/wrangler.toml). It refuses an environment without a URL or keys, a URL
// that is not public https, private key fields, a kid that is not its key's thumbprint, and a kid
// that appears in both environments (staging keys never verify production receipts, invariant 12).
// free_model is the origin of the environment's free model (llm-proxy/, P5.7), or null for none. With one, the manifest
// says that the site pays for the default router, and the pages with the chat may call it.
import { readFileSync, writeFileSync, cpSync, existsSync, rmSync, mkdtempSync, renameSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join, resolve, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { keyId, retiredAtMs } from "../arbiter/src/crypto.js";
import { mandateCap } from "../arbiter/src/quota.js";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(REPO, "sites", "oja");
const ENVS = ["staging", "production"];
const ARBITER_TOML = join(REPO, "arbiter", "wrangler.toml");
const MARKER = ".oja-build";
const PAGE_RULES = ["/", "/index.html", "/vendor", "/vendor.html", "/bridge/*"];
const CHAT_RULES = ["/", "/index.html"];
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** Top-level entries of sites/oja/ that are not part of the published site. Dotfiles are left out too. */
export const BUILD_EXCLUDES = ["tests", "environments.json", "wrangler.toml", ".wrangler", ".dev.vars"];

/** The "Prices by OpenArbiter" badge's address: the arbiter's own public page. */
const BADGE = /<a class="arbiter-badge" href="([^"]*)">/;

const fail = (msg) => { throw new Error(msg); };

/** Structural checks on environments.json. Throws with the reason. */
export function validateEnvironments(envs) {
  if (!envs || typeof envs !== "object") fail("environments.json: not an object");
  if (!isDeepStrictEqual(Object.keys(envs).sort(), [...ENVS].sort())) fail(`environments.json: needs exactly ${ENVS.join(" and ")}`);
  const owner = new Map();
  for (const name of ENVS) {
    const env = envs[name];
    if (!isDeepStrictEqual(Object.keys(env ?? {}).sort(), ["arbiter_url", "bridge_callers", "free_model", "keys"])) fail(`${name}: needs exactly arbiter_url, free_model, bridge_callers and keys`);
    validateBridgeCallers(name, env.bridge_callers);
    if (env.arbiter_url !== null) {
      let u;
      try { u = new URL(env.arbiter_url); } catch { fail(`${name}: arbiter_url is not a URL`); }
      if (u.protocol !== "https:") fail(`${name}: arbiter_url must be https`);
      if (LOOPBACK.test(u.hostname)) fail(`${name}: arbiter_url must not be loopback`);
      if (u.username || u.password || u.search || u.hash || u.pathname !== "/") fail(`${name}: arbiter_url must be a bare origin`);
      if (env.arbiter_url !== u.origin) fail(`${name}: arbiter_url must be written as its origin (${u.origin})`);
    }
    validateFreeModel(name, env, owner);
    if (!Array.isArray(env.keys)) fail(`${name}: keys must be a list`);
    for (const k of env.keys) {
      const { retired_at, ...fields } = k ?? {};
      if (!isDeepStrictEqual(Object.keys(fields).sort(), ["crv", "kid", "kty", "x", "y"])) fail(`${name}: a key must have exactly kid, kty, crv, x, y (public fields only), and retired_at once retired`);
      if ("retired_at" in k && !(retiredAtMs(retired_at) > 0)) fail(`${name}: retired_at must look like 2026-12-20T18:00:00Z`);
      if (k.kty !== "EC" || k.crv !== "P-256") fail(`${name}: a key must be EC P-256`);
      for (const f of ["kid", "x", "y"]) if (typeof k[f] !== "string" || !k[f]) fail(`${name}: key field ${f} must be a string`);
      if (owner.get(k.kid) === name) fail(`${name}: duplicate key kid ${k.kid}`);
      if (owner.has(k.kid)) fail(`key kid ${k.kid} is pinned in both staging and production`);
      owner.set(k.kid, name);
    }
    if (env.keys.length && env.keys.every((k) => "retired_at" in k)) fail(`${name}: needs a key that is not retired`);
  }
}

/**
 * The storefronts that may call verify_receipt through the bridge (S1-5): exact public https origins,
 * each listed once, never "*" (agentic-web linking.md, "Share reads").
 */
function validateBridgeCallers(name, callers) {
  if (!Array.isArray(callers)) fail(`${name}: bridge_callers must be a list`);
  if (new Set(callers).size !== callers.length) fail(`${name}: bridge_callers lists an origin twice`);
  for (const c of callers) {
    let u;
    try { u = new URL(c); } catch { fail(`${name}: bridge_callers entry ${JSON.stringify(c)} is not a URL`); }
    if (u.protocol !== "https:") fail(`${name}: bridge_callers entry ${c} must be https`);
    if (LOOPBACK.test(u.hostname)) fail(`${name}: bridge_callers entry ${c} must not be loopback`);
    if (c !== u.origin) fail(`${name}: bridge_callers entry ${c} must be an exact origin (${u.origin})`);
  }
}

/** The free model's own Worker: null, or a bare public https origin that isn't the arbiter's or the other environment's. */
function validateFreeModel(name, { free_model: free, arbiter_url: arbiter }, owner) {
  if (free === null) return;
  let u;
  try { u = new URL(free); } catch { fail(`${name}: free_model is not a URL`); }
  if (u.protocol !== "https:" || LOOPBACK.test(u.hostname) || free !== u.origin) fail(`${name}: free_model must be a public https origin`);
  if (free === arbiter || owner.has(free)) fail(`${name}: free_model must be a Worker of its own`);
  owner.set(free, name);
}

/** Each kid must be the thumbprint of its key, as the arbiter computes it. */
export async function verifyKids(envs) {
  for (const name of ENVS) {
    for (const k of envs[name].keys) {
      const want = await keyId({ kty: k.kty, crv: k.crv, x: k.x, y: k.y });
      if (k.kid !== want) fail(`${name}: kid ${k.kid} is not this key's thumbprint (${want})`);
    }
  }
}

const sourceArbiterOrigin = () => {
  const m = readFileSync(join(SITE, "js", "config.js"), "utf8").match(/^export const DEFAULT_ARBITER_URL = "([^"]*)";$/m);
  if (!m) fail("sites/oja/js/config.js: DEFAULT_ARBITER_URL line not found");
  return new URL(m[1]).origin;
};

function replaceOnce(text, re, replacement, what) {
  const n = (text.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) || []).length;
  if (n !== 1) fail(`${what}: expected exactly one match, found ${n}`);
  return text.replace(re, replacement);
}

/** Parse a _headers file into { rule: { header: value } } (same format as tests/csp.test.mjs). */
export function parseHeaders(text) {
  const rules = {};
  let current = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { current = rules[line.trim()] = {}; continue; }
    const i = line.indexOf(":");
    current[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return rules;
}
/** A CSP as { directive: [values] }. */
export const directives = (csp) => Object.fromEntries(csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
  const [n, ...values] = d.split(/\s+/);
  return [n, values];
}));
const connectSrc = (csp) => (csp.split(";").map((d) => d.trim().split(/\s+/)).find(([n]) => n === "connect-src") || []).slice(1);

/**
 * Make a built site offer the free model at this origin: the manifest's default router is the one the site pays for, and
 * the pages with the chat may call it. A visitor's own key still goes to byok_router (runtime/engine.js, selectTopRouter).
 */
export function offerFreeModel(dir, origin) {
  const manifestPath = join(dir, "agent-manifest.json"), manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.llm_router = { ...manifest.llm_router, base_url: `${origin}/v1`, publisher_funded: true };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  let rule = "", added = 0;
  const headersPath = join(dir, "_headers"), headers = readFileSync(headersPath, "utf8").split("\n").map((line) => {
    if (/^[^\s#]/.test(line)) rule = line.trim();
    if (!CHAT_RULES.includes(rule) || !/^\s+Content-Security-Policy:/i.test(line)) return line;
    return line.replace("connect-src 'self'", () => (added++, `connect-src 'self' ${origin}`));
  }).join("\n");
  if (added !== CHAT_RULES.length) fail(`_headers: the free model was added to ${added} policies, expected ${CHAT_RULES.length}`);
  writeFileSync(headersPath, headers);
}

/** The manifest and every policy agree on the free model, or on there being none. */
function checkFreeModel(manifest, rules, free) {
  const { base_url, publisher_funded: funded, byok_router: byok } = manifest.llm_router;
  if (free ? base_url !== `${free}/v1` || funded !== true || byok === base_url : funded !== undefined) fail("agent-manifest.json: llm_router differs from the free model in environments.json");
  for (const rule of PAGE_RULES) {
    const named = connectSrc(rules[rule]?.["content-security-policy"] ?? "").filter((o) => /^https:\/\/oja-llm\b/.test(o) || o === free);
    if (!isDeepStrictEqual(named, free && CHAT_RULES.includes(rule) ? [free] : [])) fail(`_headers ${rule}: connect-src disagrees with the free model in environments.json`);
  }
}

/** The daily cap this environment's arbiter enforces, read as wrangler and the Worker read it. */
async function dailyCap(name, configPath) {
  const { unstable_readConfig } = await import("wrangler"); // only a build needs it; other scripts import this file
  return mandateCap(unstable_readConfig({ config: configPath, env: name }, { hideWarnings: true }).vars);
}

/**
 * The tripwire on a built site: the arbiter URL and keys agree in config.js, the manifest and the CSP,
 * and the daily cap in config.js is the arbiter's when `cap` is given.
 */
export function checkBuiltSite(dir, env, cap) {
  const config = readFileSync(join(dir, "js", "config.js"), "utf8");
  const url = config.match(/^export const DEFAULT_ARBITER_URL = "([^"]*)";$/m)?.[1];
  const keysText = config.match(/^export const ARBITER_KEYS = (\[[\s\S]*?\]);$/m)?.[1];
  if (url !== env.arbiter_url) fail(`config.js: DEFAULT_ARBITER_URL is ${url}, expected ${env.arbiter_url}`);
  if (!keysText || !isDeepStrictEqual(JSON.parse(keysText), env.keys)) fail("config.js: ARBITER_KEYS differs from environments.json");
  if (!env.keys.length) fail("config.js: a public arbiter needs a pinned key");
  const callersText = config.match(/^export const BRIDGE_CALLERS = (\[[\s\S]*?\]);$/m)?.[1];
  if (!callersText || !isDeepStrictEqual(JSON.parse(callersText), env.bridge_callers)) fail("config.js: BRIDGE_CALLERS differs from environments.json bridge_callers");
  const told = config.match(/^export const NEGOTIATIONS_PER_ITEM_PER_DAY = (\d+);$/m)?.[1];
  if (!told || (cap !== undefined && Number(told) !== cap)) fail(`config.js: NEGOTIATIONS_PER_ITEM_PER_DAY is ${told}, the arbiter's cap is ${cap}`);
  const manifest = JSON.parse(readFileSync(join(dir, "agent-manifest.json"), "utf8"));
  if (!isDeepStrictEqual(manifest.open_arbiter, { url: env.arbiter_url, keys: env.keys })) fail("agent-manifest.json: open_arbiter differs from config.js");
  const origin = new URL(env.arbiter_url).origin;
  const badge = readFileSync(join(dir, "index.html"), "utf8").match(BADGE)?.[1];
  if (badge !== `${origin}/`) fail(`index.html: the OpenArbiter badge leads to ${badge}, expected ${origin}/`);
  const rules = parseHeaders(readFileSync(join(dir, "_headers"), "utf8"));
  checkFreeModel(manifest, rules, env.free_model ?? null);
  for (const r of PAGE_RULES) {
    const csp = rules[r]?.["content-security-policy"];
    if (!csp || !connectSrc(csp).includes(origin)) fail(`_headers ${r}: connect-src lacks the arbiter ${origin}`);
  }
  for (const [r, h] of Object.entries(rules)) {
    const bad = connectSrc(h["content-security-policy"] || "").filter((t) => { try { return LOOPBACK.test(new URL(t).hostname); } catch { return false; } });
    if (bad.length) fail(`_headers ${r}: connect-src allows loopback ${bad.join(" ")}`);
  }
}

/** Build one environment into outDir. Writes nothing unless the environment is valid and configured. */
export async function buildOja(name, { environments, outDir, arbiterToml = ARBITER_TOML } = {}) {
  if (!ENVS.includes(name)) fail(`name an environment: ${ENVS.join("|")}`);
  const envs = environments ?? JSON.parse(readFileSync(join(SITE, "environments.json"), "utf8"));
  validateEnvironments(envs);
  await verifyKids(envs);
  const env = envs[name];
  if (!env.arbiter_url || !env.keys.length) fail(`${name} is not configured: set arbiter_url and keys in sites/oja/environments.json`);
  const cap = await dailyCap(name, arbiterToml);
  const out = resolve(outDir ?? join(REPO, "dist", `oja-${name}`));
  if (out === SITE || !relative(SITE, out).startsWith("..")) fail("the output must be outside sites/oja");
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, MARKER))) fail(`${out} exists and is not an Oja build; not replacing it`);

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
    const from = sourceArbiterOrigin(), to = new URL(env.arbiter_url).origin;
    const configPath = join(tmp, "js", "config.js");
    let config = readFileSync(configPath, "utf8");
    config = replaceOnce(config, /^export const DEFAULT_ARBITER_URL = "[^"]*";$/m, `export const DEFAULT_ARBITER_URL = ${JSON.stringify(env.arbiter_url)};`, "config.js DEFAULT_ARBITER_URL");
    config = replaceOnce(config, /^export const ARBITER_KEYS = \[\];$/m, `export const ARBITER_KEYS = ${JSON.stringify(env.keys, null, 2)};`, "config.js ARBITER_KEYS");
    config = replaceOnce(config, /^export const BRIDGE_CALLERS = \[[^\]\n]*\];$/m, `export const BRIDGE_CALLERS = ${JSON.stringify(env.bridge_callers)};`, "config.js BRIDGE_CALLERS");
    config = replaceOnce(config, /^export const NEGOTIATIONS_PER_ITEM_PER_DAY = \d+;$/m, `export const NEGOTIATIONS_PER_ITEM_PER_DAY = ${cap};`, "config.js NEGOTIATIONS_PER_ITEM_PER_DAY");
    writeFileSync(configPath, config);

    const manifestPath = join(tmp, "agent-manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.open_arbiter = { url: env.arbiter_url, keys: env.keys };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const indexPath = join(tmp, "index.html");
    writeFileSync(indexPath, replaceOnce(readFileSync(indexPath, "utf8"), BADGE, `<a class="arbiter-badge" href="${to}/">`, "index.html OpenArbiter badge"));

    const headersPath = join(tmp, "_headers");
    let swapped = 0;
    const headers = readFileSync(headersPath, "utf8").split("\n").map((line) => {
      if (line.trim().startsWith("#")) return line;
      return line.replace(/connect-src([^;]*)/, (_, v) => `connect-src${v.split(" ").map((t) => (t === from ? (swapped++, to) : t)).join(" ")}`);
    }).join("\n");
    if (swapped < PAGE_RULES.length) fail(`_headers: the local arbiter ${from} was in ${swapped} connect-src directives, expected at least ${PAGE_RULES.length}`);
    writeFileSync(headersPath, headers);

    if (env.free_model) offerFreeModel(tmp, env.free_model);

    writeFileSync(join(tmp, MARKER), `${name}\n`);
    writeFileSync(join(tmp, ".assetsignore"), `${MARKER}\n`); // wrangler itself leaves out _headers and .assetsignore
    checkBuiltSite(tmp, env, cap);
    rmSync(out, { recursive: true, force: true });
    renameSync(tmp, out);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, ...rest] = process.argv.slice(2);
  const outDir = rest[0] === "--out" && rest.length === 2 ? rest[1] : rest.length ? null : undefined;
  if (outDir === null) { process.stderr.write("usage: npm run build:oja -- <staging|production> [--out <dir>]\n"); process.exit(2); }
  try {
    const dir = await buildOja(name, { outDir }), { hashFiles } = await import("./hashed.mjs");
    process.stdout.write(`${dir}: its pages' files are in ${hashFiles(dir, "oja")}\n`);
  } catch (e) {
    process.stderr.write(`build:oja: ${e.message}\n`);
    process.exit(2);
  }
}
