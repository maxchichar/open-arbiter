// Check issued receipts field by field and by signature, read-only (staging and production lists):
//   node scripts/check-receipts.mjs <staging|production> <receipt_id>[=<version>:<currency>:<amount>]...
// Each receipt is read from that environment's arbiter (sites/oja/environments.json), its signature is
// checked against the keys pinned there, by kid, with Oja's own client, and its fields must be the ones its version has:
// version 1 names amounts *_cents (NGN); version 2 names them *_minor, and signs a currency id and decimals
// that equal its own mechanism's table. `=2:USDC:11.68` also fixes the version, currency and total (major units).
// Prints one line per receipt. Exit 1: a check failed. Exit 3: none failed, but a receipt could not be read (repeat it).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ArbiterClient } from "../sites/oja/js/arbiter-client.js";
import { receiptMoney } from "../sites/oja/js/money.js";

const AMOUNTS = ["total", "list_total", "unit_step", "grid_step"];

/** What is wrong with a receipt's fields, as a list (empty: nothing). `want` is { version, currency, total }, each optional. */
export function receiptProblems(receipt, want = {}) {
  const p = [], v = receipt.version, name = v === 1 ? "cents" : "minor", other = v === 1 ? "minor" : "cents";
  if (v !== 1 && v !== 2) return [`unknown version ${v}`];
  for (const a of AMOUNTS) {
    if (!(Number.isSafeInteger(receipt[`${a}_${name}`]) && receipt[`${a}_${name}`] > 0)) p.push(`${a}_${name} is ${receipt[`${a}_${name}`]}`);
    if (`${a}_${other}` in receipt) p.push(`version ${v} has ${a}_${other}`);
  }
  if (v === 1 && receipt.currency !== "NGN") p.push(`version 1 in ${receipt.currency}`);
  if (v === 2) {
    const row = receipt.mechanism?.currencies?.[receipt.currency];
    if (!row) p.push(`currency ${receipt.currency} is not in the receipt's mechanism`);
    else if (row.id !== receipt.currency_id || row.decimals !== receipt.currency_decimals) p.push("currency_id or currency_decimals differs from the mechanism's table");
  }
  const money = receiptMoney(receipt);
  for (const [k, got] of [["version", v], ["currency", receipt.currency], ["total", money.total]]) {
    if (want[k] !== undefined && want[k] !== got) p.push(`${k} is ${got}, expected ${want[k]}`);
  }
  return p;
}

/** "<id>" or "<id>=<version>:<currency>:<amount>" */
export function parseWant(arg) {
  const m = /^(rct_[\w-]{16})(?:=([12]):([A-Z]+):(\d+(?:\.\d+)?))?$/.exec(arg);
  if (!m) throw new Error(`not a receipt id, or <id>=<version>:<currency>:<amount>: ${arg}`);
  return { id: m[1], want: m[2] ? { version: Number(m[2]), currency: m[3], total: Number(m[4]) } : {} };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, ...args] = process.argv.slice(2);
  const env = JSON.parse(readFileSync(new URL("../sites/oja/environments.json", import.meta.url), "utf8"));
  if (!Object.hasOwn(env, name ?? "") || !args.length) {
    console.error("usage: node scripts/check-receipts.mjs <staging|production> <receipt_id>[=<version>:<currency>:<amount>]...");
    process.exit(2);
  }
  const client = new ArbiterClient(env[name].arbiter_url, { pinnedKeys: env[name].keys });
  let bad = 0, unread = 0;
  for (const { id, want } of args.map(parseWant)) {
    const r = await client.receipt(id);
    if (!r.ok) {
      unread++;
      console.log(`UNREAD ${id}: ${r.reason}`);
      continue;
    }
    const v = await client.verify(r), x = r.receipt, m = receiptMoney(x);
    const problems = [...receiptProblems(x, want), ...(v.ok && v.valid === true ? [] : [`signature: ${v.reason ?? "does not verify against the pinned key"}`])];
    if (problems.length) bad++;
    console.log(`${problems.length ? "BAD" : "ok "} ${id} version ${x.version} | ${m.currency} ${m.currency_id} ${m.decimals} decimals | total ${x.total_minor ?? x.total_cents} = ${m.total}, list ${m.list_total} | mechanism ${x.mechanism?.version} | key ${r.key_id}${problems.length ? ` | ${problems.join("; ")}` : ""}`);
  }
  console.log(bad || unread ? `check-receipts: of ${args.length}, ${bad} failed and ${unread} could not be read` : `check-receipts: ${args.length} receipt(s), fields and signatures as expected`);
  process.exit(bad ? 1 : unread ? 3 : 0);
}
