// P1.1 AC-1.3: no secret value is in the repository. The scanner is scripts/secret-scan.mjs; the
// pre-commit hook (.githooks/pre-commit) runs it on the staged content, and this test runs it on
// every tracked file, so CI (P1.3) runs it on every push too.
import "./isolate-git.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSecrets, redact, FORBIDDEN_PATHS, scanRepo, scanHistory } from "../../scripts/secret-scan.mjs";

const REPO = new URL("../../", import.meta.url).pathname;
// A fake private scalar: the right shape, not a key anyone uses.
const FAKE_D = "FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAK";
const FAKE_JWK = `{"kty":"EC","crv":"P-256","x":"a","y":"b","d":"${FAKE_D}"}`;

// Google's shapes, made up and put together here, so that no file holds one. The older kind has 39 characters; how long the newer
// kind ("auth key") is, Google doesn't say.
const TAIL = "FAKEfake0123456789-_FAKEfake0123456", GOOGLE = "AI" + "za" + TAIL, GOOGLE_AUTH = "A" + "Q.Fk0" + "FAKEfake_-".repeat(4);
const KEY_ID = "0123456789abcdef".repeat(3).slice(0, 40), PEM_BODY = "FAKEbody".repeat(12), PEM = ["-----BEGIN PRIVATE ", "KEY-----\n", PEM_BODY, "\n-----END PRIVATE ", "KEY-----\n"].join("");
/** A service account's key file, as Google Cloud gives it. */
const ACCOUNT = { type: "service_account", project_id: "made-up", private_key_id: KEY_ID, private_key: PEM, client_email: "made-up@made-up.iam.gserviceaccount.com", client_id: "1" };
const ACCOUNT_FOUND = ["PEM private key", "Google service-account key"];

test("the detector finds secret shapes and ignores dev values", () => {
  assert.deepEqual(findSecrets(FAKE_JWK), ["private JWK (\"d\")"]);
  assert.equal(findSecrets("-----BEGIN PRIVATE KEY-----\nabc").length, 1);
  assert.equal(findSecrets("ADMIN_TOKEN=4f1c0a9e8b7d").length, 1);
  assert.equal(findSecrets("export BUYER_SALT='s3cr3t-salt'").length, 1);
  assert.equal(findSecrets("CLOUDFLARE_API_TOKEN=abcdefghijklmnopqrstuvwxyz0123456789ABCD").length, 2);
  assert.deepEqual(findSecrets("printf 'ADMIN_TOKEN=dev-admin-token\\nBUYER_SALT=dev\\nDEV=1\\n'"), []);
  assert.deepEqual(findSecrets("`ADMIN_TOKEN=${ADMIN}\\nBUYER_SALT=harness`"), []);
  assert.deepEqual(findSecrets('canonicalJson({ a: { d: [2] } }) // "d":[2'), []);
  assert.ok(FORBIDDEN_PATHS.some((r) => r.test("arbiter/.dev.vars")));
  assert.ok(FORBIDDEN_PATHS.some((r) => r.test("arbiter/.dev.vars.staging")));
  assert.ok(FORBIDDEN_PATHS.some((r) => r.test("keys/staging.jwk")));
  assert.ok(!FORBIDDEN_PATHS.some((r) => r.test("sites/oja/environments.json")));
});

test("redact removes every value and keeps the rest", () => {
  const text = `before ${FAKE_JWK} ADMIN_TOKEN=4f1c0a9e8b7d after`;
  const out = redact(text);
  assert.deepEqual(findSecrets(out), []);
  assert.ok(!out.includes(FAKE_D) && !out.includes("4f1c0a9e8b7d"));
  assert.match(out, /^before \{"kty":"EC","crv":"P-256","x":"a","y":"b","d":"\[REDACTED: private JWK \("d"\)\]"\} ADMIN_TOKEN=\[REDACTED: ADMIN_TOKEN assigned a value\] after$/);
});

test("Google API keys are found, wherever they stand", () => {
  for (const [kind, key] of [["older", GOOGLE], ["newer", GOOGLE_AUTH]]) {
    for (const [where, text] of Object.entries({
      alone: key, "in quotes": `const key = "${key}";`, "in JSON": JSON.stringify({ key }), "in a header": `x-goog-api-key: ${key}\r\n`, "in an address": `https://example.com/v1beta/models?key=${key}&alt=sse`,
      "in an encoded address": `next=%3Fkey%3D${key}%26alt`, "in a text inside JSON": JSON.stringify({ log: `line\n${key}\nline` }), "in colour": `\u001b[32m${key}\u001b[39m`, "at the end of a sentence": `The key is ${key}.`,
    })) {
      assert.deepEqual(findSecrets(text), ["Google API key"], `the ${kind} kind, ${where}`);
      assert.ok(!redact(text).includes(key.slice(8)), `the ${kind} kind, ${where}: redacted`);
    }
  }
});

test("a key given to one of our names for Google's key is found, whatever its shape", () => {
  for (const name of ["PROVIDER_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"]) {
    assert.deepEqual(findSecrets(`${name}=${"new-shape-".repeat(3)}`), [`${name} assigned a value`]);
    assert.deepEqual(findSecrets(`export ${name}='${GOOGLE}'`).sort(), ["Google API key", `${name} assigned a value`].sort());
    for (const fine of [`${name}=$KEY`, `${name}='\${key}'`, `wrangler secret put ${name} --env staging < $K/provider-key`]) assert.deepEqual(findSecrets(fine), [], fine);
  }
  assert.deepEqual(findSecrets('export const PROVIDER_KEY = "made-up-provider-key-0123456789";'), [], "the made-up key of the free model's tests");
});

test("what only looks like a Google key isn't reported", () => {
  for (const [what, text] of Object.entries({
    "too short": GOOGLE.slice(0, -1), "too long": `${GOOGLE}x`, "a placeholder": "AI" + "zaSy...", "a checksum of package-lock.json": `sha512-${"x".repeat(43)}${GOOGLE}${"y".repeat(8)}==`,
    "a link to an FAQ": `see FA${"Q.how-long-does-it-take-until-a-receipt-is-signed"}`, "a made-up short one": "A" + "Q.made-up_key-0123456789",
  })) assert.deepEqual(findSecrets(text), [], what);
});

test("a Google service account's key file is found, also in one line, inside another text, or without its private key", () => {
  const file = JSON.stringify(ACCOUNT, null, 2), inText = JSON.stringify({ GOOGLE_CREDENTIALS: JSON.stringify(ACCOUNT) });
  for (const [how, text] of Object.entries({ "as downloaded": file, "in one line": JSON.stringify(ACCOUNT), "inside JSON": inText, "in another order": JSON.stringify({ private_key: PEM, private_key_id: KEY_ID }) })) {
    assert.deepEqual(findSecrets(text), ACCOUNT_FOUND, how);
    const out = redact(text);
    assert.ok(!out.includes(KEY_ID) && !out.includes("FAKEbody"), `${how}: redacted`);
    assert.deepEqual(findSecrets(out), [], `${how}: nothing left to find`);
  }
  assert.ok(redact(file).includes('"client_email": "made-up@'), "the rest stays");
  assert.deepEqual(findSecrets(`"private_key_id": "${KEY_ID}"`), ["Google service-account key"]);
  assert.deepEqual(findSecrets(`private_key_id = '${KEY_ID}'`), ["Google service-account key"]);
  assert.deepEqual(findSecrets('"private_key_id": "KEY_ID", "private_key": "PRIVATE_KEY"'), [], "Google's own template");
  assert.deepEqual(findSecrets(`commit ${KEY_ID}`), [], "a commit's id");
});

test("two findings in the same place are redacted as one: nothing of the secret stays, and nothing else goes", () => {
  // assert.ok on purpose: a failed assert.equal would print the value.
  for (const name of ["PROVIDER_KEY", "GEMINI_API_KEY"]) for (const key of [GOOGLE, GOOGLE_AUTH]) assert.ok(/^\w+=\[REDACTED: [^\]]+\] and the rest$/.test(redact(`${name}=${key} and the rest`)), name);
  assert.ok(/^\w+=\[REDACTED: [^\]]+\] and the rest$/.test(redact(`CLOUDFLARE_API_TOKEN${"="}${"f".repeat(40)} and the rest`)), "the same for Cloudflare's");
  const begin = PEM.slice(0, PEM.indexOf("\n")), last = "the-last-line-of-the-key";
  for (const inner of [`ADMIN_TOKEN${"="}abc`, `PROVIDER_KEY${"="}abc`, `"private_key_id": "${KEY_ID}"`, GOOGLE]) assert.ok(redact(`before ${begin}\n${inner}\n${last}`) === "before [REDACTED: PEM private key]", "a secret inside a key that has no end");
});

test("no tracked file is a secret file or holds a secret value", () => {
  const { files, problems } = scanRepo({ cwd: REPO });
  assert.ok(files > 50, "git listed the repository");
  assert.deepEqual(problems, []);
});

/** A throwaway git repo with the real hook and scanner, hooks enabled the way `npm install` does. */
function hookRepo() {
  const dir = mkdtempSync(join(tmpdir(), "hook-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  g("init", "-q");
  g("config", "user.email", "test@example.invalid");
  g("config", "user.name", "test");
  mkdirSync(join(dir, ".githooks"));
  mkdirSync(join(dir, "scripts"));
  copyFileSync(join(REPO, ".githooks/pre-commit"), join(dir, ".githooks/pre-commit"));
  chmodSync(join(dir, ".githooks/pre-commit"), 0o755);
  copyFileSync(join(REPO, "scripts/secret-scan.mjs"), join(dir, "scripts/secret-scan.mjs"));
  g("config", "core.hooksPath", ".githooks");
  writeFileSync(join(dir, "README.md"), "ok\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  const commit = () => spawnSync("git", ["commit", "-q", "-m", "x"], { cwd: dir, encoding: "utf8" });
  return { dir, g, commit };
}

test("pre-commit hook: blocks a staged fake key, a forbidden file, and a staged secret fixed only in the work tree", () => {
  const { dir, g, commit } = hookRepo();
  writeFileSync(join(dir, "evidence.txt"), `output ${FAKE_JWK}\n`);
  g("add", "evidence.txt");
  let r = commit();
  assert.notEqual(r.status, 0, "commit must be blocked");
  assert.match(r.stderr, /evidence\.txt: private JWK/);
  assert.ok(!r.stderr.includes(FAKE_D), "the value is never printed");
  assert.equal(g("rev-list", "--count", "HEAD").trim(), "1", "nothing committed");

  writeFileSync(join(dir, "evidence.txt"), "clean now\n"); // fixed in the work tree, not re-staged
  r = commit();
  assert.notEqual(r.status, 0, "the staged content is what counts");

  g("rm", "-q", "-f", "--cached", "evidence.txt");
  writeFileSync(join(dir, "staging.jwk"), "{}");
  g("add", "staging.jwk");
  r = commit();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /staging\.jwk: must not be committed/);
});

test("pre-commit hook and history: Google's keys are blocked, and found in an old commit, without printing them", () => {
  const { dir, g, commit } = hookRepo();
  for (const [name, text, why] of [["notes.txt", `the key: ${GOOGLE}\n`, "Google API key"], ["new.txt", `the key: ${GOOGLE_AUTH}\n`, "Google API key"], ["made-up-0123456789ab.json", JSON.stringify(ACCOUNT, null, 2), "Google service-account key"]]) {
    writeFileSync(join(dir, name), text);
    g("add", name);
    const r = commit();
    assert.notEqual(r.status, 0, `${name} must be blocked`);
    assert.ok(r.stderr.includes(`${name}: ${why}`), name);
    for (const value of [GOOGLE, GOOGLE_AUTH, KEY_ID, "FAKEbody"]) assert.ok(!r.stderr.includes(value), "the value is never printed");
    g("rm", "-q", "-f", "--cached", name);
  }
  g("add", "notes.txt");
  g("commit", "-q", "--no-verify", "-m", "a mistake in the throwaway repository");
  g("rm", "-q", "--cached", "notes.txt");
  g("commit", "-q", "-m", "removed again");
  const { problems } = scanHistory({ cwd: dir });
  assert.equal(problems.length, 1);
  assert.ok(/^notes\.txt \(blob [0-9a-f]{12}, commit [0-9a-f]+\): Google API key$/.test(problems[0]), "the old commit is named, not the value");
});

test("pre-commit hook: a clean commit goes through", () => {
  const { dir, g, commit } = hookRepo();
  writeFileSync(join(dir, "notes.txt"), "ADMIN_TOKEN=dev-admin-token\n");
  g("add", "notes.txt");
  const r = commit();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(g("rev-list", "--count", "HEAD").trim(), "2");
});

test("the hook is versioned, executable, and npm install enables it", async () => {
  assert.ok(statSync(join(REPO, ".githooks/pre-commit")).mode & 0o111, "executable");
  const pkg = JSON.parse((await import("node:fs")).readFileSync(join(REPO, "package.json"), "utf8"));
  assert.match(pkg.scripts.prepare, /git config core\.hooksPath \.githooks/);
});
