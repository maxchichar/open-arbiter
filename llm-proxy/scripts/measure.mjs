// For `worker-harness.mjs measure`: one real deal on the owner's key. Adds up what the free model's log lines report.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Ask for a line on the terminal without showing it. */
export function hiddenLine(question, input = process.stdin, output = process.stdout) {
  if (!input.isTTY) throw new Error("run this in a terminal: it asks for your key");
  output.write(question);
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let text = "";
    const done = () => { input.off("data", read); input.setRawMode(false); input.pause(); output.write("\n"); };
    const read = (bytes) => {
      for (const c of bytes.toString("utf8").replace(/\x1b\[20[01]~/g, "")) { // a pasted text may come in brackets
        if (c === "\u0003") { done(); reject(new Error("stopped")); return; }
        if (c === "\r" || c === "\n") { done(); (/^[\w.-]{20,}$/.test(text) ? resolve(text) : reject(new Error("that isn't a Google key"))); return; }
        text = c === "\u007f" ? text.slice(0, -1) : text + c;
      }
    };
    input.on("data", read);
  });
}

const n = (x) => x.toLocaleString("en-US"), usd = (x) => `$${x.toFixed(5)}`;

export class Tally {
  calls = [];
  add(line) {
    this.calls.push(line);
    const at = `call ${this.calls.length}: ${line.code}, provider ${line.provider ?? "not asked"}, ${(line.ms / 1000).toFixed(1)} s`;
    return line.tokens_in === undefined ? at : `${at}, ${n(line.tokens_in)} tokens in, ${n(line.tokens_out)} out (${n(line.tokens_unlisted)} of them only in the total), ${usd(line.usd)}${line.waited_ms ? `, after a wait of ${line.waited_ms / 1000} s` : ""}`;
  }
  /** Every call was answered and counted. */
  get ok() { return this.calls.length > 0 && this.calls.every((c) => c.code === "ok"); }
  report() {
    const sum = (k) => this.calls.reduce((s, c) => s + (c[k] ?? 0), 0), cost = sum("usd"), slowest = Math.max(0, ...this.calls.map((c) => c.ms));
    return [`${this.calls.length} calls, ${this.calls.filter((c) => c.code !== "ok").length} of them not answered in full`,
      `tokens: ${n(sum("tokens_in"))} in, ${n(sum("tokens_out"))} out, ${n(sum("tokens_unlisted"))} of them only in the total (thinking)`,
      `time: ${(sum("ms") / 1000).toFixed(1)} s over all calls, the slowest ${(slowest / 1000).toFixed(1)} s`,
      `cost: ${usd(cost)}${cost ? `; $0.20 a day is ${Math.floor(0.2 / cost)} such runs, $2 is ${Math.floor(2 / cost)}` : ""}`].join("\n");
  }
  save(dir = join(homedir(), "oa-evidence", "llm-proxy")) {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `measurement-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.txt`);
    writeFileSync(file, `${this.calls.map((c) => JSON.stringify(c)).join("\n")}\n\n${this.report()}\n`);
    return file;
  }
}
