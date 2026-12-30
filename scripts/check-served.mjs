// Does a deployed site serve exactly what was built? GET only, for the two steps of a deploy (runbook R8):
//   node scripts/check-served.mjs <arbiter|oja|tundolari> <staging|production>
//     after a step: waits until the version in dist/<site>-<env>/ has answered three times in a row, then compares every file
//   node scripts/check-served.mjs <arbiter|oja|tundolari> <staging|production> --watch
//     started before the second step: visits the pages while Cloudflare changes over, until ten visits in a row got the new
//     page. Every file that a page names must be there, and be the one of the page's own version. It prints each finding as
//     it happens and "so far: ..." every 5 seconds. It ends by itself within about 10 minutes: give it no time limit of yours.
//     Without a last line "check-served: ..." there is no result.
// Exits 1 on a difference, a mix, or a watch that didn't see both versions; 2 on a usage error.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { HIDDEN, SITES, livePages, readLive, walk } from "./hashed.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const published = (dir) => walk(dir).map((p) => `/${relative(dir, p).split("\\").join("/")}`).filter((path) => !HIDDEN.has(path));
const isPage = (name, path) => SITES[name].pages.some((p) => `/${p.file}` === path);
const isHtml = (got) => got.type.startsWith("text/html");

/** True once every page and one file of every version's folder have answered as built, `times` in a row. */
export async function settled(name, dir, read, { times = 3, gap = 2000, tries = 60 } = {}) {
  const sheets = published(dir).filter((path) => /\/v\/[0-9a-f]{16}\/[^/]+\.css$/.test(path));
  const asBuilt = async () => {
    for (const { file, at, status = 200 } of SITES[name].pages) {
      const got = await read(at), there = existsSync(join(dir, file)); // before a site's first page there is none
      if (there ? got.status !== status || !got.body.equals(readFileSync(join(dir, file))) : got.status === status && isHtml(got)) return false;
    }
    for (const path of sheets) {
      const got = await read(path);
      if (got.status !== 200 || !got.body.equals(readFileSync(join(dir, path)))) return false;
    }
    return true;
  };
  for (let k = 0, row = 0; k < tries; k++) {
    if (k) await pause(gap);
    row = (await asBuilt()) ? row + 1 : 0;
    if (row === times) return true;
  }
  return false;
}

/** Every published file but the pages (settled has read those), compared byte for byte. */
export async function differences(name, dir, read) {
  const files = published(dir).filter((path) => !isPage(name, path)), left = [...files], problems = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let path; (path = left.shift());) {
      const got = await read(path);
      if (got.status !== 200) problems.push(`${path}: answered ${got.status}`);
      else if (!got.body.equals(readFileSync(join(dir, path)))) problems.push(`${path}: differs from the built file`);
    }
  }));
  return { compared: files.length, problems };
}

const tally = ({ before, after, unfinished, wrong }) => `${before} visits got the page of before, ${after} the new one, ${unfinished.length} not finished; ${wrong.length} files missing or of another version`;

/**
 * Visits the pages as a browser would, by the files each one names, while a version changes. `dir` is the build that is
 * live at the start; it is read at once, since the next step builds over it. It has the files of both versions.
 * `say` gets each finding when it is made, once, and a summary every `every` ms, so that a run that is cut off has told what it saw.
 */
export async function watch(name, dir, read, { gap = 1000, visitors = name === "arbiter" ? 1 : 3, enough = 10, limit = 600_000, every = 5000, say = () => {} } = {}) {
  const known = new Map(published(dir).map((path) => [path, readFileSync(join(dir, path))])), end = Date.now() + limit;
  const got = { before: 0, after: 0, unfinished: [], wrong: [] };
  let row = 0;
  // Kept at once, not when the visit ends: a visit that loses the connection afterwards has still seen it.
  const found = (what) => { if (!got.wrong.includes(what)) { got.wrong.push(what); say(`MIXED ${what}`); } };
  const visit = async () => {
    const states = new Set();
    await livePages(name, async (path) => {
      const answer = await read(path), page = SITES[name].pages.find((p) => p.at === path);
      if (page) states.add(isHtml(answer) && !known.get(`/${page.file}`)?.equals(answer.body) ? "after" : "before");
      else if (answer.status === 404) found(`${path}: answered 404`);
      else if (answer.status === 200 && !known.get(path)?.equals(answer.body)) found(`${path}: another version's`);
      return answer;
    });
    const now = states.size === 1 && states.has("after") ? "after" : "before";
    got[now]++;
    row = now === "after" ? row + 1 : 0;
  };
  const summary = setInterval(() => say(`so far: ${tally(got)}`), every);
  try {
    await Promise.all(Array.from({ length: visitors }, async () => {
      while (row < enough && Date.now() < end) {
        try { await visit(); } catch (error) {
          if (!got.unfinished.includes(error.message)) say(`visit not finished: ${error.message}`);
          got.unfinished.push(error.message);
        }
        await pause(gap);
      }
    }));
  } finally { clearInterval(summary); }
  return got;
}

/** The deployed address, from the sites' environments.json, as the deploy commands take it. */
function originOf(name, env) {
  const [site, key] = { arbiter: ["oja", "arbiter_url"], oja: ["tundolari", "oja_page"], tundolari: ["tundolari", "origin"] }[name];
  return JSON.parse(readFileSync(join(REPO, "sites", site, "environments.json"), "utf8"))[env][key];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, env, flag, ...rest] = process.argv.slice(2), dir = join(REPO, "dist", `${name}-${env}`);
  if (!SITES[name] || !["staging", "production"].includes(env) || (flag && flag !== "--watch") || rest.length || !existsSync(dir)) {
    process.stderr.write("usage: check-served.mjs <arbiter|oja|tundolari> <staging|production> [--watch], after its deploy command has built dist/\n");
    process.exit(2);
  }
  const origin = originOf(name, env), read = (path) => readLive(origin, path);
  try {
    if (flag) {
      const say = (line) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${line}\n`);
      const got = await watch(name, dir, read, { say }), { before, after, unfinished, wrong } = got;
      for (const w of wrong) process.stdout.write(`MIXED ${w}\n`);
      for (const why of new Set(unfinished)) process.stdout.write(`visit not finished: ${why}\n`);
      const ok = !wrong.length && before > 0 && after >= 10;
      process.stdout.write(`${origin}: ${tally(got)}\ncheck-served: ${ok ? "every page got its own files" : "FAILED"}\n`);
      process.exit(ok ? 0 : 1);
    }
    if (!(await settled(name, dir, read))) throw new Error(`${origin} doesn't answer with the built version`);
    const { compared, problems } = await differences(name, dir, read);
    for (const p of problems) process.stdout.write(`PROBLEM ${p}\n`);
    process.stdout.write(`${origin}: the pages three times in a row and ${compared - problems.length} of ${compared} other files as built\ncheck-served: ${problems.length ? "FAILED" : "OK"}\n`);
    process.exit(problems.length ? 1 : 0);
  } catch (error) {
    process.stderr.write(`check-served: ${error.message}\n`);
    process.exit(1);
  }
}
