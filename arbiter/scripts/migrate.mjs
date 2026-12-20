// Migrate one environment's hosted D1, the only supported way (runbook R3):
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run migrate:arbiter -- staging [--dry-run]
//   CLOUDFLARE_ACCOUNT_ID=<id> npm run migrate:arbiter -- production --confirm-production [--dry-run]
// In one run: take a Time Travel bookmark, record it, run the premigrate check, apply. It stops at the
// first failure, and without a bookmark id from this run nothing is applied. --dry-run stops before
// apply. Bookmarks are appended to ~/.config/open-arbiter/<env>/bookmarks.log. --confirm-production is
// a guard against slips, not the owner's approval (A3).
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ARBITER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: npm run migrate:arbiter -- <staging|production> [--dry-run] [--confirm-production]";
const BOOKMARK = /^[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}$/;

/** Returns the bookmark id, or throws at the first step that fails. `run(step, args)` gives { status, stdout }. */
export function migrate(argv, { run, record, account, log }) {
  const [env, ...flags] = argv;
  if (!["staging", "production"].includes(env)) throw new Error(`name an environment: staging|production\n${USAGE}`);
  const unknown = flags.filter((f) => !["--dry-run", "--confirm-production"].includes(f));
  if (unknown.length) throw new Error(`unknown argument(s): ${unknown.join(" ")}\n${USAGE}`);
  if (env === "production" && !flags.includes("--confirm-production")) throw new Error("production needs --confirm-production, and the owner's approval (docs/runbooks/deploy.md)");
  if (!/^[0-9a-f]{32}$/.test(account ?? "")) throw new Error("set CLOUDFLARE_ACCOUNT_ID to the Open Arbiter account");
  const db = `open-arbiter-${env}`;

  const r = run("bookmark", ["d1", "time-travel", "info", db, "--env", env, "--json"]);
  let id = null;
  try { id = JSON.parse(r.stdout).bookmark; } catch { /* not JSON: no bookmark */ }
  if (r.status !== 0 || typeof id !== "string" || !BOOKMARK.test(id)) throw new Error("no Time Travel bookmark, so nothing was migrated. Try again.");
  record(`${new Date().toISOString()} ${env} ${id}`);
  log(`bookmark: ${id}`);

  if (run("premigrate", ["--d1", db, "--env", env, "--remote"]).status !== 0) throw new Error("the premigrate check did not pass, so nothing was migrated");
  if (flags.includes("--dry-run")) { log("dry run: nothing applied"); return id; }
  if (run("apply", ["d1", "migrations", "apply", db, "--env", env, "--remote"]).status !== 0) throw new Error(`migrations apply failed; check \`d1 migrations list\`. Bookmark before it: ${id}`);
  return id;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wrangler = join(ARBITER_DIR, "..", "node_modules", ".bin", "wrangler");
  const run = (step, args) => {
    const [cmd, all] = step === "premigrate" ? [process.execPath, [join(ARBITER_DIR, "scripts", "premigrate-check.mjs"), ...args]] : [wrangler, args];
    // CI=1: wrangler applies without asking. This script is the confirmation.
    return spawnSync(cmd, all, { cwd: ARBITER_DIR, encoding: "utf8", env: { ...process.env, CI: "1" }, stdio: ["ignore", step === "bookmark" ? "pipe" : "inherit", "inherit"] });
  };
  const record = (line) => {
    const dir = join(homedir(), ".config", "open-arbiter", line.split(" ")[1]);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, "bookmarks.log"), `${line}\n`, { mode: 0o600 });
  };
  try {
    migrate(process.argv.slice(2), { run, record, account: process.env.CLOUDFLARE_ACCOUNT_ID, log: (t) => process.stdout.write(`${t}\n`) });
  } catch (e) {
    process.stderr.write(`migrate:arbiter: ${e.message}\n`);
    process.exit(1);
  }
}
