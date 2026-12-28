// Deploy Oja's free model to one named environment:
//   npm run deploy:llm -- staging [--off] [--dry-run]
//   npm run deploy:llm -- production --confirm-production [--off] [--dry-run]
// --off is the kill switch: the same Worker with DAILY_USD 0, which refuses every call and calls no provider.
// Refuses without an environment, and one whose database doesn't exist yet. --confirm-production is a guard against
// slips, not the owner's approval.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deployArgs, gitState, tomlPlaceholders } from "../../arbiter/scripts/deploy.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

export function deployLlmArgs(argv, ids, git) {
  if (argv.includes("--files")) throw new Error("the free model has no pages: --files is for the sites");
  const off = argv.includes("--off"), args = deployArgs(argv.filter((a) => a !== "--off"), ids, git);
  return off ? [...args, "--var", "DAILY_USD:0"] : args;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let args;
  try {
    args = deployLlmArgs(process.argv.slice(2), tomlPlaceholders(join(DIR, "wrangler.toml")), gitState);
  } catch (e) {
    process.stderr.write(`deploy:llm: ${e.message}\n`);
    process.exit(2);
  }
  process.exit(spawnSync(join(DIR, "..", "node_modules", ".bin", "wrangler"), args, { cwd: DIR, stdio: "inherit" }).status ?? 1);
}
