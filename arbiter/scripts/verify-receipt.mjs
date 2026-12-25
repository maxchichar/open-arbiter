// Check a signed Open Arbiter receipt offline:
//   node arbiter/scripts/verify-receipt.mjs <receipt.json | -> [--env production|staging | --keys <keys.json>] [--json]
// The receipt is the JSON the arbiter gives: { "receipt": …, "signature": …, "key_id": … } ("-": standard input).
// Keys: by default those pinned in this repository for production (sites/oja/environments.json), so the answer
// doesn't rest on what an arbiter says about itself today. --keys takes a saved /.well-known/jwks.json.
// It uses no network: it reads the files named here and nothing else. Exit 0: valid. 1: not valid. 2: not checked.
import { readFileSync } from "node:fs";
import { verifyReceipt, checkKeys, parseRecord, visible } from "../public/ui/verify.js";

const USAGE = "usage: node arbiter/scripts/verify-receipt.mjs <receipt.json | -> [--env production|staging | --keys <keys.json>] [--json]";
const PINNED = new URL("../../sites/oja/environments.json", import.meta.url);

function stop(message) {
  process.stderr.write(`verify-receipt: ${message}\n`);
  process.exit(2);
}
const readText = (path, what) => {
  try { return readFileSync(path === "-" ? 0 : path, "utf8"); } catch (e) { return stop(`can't read ${what} ${visible(path)} (${e.code ?? "error"})`); }
};

const opts = { env: null, keys: null, json: false }, files = [];
const args = process.argv.slice(2);
while (args.length) {
  const a = args.shift();
  if (a === "--json") opts.json = true;
  else if ((a === "--env" || a === "--keys") && args.length) opts[a.slice(2)] = args.shift();
  else if (a === "-" || !a.startsWith("-")) files.push(a);
  else stop(USAGE);
}
if (files.length !== 1) stop(USAGE);
if (opts.env !== null && opts.keys !== null) stop("give --env or --keys, not both");

let keys, source;
if (opts.keys !== null) {
  const text = readText(opts.keys, "the key file");
  try { keys = JSON.parse(text); } catch { stop(`the key file ${visible(opts.keys)} is not JSON`); }
  source = `from ${visible(opts.keys)}`;
} else {
  const env = opts.env ?? "production";
  if (env !== "production" && env !== "staging") stop("--env must be production or staging");
  keys = JSON.parse(readFileSync(PINNED, "utf8"))[env].keys;
  source = `pinned in this repository for ${env}`;
}
if (!(await checkKeys(keys)).some((k) => k.ok)) stop(`no usable key ${source}`);

const { record, problem } = parseRecord(readText(files[0], "the receipt"));
if (problem) stop(problem);

const v = await verifyReceipt(record, keys);
if (opts.json) {
  process.stdout.write(`${JSON.stringify({ ...v, keys: source }, null, 2)}\n`);
} else if (v.valid) {
  const f = v.facts;
  const rows = [
    ["Receipt", `${f.receipt_id} (version ${f.version})`], ["Issued", f.issued_at],
    ["Seller", f.seller.origin ? `${f.seller.name}, ${f.seller.origin}` : f.seller.name],
    ["Item", `${f.item.quantity} × ${f.item.title} (${f.item.sku}, per ${f.item.unit})`],
    ["Total", `${f.currency} ${f.total} (list price ${f.list_total})`], ["Currency", f.currency_id],
    ["Mechanism", f.mechanism], ["Settlement", f.settlement],
    ["Key", `${v.key.kid}, ${source}${v.key.retired_at ? `; retired ${v.key.retired_at}, after this receipt` : ""}`],
  ];
  process.stdout.write(`VALID: signed by that key and unchanged since.\n${rows.map(([k, t]) => `  ${k.padEnd(11)}${t}`).join("\n")}\nThis shows who signed what. It doesn't show that anyone paid or delivered.\n`);
} else {
  process.stdout.write(`NOT VALID (${v.code}): ${v.reason}\n  Keys: ${source}\n`);
}
process.exitCode = v.valid ? 0 : 1;
