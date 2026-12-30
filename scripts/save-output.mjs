// Run a command and save its output as evidence, keeping its exit status.
//   node scripts/save-output.mjs <file> -- <command> [args...]
// stdout and stderr go to the terminal unchanged and, interleaved, to <file>, with secret-shaped values
// redacted (scripts/secret-scan.mjs) and Cloudflare account ids in API paths replaced, then a final line "exit: <code>". This script exits with the
// command's own code (1 if it was killed by a signal), so `save-output … && next` stops on a failing
// test. A redaction is reported on stderr; it never changes the exit code. No shell is involved:
// pipe or filter inside the command (e.g. `-- sh -c '…'`) only if you mean to.
//
// Each line is in <file> as soon as it is whole. Until the command has ended, the file's last line is "INCOMPLETE: …" and
// there is no "exit:" line, so a run that is cut off, however hard, leaves what it had and can't pass for a result. A
// command that was itself cut off (by a signal, or by `timeout`) gets an "INCOMPLETE: …" line before its "exit:" line.
import { spawn } from "node:child_process";
import { closeSync, ftruncateSync, mkdirSync, openSync, writeSync } from "node:fs";
import { basename, dirname } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { redact } from "./secret-scan.mjs";

const RUNNING = "INCOMPLETE: this run has not ended, or was cut off: there is no result\n";
const CUT_OFF = "INCOMPLETE: the command was cut off before it ended\n";

// Secrets, and the Cloudflare account id that wrangler's API errors print (private, not secret).
const clean = (text) => redact(text).replace(/\/accounts\/[0-9a-f]{32}/g, "/accounts/[account-id]");

/** How much of the text before must be read again with the next line: a secret's name can stand up to three lines above its value, and a private key goes on until its last line. */
function contextOf(text) {
  const key = text.lastIndexOf("-----BEGIN "), lines = [...text.matchAll(/^.*\S.*$/gm)].slice(-3);
  const from = lines[0]?.index ?? 0;
  return text.slice(key >= 0 && !/-----END [A-Z ]*PRIVATE KEY-----/.test(text.slice(key)) ? Math.min(key, from) : from);
}

/**
 * The text for the file, piece by piece, the same as `clean` gives for the whole. `add` returns what has become certain: only
 * whole lines, because half a secret can't be recognised. `end` returns the rest.
 */
export function cleaner() {
  let context = "", rest = "";
  const give = (text) => {
    const before = clean(context), after = clean(context + text);
    if (after !== context + text) c.redacted = true;
    context = contextOf(context + text);
    return after.slice(before.length);
  };
  const c = {
    redacted: false,
    add(text) {
      const cut = (rest += text).lastIndexOf("\n") + 1, whole = rest.slice(0, cut);
      rest = rest.slice(cut);
      return whole && give(whole);
    },
    end: () => give(rest),
  };
  return c;
}

export function run(file, cmd, args, { stdio = process } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  const fd = openSync(file, "w"), text = cleaner();
  let at = 0, last = "\n";
  /** Adds a piece, and after it, on a line of its own, what a later piece or the end will replace. Returns where that ends. */
  const put = (piece, then) => {
    if (piece) last = piece.at(-1);
    const bytes = Buffer.from(`${piece}${last === "\n" ? "" : "\n"}${then}`), end = at + bytes.length;
    for (let done = 0; done < bytes.length;) done += writeSync(fd, bytes, done, bytes.length - done, at + done);
    at += Buffer.byteLength(piece);
    return end;
  };
  put("", RUNNING);
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["inherit", "pipe", "pipe"] });
    for (const name of ["stdout", "stderr"]) {
      const letters = new StringDecoder("utf8"), take = (got) => { const piece = text.add(got); if (piece) put(piece, RUNNING); };
      child[name].on("data", (b) => { take(letters.write(b)); stdio[name].write(b); });
      child[name].on("end", () => take(letters.end()));
    }
    let done = false; // a command that can't be started gives "error" and then "close"
    const finish = (code, note, cutOff) => {
      if (done) return;
      done = true;
      ftruncateSync(fd, put(text.end(), `${cutOff ? CUT_OFF : ""}exit: ${code}${note ? ` (${note})` : ""}\n`));
      closeSync(fd);
      if (text.redacted) stdio.stderr.write(`save-output: redacted secret-shaped values in ${file}\n`);
      resolve(code);
    };
    child.on("error", (e) => finish(127, e.message));
    child.on("close", (code, signal) => finish(code ?? 1, signal ? `signal ${signal}` : "", signal || (basename(cmd) === "timeout" && [124, 137].includes(code))));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, sep, cmd, ...args] = process.argv.slice(2);
  if (!file || sep !== "--" || !cmd) {
    process.stderr.write("usage: node scripts/save-output.mjs <file> -- <command> [args...]\n");
    process.exit(2);
  }
  process.exitCode = await run(file, cmd, args);
}
