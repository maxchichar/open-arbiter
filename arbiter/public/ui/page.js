// The arbiter's public page: reads the public addresses below and shows what verify.js makes of the answers.
// Everything is written as text, never as HTML; the page's policy blocks HTML writes as well.
import { CURRENCIES, checkKeys, decimalAmount, parseRecord, verifyCheckpoint, verifyReceipt, visible } from "./verify.js";
import { resolve, unitStep, maxFloor } from "./mechanism.js";
import { hunt, instrument } from "./deal.js";
import { liquidName } from "./name.js";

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

/** A button that copies a text. It answers in its own place: the three labels lie on top of each other, so its width never changes. */
function copier(text, what, shown, label) {
  const b = el("button", [...[label ?? "Copy", "Copied", "Selected"].map((s) => el("span", s)), ...(label ? [] : [el("span", ` ${what}`, "sr-only")])], "copy");
  b.type = "button";
  let back = 0;
  b.addEventListener("click", async () => {
    let done = "copied";
    // Without the right to copy, select the text, so that the visitor's own keys can.
    try { await navigator.clipboard.writeText(text); } catch {
      const folded = shown.closest("details");
      if (folded) folded.open = true;
      getSelection().selectAllChildren(shown);
      done = "selected";
    }
    b.dataset.done = done;
    $("copied").textContent = `${what}: ${done}`;
    clearTimeout(back);
    back = setTimeout(() => { delete b.dataset.done; $("copied").textContent = ""; }, 2_000);
  });
  return b;
}

const rule = { resolve, unitStep, maxFloor };
instrument($("deal"), rule, hunt($("hunt"), $("deal"), rule));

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
let hand = false; // the visitor's focus was on a button in the box, and belongs on the one that takes its place
function show(verdict, title, ...body) {
  const box = $("result");
  $("facts").replaceChildren();
  hand ||= box.contains(document.activeElement);
  box.dataset.verdict = verdict;
  box.replaceChildren(el("p", title, "verdict"), ...body);
  box.hidden = false;
  const next = box.querySelector("button");
  if (hand && next && document.activeElement === document.body) next.focus();
  if (verdict !== "working") hand = false;
}
function button(label, act) {
  const b = el("button", label, "btn btn-outline");
  b.type = "button";
  b.addEventListener("click", act);
  return b;
}
/** The official seal. It stands over a valid receipt and nowhere else. It loads with the page: a check makes no request for it. */
const seal = () => $("seal").firstElementChild.cloneNode(true);

/** A copy of a record that has just been found valid, with the first digit of its agreed total changed. */
function oneDigitChanged(record, { currency, total }) {
  const copy = structuredClone(record), key = "total_minor" in copy.receipt ? "total_minor" : "total_cents", digits = String(copy.receipt[key]);
  copy.receipt[key] = Number(`${(Number(digits[0]) % 9) + 1}${digits.slice(1)}`);
  return { copy, now: `${currency} ${decimalAmount(copy.receipt[key], CURRENCIES[currency].decimals)}`, was: `${currency} ${total}` };
}

/** getRecord gives { record }, the receipt number that was asked for (id), and, for a changed copy, what was changed and the record to go back to. */
async function check(getRecord) {
  const mine = ++turn, slow = setTimeout(() => show("working", "Checking…"), 150);
  try {
    const { record, id, changed } = await getRecord();
    const published = await keys();
    if (!(await checkKeys(published)).some((k) => k.ok)) throw new Problem("The arbiter publishes no key that can be used.");
    const v = await verifyReceipt(record, published);
    if (mine !== turn) return;
    clearTimeout(slow);
    if (!v.valid) {
      return show("invalid", "✗ Not valid",
        ...(changed ? [el("p", ["A copy now reads ", el("strong", changed.now), " instead of ", el("strong", changed.was), "."], "changed")] : []),
        el("p", v.reason),
        ...(changed ? [button("Put it back", () => check(() => changed.back))] : []));
    }
    // A signed receipt for another deal is not the answer to this number.
    if (id !== undefined && v.facts.receipt_id !== id) return show("invalid", "✗ Not the receipt you asked for", el("p", "The arbiter answered with a different receipt."));
    const f = v.facts;
    show("valid", "✓ Valid", seal(), el("p", "Signed by this arbiter's key and unchanged since."),
      el("p", [el("strong", `${f.currency} ${f.total}`)], "total"),
      rows([
        ["Item", `${count(f.item.quantity)} × ${f.item.title} (per ${f.item.unit})`],
        ["Seller", f.seller.origin ? `${f.seller.name}, ${f.seller.origin}` : f.seller.name],
        ["Receipt", `${f.receipt_id} (version ${f.version})`],
      ]),
      el("p", "This doesn't show that anyone paid or delivered."),
      button("Change one digit", () => { const { copy, now, was } = oneDigitChanged(record, f); check(() => ({ record: copy, changed: { now, was, back: { record, id } } })); }));
    $("facts").replaceChildren(el("p", `The rest of receipt ${f.receipt_id}:`), rows([
        ["List price", `${f.currency} ${f.list_total}`],
        ["Price step", `${f.currency} ${f.price_step} per ${f.item.unit}`],
        ["Issued", when(f.issued_at)],
        ["Price rule", f.mechanism],
        ["Currency id", f.currency_id],
        ["Settlement", f.settlement],
        ["Key", v.key.retired_at ? `${v.key.kid} (retired ${when(v.key.retired_at)}, after this receipt)` : v.key.kid],
    ]));
  } catch (e) {
    if (mine === turn) show("unchecked", "Not checked", el("p", why(e)));
  } finally {
    clearTimeout(slow);
  }
}

$("check-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("receipt").value, id = text.trim();
  // One field for both: a receipt number is one short word, a signed receipt is JSON.
  if (/^rct_/.test(id) || (id && id.length <= 40 && !/[\s"{[]/.test(id))) return check(async () => {
    if (!/^rct_[\w-]{16}$/.test(id)) throw new Problem("A receipt number is rct_ and 16 letters, digits, - or _.");
    return { id, record: await read(`/v1/receipts/${id}`) };
  });
  check(async () => {
    const { record, problem } = parseRecord(text);
    if (problem) throw new Problem(problem);
    return { record };
  });
});
// The example is one production receipt, and an ordinary check of its number: an arbiter without it says so.
$("example").addEventListener("click", (e) => {
  $("receipt").value = e.currentTarget.value;
  $("check-form").requestSubmit();
});
// Enter checks a number; in a pasted record it stays a new line.
$("receipt").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || /[{\n]/.test(e.target.value)) return;
  e.preventDefault();
  $("check-form").requestSubmit();
});

// ---------- keys, checkpoint, price rule ----------
const STATES = { active: "In use", retiring: "In use, retires", retired: "Retired", unusable: "Can't be used: its id isn't its own hash, or its fields can't be read" };
/** A key's two halves in full, and a button for the key as programs take it (the client's pinnedKeys, or the offline command's --keys). */
function whole({ kid, x, y, retired_at }) {
  const code = el("code", [x, el("br", []), y]);
  return [code, copier(JSON.stringify({ kty: "EC", crv: "P-256", x, y, kid, ...(retired_at ? { retired_at } : {}) }), `Key ${kid}`, code)];
}
function trouble(content) {
  $("key-trouble").replaceChildren(...(Array.isArray(content) ? ["⚠ ", ...content] : ["⚠ ", content]));
  $("key-trouble").hidden = false;
}
async function showKeys() {
  const list = await checkKeys(await keys());
  if (!list.length) throw new Problem("The arbiter publishes no key.");
  const name = (k) => Object.assign(el("th", [el("code", k.kid), el("p", `${STATES[k.state]}${k.retired_at ? ` ${when(k.retired_at)}` : ""}`, k.ok ? "muted" : "bad")]), { scope: "row" });
  // The keys are folded away; a problem with one never is.
  const unusable = list.filter((k) => !k.ok);
  if (unusable.length) trouble([`${unusable.length === 1 ? "A published key" : `${unusable.length} published keys`} can't be used: `, ...unusable.flatMap((k, i) => [i ? ", " : "", el("code", k.kid)])]);
  $("key-list").replaceChildren(el("table", [
    el("thead", el("tr", ["Key id and state", "Public key (P-256: x, y)"].map((t) => Object.assign(el("th", t), { scope: "col" })))),
    el("tbody", list.map((k) => el("tr", [name(k), el("td", k.ok ? whole(k) : "")]))),
  ]));
}

/** One mark for each entry, the newest in purple, and how many there are. The number comes from a checkpoint whose signature is right. */
function drawLog(entries) {
  const MOST = 60, shown = Math.min(MOST, entries), x = (i) => ((i + 0.5) * 1000) / MOST;
  $("entries").setAttribute("d", Array.from({ length: Math.max(0, shown - 1) }, (_, i) => `M${x(i).toFixed(1)} 10v20`).join(""));
  if (shown) $("newest").setAttribute("d", `M${x(shown - 1).toFixed(1)} 2v36`);
  return el("p", entries > MOST ? `The last ${MOST} of ${count(entries)} entries.` : `${count(entries)} ${entries === 1 ? "entry" : "entries"}.`);
}

async function showCheckpoint() {
  const { status, checkpoint } = await read("/v1/audit/checkpoint");
  const box = $("checkpoint"), parts = [];
  if (status !== "ok") parts.push(el("p", "⚠ This arbiter has recorded that its log went backwards: it no longer matches a checkpoint signed earlier. Don't rely on the log until the operator explains it.", "alarm"));
  if (!checkpoint) return box.replaceChildren(...parts, el("p", "There is no checkpoint yet. The first one is made at 02:00 UTC after the first entries."));
  const v = await verifyCheckpoint(checkpoint, await keys());
  if (!v.valid) return box.replaceChildren(...parts, el("p", "✗ The latest checkpoint doesn't verify.", "bad"), el("p", v.reason));
  const f = v.facts, whole = el("code", JSON.stringify(checkpoint));
  box.replaceChildren(...parts, drawLog(f.event_count), copier(whole.textContent, "Newest checkpoint", whole, "Copy the newest checkpoint"));
  $("checkpoint-facts").replaceChildren(el("p", "✓ Signature checked in your browser.", "good"), rows([
    ["Environment", f.env], ["Made", when(f.at)], ["Newest hash", el("code", f.head_hash)], ["Key", v.key.kid],
  ]), el("pre", whole));
}

async function showRules() {
  const { mechanism, tools, limits } = await read("/"), day = limits?.negotiations_per_item_per_day, minute = limits?.requests_per_ip_per_minute;
  if (typeof mechanism?.name !== "string" || typeof mechanism.version !== "string" || !Array.isArray(tools) || !Number.isInteger(day) || !Number.isInteger(minute)) throw new Problem("The arbiter's answer can't be read.");
  fill("mechanism", () => [visible(`${mechanism.name} ${mechanism.version}`)]);
  fill("tools", () => tools.flatMap((t, i) => [i ? ", " : "", el("code", visible(t))]));
  fill("limits", () => [`${count(day)} negotiations per item per day, and ${count(minute)} requests per minute, from one address`]);
}
/** Fills every place that shows one of the running rules. */
function fill(name, content) {
  for (const place of document.querySelectorAll(name ? `[data-rule=${name}]` : "[data-rule]")) place.replaceChildren(...content());
}

showKeys().catch((e) => { trouble(`The keys can't be shown. ${why(e)}`); $("key-list").replaceChildren(el("p", why(e), "bad")); });
showCheckpoint().catch((e) => $("checkpoint").replaceChildren(el("p", why(e), "bad")));
showRules().catch((e) => fill("", () => [el("span", why(e), "bad")]));

// ---------- three ways to use it ----------
for (const code of document.querySelectorAll("[data-from]")) {
  // Its lines are never broken, so it may scroll sideways: by keyboard too.
  const pre = code.parentElement, what = code.dataset.what;
  pre.tabIndex = 0;
  pre.setAttribute("role", "group"); pre.setAttribute("aria-label", what);
  pre.parentElement.append(copier(code.textContent, what, code));
}

/** The three ways as tabs, named by their headings. Without this script they stand under each other. */
function tabs(box) {
  const panels = [...box.children], list = el("div", [], "tabs"), all = panels.map((panel, i) => {
    const tab = el("div", panel.querySelector("h3").textContent, "tab");
    for (const [k, v] of Object.entries({ role: "tab", id: `way-${i}`, "aria-controls": `way-panel-${i}` })) tab.setAttribute(k, v);
    for (const [k, v] of Object.entries({ role: "tabpanel", id: `way-panel-${i}`, "aria-labelledby": `way-${i}` })) panel.setAttribute(k, v);
    tab.addEventListener("click", () => pick(i));
    return tab;
  });
  function pick(to) {
    all.forEach((tab, i) => { tab.setAttribute("aria-selected", String(i === to)); tab.tabIndex = i === to ? 0 : -1; panels[i].hidden = i !== to; });
    list.dataset.at = to;
  }
  list.addEventListener("keydown", (e) => {
    const now = all.indexOf(document.activeElement), to = { ArrowRight: (now + 1) % all.length, ArrowLeft: (now + all.length - 1) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(to); all[to].focus();
  });
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Three ways to use it");
  list.append(...all);
  box.dataset.tabbed = "";
  box.prepend(list);
  pick(0);
}
tabs($("ways"));

liquidName(document.querySelector(".name"));
