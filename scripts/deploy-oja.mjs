// Build Oja for one environment and deploy it as an assets-only Worker (P1.4a, ADR 0004):
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run deploy:oja -- staging [--dry-run]
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run deploy:oja -- production --confirm-production [--dry-run]
// Needs the account id because nothing else here would catch the wrong login: this Worker has no D1
// or KV id, so wrangler would create it in whichever account is logged in. --confirm-production is a
// guard against slips, not the owner's approval (A3).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitState } from "../arbiter/scripts/deploy.mjs";
import { buildOja } from "./build-oja.mjs";
import { hashFiles, prepare, readLive } from "./hashed.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: npm run deploy:oja -- <staging|production> [--files] [--dry-run] [--confirm-production]";

/** The wrangler arguments for argv, or throws with the reason. */
export function deployOjaArgs(argv, env, git) {
  const [name, ...flags] = argv;
  if (!["staging", "production"].includes(name)) throw new Error(`name an environment: staging|production\n${USAGE}`);
  const unknown = flags.filter((f) => !["--files", "--dry-run", "--confirm-production"].includes(f));
  if (unknown.length) throw new Error(`unknown argument(s): ${unknown.join(" ")}\n${USAGE}`);
  const dryRun = flags.includes("--dry-run");
  if (name === "production" && !dryRun && !flags.includes("--confirm-production")) {
    throw new Error("a production deploy needs --confirm-production, and the owner's approval (docs/runbooks/deploy.md)");
  }
  if (!dryRun && !/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? "")) {
    throw new Error("set CLOUDFLARE_ACCOUNT_ID to the Open Arbiter account, so a wrong login cannot publish elsewhere");
  }
  return ["deploy", "--env", name, ...(dryRun ? ["--dry-run"] : []), "--tag", `${git.sha.slice(0, 12)}${git.dirty ? "-dirty" : ""}${flags.includes("--files") ? "-files" : ""}`];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = deployOjaArgs(process.argv.slice(2), process.env, gitState());
    const [name, ...flags] = process.argv.slice(2), dir = await buildOja(name), folder = hashFiles(dir, "oja");
    const origin = JSON.parse(readFileSync(join(REPO, "sites", "tundolari", "environments.json"), "utf8"))[name].oja_page;
    const done = await prepare(dir, "oja", folder, flags.includes("--files") ? "files" : "page", (path) => readLive(origin, path), { check: !flags.includes("--dry-run") });
    process.stdout.write(`built ${dir}: ${done.said}\n`);
    const r = spawnSync(join(REPO, "node_modules", ".bin", "wrangler"), args, { cwd: join(REPO, "sites", "oja"), stdio: "inherit" });
    process.exit(r.status ?? 1);
  } catch (e) {
    process.stderr.write(`deploy:oja: ${e.message}\n`);
    process.exit(2);
  }
}
