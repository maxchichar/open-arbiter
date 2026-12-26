// Writes the <link rel="modulepreload"> block into each site's index.html, from the scripts the page really imports.
//   node scripts/preloads.mjs
// Run it after changing an import, or after replacing runtime/. design/tests/preload.test.mjs fails if the block is out of date.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const START = "  <!-- Every script this page needs, asked for at once. Written by scripts/preloads.mjs -->\n", END = "  <!-- end of preloads -->\n";
// What site.js loads with import() on every visit. Other import() calls wait for something the visitor does.
const AT_ONCE = ["runtime/index.js", "js/provider-guard.js"];
const IMPORT = /^\s*(?:(?:import|export)\s[^;"']*?\sfrom|import)\s*["'](\.[^"']+)["']/gm;

/** The files that `entries` and `atOnce` import, in the order found, with `atOnce` but without `entries`. */
export function scripts(dir, entries, atOnce) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, to] of readFileSync(join(dir, file), "utf8").matchAll(IMPORT)) visit(posix.join(posix.dirname(file), to));
  };
  [...entries, ...atOnce].forEach(visit);
  return [...seen].filter((file) => !entries.includes(file));
}

export function withPreloads(dir, html) {
  const bare = html.includes(START) ? html.slice(0, html.indexOf(START)) + html.slice(html.indexOf(END) + END.length) : html;
  const entries = [...bare.matchAll(/<script type="module" src="([^"]+)">/g)].map((m) => m[1]);
  const files = scripts(dir, entries, AT_ONCE.filter((file) => existsSync(join(dir, file))));
  return bare.replace("</head>", `${START}${files.map((f) => `  <link rel="modulepreload" href="${f}">\n`).join("")}${END}</head>`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const site of ["oja", "tundolari"]) {
    const dir = fileURLToPath(new URL(`../sites/${site}/`, import.meta.url)), page = join(dir, "index.html");
    writeFileSync(page, withPreloads(dir, readFileSync(page, "utf8")));
  }
}
