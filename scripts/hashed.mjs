// Every file that a page loads by name goes into a folder named after its contents, /v/<hash>/, and a deploy has two
// steps, so that no page ever gets a file of another version (docs/rpi/hashed-files/plan.md):
//   npm run deploy:<site> -- <env> --files    the page that is live now, with its files, and the new page's files
//   npm run deploy:<site> -- <env>            the new page, with both pages' files; refused until the first is served
// Files in the folder are unchanged, runtime/ too: they name each other relative to themselves.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";

/**
 * under: where the site's files are. own: what its pages load by name. plain: what also stays at its fixed address, for
 * others (other agents' sites load the bridge, which loads /runtime/). fixed: scripts whose own address can't change.
 * actions: the assistant finds the site's actions through the manifest (PAGE_ACTIONS below). pages: each page's file and
 * the address to read it at.
 */
export const SITES = {
  oja: {
    under: "", own: ["styles.css", "assistant.css", "fonts", "site.js", "site-actions.js", "js", "runtime"],
    plain: ["runtime"], fixed: ["bridge/bridge-actions.js"], actions: true,
    pages: [{ file: "index.html", at: "/" }, { file: "vendor.html", at: "/vendor" }],
  },
  tundolari: {
    under: "", own: ["styles.css", "assistant.css", "fonts", "site.js", "site-actions.js", "js", "runtime"],
    plain: ["runtime"], fixed: [], actions: true,
    pages: [{ file: "index.html", at: "/" }, { file: "404.html", at: "/no-such-page", status: 404 }],
  },
  // The page is the Worker's answer at the root, with the Worker's own policy (arbiter/src/page.js).
  arbiter: { under: "ui/", own: ["page.css", "page.js", "verify.js", "deal.js", "mechanism.js", "name.js", "fonts"], plain: [], fixed: [], pages: [{ file: "ui/page.html", at: "/" }] },
};
export const HIDDEN = new Set(["/_headers", "/.assetsignore", "/.oja-build"]); // for Cloudflare or this computer, never served

/**
 * The manifest has a fixed address, so for some seconds a page can get another version's manifest. The actions must still
 * be the page's own: they work on the market or shop that the page's own scripts made. So the built manifest names this
 * script, the same in every version, which goes to the folder that the page's scripts came from.
 */
export const PAGE_ACTIONS = `// Written by scripts/hashed.mjs. The actions of the page that is open, from the folder of its own scripts.
export async function registerActions(actions) {
  const { src } = document.querySelector('script[type="module"][src$="site.js"]');
  await (await import(new URL("site-actions.js", src).href)).registerActions(actions);
}
`;
const nameActions = (dir) => {
  const at = join(dir, "agent-manifest.json"), text = readFileSync(at, "utf8"), found = text.match(/"module":\s*"([^"]*)"/g) ?? [];
  if (found.length !== 1) fail(`agent-manifest.json names ${found.length} action modules, expected one`);
  writeFileSync(at, text.replace(found[0], '"module": "./page-actions.js"'));
  writeFileSync(join(dir, "page-actions.js"), PAGE_ACTIONS);
};

/**
 * What a first step (--files) leaves out because the live site doesn't have it yet: it comes with the page. Written beside
 * the build, never in it, for check-headers.mjs; a second step or a new build removes it.
 */
export const firstStepRecord = (dir) => `${dir.replace(/\/+$/, "")}.first-step.json`;

const FOLDER = /^\/(?:ui\/)?v\/[0-9a-f]{16}\//;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const walk = (dir) => (statSync(dir).isDirectory() ? readdirSync(dir).sort().flatMap((n) => walk(join(dir, n))) : [dir]);
const fail = (why) => { throw new Error(why); };

/** The folder's name for these files: any change in any of them, or in a name, gives another. */
export const nameOf = (files) => sha(JSON.stringify([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => [path, sha(bytes)]))).slice(0, 16);

/** The addresses that a page, a stylesheet or a script loads by name, resolved against its own address. */
export function loads(address, text) {
  const found = /\.css$/.test(address) ? [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)]
    : /\.m?js$/.test(address) ? [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g), ...text.matchAll(/new URL\(\s*["'](\.\/[^"']+)["']\s*,\s*import\.meta\.url/g)]
      : [...text.matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="([^"]+)"/g)];
  if (/\/site\.js$/.test(address)) found.push([null, "./site-actions.js"], [null, "./runtime/sandbox-worker.js"]); // what the runtime loads for it
  return [...new Set(found.map(([, to]) => new URL(to, new URL(address, "http://site.invalid"))).filter((u) => u.origin === "http://site.invalid" && /\.(css|m?js|woff2)$/.test(u.pathname)).map((u) => u.pathname))];
}

/** Moves a built site's files into /v/<hash>/ and points its pages there. Returns the folder's address. */
export function hashFiles(dir, name) {
  rmSync(firstStepRecord(dir), { force: true });
  const { under, own, plain, fixed, pages } = SITES[name], root = join(dir, under);
  const files = own.flatMap((entry) => walk(join(root, entry))).map((p) => [relative(root, p).split("\\").join("/"), readFileSync(p)]);
  const folder = `/${under}v/${nameOf(files)}/`, moved = new Set(files.map(([path]) => `/${under}${path}`));
  const to = (address) => folder + address.slice(1 + under.length);
  for (const entry of own) {
    mkdirSync(dirname(join(dir, folder, entry)), { recursive: true });
    if (plain.includes(entry)) cpSync(join(root, entry), join(dir, folder, entry), { recursive: true });
    else renameSync(join(root, entry), join(dir, folder, entry));
  }
  for (const { file } of pages) {
    const html = readFileSync(join(dir, file), "utf8").replace(/(<(?:link|script)\b[^>]*?\s(?:href|src)=")([^"]+)(")/g, (all, before, address, after) => {
      const path = new URL(address, new URL(`/${file}`, "http://site.invalid"));
      return path.origin === "http://site.invalid" && moved.has(path.pathname) ? before + to(path.pathname) + after : all;
    });
    for (const path of loads(`/${file}`, html)) if (!path.startsWith(folder) || !existsSync(join(dir, path))) fail(`${file} loads ${path}, which isn't in ${folder}`);
    writeFileSync(join(dir, file), html);
  }
  for (const file of fixed) {
    const code = readFileSync(join(dir, file), "utf8").replace(/(\bfrom\s*")(\.\.\/[^"]+)(")/g, (all, before, address, after) => {
      const path = posix.join("/", posix.dirname(file), address);
      return moved.has(path) ? before + posix.relative(posix.join("/", posix.dirname(file)), to(path)) + after : all;
    });
    for (const path of loads(`/${file}`, code)) if (!existsSync(join(dir, path))) fail(`${file} imports ${path}, which isn't published`);
    writeFileSync(join(dir, file), code);
  }
  if (SITES[name].actions) nameActions(dir);
  ruleForWorker(dir, folder);
  return folder;
}

/** The runtime's sandbox worker has a policy of its own, by address: the same one at its address in a folder. */
function ruleForWorker(dir, folder) {
  const path = "runtime/sandbox-worker.js", at = join(dir, "_headers");
  if (!existsSync(join(dir, folder, path))) return;
  const headers = readFileSync(at, "utf8"), rule = headers.match(new RegExp(`^/${path.replace(/\./g, "\\.")}\\n((?:[ \\t]+\\S.*\\n)+)`, "m"));
  if (!rule) fail(`_headers has no rule for /${path}`);
  if (!headers.includes(`\n${folder}${path}\n`)) writeFileSync(at, `${headers.trimEnd()}\n${folder}${path}\n${rule[1]}`);
}

/** Reads one address of a deployed site: { status, type, policy, body }. A network failure is tried again, never taken for an answer. */
export async function readLive(origin, path, { tries = 5, wait = 1000 } = {}) {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(new URL(path, origin), { headers: { accept: "text/html,*/*;q=0.1" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      return { status: r.status, type: r.headers.get("content-type") ?? "", policy: r.headers.get("content-security-policy") ?? "", body: Buffer.from(await r.arrayBuffer()) };
    } catch (error) {
      if (k === tries) fail(`${new URL(path, origin)} can't be read: ${error.cause?.code ?? error.message}`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** The pages that are live now, and every file they load, followed from page to stylesheet and script. */
export async function livePages(name, read) {
  const pages = [], files = new Map();
  for (const page of SITES[name].pages) {
    const got = await read(page.at), html = got.type.startsWith("text/html");
    if (![200, 404].includes(got.status)) fail(`${page.at} answered ${got.status}`);
    if (got.status !== (page.status ?? 200) || !html || !/<html\b/i.test(got.body.toString())) continue; // no such page is live
    pages.push({ ...page, policy: got.policy });
    let next = loads(page.at, got.body.toString());
    while (next.length) {
      const read_ = await Promise.all(next.map(async (path) => [path, await read(path)]));
      for (const [path, file] of read_) {
        if (![200, 404].includes(file.status)) fail(`${path} answered ${file.status}`);
        files.set(path, file.status === 200 ? file.body : null); // what the live site itself lacks can't be kept
      }
      next = [...new Set(read_.filter(([path, file]) => file.status === 200 && !path.endsWith(".woff2")).flatMap(([path, file]) => loads(path, file.body.toString())))].filter((path) => !files.has(path));
    }
  }
  return { pages, files: new Map([...files].filter(([, body]) => body)) };
}

/**
 * Prepares a hashed build for one step of a deploy: "files" (every page and every other fixed address stays as it is live,
 * with its policy, but for the name of the actions script; the new files come) or "page". Both keep the live pages' files.
 * "page" is refused unless the site already serves the new folder, `times` answers in a row; a dry run (check: false) says
 * so instead.
 */
export async function prepare(dir, name, folder, step, read, { times = 10, gap = 1000, policy, check = true } = {}) {
  const { pages, files } = await livePages(name, read);
  for (const [path, body] of files) {
    const to = join(dir, path);
    if (existsSync(to)) {
      if (!readFileSync(to).equals(body)) fail(`${path} differs from the live one and has no hash in its address: a page could get either`);
      continue;
    }
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, body);
  }
  for (const kept of new Set([...files.keys()].map((path) => path.match(FOLDER)?.[0]).filter(Boolean))) ruleForWorker(dir, kept);
  if (step === "files") {
    if (policy && pages.some((p) => p.policy !== policy)) fail("the Worker's policy changed, so the live page would get the new one");
    const leftOut = [], left = walk(dir).map((p) => `/${relative(dir, p).split("\\").join("/")}`).filter((path) => !path.startsWith(folder) && !files.has(path) && !HIDDEN.has(path));
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let path; (path = left.shift());) {
        const page = SITES[name].pages.find((p) => `/${p.file}` === path), got = page && !pages.some((p) => p.file === page.file) ? { status: 404 } : await read(page?.at ?? path);
        if (![200, 404].includes(got.status)) fail(`${path} answered ${got.status}`);
        if (got.body && got.status === (page?.status ?? 200)) writeFileSync(join(dir, path), got.body);
        else {
          rmSync(join(dir, path));
          leftOut.push(path);
        }
      }
    }));
    writeFileSync(firstStepRecord(dir), `${JSON.stringify({ folder, left_out: leftOut.sort() }, null, 2)}\n`);
    // One change to what is live: its manifest already names page-actions.js, so that the next step finds it in both versions.
    if (SITES[name].actions && existsSync(join(dir, "agent-manifest.json"))) nameActions(dir);
    for (const rule of policies(dir)) {
      if (FOLDER.test(rule)) continue;
      const got = await read(rule.replace("*", "action-bridge.html"));
      if (got.status === 200) setPolicy(dir, rule, got.policy);
    }
    return { said: `${pages.length ? `the live ${pages.map((p) => p.file).join(" and ")}, unchanged` : "no page, as now"}; its ${files.size} files; the new files in ${folder}${leftOut.length ? `; left out until the page comes: ${leftOut.join(", ")}` : ""}` };
  }
  const sheet = walk(join(dir, folder)).map((p) => `/${relative(dir, p).split("\\").join("/")}`).find((p) => p.endsWith(".css")), want = readFileSync(join(dir, sheet));
  for (let k = 0; k < times; k++) {
    if (k) await new Promise((r) => setTimeout(r, gap));
    const got = await read(sheet);
    if (got.status === 200 && got.body.equals(want)) continue;
    const why = `the site doesn't serve ${sheet} yet (${got.status}). Publish the files first, with --files, and wait a minute`;
    if (check) fail(why);
    return { said: `the new page; NOT YET POSSIBLE: ${why}` };
  }
  return { said: `the new page, its files in ${folder}, and the live page's ${files.size} files` };
}

/** The rules in _headers that set a policy. */
const policies = (dir) => {
  const at = join(dir, "_headers"), found = [];
  let rule = null;
  for (const line of existsSync(at) ? readFileSync(at, "utf8").split("\n") : []) {
    if (/^\//.test(line)) rule = line.trim();
    else if (/^\s+content-security-policy:/i.test(line)) found.push(rule);
  }
  return found.filter((r) => !r.startsWith("/ui/")); // the arbiter's is the Worker's too: compared above
};

function setPolicy(dir, rule, policy) {
  const at = join(dir, "_headers"), lines = readFileSync(at, "utf8").split("\n"), start = lines.indexOf(rule);
  const line = start < 0 ? -1 : lines.findIndex((l, i) => i > start && /^\s+content-security-policy:/i.test(l));
  if (line < 0 || lines.slice(start + 1, line).some((l) => /^\//.test(l))) fail(`_headers has no policy for ${rule}`);
  lines[line] = policy ? `  Content-Security-Policy: ${policy}` : fail(`the live page at ${rule} has no policy`);
  writeFileSync(at, lines.join("\n"));
}
