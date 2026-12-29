// Sprint 1 slice 4: the storefront built and deployed per environment on Cloudflare Pages.
// sites/tundolari/ stays the local site (Oja on http://127.0.0.1:8080). sites/tundolari/environments.json
// holds each environment's Pages project, its production-branch address and Oja's page there;
// scripts/build-tundolari.mjs <env> writes dist/tundolari-<env>/ with Oja's deployed address in place of
// the local one everywhere (config, network, manifest, CSP, page link) and checks the result.
// Oja's bridge_callers for that environment must be exactly the storefront's address (S1-5): the
// production-branch pages.dev address only, never a per-deploy or branch-alias address.
import "../../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildTundolari, validateStorefrontEnvironments } from "../../../scripts/build-tundolari.mjs";
import { deployTundolariArgs } from "../../../scripts/deploy-tundolari.mjs";
import { parseHeaders, directives } from "../../../scripts/build-oja.mjs";
import { checkHeaders, sitePaths } from "../../../scripts/check-headers.mjs";
import { createServer } from "node:http";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const envs = () => JSON.parse(readFileSync(join(REPO, "sites/tundolari/environments.json"), "utf8"));
const oja = () => JSON.parse(readFileSync(join(REPO, "sites/oja/environments.json"), "utf8"));
const ACCOUNT = { CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef" };
const GIT = { sha: "b".repeat(40), dirty: false };
const STAGING = {
  pages_project: "tundolari-foodstuff-staging",
  origin: "https://tundolari-foodstuff-staging.pages.dev",
  oja_page: "https://oja-staging.openarbiter.workers.dev/",
};
const PRODUCTION = {
  pages_project: "tundolari-foodstuff",
  origin: "https://tundolari-foodstuff.pages.dev",
  oja_page: "https://oja-production.openarbiter.workers.dev/",
};
const tmp = () => join(mkdtempSync(join(tmpdir(), "tundolari-build-")), "out");

test("environments.json: each environment is its own Pages project, address and Oja page", () => {
  const e = envs();
  assert.deepEqual(e.staging, STAGING);
  assert.deepEqual(e.production, PRODUCTION);
  validateStorefrontEnvironments(e);
});

test("Oja's bridge_callers name exactly the same environment's storefront (S1-5)", () => {
  const e = envs(), o = oja();
  assert.deepEqual(o.staging.bridge_callers, [e.staging.origin]);
  assert.deepEqual(o.production.bridge_callers, ["https://tundolari-foodstuff.pages.dev"]);
  assert.deepEqual(o.production.bridge_callers, [e.production.origin]);
  assert.equal(new URL(e.staging.oja_page).origin, "https://oja-staging.openarbiter.workers.dev");
  assert.equal(new URL(e.production.oja_page).origin, "https://oja-production.openarbiter.workers.dev");
});

test("validation refuses anything but a project's own production-branch https address, and an Oja page that is not an origin", () => {
  const ok = { staging: { ...STAGING }, production: { pages_project: "p", origin: "https://p.pages.dev", oja_page: null } };
  validateStorefrontEnvironments(ok);
  const bad = [
    [{ origin: "http://tundolari-foodstuff-staging.pages.dev" }, /https/],
    [{ origin: "https://a1b2c3d4.tundolari-foodstuff-staging.pages.dev" }, /production-branch address/],
    [{ origin: "https://main.tundolari-foodstuff-staging.pages.dev" }, /production-branch address/],
    [{ origin: "https://tundolari-foodstuff-staging.pages.dev/" }, /production-branch address/],
    [{ origin: "https://localhost:8081" }, /production-branch address/],
    [{ pages_project: "Tundolari_Staging" }, /pages_project/],
    [{ oja_page: "https://oja-staging.openarbiter.workers.dev" }, /oja_page/],
    [{ oja_page: "https://oja-staging.openarbiter.workers.dev/shop/" }, /oja_page/],
    [{ oja_page: "http://127.0.0.1:8080/" }, /oja_page/],
  ];
  for (const [change, why] of bad) {
    assert.throws(() => validateStorefrontEnvironments({ ...ok, staging: { ...ok.staging, ...change } }), why, JSON.stringify(change));
  }
  assert.throws(() => validateStorefrontEnvironments({ staging: ok.staging }), /exactly staging and production/);
  assert.throws(() => validateStorefrontEnvironments({ ...ok, production: { ...ok.production, extra: 1 } }), /exactly/);
});

function files(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n === "runtime" ? [] : files(p)) : [p];
  });
}

test("the staging build puts Oja's staging address everywhere the local one was, and nothing local is left", async () => {
  const out = await buildTundolari("staging", { outDir: tmp() });
  const OJA = "https://oja-staging.openarbiter.workers.dev";
  const read = (p) => readFileSync(join(out, p), "utf8");
  for (const f of files(out)) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /127\.0\.0\.1|localhost/, `${relative(out, f)} still names a loopback address`);
  }
  assert.match(read("js/config.js"), /^export const OJA_PAGE = "https:\/\/oja-staging\.openarbiter\.workers\.dev\/";$/m);
  const net = JSON.parse(read("tundolari_shop.network.json"));
  const front = net.tools.find((t) => t.name === "tundolari_assistant");
  assert.deepEqual(front.tools, ["website_get_shop_facts", `${OJA}/oja_market`]);
  assert.deepEqual(net.link_labels, { [`${OJA}/oja_market`]: "Oja market" });
  const { AgentNetwork, validateNetwork } = await import("../runtime/kernel.js");
  assert.deepEqual(validateNetwork(new AgentNetwork(net, "tundolari_shop")).errors, []);
  const m = JSON.parse(read("agent-manifest.json"));
  assert.deepEqual(m.allowed_peers, [OJA]);
  assert.ok(read("index.html").includes(`id="oja-link" href="${OJA}/"`));
  const rules = parseHeaders(read("_headers"));
  for (const r of ["/", "/index.html"]) {
    const d = directives(rules[r]["content-security-policy"]);
    assert.deepEqual(d["frame-src"], [OJA], r);
    assert.ok(d["connect-src"].includes(OJA), r);
  }
  for (const gone of ["tests", "environments.json", "tundolari_shop.hocon.bak"]) assert.ok(!existsSync(join(out, gone)), gone);
  assert.ok(existsSync(join(out, "404.html")), "Pages needs a 404.html, or it answers unknown paths with index.html");
  assert.ok(existsSync(join(out, ".well-known/nsdeploy.json")));
  assert.deepEqual(readdirSync(join(out, "runtime")).sort(), readdirSync(join(REPO, "sites/tundolari/runtime")).sort());
});

test("the production build names only production's Oja; an environment with no Oja page is still refused", async () => {
  const out = await buildTundolari("production", { outDir: tmp() }); // runs the tripwire: config, network, manifest, link and CSP
  assert.match(readFileSync(join(out, "js/config.js"), "utf8"), /^export const OJA_PAGE = "https:\/\/oja-production\.openarbiter\.workers\.dev\/";$/m);
  for (const f of files(out)) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /127\.0\.0\.1|localhost|oja-staging|tundolari-foodstuff-staging/, `${relative(out, f)} names a local or staging address`);
  }
  const unset = { staging: STAGING, production: { ...PRODUCTION, oja_page: null } };
  await assert.rejects(() => buildTundolari("production", { environments: unset, outDir: tmp() }), /production is not configured/);
});

test("deploy:tundolari deploys to the project's production branch only, with an explicit account and a production guard", () => {
  assert.throws(() => deployTundolariArgs([], ACCOUNT, GIT, envs()), /name an environment/);
  assert.throws(() => deployTundolariArgs(["staging", "--branch", "x"], ACCOUNT, GIT, envs()), /unknown argument/);
  assert.throws(() => deployTundolariArgs(["staging"], {}, GIT, envs()), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => deployTundolariArgs(["production"], ACCOUNT, GIT, envs()), /--confirm-production/);
  assert.deepEqual(deployTundolariArgs(["staging"], ACCOUNT, GIT, envs()).wrangler,
    ["pages", "deploy", join(REPO, "dist/tundolari-staging"), "--project-name", "tundolari-foodstuff-staging", "--branch", "main", "--commit-hash", "b".repeat(40), "--commit-dirty=false"]);
  assert.equal(deployTundolariArgs(["staging"], ACCOUNT, GIT, envs()).files, false);
  assert.equal(deployTundolariArgs(["staging", "--files"], ACCOUNT, GIT, envs()).files, true);
  assert.throws(() => deployTundolariArgs(["production", "--files"], ACCOUNT, GIT, envs()), /--confirm-production/);
  const dry = deployTundolariArgs(["staging", "--dry-run"], {}, { ...GIT, dirty: true }, envs());
  assert.equal(dry.dryRun, true);
  assert.ok(dry.wrangler.includes("--commit-dirty=true"));
});

test("check-headers follows Pages' 308 redirects and knows each site's paths", async () => {
  const server = createServer((req, res) => {
    if (req.url === "/index.html") { res.writeHead(308, { location: "/" }); return res.end(); }
    if (req.url === "/") { res.writeHead(200, { "content-security-policy": "default-src 'none'" }); return res.end("ok"); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await checkHeaders(base, "/\n  Content-Security-Policy: default-src 'none'\n", { paths: ["/index.html"], absent: ["/environments.json"] });
    assert.deepEqual(r.problems, []);
    assert.match(r.lines.join("\n"), /308 \/index\.html -> \//);
  } finally { server.close(); }
  const t = sitePaths("tundolari");
  assert.ok(t.paths.includes("/tundolari_shop.network.json") && t.paths.includes("/.well-known/nsdeploy.json"));
  assert.ok(t.absent.includes("/environments.json") && t.absent.includes("/tests/cross_site_check.py"));
  assert.ok(sitePaths("oja").paths.includes("/vendor.html"));
});
