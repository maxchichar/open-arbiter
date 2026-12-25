// Builds the stylesheets, fonts and brand files that the pages serve, from this folder and brand/.
//   npm run design              write them
//   npm run design -- --check   change nothing; exit 1 and name each file that isn't what the sources build
// The built files are committed: the pages are plain static files and need no build to run. npm test runs the check.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const DESIGN = fileURLToPath(new URL(".", import.meta.url));
const REPO = join(DESIGN, "..");
const CLI = join(REPO, "node_modules", "@tailwindcss", "cli", "dist", "index.mjs");

/** The pages. Each: its theme, the files whose class names it uses, its own styles, and where the results go (chat: chat.css, for a site with an assistant). */
const at = (p) => join(REPO, p);
export const TARGETS = [
  {
    theme: "arbiter", styles: "pages/arbiter.css", sources: [at("arbiter/public/ui/page.html"), at("arbiter/public/ui/page.js")],
    css: at("arbiter/public/ui/page.css"), fonts: at("arbiter/public/ui/fonts"),
    brand: Object.fromEntries(["favicon.svg", "openarbiter-seal.svg", "openarbiter-seal-dark.svg"].map((f) => [at(`arbiter/public/ui/${f}`), f])),
  },
  {
    theme: "oja", styles: "pages/oja.css", sources: ["index.html", "vendor.html", "site.js", "js/app.js", "js/vendor.js"].map((f) => at(`sites/oja/${f}`)),
    css: at("sites/oja/styles.css"), chat: at("sites/oja/assistant.css"), fonts: at("sites/oja/fonts"),
    brand: { [at("sites/oja/brand/openarbiter-seal.svg")]: "openarbiter-seal.svg" },
  },
  {
    theme: "tundolari", styles: "pages/tundolari.css", sources: ["index.html", "404.html", "site.js", "js/shop.js"].map((f) => at(`sites/tundolari/${f}`)),
    css: at("sites/tundolari/styles.css"), chat: at("sites/tundolari/assistant.css"), fonts: at("sites/tundolari/fonts"),
    brand: { [at("sites/tundolari/brand/openarbiter-seal.svg")]: "openarbiter-seal.svg" },
  },
];

/** The stylesheet for a theme with the classes used in `sources`; `styles` is a page's own file in design/. */
export function compile({ theme, sources, styles }) {
  const input = [
    '@import "tailwindcss" source(none);', `@import "./themes/${theme}.css";`, '@import "./theme.css";', '@import "./components.css";',
    ...(styles ? [`@import "./${styles}";`] : []), ...sources.map((s) => `@source ${JSON.stringify(s)};`),
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "--input", "-", "--minify"], { cwd: DESIGN, input, encoding: "utf8", timeout: 60_000 });
  if (r.status !== 0 || !r.stdout) throw new Error(`tailwindcss failed for ${theme}: ${r.stderr || r.error}`);
  return r.stdout;
}

/** Every file a target publishes: [path, contents]. */
function outputs(target) {
  const theme = readFileSync(join(DESIGN, "themes", `${target.theme}.css`), "utf8");
  const { fonts } = JSON.parse(readFileSync(join(DESIGN, "fonts", "sources.json"), "utf8"));
  const faces = [...theme.matchAll(/url\("fonts\/([\w-]+)\.woff2"\)/g)].map((m) => m[1]);
  return [
    [target.css, Buffer.from(compile(target))],
    ...(target.chat ? [[target.chat, readFileSync(join(DESIGN, "chat.css"))]] : []),
    ...faces.flatMap((f) => [`${f}.woff2`, fonts[f].licence_file]).map((f) => [join(target.fonts, f), readFileSync(join(DESIGN, "fonts", f))]),
    ...Object.entries(target.brand ?? {}).map(([to, from]) => [to, readFileSync(join(REPO, "brand", basename(from)))]),
  ];
}

/** The paths that are missing or differ from what the sources build. */
export const check = (targets) => targets.flatMap(outputs).filter(([p, want]) => !existsSync(p) || !readFileSync(p).equals(want)).map(([p]) => p);

export function build(targets) {
  for (const [p, contents] of targets.flatMap(outputs)) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, contents); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stale = check(TARGETS);
  if (process.argv.includes("--check")) {
    for (const p of stale) console.error(`not what the sources build: ${relative(REPO, p)} (run npm run design)`);
    process.exit(stale.length ? 1 : 0);
  }
  build(TARGETS);
  console.log(stale.length ? stale.map((p) => `wrote ${relative(REPO, p)}`).join("\n") : "nothing to change");
}
