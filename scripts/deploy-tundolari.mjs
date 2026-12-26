// Build the Tundolari storefront for one environment and deploy it to that environment's Cloudflare
// Pages project, on its production branch (Sprint 1 slice 4):
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run deploy:tundolari -- staging [--dry-run]
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run deploy:tundolari -- production --confirm-production [--dry-run]
// Always --branch main, the production branch the projects were created with, so the deployment is
// served at https://<project>.pages.dev: the one address Oja's bridge_callers may hold. --dry-run builds
// and prints the wrangler command without running it (wrangler pages deploy has no dry run).
// Needs the account id so a wrong login cannot publish elsewhere. --confirm-production is a guard
// against slips, not the owner's approval.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitState } from "../arbiter/scripts/deploy.mjs";
import { buildTundolari, validateStorefrontEnvironments } from "./build-tundolari.mjs";
import { hashFiles, prepare, readLive } from "./hashed.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: npm run deploy:tundolari -- <staging|production> [--files] [--dry-run] [--confirm-production]";

/** The environment, whether it is a dry run, and the wrangler arguments for argv; or throws with the reason. */
export function deployTundolariArgs(argv, env, git, envs) {
  const [name, ...flags] = argv;
  if (!["staging", "production"].includes(name)) throw new Error(`name an environment: staging|production\n${USAGE}`);
  const unknown = flags.filter((f) => !["--files", "--dry-run", "--confirm-production"].includes(f));
  if (unknown.length) throw new Error(`unknown argument(s): ${unknown.join(" ")}\n${USAGE}`);
  const dryRun = flags.includes("--dry-run");
  if (name === "production" && !dryRun && !flags.includes("--confirm-production")) {
    throw new Error("a production deploy needs --confirm-production, and the owner's approval");
  }
  if (!dryRun && !/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? "")) {
    throw new Error("set CLOUDFLARE_ACCOUNT_ID to the Open Arbiter account, so a wrong login cannot publish elsewhere");
  }
  validateStorefrontEnvironments(envs);
  const wrangler = ["pages", "deploy", join(REPO, "dist", `tundolari-${name}`), "--project-name", envs[name].pages_project,
    "--branch", "main", "--commit-hash", git.sha, `--commit-dirty=${git.dirty}`];
  return { name, dryRun, files: flags.includes("--files"), wrangler };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const envs = JSON.parse(readFileSync(join(REPO, "sites", "tundolari", "environments.json"), "utf8"));
    const { name, dryRun, files, wrangler } = deployTundolariArgs(process.argv.slice(2), process.env, gitState(), envs);
    const dir = await buildTundolari(name), folder = hashFiles(dir, "tundolari");
    const done = await prepare(dir, "tundolari", folder, files ? "files" : "page", (path) => readLive(envs[name].origin, path), { check: !dryRun });
    process.stdout.write(`built ${dir}: ${done.said}\n`);
    if (dryRun) {
      process.stdout.write(`dry run, not run: wrangler ${wrangler.join(" ")}\n`);
      process.exit(0);
    }
    const r = spawnSync(join(REPO, "node_modules", ".bin", "wrangler"), wrangler, { cwd: REPO, stdio: "inherit" });
    process.exit(r.status ?? 1);
  } catch (e) {
    process.stderr.write(`deploy:tundolari: ${e.message}\n`);
    process.exit(2);
  }
}
