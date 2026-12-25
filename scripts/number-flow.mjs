// Builds sites/oja/js/number-flow.js from the pinned npm package (docs/rpi/design-overhaul/plan.md, D3).
//   node scripts/number-flow.mjs
// The browser can't load the package as it is: it imports "esm-env" by name, which needs an import map, and the page's
// policy allows no inline script. The file is committed; tests/price-count.test.mjs checks that it is what this builds.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const REPO = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, REPO), "utf8");

export async function bundle() {
  const notice = ["number-flow", "esm-env"].map((name) => {
    const { version, license, homepage } = JSON.parse(read(`node_modules/${name}/package.json`));
    const licence = read(`node_modules/${name}/LICENSE${name === "number-flow" ? ".md" : ""}`).trim();
    return `/*! ${name} ${version} | ${license} | ${homepage}\n${licence}\n*/`;
  }).join("\n");
  const { outputFiles } = await build({
    stdin: { contents: 'import "number-flow";', resolveDir: fileURLToPath(REPO) }, // defines <number-flow>
    bundle: true, minify: true, format: "esm", target: "es2022", conditions: ["browser", "production"], legalComments: "none", write: false,
  });
  return `${notice}\n${outputFiles[0].text}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL("sites/oja/js/number-flow.js", REPO), await bundle());
  console.log("wrote sites/oja/js/number-flow.js");
}
