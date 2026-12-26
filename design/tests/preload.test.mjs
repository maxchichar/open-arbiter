// The pages ask for every script they need at once (scripts/preloads.mjs). Without that, the browser finds them in rounds, each a
// round trip on a slow phone network: the page, site.js, the runtime, what the runtime imports, and so on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scripts, withPreloads } from "../../scripts/preloads.mjs";

const SITES = new URL("../../sites/", import.meta.url).pathname;

for (const site of ["oja", "tundolari"]) {
  test(`${site}: the page asks for exactly the scripts it loads`, () => {
    const dir = join(SITES, site), html = readFileSync(join(dir, "index.html"), "utf8");
    assert.equal(html, withPreloads(dir, html), "run node scripts/preloads.mjs");
    const hinted = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
    assert.ok(hinted.includes("runtime/index.js") && hinted.includes("runtime/ui.js"), "the runtime is hinted");
    assert.equal(new Set(hinted).size, hinted.length, "none twice");
    for (const f of hinted) assert.ok(readFileSync(join(dir, f)).length > 0, f);
    const direct = [...html.matchAll(/<script type="module" src="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(hinted.filter((f) => direct.includes(f)), [], "the page's own <script> tags need no hint");
    assert.deepEqual(hinted.filter((f) => /agent-runner|number-flow|sandbox-worker/.test(f)), [], "what a first visit may never need isn't fetched");
  });
}

test("the scripts are found through imports, re-exports and the runtime's own entry", () => {
  const dir = mkdtempSync(join(tmpdir(), "preloads-")); mkdirSync(join(dir, "runtime"));
  const put = (f, s) => writeFileSync(join(dir, f), s);
  put("site.js", 'import { a } from "./a.js";\nconst r = await import("./runtime/index.js");\nconst later = () => import("./later.js");');
  put("a.js", 'export * from "./b.js";\n// import "./comment.js";'); put("b.js", 'import {\n  x,\n} from "./runtime/x.js";');
  put("runtime/index.js", 'import "./x.js";'); put("runtime/x.js", "export const x = 1;"); put("later.js", "");
  assert.deepEqual(scripts(dir, ["site.js"], ["runtime/index.js"]), ["a.js", "b.js", "runtime/x.js", "runtime/index.js"]);
  rmSync(dir, { recursive: true });
});
