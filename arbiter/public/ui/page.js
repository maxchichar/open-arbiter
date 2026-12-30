// The arbiter's public page: reads the public addresses below and shows what verify.js makes of the answers.
// Everything is written as text, never as HTML; the page's policy blocks HTML writes as well.
import { verifyReceipt, verifyCheckpoint, checkKeys, parseRecord, visible } from "./verify.js";
import { resolve, unitStep, maxFloor } from "./mechanism.js";
import { instrument } from "./deal.js";

const $ = (id) => document.getElementById(id);
/** An element with text or children. */
function el(tag, content, className) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...(Array.isArray(content) ? content : [content]));
  return e;
}
const rows = (pairs) => el("dl", pairs.flatMap(([k, v]) => [el("dt", k), el("dd", v)]));
const when = (iso) => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
const count = (n) => n.toLocaleString("en-US");

instrument($("deal"), { resolve, unitStep, maxFloor });

/** A problem that a visitor can read. */
class Problem extends Error {}

/** The JSON at one of this arbiter's public addresses. */
async function read(path) {
  let r;
  try {
    r = await fetch(path, { headers: { accept: "application/json" }, credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch { throw new Problem("The arbiter can't be reached. Check your connection and try again."); }
  if (r.status === 404) throw new Problem("This arbiter has no such record.");
  if (r.status === 429) throw new Problem("Too many requests from your address. Wait a minute and try again.");
  if (!r.ok) throw new Problem(`The arbiter answered with an error (${r.status}). Try again later.`);
  try { return await r.json(); } catch { throw new Problem("The arbiter's answer can't be read."); }
}
const why = (e) => (e instanceof Problem ? e.message : "Something went wrong on this page. Reload it and try again.");

/** The published keys: read once, and again only after a failure. */
let keySet = null;
function keys() {
  keySet ??= read("/.well-known/jwks.json").catch((e) => { keySet = null; throw e; });
  return keySet;
}

// ---------- the receipt check ----------
let turn = 0; // the newest check wins, whatever order the answers arrive in
function show(verdict, title, ...body) {
  const box = $("result");
  box.dataset.verdict = verdict;
  box.replaceChildren(el("p", title, "verdict"), ...body);
  box.hidden = false;
}

async function check(form, getRecord) {
  const mine = ++turn, button = form.querySelector("button");
  button.disabled = true;
  show("working", "Checking…");
  try {
    const { record, id } = await getRecord();
    const published = await keys();
    if (!(await checkKeys(published)).some((k) => k.ok)) throw new Problem("The arbiter publishes no key that can be used.");
    const v = await verifyReceipt(record, published);
    if (mine !== turn) return;
    if (!v.valid) return show("invalid", "✗ Not valid", el("p", v.reason), el("p", "Nothing this record says is shown, because no key vouches for it.", "small"));
    // A signed receipt for another deal is not the answer to this number.
    if (id !== undefined && v.facts.receipt_id !== id) return show("invalid", "✗ Not the receipt you asked for", el("p", "The arbiter answered with a different receipt."));
    const f = v.facts;
    show("valid", "✓ Valid", el("p", "Signed by this arbiter's key and unchanged since."), rows([
      ["Receipt", `${f.receipt_id} (version ${f.version})`],
      ["Issued", when(f.issued_at)],
      ["Seller", f.seller.origin ? `${f.seller.name}, ${f.seller.origin}` : f.seller.name],
      ["Item", `${count(f.item.quantity)} × ${f.item.title} (per ${f.item.unit})`],
      ["Agreed total", `${f.currency} ${f.total}`],
      ["List price", `${f.currency} ${f.list_total}`],
      ["Price step", `${f.currency} ${f.price_step} per ${f.item.unit}`],
      ["Currency id", f.currency_id],
      ["Price rule", f.mechanism],
      ["Settlement", f.settlement],
      ["Key", v.key.retired_at ? `${v.key.kid} (retired ${when(v.key.retired_at)}, after this receipt)` : v.key.kid],
    ]), el("p", "This shows who signed what. It doesn't show that anyone paid or delivered.", "small"));
  } catch (e) {
    if (mine === turn) show("unchecked", "Not checked", el("p", why(e)));
  } finally {
    button.disabled = false;
  }
}

$("by-id").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = $("rid").value.trim();
  check(e.currentTarget, async () => {
    if (!/^rct_[\w-]{16}$/.test(id)) throw new Problem("A receipt number is rct_ and 16 letters, digits, - or _.");
    return { id, record: await read(`/v1/receipts/${id}`) };
  });
});
$("by-text").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("text").value;
  check(e.currentTarget, async () => {
    const { record, problem } = parseRecord(text);
    if (problem) throw new Problem(problem);
    return { record };
  });
});

// ---------- keys, checkpoint, price rule ----------
const STATES = { active: "In use", retiring: "In use, retires", retired: "Retired", unusable: "Can't be used: its id isn't its own hash, or its fields can't be read" };
async function showKeys() {
  const list = await checkKeys(await keys());
  if (!list.length) throw new Problem("The arbiter publishes no key.");
  const cell = (k) => el("td", `${STATES[k.state]}${k.retired_at ? ` ${when(k.retired_at)}` : ""}`, k.ok ? "" : "bad");
  $("key-list").replaceChildren(el("table", [
    el("thead", el("tr", ["Key id", "State", "Public key (P-256: x, y)"].map((t) => Object.assign(el("th", t), { scope: "col" })))),
    el("tbody", list.map((k) => el("tr", [Object.assign(el("th", el("code", k.kid)), { scope: "row" }), cell(k), el("td", k.ok ? [el("code", k.x), el("br", []), el("code", k.y)] : "")]))),
  ]));
}

async function showCheckpoint() {
  const { status, checkpoint } = await read("/v1/audit/checkpoint");
  const box = $("checkpoint"), parts = [];
  if (status !== "ok") parts.push(el("p", "⚠ This arbiter has recorded that its log went backwards: it no longer matches a checkpoint signed earlier. Don't rely on the log until the operator explains it.", "bad"));
  if (!checkpoint) return box.replaceChildren(...parts, el("p", "There is no checkpoint yet. The first one is made at 02:00 UTC after the first entries."));
  const v = await verifyCheckpoint(checkpoint, await keys());
  if (!v.valid) return box.replaceChildren(...parts, el("p", "✗ The latest checkpoint doesn't verify.", "bad"), el("p", v.reason));
  const f = v.facts;
  box.replaceChildren(...parts, el("p", "✓ Signature checked in your browser.", "good"), rows([
    ["Environment", f.env], ["Made", when(f.at)], ["Entries in the log", count(f.event_count)], ["Newest hash", el("code", f.head_hash)], ["Key", v.key.kid],
  ]));
}

async function showMechanism() {
  const { mechanism } = await read("/");
  if (typeof mechanism?.name !== "string" || typeof mechanism.version !== "string") throw new Problem("The arbiter's answer can't be read.");
  $("mechanism").textContent = visible(`${mechanism.name} ${mechanism.version}`);
}

for (const [part, id] of [[showKeys, "key-list"], [showCheckpoint, "checkpoint"], [showMechanism, "mechanism"]]) {
  part().catch((e) => $(id).replaceChildren(el(id === "mechanism" ? "span" : "p", why(e), "bad")));
}
