// The design system (docs/rpi/design-overhaul/plan.md): tokens, component styles and fonts shared by the
// arbiter's page and the two sites. These tests hold what the plan promised: every colour pair is readable
// (WCAG AA) in light and dark, the fonts carry ₦ and Nigerian letters, the built CSS loads nothing from
// elsewhere and stays in budget, and purple belongs to OpenArbiter alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import { TOKENS, MODES, readTheme, contrast, pairs } from "../tokens.mjs";
import { compile, check, build, TARGETS } from "../build.mjs";

const DESIGN = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, DESIGN), "utf8");
const THEMES = readdirSync(new URL("themes/", DESIGN)).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4));
const BRAND = readFileSync(new URL("../../brand/README.md", import.meta.url), "utf8");
const KB = 1024;

test("the arbiter, Oja and the storefront each have a theme, and every theme gives every token a value in light and in dark", () => {
  for (const name of ["arbiter", "oja", "tundolari"]) assert.ok(THEMES.includes(name), name);
  for (const name of THEMES) for (const mode of MODES) {
    const t = readTheme(name)[mode];
    assert.deepEqual(Object.keys(t).sort(), [...TOKENS].sort(), `${name}, ${mode}`);
    for (const [k, v] of Object.entries(t)) assert.match(v, /^#[0-9a-f]{6}$/, `${name}, ${mode}: ${k}`);
  }
});

test("contrast: the formula gives the known values", () => {
  assert.equal(contrast("#000000", "#ffffff").toFixed(1), "21.0");
  assert.equal(contrast("#ffffff", "#ffffff").toFixed(1), "1.0");
  assert.equal(contrast("#777777", "#ffffff").toFixed(2), "4.48"); // the usual example of a grey that just fails AA
});

test("every text pair has at least 4.5:1 and every edge at least 3:1, in every theme and mode", () => {
  for (const name of THEMES) for (const mode of MODES) {
    const t = readTheme(name)[mode];
    for (const { front, back, min } of pairs()) {
      const c = contrast(t[front], t[back]);
      assert.ok(c >= min, `${name}, ${mode}: ${front} on ${back} is ${c.toFixed(2)}:1 and needs ${min}:1`);
    }
  }
});

test("the list of pairs is complete: every token but the decorative border is in it", () => {
  assert.equal(pairs().length, 52, "a pair was added or dropped: change this number only on purpose");
  assert.deepEqual(TOKENS.filter((t) => !pairs().some((p) => p.front === t || p.back === t)), ["border"]);
});

test("the arbiter's theme uses the brand's own purples, black and white", () => {
  const { light, dark } = readTheme("arbiter");
  const want = { "light primary": [light.primary, "#6D28D9"], "light primary-hover": [light["primary-hover"], "#5B21B6"], "light link": [light.link, "#5B21B6"], "light band": [light.band, "#4C1D95"], "light foreground": [light.foreground, "#0A0A0A"], "light background": [light.background, "#FFFFFF"], "dark background": [dark.background, "#0A0A0A"], "dark primary": [dark.primary, "#6D28D9"] };
  for (const [what, [got, hex]] of Object.entries(want)) {
    assert.equal(got, hex.toLowerCase(), what);
    assert.ok(BRAND.includes(hex), `${hex} is not in brand/README.md`);
  }
});

test("purple is OpenArbiter's alone: no other theme has a purple", () => {
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 0.08) return null; // a grey
    return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  };
  assert.ok(hue("#6d28d9") > 250 && hue("#6d28d9") < 300);
  for (const name of THEMES.filter((n) => n !== "arbiter")) for (const mode of MODES) for (const [k, v] of Object.entries(readTheme(name)[mode])) {
    const h = hue(v);
    assert.ok(h === null || h < 240 || h > 320, `${name}, ${mode}: ${k} ${v} is a purple`);
  }
});

test("the badge's paper and ink are the brand's white and black, the same in every theme and mode", () => {
  const css = read("theme.css");
  for (const [name, hex] of [["paper", "#FFFFFF"], ["ink", "#0A0A0A"]]) {
    assert.deepEqual([...css.matchAll(new RegExp(`--color-${name}:\\s*([^;]+);`, "g"))].map((m) => m[1]), [hex.toLowerCase()]);
    assert.ok(BRAND.includes(hex));
  }
  assert.ok(contrast("#6d28d9", "#ffffff") >= 3, "the purple seal on the badge");
});

/** The characters a WOFF2 file maps, read from its cmap table (formats 4 and 12). */
function characters(file) {
  const b = readFileSync(file);
  assert.equal(b.toString("latin1", 0, 4), "wOF2");
  const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep"];
  const count = b.readUInt16BE(12);
  let at = 48, offset = 0, found = null;
  const base128 = () => { let v = 0; for (;;) { const x = b[at++]; v = v * 128 + (x & 127); if (!(x & 128)) return v; } };
  for (let i = 0; i < count; i++) {
    const flags = b[at++], known = flags & 63;
    let tag = KNOWN[known];
    if (known === 63) { tag = b.toString("latin1", at, at + 4); at += 4; }
    let length = base128();
    const version = flags >> 6, transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    if (transformed) length = base128();
    if (tag === "cmap") found = [offset, length];
    offset += length;
  }
  const data = brotliDecompressSync(b.subarray(at, at + b.readUInt32BE(20)));
  const cmap = data.subarray(found[0], found[0] + found[1]), set = new Set();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const t = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4)), format = t.readUInt16BE(0);
    if (format === 4) {
      const n = t.readUInt16BE(6) / 2;
      for (let s = 0; s < n; s++) for (let c = t.readUInt16BE(16 + n * 2 + s * 2); c <= t.readUInt16BE(14 + s * 2) && c !== 0xffff; c++) set.add(c);
    } else if (format === 12) {
      for (let g = 0; g < t.readUInt32BE(12); g++) for (let c = t.readUInt32BE(16 + g * 12); c <= t.readUInt32BE(20 + g * 12); c++) set.add(c);
    }
  }
  return set;
}

const facesOf = (name) => [...read(`themes/${name}.css`).matchAll(/url\("fonts\/([\w-]+)\.woff2"\)/g)].map((m) => m[1]);

test("each theme's fonts: two files, 42 KB at most, with a licence, ₦ and the letters of Nigerian names", () => {
  const sources = JSON.parse(read("fonts/sources.json"));
  for (const name of THEMES) {
    const faces = facesOf(name);
    assert.equal(faces.length, 2, `${name} loads ${faces.length} font files`);
    const files = faces.map((f) => new URL(`fonts/${f}.woff2`, DESIGN));
    const size = files.reduce((n, f) => n + readFileSync(f).length, 0);
    assert.ok(size <= 42 * KB, `${name}: ${(size / KB).toFixed(1)} KB of fonts`);
    const sets = files.map(characters);
    for (const c of "0123456789AZaz₦€$.,-–’“”…→") assert.ok(sets.some((s) => s.has(c.codePointAt(0))), `${name}: no font has ${c}`);
    for (const c of "₦0123456789,.") for (const [i, s] of sets.entries()) assert.ok(s.has(c.codePointAt(0)), `${faces[i]} has no ${c}: a price would mix two fonts`);
    for (const c of "ẸẹỌọṢṣỊịỤụṄṅ\u0300\u0301") assert.ok(sets.some((s) => s.has(c.codePointAt(0))), `${name}: no font has ${c}`);
    for (const f of faces) {
      const s = sources.fonts[f];
      assert.ok(s, `${f} is not in sources.json`);
      assert.equal(s.licence, "OFL-1.1");
      assert.match(read(`fonts/${s.licence_file}`), /SIL OPEN FONT LICENSE Version 1\.1/i);
      assert.equal(createHash("sha256").update(readFileSync(new URL(`fonts/${f}.woff2`, DESIGN))).digest("hex"), s.sha256, `${f}.woff2 is not the file sources.json describes`);
    }
  }
  assert.match(sources.repository, /^https:\/\/github\.com\/google\/fonts$/);
  assert.match(sources.commit, /^[0-9a-f]{40}$/);
});

// Everything a visitor can read that is written in this repository: the pages, their scripts, the chat runtime, the demo data.
function written() {
  const files = ["arbiter/public/ui", "sites/oja", "sites/oja/js", "sites/oja/runtime", "sites/tundolari", "sites/tundolari/runtime", "arbiter/scripts"]
    .flatMap((dir) => readdirSync(new URL(`../${dir}/`, DESIGN), { withFileTypes: true }).filter((f) => f.isFile() && /\.(html|m?js|json|hocon)$/.test(f.name)).map((f) => `../${dir}/${f.name}`));
  return new Set(files.flatMap((f) => [...read(f).normalize("NFC")]));
}

test("the fonts hold the letters, the currency signs and the marks that the pages use, and no others", () => {
  const used = written(), plain = (c) => c >= " " && c <= "~", latin = (c) => /[À-ÖØ-öø-ÿẸẹỌọṢṣỊịỤụṄṅƁɓƊɗƘƙƳƴ\u0300\u0301]/.test(c);
  // Small pictures (⚠ ✓ ⚙ ⟨⟩ …) come from the visitor's system, as before: no text font has all of them. § ≈ ≤ are only in
  // comments and in what the model is told.
  const picture = (c) => /[\p{So}\p{Extended_Pictographic}\ufe0f▶▸●↩⟨⟩§≈≤]/u.test(c);
  for (const f of new Set(THEMES.flatMap(facesOf))) {
    const has = new Set([...characters(new URL(`fonts/${f}.woff2`, DESIGN))].map((c) => String.fromCodePoint(c)));
    assert.deepEqual([...has].filter((c) => !plain(c) && !latin(c) && c !== "\u00a0" && !used.has(c)).join(" "), "", `${f} carries characters that no page uses`);
    // Each font may lack an arrow; the test above asks that a site's two fonts have them between them.
    assert.deepEqual([...used].filter((c) => c > "~" && !picture(c) && !/[←→↗]/.test(c) && !has.has(c)).join(" "), "", `${f} lacks characters that a page uses`);
  }
});

test("the built CSS loads only the theme's own font files, has dark mode, and is at most 8 KB compressed", async () => {
  const work = mkdtempSync(join(tmpdir(), "design-"));
  try {
    writeFileSync(join(work, "page.html"), '<main class="wrap"><h1>Hello</h1><a class="btn btn-outline">Go</a><form class="card"><label>A <input></label></form><p class="lead mt-6">x</p></main>');
    for (const name of THEMES) {
      const css = compile({ theme: name, sources: [join(work, "page.html")] });
      assert.ok(css === compile({ theme: name, sources: [join(work, "page.html")] }), "two builds differ");
      assert.deepEqual([...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1].replace(/["']/g, "")).sort(), facesOf(name).map((f) => `fonts/${f}.woff2`).sort());
      assert.match(css, /^\/\*! tailwindcss v[\d.]+ \| MIT License/, "Tailwind's licence notice is gone");
      const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
      assert.deepEqual(rules.match(/@import|https?:|\/\/|@source|expression\(/g), null);
      for (const want of [/prefers-color-scheme:\s*dark/, /\.btn-outline/, /font-display:\s*swap/]) assert.ok(want.test(rules), `${name}: no ${want}`);
      const size = brotliCompressSync(css).length;
      assert.ok(size <= 8 * KB, `${name}: ${(size / KB).toFixed(1)} KB of CSS`);
    }
  } finally { rmSync(work, { recursive: true }); }
});

test("motion: nothing scrolls smoothly or animates for a visitor who asked for less", () => {
  for (const f of ["components.css", "theme.css", "chat.css", ...readdirSync(new URL("pages/", DESIGN)).map((f) => `pages/${f}`)]) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, "");
    assert.doesNotMatch(outside, /scroll-behavior|animation|@apply[^;]*animate-/, f);
  }
});

test("components and pages use tokens, never a colour of their own", () => {
  const files = ["components.css", "chat.css", ...(existsSync(new URL("pages/", DESIGN)) ? readdirSync(new URL("pages/", DESIGN)).map((f) => `pages/${f}`) : [])];
  assert.ok(files.length > 1);
  for (const f of files) assert.deepEqual(read(f).replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(|\b(?:bg|text|border|fill|stroke)-(?:white|black|[a-z]+-\d{2,3})\b/gi), null, f);
});

test("DESIGN.md says what the arbiter's theme says: every token with its light and dark value, and no other colour", () => {
  const doc = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8"), css = readFileSync(new URL("../themes/arbiter.css", import.meta.url), "utf8");
  const brand = readFileSync(new URL("../../brand/README.md", import.meta.url), "utf8").toLowerCase();
  const [light, dark] = css.split("@media (prefers-color-scheme: dark)").map((part) => Object.fromEntries([...part.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]])));
  const rows = [...doc.matchAll(/^\| `(--[\w-]+)` \| `(#[0-9a-f]{6})` \| `(#[0-9a-f]{6})` \|/gm)];
  assert.ok(rows.length >= 14, "the table of colours");
  for (const [, token, l, d] of rows) assert.deepEqual([l, d], [light[token], dark[token]], token);
  for (const [hex] of doc.matchAll(/#[0-9a-f]{6}\b/gi)) assert.ok(css.includes(hex) || brand.includes(hex.toLowerCase()), `${hex} is in neither the theme nor the brand`);
  assert.deepEqual([...doc.matchAll(/^## (\d)\. /gm)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("the assistant's main colour, which the runtime takes from the manifest, is the theme's", () => {
  for (const name of ["oja", "tundolari"]) {
    const { theme } = JSON.parse(readFileSync(new URL(`../../sites/${name}/agent-manifest.json`, import.meta.url), "utf8"));
    assert.equal(theme.primary, readTheme(name).light.primary, name);
    assert.ok(contrast(theme.primary, "#ffffff") >= 4.5, name); // the runtime writes white on it, in dark mode too
  }
});

test("every variable that a page's styles or its chat styles use has a value", () => {
  for (const t of TARGETS) {
    const css = [t.css, ...(t.chat ? [t.chat] : [])].map((f) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
    const set = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...css.matchAll(/@property (--[\w-]+)/g)].map((m) => m[1]));
    // var(--x, fallback) may stay without a value; Tailwind uses that form on purpose.
    const missing = [...new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))].filter((v) => !set.has(v));
    assert.deepEqual(missing, [], t.theme);
  }
});

test("the committed files are what the sources build, and check() notices when they aren't", () => {
  assert.ok(TARGETS.length >= 1);
  assert.deepEqual(check(TARGETS), []);
  const work = mkdtempSync(join(tmpdir(), "design-"));
  try {
    mkdirSync(join(work, "site"));
    writeFileSync(join(work, "site", "index.html"), '<p class="wrap mt-6">x</p>');
    const target = [{ theme: "arbiter", sources: [join(work, "site", "index.html")], css: join(work, "site", "page.css"), fonts: join(work, "site", "fonts"), brand: { [join(work, "site", "favicon.svg")]: "favicon.svg" } }];
    assert.equal(check(target).length, 6, "css, two fonts, two licences and a brand file are missing");
    build(target);
    assert.deepEqual(check(target), []);
    assert.ok(existsSync(join(work, "site", "fonts", "Inter.woff2")));
    writeFileSync(join(work, "site", "index.html"), '<p class="wrap mt-12">x</p>');
    assert.deepEqual(check(target), [join(work, "site", "page.css")]);
    writeFileSync(join(work, "site", "favicon.svg"), "<svg/>");
    assert.equal(check(target).length, 2);
  } finally { rmSync(work, { recursive: true }); }
});
