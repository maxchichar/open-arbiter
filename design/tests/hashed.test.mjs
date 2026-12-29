// While a new version is deployed, Cloudflare answers with the old and the new one by turns. Here every page of every
// version is loaded with each of its files taken from each version that can answer at the same time: it must get exactly
// the files it was made with (docs/rpi/hashed-files/plan.md). The builds are the real ones, for staging; nothing is sent.
import "../../arbiter/test/isolate-git.mjs";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOja, parseHeaders } from "../../scripts/build-oja.mjs";
import { checkHeaders, expectedHeaders, sitePaths } from "../../scripts/check-headers.mjs";
import { buildTundolari } from "../../scripts/build-tundolari.mjs";
import { buildArbiter } from "../../arbiter/scripts/deploy.mjs";
import { PAGE_HEADERS } from "../../arbiter/src/page.js";
import { differences, settled, watch } from "../../scripts/check-served.mjs";
import { HIDDEN, PAGE_ACTIONS, SITES, hashFiles, livePages, loads, prepare, readLive } from "../../scripts/hashed.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url)), work = mkdtempSync(join(tmpdir(), "hashed-")), plain = {};
const POLICY = PAGE_HEADERS["content-security-policy"], QUICK = { times: 3, gap: 0 };
before(async () => {
  plain.oja = await buildOja("staging", { outDir: join(work, "plain-oja") });
  plain.tundolari = await buildTundolari("staging", { outDir: join(work, "plain-tundolari") });
  plain.arbiter = buildArbiter(join(work, "plain-arbiter"));
});
after(() => rmSync(work, { recursive: true, force: true }));

let n = 0;
/** A version of a site: its plain build, with a mark in each place where a page could notice a mix. */
function version(name, mark) {
  const dir = join(work, `${name}-${++n}`);
  cpSync(plain[name], dir, { recursive: true });
  const css = name === "arbiter" ? "ui/page.css" : "styles.css", js = { oja: "js/price-count.js", tundolari: "js/config.js", arbiter: "ui/verify.js" }[name];
  if (mark) {
    appendFileSync(join(dir, css), `/* ${mark} */`);
    appendFileSync(join(dir, js), `// ${mark}\n`);
    for (const { file } of SITES[name].pages) appendFileSync(join(dir, file), `<!-- ${mark} -->\n`);
    if (name !== "arbiter") for (const file of ["agent-manifest.json", ...readdirSync(dir).filter((f) => f.endsWith(".network.json"))]) appendFileSync(join(dir, file), " ".repeat(mark.length));
    if (name !== "arbiter") writeFileSync(join(dir, "_headers"), readFileSync(join(dir, "_headers"), "utf8").replaceAll("base-uri 'none'", `base-uri 'none'; report-to ${mark.replaceAll(" ", "-")}`));
  }
  return dir;
}

/** Answers as Cloudflare does for that folder: pages without .html, the storefront's 404 page, the arbiter's page at the root. */
const site = (name, dir) => async (path) => {
  if (path === "/index.html" && name !== "arbiter") path = "/";
  const page = SITES[name].pages.find((p) => p.at === path || `/${p.file}` === path), rules = existsSync(join(dir, "_headers")) ? readFileSync(join(dir, "_headers"), "utf8") : "";
  const policy = name === "arbiter" ? POLICY : expectedHeaders(rules, path)["content-security-policy"] ?? "";
  const file = join(dir, page ? page.file : path);
  if (existsSync(file) && statSync(file).isFile()) return { status: page?.status ?? 200, type: page ? "text/html; charset=utf-8" : "text/plain", policy, body: readFileSync(file) };
  if (path === page?.at && name === "arbiter") return { status: 200, type: "application/json", policy: "", body: Buffer.from("{}") };
  return { status: 404, type: "text/plain", policy: "", body: Buffer.from("not found") };
};

/** What goes wrong when these two versions answer by turns. */
async function mixes(name, a, b) {
  const wrong = [];
  for (const from of [a, b]) {
    const { files } = await livePages(name, site(name, from));
    for (const [path, body] of files) for (const other of [a, b]) {
      const got = await site(name, other)(path);
      if (got.status !== 200) wrong.push(`${path}: missing`);
      else if (!got.body.equals(body)) wrong.push(`${path}: another version's`);
    }
  }
  return [...new Set(wrong)];
}

const manifestWithPageActions = (body) => { const m = JSON.parse(body); m.actions.module = "./page-actions.js"; return m; };
const served = (dir, d = dir) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? served(dir, join(d, f)) : [`/${relative(dir, join(d, f))}`])).filter((p) => !/^\/(_headers|\.)/.test(p) || p.startsWith("/.well-known/"));

async function step(name, mark, which, live) {
  const dir = version(name, mark), folder = hashFiles(dir, name);
  await prepare(dir, name, folder, which, live, { ...QUICK, policy: name === "arbiter" ? POLICY : undefined });
  return dir;
}

for (const name of Object.keys(SITES)) {
  test(`${name}: in every state of a deploy a page gets exactly its own files`, async () => {
    const today = version(name, "today");
    let live = today, folders;
    for (const mark of ["next", "the one after", "", "a fourth"]) {
      const files = await step(name, mark, "files", site(name, live));
      assert.deepEqual(await mixes(name, live, files), [], `${mark}: while the files are published`);
      for (const path of served(files)) { // the first step changes nothing that is live: it only adds the new folder
        const now = await site(name, files)(path), then = await site(name, live)(path);
        if (path === "/page-actions.js") assert.equal(now.body.toString(), PAGE_ACTIONS);
        else if (path === "/agent-manifest.json") assert.deepEqual(JSON.parse(now.body), manifestWithPageActions(then.body));
        else if (then.status === 404 && path !== "/404.html") assert.match(path, /^\/(ui\/)?v\//, `${path} is new, outside the folder`);
        else assert.ok(now.body.equals(then.body) && now.policy === then.policy, `${path} changed in the first step`);
      }
      const page = await step(name, mark, "page", site(name, files));
      assert.deepEqual(await mixes(name, files, page), [], `${mark}: while the page is published`);
      folders = readdirSync(join(page, SITES[name].under, "v"));
      assert.ok(folders.length <= 2, `${folders.length} versions are kept`);
      live = page;
    }
    assert.equal(folders.length, 2);
    const again = await step(name, "a fourth", "page", site(name, live)); // the same version once more
    assert.deepEqual(await mixes(name, live, again), []);
  });

  test(`${name}: this test notices today's way, and hashed names without the first step`, async () => {
    const today = version(name, "today"), sheet = name === "arbiter" ? "/ui/page.css" : "/styles.css";
    assert.ok((await mixes(name, today, version(name, "next"))).includes(`${sheet}: another version's`));
    const next = version(name, "next"), folder = hashFiles(next, name);
    assert.ok((await mixes(name, today, next)).includes(`${folder}${sheet.split("/").pop()}: missing`));
  });

  test(`${name}: the new page can't go out before its files`, async () => {
    const today = version(name, "today"), files = await step(name, "next", "files", site(name, today));
    await assert.rejects(step(name, "next", "page", site(name, today)), /Publish the files first/);
    let k = 0; // still by turns: two answers from the new version, then one from the old
    const both = (path) => (/\.css$/.test(path) && /\/v\//.test(path) && ++k === 3 ? site(name, today) : site(name, files))(path);
    await assert.rejects(step(name, "next", "page", both), /Publish the files first/);
  });

  test(`${name}: built pages name only hashed files, nothing else of theirs is published, and no file is changed`, () => {
    const dir = version(name), was = version(name), folder = hashFiles(dir, name), { under, own, plain: stays, pages } = SITES[name];
    assert.match(folder, /^\/(ui\/)?v\/[0-9a-f]{16}\/$/);
    for (const { file } of pages) for (const path of loads(`/${file}`, readFileSync(join(dir, file), "utf8"))) assert.ok(path.startsWith(folder), `${file}: ${path}`);
    for (const entry of own) assert.equal(existsSync(join(dir, under, entry)), stays.includes(entry), `${entry} at its old address`);
    const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const p of walk(join(dir, folder))) assert.ok(readFileSync(p).equals(readFileSync(join(was, under, relative(join(dir, folder), p)))), p);
    const again = version(name), other = version(name, "x");
    assert.equal(hashFiles(again, name), folder);
    assert.notEqual(hashFiles(other, name), folder);
  });
}

for (const name of ["oja", "tundolari"]) test(`${name}: no policy gets wider; the sandbox worker keeps its own at both addresses, for each kept version`, async () => {
  const before_ = parseHeaders(readFileSync(join(plain[name], "_headers"), "utf8")), worker = "runtime/sandbox-worker.js", dir = version(name), folder = hashFiles(dir, name);
  const rules = parseHeaders(readFileSync(join(dir, "_headers"), "utf8"));
  assert.deepEqual(rules[folder + worker], before_[`/${worker}`]);
  delete rules[folder + worker];
  assert.deepEqual(rules, before_);
  const live = await step(name, "one", "files", site(name, version(name, "today"))), one = await step(name, "one", "page", site(name, live));
  const next = await step(name, "two", "files", site(name, one)), last = parseHeaders(readFileSync(join(next, "_headers"), "utf8"));
  const at = Object.keys(last).filter((r) => r.endsWith(worker));
  assert.equal(at.length, 3); // the fixed address, the live page's folder and the new one
  for (const rule of at) assert.deepEqual(last[rule], before_[`/${worker}`], rule);
});

test("the assistant's actions are always the page's own, whichever version's manifest it gets", async () => {
  for (const name of ["oja", "tundolari"]) {
    const today = version(name, "today"), files = await step(name, "next", "files", site(name, today)), page = await step(name, "next", "page", site(name, files));
    const last = await step(name, "the one after", "files", site(name, page)), after_ = await step(name, "the one after", "page", site(name, last));
    for (const dir of [files, page, last, after_]) {
      assert.equal(JSON.parse(readFileSync(join(dir, "agent-manifest.json"), "utf8")).actions.module, "./page-actions.js");
      assert.equal(readFileSync(join(dir, "page-actions.js"), "utf8"), PAGE_ACTIONS, "it must be the same in every version: its address has no hash");
    }
    // The manifest today names ./site-actions.js. It is still there for the page of today, which page-actions.js sends to it.
    assert.ok(readFileSync(join(page, "site-actions.js")).equals(readFileSync(join(today, "site-actions.js"))));
    for (const [dir, want] of [[files, "/site-actions.js"], [page, null]]) {
      const src = readFileSync(join(dir, "index.html"), "utf8").match(/<script type="module" src="([^"]*site\.js)">/)[1], at = new URL("site-actions.js", new URL(src, "http://site.invalid/")).pathname;
      if (want) assert.equal(at, want); else assert.match(at, /^\/v\/[0-9a-f]{16}\/site-actions\.js$/);
      assert.ok(existsSync(join(dir, at)), at);
    }
  }
});

test("Oja's shared actions load their scripts from the folder; the bridge page itself isn't changed", () => {
  const dir = version("oja"), folder = hashFiles(dir, "oja"), code = readFileSync(join(dir, "bridge/bridge-actions.js"), "utf8");
  const used = loads("/bridge/bridge-actions.js", code);
  assert.equal(used.length, 3);
  for (const path of used) assert.ok(path.startsWith(`${folder}js/`) && existsSync(join(dir, path)), path);
  assert.ok(readFileSync(join(dir, "bridge/action-bridge.html")).equals(readFileSync(join(REPO, "sites/oja/bridge/action-bridge.html"))));
  assert.deepEqual(loads("/bridge/action-bridge.html", readFileSync(join(dir, "bridge/action-bridge.html"), "utf8")), ["/runtime/action-bridge.js"]);
});

test("after a deploy, check-headers asks for every kept version's files, and for no page while there is none", async () => {
  const wanted = { oja: "styles.css", tundolari: "assistant.css", arbiter: "page.js" };
  for (const [name, file] of Object.entries(wanted)) {
    const { under } = SITES[name], one = await step(name, "one", "files", site(name, join(work, "nothing"))), page = await step(name, "one", "page", site(name, one));
    const { paths } = sitePaths(name, await step(name, "two", "files", site(name, page)));
    const asked = paths.filter((p) => p.endsWith(`/${file}`));
    assert.equal(asked.length, 2);
    for (const p of asked) assert.match(p, new RegExp(`^/${under}v/[0-9a-f]{16}/${file}$`));
    assert.deepEqual(sitePaths(name).paths.includes(`/${under}${file}`), true, "an unbuilt site as before");
  }
  const none = await step("arbiter", "one", "files", site("arbiter", join(work, "nothing")));
  assert.equal(sitePaths("arbiter", none).page.none, true);
});

/** What check-headers finds on a server that answers as Cloudflare does for that build, but for `change`: { path: another answer }. */
async function headersCheck(name, dir, change = {}) {
  const rules = readFileSync(join(dir, "_headers"), "utf8"), answer = site(name, dir);
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://site.invalid").pathname, page = name === "arbiter" && path === "/";
    if (HIDDEN.has(path)) return res.writeHead(404).end();
    if (page && (!/html/.test(req.headers.accept ?? "") || (await answer(path)).type === "application/json")) return res.writeHead(200, { "content-type": "application/json" }).end("{}");
    const got = change[path] ?? await answer(path);
    res.writeHead(got.status, got.status === 200 ? { ...expectedHeaders(rules, page ? "/ui/page.html" : path), "content-type": got.type, ...(page && { vary: "Accept" }) } : {}).end(got.body);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try { return await checkHeaders(`http://127.0.0.1:${server.address().port}`, rules, sitePaths(name, dir)); } finally { server.close(); }
}
const GONE = { status: 404, body: Buffer.from("") }, THERE = { status: 200, type: "text/plain", body: Buffer.from("x") };

// The production run of 29 Dec 2026 (G5, G10, G15): the live sites lacked these files, so the first step left them out.
const NEW_WITH_PAGE = {
  arbiter: ["/ui/favicon.svg", "/ui/openarbiter-seal-dark.svg", "/ui/openarbiter-seal.svg", "/ui/page.html"],
  oja: ["/brand/openarbiter-seal.svg"], tundolari: ["/brand/openarbiter-seal.svg"],
};
for (const [name, files] of Object.entries(NEW_WITH_PAGE)) {
  const olderSite = () => {
    const dir = version(name, "today");
    for (const path of files) rmSync(join(dir, path));
    return dir;
  };

  test(`${name}: after a first step, check-headers knows which files that step leaves out`, async () => {
    const dir = await step(name, "next", "files", site(name, olderSite()));
    const { problems, lines } = await headersCheck(name, dir);
    assert.deepEqual(problems, []);
    assert.deepEqual(lines.filter((l) => /left out by this step/.test(l)).map((l) => l.split(" ")[1].replace(/:$/, "")).sort(), files);
    // Those files and no others: anything else that is missing is still found, and so is one of them that is served.
    const other = `${SITES[name].under ? "/ui" : ""}/v/${readdirSync(join(dir, SITES[name].under, "v"))[0]}/${name === "arbiter" ? "page.css" : "styles.css"}`;
    assert.deepEqual((await headersCheck(name, dir, { [other]: GONE })).problems.filter((p) => /answered/.test(p)), [`${other}: answered 404`]);
    if (name !== "arbiter") assert.deepEqual((await headersCheck(name, dir, { "/links.json": GONE })).problems.filter((p) => /answered/.test(p)), ["/links.json: answered 404"]);
    for (const path of files) assert.deepEqual((await headersCheck(name, dir, { [path]: THERE })).problems, [`${path}: served (200), but this step leaves it out`]);
  });

  test(`${name}: with the page, or without a first step's record, every file must be served`, async () => {
    const first = await step(name, "next", "files", site(name, olderSite())), page = await step(name, "next", "page", site(name, first));
    assert.deepEqual((await headersCheck(name, page)).problems, []);
    const seal = files.find((path) => /seal\.svg$/.test(path)), missing = async (dir) => (await headersCheck(name, dir, { [seal]: GONE })).problems.filter((p) => /answered/.test(p));
    assert.deepEqual(await missing(page), [`${seal}: answered 404`]);
    // A record left over from the first step excuses nothing that the build has.
    cpSync(`${first}.first-step.json`, `${page}.first-step.json`);
    assert.deepEqual(await missing(page), [`${seal}: answered 404`]);
    // The second step, made in the same folder as the first (as the deploy commands do), removes the record.
    const folder = join(work, `${name}-same-folder`);
    for (const which of ["files", "page"]) {
      const built = version(name, "next");
      rmSync(folder, { recursive: true, force: true });
      cpSync(built, folder, { recursive: true });
      await prepare(folder, name, hashFiles(folder, name), which, site(name, which === "files" ? olderSite() : first), { ...QUICK, policy: name === "arbiter" ? POLICY : undefined });
      assert.equal(existsSync(`${folder}.first-step.json`), which === "files", which);
    }
    // A build that lacks a file, with no record that a first step left it out.
    const lost = version(name, "next");
    hashFiles(lost, name);
    rmSync(join(lost, seal));
    assert.deepEqual((await headersCheck(name, lost)).problems.filter((p) => /answered/.test(p)), [`${seal}: answered 404`]);
  });
}

test("a first deploy ever: check-headers expects no page yet, and the record is never published", async () => {
  for (const name of Object.keys(SITES)) {
    const dir = await step(name, "first", "files", site(name, join(work, "nothing")));
    assert.deepEqual((await headersCheck(name, dir)).problems, [], name);
    assert.ok(!served(dir).some((path) => /first-step/.test(path)), "beside the folder, not in it");
  }
});

test("a file without a hash that differs from the live one stops the deploy", async () => {
  const today = version("oja", "today");
  appendFileSync(join(today, "runtime/index.js"), "// another runtime\n");
  await assert.rejects(step("oja", "next", "files", site("oja", today)), /\/runtime\/index\.js differs from the live one/);
});

test("a site without a page yet: the files go first, alone, then the page", async () => {
  for (const name of Object.keys(SITES)) {
    const empty = join(work, `${name}-empty`), files = await step(name, "first", "files", site(name, empty));
    for (const { file } of SITES[name].pages) assert.ok(!existsSync(join(files, file)), `${file} is published before its files are everywhere`);
    const page = await step(name, "first", "page", site(name, files));
    assert.deepEqual(await mixes(name, files, page), []);
  }
});

test("a changed policy of the arbiter's page isn't given to the page that is live", async () => {
  const dir = version("arbiter", "next"), folder = hashFiles(dir, "arbiter");
  await assert.rejects(prepare(dir, "arbiter", folder, "files", site("arbiter", version("arbiter", "today")), { ...QUICK, policy: "default-src 'none'" }), /policy changed/);
});

test("a site that can't be read is an error, never a site without a page; one failed read is tried again", async () => {
  let calls = 0;
  const server = createServer((req, res) => (++calls === 1 ? req.socket.destroy() : res.writeHead(200, { "content-type": "text/html" }).end("<html>"))).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await readLive(origin, "/", { wait: 1 })).status, 200);
  assert.equal(calls, 2);
  server.close();
  await assert.rejects(readLive(origin, "/", { tries: 2, wait: 1 }), /can't be read/);
  await assert.rejects(livePages("oja", async () => ({ status: 503, type: "text/html", policy: "", body: Buffer.from("<html>") })), /answered 503/);
});

/** Every kind of answer that a deploy can give: k tells how many reads there were. */
const byTurns = (name, a, b, when) => { let k = 0; return (path) => (when(++k) ? site(name, b) : site(name, a))(path); };

for (const name of Object.keys(SITES)) {
  test(`${name}: check-served waits for the new version and names each file that isn't as built`, async () => {
    const today = version(name, "today"), files = await step(name, "next", "files", site(name, today)), page = await step(name, "next", "page", site(name, files));
    for (const dir of [files, page]) {
      assert.equal(await settled(name, dir, site(name, dir), { gap: 0 }), true);
      const { compared, problems } = await differences(name, dir, site(name, dir));
      assert.deepEqual(problems, []);
      assert.ok(compared >= (name === "arbiter" ? 10 : 50), `${compared} files compared`);
    }
    assert.equal(await settled(name, page, site(name, files), { gap: 0, tries: 5 }), false, "the old page still answers");
    assert.equal(await settled(name, files, site(name, today), { gap: 0, tries: 5 }), false, "the new files aren't served yet");
    let k = 0; // every other time, the page of before
    const turns = (path) => site(name, SITES[name].pages.some((p) => p.at === path) && ++k % 2 === 0 ? files : page)(path);
    assert.equal(await settled(name, page, turns, { gap: 0, tries: 6 }), false, "by turns");
    const broken = join(work, `${name}-broken`), folder = readdirSync(join(page, SITES[name].under, "v"))[0], css = `/${SITES[name].under}v/${folder}/${name === "arbiter" ? "page.css" : "styles.css"}`;
    cpSync(page, broken, { recursive: true });
    appendFileSync(join(broken, css), "/* changed */");
    const [gone] = readdirSync(join(page, SITES[name].under, "v", folder, "fonts"));
    rmSync(join(broken, SITES[name].under, "v", folder, "fonts", gone));
    const found = (await differences(name, page, site(name, broken))).problems;
    assert.equal(found.length, 2, found.join("; "));
    assert.ok(found.some((p) => p.startsWith(`${css}: `) && /differs/.test(p)) && found.some((p) => p.includes(gone) && /404/.test(p)), found.join("; "));
  });

  test(`${name}: a visitor during a real deploy: check-served sees both versions and no mix, and notices one`, async () => {
    const today = version(name, "today"), files = await step(name, "next", "files", site(name, today)), page = await step(name, "next", "page", site(name, files));
    const quick = { gap: 0, visitors: 1, enough: 3, limit: 5000 };
    const random = (seed) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, dice = random(7);
    const turning = (a, b, reads) => byTurns(name, a, b, (k) => k > reads || (k > reads / 4 && dice() < 0.5));
    const good = await watch(name, files, turning(files, page, 400), quick);
    assert.deepEqual(good.wrong, []);
    assert.ok(good.before > 0 && good.after >= 3, JSON.stringify(good));
    const next = version(name, "next"); // today's way: no folder, one step
    assert.ok((await watch(name, today, turning(today, next, 400), quick)).wrong.some((w) => /another version/.test(w)));
    const hashedOnly = version(name, "next"); // hashed names, without the first step
    hashFiles(hashedOnly, name);
    assert.ok((await watch(name, today, turning(today, hashedOnly, 400), quick)).wrong.some((w) => /answered 404/.test(w)));
    const never = await watch(name, files, site(name, files), { ...quick, limit: 50 });
    assert.ok(never.before > 0 && never.after === 0, "the new page never came");
    const busy = await watch(name, files, async () => ({ status: 429, type: "text/plain", policy: "", body: Buffer.from("") }), { ...quick, limit: 50 });
    assert.ok(busy.unfinished.length > 0 && busy.wrong.length === 0, "a refused read isn't a mix");
  });
}

// The production run of 29 Dec 2026 (L5): a time limit cut the watcher off, and it had printed nothing at all.
const SO_FAR = /^so far: \d+ visits got the page of before, \d+ the new one, \d+ not finished; \d+ files missing or of another version$/;
test("the watcher says each finding as it happens, once, and a summary all the while", async () => {
  const today = version("oja", "today"), hashedOnly = version("oja", "next"), said = [];
  hashFiles(hashedOnly, "oja");
  let reads = 0;
  const turns = byTurns("oja", today, hashedOnly, (k) => k % 3 === 0), slow = async (path) => { reads++; await new Promise((r) => setTimeout(r, 2)); return turns(path); };
  const { wrong } = await watch("oja", today, slow, { gap: 0, visitors: 1, enough: 1000, limit: 1500, every: 50, say: (line) => said.push({ line, reads }) });
  const found = said.filter(({ line }) => line.startsWith("MIXED ")), sums = said.filter(({ line }) => line.startsWith("so far"));
  assert.ok(wrong.length > 0);
  assert.deepEqual(found.map(({ line }) => line.slice(6)).sort(), [...wrong].sort(), "every finding");
  assert.equal(new Set(wrong).size, wrong.length, "each only once, though visit after visit meets it");
  assert.ok(found[0].reads < reads / 2, `the first finding after ${found[0].reads} of ${reads} reads`);
  assert.ok(sums.length >= 5, `${sums.length} summaries`);
  for (const { line } of sums) assert.match(line, SO_FAR);
  assert.ok(Number(sums.at(-1).line.match(/; (\d+) files/)[1]) > 0, "the summary counts the findings");
  const n = said.length;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(said.length, n, "nothing more after the end");
});

test("the watcher keeps a finding of a visit that didn't finish, and says why it didn't, once for each reason", async () => {
  const today = version("oja", "today"), said = [], good = site("oja", today);
  const read = async (path) => {
    if (/styles\.css$/.test(path)) return { status: 404, type: "text/plain", policy: "", body: Buffer.from("") };
    if (/\.js$/.test(path)) { await new Promise((r) => setTimeout(r, 5)); throw new Error("the connection was lost"); }
    return good(path);
  };
  const { wrong, unfinished, before } = await watch("oja", today, read, { gap: 0, visitors: 1, limit: 200, say: (line) => said.push(line) });
  assert.equal(before, 0);
  assert.ok(unfinished.length > 1);
  assert.ok(wrong.some((w) => /styles\.css: answered 404/.test(w)), JSON.stringify(wrong));
  assert.equal(said.filter((l) => /^visit not finished: the connection was lost$/.test(l)).length, 1, said.join("; "));
});

test("the watcher's summary comes also while no visit gets an answer", async () => {
  const today = version("oja", "today"), said = [];
  await watch("oja", today, async (path) => { await new Promise((r) => setTimeout(r, 300)); return site("oja", today)(path); }, { gap: 0, visitors: 1, limit: 10, every: 40, say: (line) => said.push(line) });
  assert.match(said[0] ?? "", /^so far: 0 visits got the page of before, 0 the new one, 0 not finished; 0 files/);
});

/** The command itself, in a folder with only what it needs, against a server here. `until`: end it as `timeout` does once its output has all of these. */
async function watchCommand(live, answer, until) {
  const repo = mkdtempSync(join(work, "command-"));
  for (const f of ["check-served.mjs", "hashed.mjs"]) cpSync(join(REPO, "scripts", f), join(repo, "scripts", f));
  cpSync(live, join(repo, "dist/oja-staging"), { recursive: true });
  const server = createServer(async (req, res) => { const got = await answer(new URL(req.url, "http://site.invalid").pathname); res.writeHead(got.status, { "content-type": got.type }).end(got.body); }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  mkdirSync(join(repo, "sites/tundolari"), { recursive: true });
  writeFileSync(join(repo, "sites/tundolari/environments.json"), JSON.stringify({ staging: { oja_page: `http://127.0.0.1:${server.address().port}/` } }));
  const child = spawn(process.execPath, [join(repo, "scripts/check-served.mjs"), "oja", "staging", "--watch"]), limit = setTimeout(() => child.kill("SIGTERM"), 15_000);
  let out = "";
  for (const from of [child.stdout, child.stderr]) from.on("data", (b) => { out += b; if (until?.every((r) => r.test(out))) child.kill("SIGTERM"); });
  const [code, signal] = await new Promise((r) => child.on("close", (...end) => r(end)));
  clearTimeout(limit); server.closeAllConnections(); server.close();
  return { code, signal, out };
}

test("the command: cut off, it has printed what it saw and no result; left alone, it ends as before", async () => {
  const today = version("oja", "today"), hashedOnly = version("oja", "next"), files = await step("oja", "next", "files", site("oja", today)), page = await step("oja", "next", "page", site("oja", files));
  hashFiles(hashedOnly, "oja");
  const [cut, whole] = await Promise.all([
    watchCommand(today, byTurns("oja", today, hashedOnly, (k) => k % 3 === 0), [/MIXED /, /so far: /]),
    watchCommand(files, byTurns("oja", files, page, (k) => k > 60)),
  ]);
  assert.equal(cut.signal, "SIGTERM");
  assert.match(cut.out, /^\d\d:\d\d:\d\d MIXED \/\S+: (answered 404|another version's)$/m, cut.out);
  assert.match(cut.out, /^\d\d:\d\d:\d\d so far: \d+ visits got the page of before, .* files missing or of another version$/m);
  assert.doesNotMatch(cut.out, /^check-served: /m, "no result without the end");
  assert.equal(whole.code, 0, whole.out);
  assert.match(whole.out, /: \d+ visits got the page of before, \d+ the new one, 0 not finished; 0 files missing or of another version\ncheck-served: every page got its own files\n$/);
  assert.doesNotMatch(whole.out, /MIXED/);
});
