// Builds arbiter/public/ui/mechanism.js, the price rule that the public page runs, from arbiter/src/mechanism.js.
//   node scripts/page-mechanism.mjs
// There is one price rule. The page can't load it from src/, which isn't published, so it gets this copy of the three
// functions it uses. The file is committed; arbiter/test/deal.test.mjs fails if it isn't what this builds.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const REPO = new URL("../", import.meta.url);
export const BUILT = new URL("arbiter/public/ui/mechanism.js", REPO);

export async function bundle() {
  const { outputFiles } = await build({
    stdin: { contents: 'export { resolve, unitStep, maxFloor } from "./arbiter/src/mechanism.js";', resolveDir: fileURLToPath(REPO) },
    bundle: true, minify: true, format: "esm", target: "es2022", legalComments: "none", write: false,
  });
  return `// Built from arbiter/src/mechanism.js by scripts/page-mechanism.mjs. Don't edit it here.\n${outputFiles[0].text}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(BUILT, await bundle());
  console.log("wrote arbiter/public/ui/mechanism.js");
}
