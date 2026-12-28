// P1.4a: Oja is an assets-only Worker per environment, its deploy names an environment and an
// account, the build ships nothing it should not, and check-headers compares what is served.
import "../../../arbiter/test/isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";
import { buildOja } from "../../../scripts/build-oja.mjs";
import { deployOjaArgs } from "../../../scripts/deploy-oja.mjs";
import { checkHeaders, expectedHeaders } from "../../../scripts/check-headers.mjs";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const CONFIG = join(REPO, "sites/oja/wrangler.toml");
const read = (env) => unstable_readConfig({ config: CONFIG, env }, { hideWarnings: true });
const ACCOUNT = { CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef" };
const GIT = { sha: "a".repeat(40), dirty: false };

for (const env of ["staging", "production"]) {
  test(`AC-4.1 [env.${env}] is an assets-only Worker serving that environment's build`, () => {
    const c = read(env);
    assert.equal(c.name, `oja-${env}`);
    assert.equal(c.main, undefined, "no Worker code: _headers does not apply to a Worker's own responses");
    assert.equal(resolve(join(REPO, "sites/oja"), c.assets.directory), join(REPO, "dist", `oja-${env}`));
    assert.equal(c.assets.html_handling, undefined, "default html_handling");
    assert.equal(c.workers_dev, true);
    assert.equal(c.preview_urls, false);
    assert.deepEqual([c.d1_databases, c.kv_namespaces], [[], []], "no bindings");
  });
}

test("the top level has no assets and no workers.dev route, so a bare deploy publishes nothing", () => {
  const c = read(undefined);
  assert.equal(c.assets, undefined);
  assert.equal(c.workers_dev, false);
});

test("the build marker is kept out of the upload by .assetsignore", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "oja-deploy-")), "staging");
  await buildOja("staging", { outDir: out });
  assert.deepEqual(readFileSync(join(out, ".assetsignore"), "utf8").trim().split("\n"), [".oja-build"]);
});

test("deploy:oja refuses without an environment, an explicit account, or a production confirmation", () => {
  assert.throws(() => deployOjaArgs([], ACCOUNT, GIT), /name an environment/);
  assert.throws(() => deployOjaArgs(["staging", "--force"], ACCOUNT, GIT), /unknown argument/);
  assert.throws(() => deployOjaArgs(["staging"], {}, GIT), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => deployOjaArgs(["production"], ACCOUNT, GIT), /--confirm-production/);
  assert.deepEqual(deployOjaArgs(["staging"], ACCOUNT, GIT), ["deploy", "--env", "staging", "--tag", "aaaaaaaaaaaa"]);
  assert.deepEqual(deployOjaArgs(["staging", "--dry-run"], {}, { ...GIT, dirty: true }), ["deploy", "--env", "staging", "--dry-run", "--tag", "aaaaaaaaaaaa-dirty"]);
  assert.deepEqual(deployOjaArgs(["staging", "--files"], ACCOUNT, GIT), ["deploy", "--env", "staging", "--tag", "aaaaaaaaaaaa-files"], "the first step is marked in the list of versions: it is the one to roll back to");
  assert.throws(() => deployOjaArgs(["production", "--files"], ACCOUNT, GIT), /--confirm-production/);
});

const HEADERS = "/\n  Content-Security-Policy: default-src 'none'\n/bridge/*\n  X-A: 1\n";

test("expectedHeaders applies exact and wildcard rules", () => {
  assert.deepEqual(expectedHeaders(HEADERS, "/"), { "content-security-policy": "default-src 'none'" });
  assert.deepEqual(expectedHeaders(HEADERS, "/bridge/x.html"), { "x-a": "1" });
  assert.deepEqual(expectedHeaders(HEADERS, "/other"), {});
});

test("AC-4.2 checkHeaders passes on the served policy and fails on a missing one or a leaked file", async () => {
  let mode = "good";
  const server = createServer((req, res) => {
    if (req.url === "/" && mode !== "missing") res.setHeader("content-security-policy", "default-src 'none'");
    if (req.url === "/_headers" && mode !== "leak") res.statusCode = 404;
    res.end("x");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const run = () => checkHeaders(base, HEADERS, { paths: ["/"], absent: ["/_headers"] });
  try {
    assert.deepEqual((await run()).problems, []);
    mode = "missing";
    assert.match((await run()).problems.join(), /content-security-policy/);
    mode = "leak";
    assert.match((await run()).problems.join(), /_headers.*served/);
  } finally { server.close(); }
});
