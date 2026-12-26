// Deploy the arbiter to one named environment (P1.1, ADR 0004):
//   npm run deploy:arbiter -- staging --files [--dry-run]     first: the new Worker with the page that is live now, and the new page's files
//   npm run deploy:arbiter -- staging [--dry-run]             then: the new page (scripts/hashed.mjs says why)
//   npm run deploy:arbiter -- production --confirm-production [--files] [--dry-run]
// Refuses without an environment: wrangler only warns when --env is missing and then deploys the
// top level, which is local development only. Refuses an environment whose D1 or KV ids are still
// placeholders. --confirm-production is a guard against slips, not an approval: production deploys
// still need the owner's approval at that step (plan approval A3) and follow docs/runbooks/deploy.md.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { unstable_readConfig } from "wrangler";
import { PAGE_HEADERS } from "../src/page.js";
import { hashFiles, prepare, readLive } from "../../scripts/hashed.mjs";

const ENVS = new Set(["staging", "production"]);
const ARBITER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: npm run deploy:arbiter -- <staging|production> [--files] [--dry-run] [--confirm-production]";

/** An all-zero id prefix marks a placeholder, e.g. 00000000-0000-0000-0000-00000000000a. */
const isPlaceholder = (id) => !id || /^0{8}-?0{4}-?0{4}-?0{4}-?0{10}[0-9a-f]{2}$|^0{30}[0-9a-f]{2}$/.test(id);

/** Reads arbiter/wrangler.toml through wrangler, so the check sees what a deploy would. */
export function tomlPlaceholders(configPath = join(ARBITER_DIR, "wrangler.toml")) {
  return {
    hasPlaceholderIds(env) {
      const c = unstable_readConfig({ config: configPath, env }, { hideWarnings: true });
      const ids = [...c.d1_databases.map((d) => d.database_id), ...c.kv_namespaces.map((k) => k.id)];
      return ids.length === 0 || ids.some(isPlaceholder);
    },
  };
}

/** The commit being deployed, from git: { sha, dirty }. */
export function gitState(cwd = ARBITER_DIR) {
  const run = (args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  const head = run(["rev-parse", "HEAD"]);
  if (head.status !== 0) throw new Error("cannot read the git commit (git rev-parse HEAD failed)");
  const status = run(["status", "--porcelain"]);
  return { sha: head.stdout.trim(), dirty: status.status !== 0 || status.stdout.trim() !== "" };
}

/**
 * The wrangler arguments for argv, or throws with the reason. Pure apart from `ids`. With `git`,
 * the commit goes into the Worker as GIT_SHA (/health, log lines) and as the version tag; a dirty
 * tree is marked "-dirty" rather than hidden (P1.6). `keysOf(env)` gives the environment's pinned keys: all
 * of them go to the Worker as ARBITER_VERIFY_KEYS, so either side of a rotation can come first (AC-4.12).
 */
export function deployArgs(argv, ids, git, keysOf = () => []) {
  const [env, ...flags] = argv;
  if (!ENVS.has(env)) throw new Error(`name an environment: staging|production (got ${JSON.stringify(env ?? null)})\n${USAGE}`);
  const known = new Set(["--files", "--dry-run", "--confirm-production"]);
  const unknown = flags.filter((f) => !known.has(f));
  if (unknown.length) throw new Error(`unknown argument(s): ${unknown.join(" ")} (staging|production only)\n${USAGE}`);
  const dryRun = flags.includes("--dry-run");
  if (env === "production" && !dryRun && !flags.includes("--confirm-production")) {
    throw new Error("a production deploy needs --confirm-production, and the owner's approval (docs/runbooks/deploy.md)");
  }
  if (!dryRun && ids.hasPlaceholderIds(env)) {
    throw new Error(`[env.${env}] in arbiter/wrangler.toml still has placeholder D1/KV ids: create the resources first (staging|production runbook)`);
  }
  const out = ["deploy", "--env", env, ...(dryRun ? ["--dry-run"] : [])];
  // `git` may be a function, read only after the arguments are valid (no git needed to refuse them).
  if (typeof git === "function") git = git();
  if (git) {
    if (!/^[0-9a-f]{40}$/.test(git.sha ?? "")) throw new Error(`not a git commit: ${JSON.stringify(git.sha)}`);
    const mark = git.dirty ? "-dirty" : "";
    out.push("--var", `GIT_SHA:${git.sha}${mark}`, "--tag", `${git.sha.slice(0, 12)}${mark}${flags.includes("--files") ? "-files" : ""}`);
  }
  const keys = keysOf(env);
  if (keys.length) out.push("--var", `ARBITER_VERIFY_KEYS:${JSON.stringify(keys)}`);
  return out;
}

/** One list of keys for both sides: what Oja pins is what the arbiter verifies with. Validated as in the Oja build. */
async function pinnedKeys() {
  const { validateEnvironments, verifyKids } = await import("../../scripts/build-oja.mjs");
  const envs = JSON.parse(readFileSync(join(ARBITER_DIR, "..", "sites", "oja", "environments.json"), "utf8"));
  validateEnvironments(envs);
  await verifyKids(envs);
  return (env) => envs[env].keys;
}

/** The public page's files for a deploy: arbiter/public/ itself is what local development serves. */
export function buildArbiter(out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(dirname(out), { recursive: true });
  cpSync(join(ARBITER_DIR, "public"), out, { recursive: true });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let args;
  try {
    const argv = process.argv.slice(2), [env] = argv;
    args = deployArgs(argv, tomlPlaceholders(), () => gitState(), await pinnedKeys());
    const origin = JSON.parse(readFileSync(join(ARBITER_DIR, "..", "sites", "oja", "environments.json"), "utf8"))[env].arbiter_url;
    const dir = buildArbiter(join(ARBITER_DIR, "..", "dist", `arbiter-${env}`)), folder = hashFiles(dir, "arbiter");
    const done = await prepare(dir, "arbiter", folder, argv.includes("--files") ? "files" : "page", (path) => readLive(origin, path),
      { policy: PAGE_HEADERS["content-security-policy"], check: !argv.includes("--dry-run") });
    process.stdout.write(`built ${dir}: ${done.said}\n`);
    args.push("--assets", dir);
  } catch (e) {
    process.stderr.write(`deploy:arbiter: ${e.message}\n`);
    process.exit(2);
  }
  const wrangler = join(ARBITER_DIR, "..", "node_modules", ".bin", "wrangler");
  const r = spawnSync(wrangler, args, { cwd: ARBITER_DIR, stdio: "inherit" });
  process.exit(r.status ?? 1);
}
