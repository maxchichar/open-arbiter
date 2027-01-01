// Renders the Oja page and wires its own forms. The assistant uses the same App.page.
import { App, formatAmount } from "./market.js";
import { CURRENCY_DECIMALS } from "./money.js";
import { News } from "./news.js";
import { afterLookingAgain } from "./turn-notice.js";

const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) e.append(k);
  return e;
};
let prices = null; // counts the best offer's price down; loaded with the first field, so a first visit doesn't wait for it
const shown = new Set(); // offers whose price is on the page already: it must not jump back up to count
const price = (o, best) => {
  if (prices) return prices.show(o, best);
  shown.add(o.offer_id);
  return formatAmount(o.total, o.currency);
};
const dur = (h) => (h < 24 ? `${h} h` : `${Math.round(h / 24)} d`);

function renderCatalog(m) {
  const box = $("#catalog-body");
  box.replaceChildren();
  if (m.catalogError) {
    box.append(el("p", { class: "error" }, `Could not load the market: ${m.catalogError}`));
    return;
  }
  for (const item of m.items()) {
    const rows = m.catalog.filter((r) => r.sku === item.sku && r.currency === item.currency).sort((a, b) => a.list_price - b.list_price);
    box.append(el("article", { class: "item-card" },
      el("header", {},
        el("h3", {}, item.name.split(",")[0]),
        el("code", { class: "sku" }, item.sku),
        item.currency === "NGN" ? null : el("span", { class: "badge", title: "Priced in this currency; never converted" }, item.currency)),
      el("table", {},
        el("thead", {}, el("tr", {}, el("th", {}, "Seller"), el("th", { class: "num" }, "List price"), el("th", { class: "num" }, "Delivery"))),
        el("tbody", {}, rows.map((r) => el("tr", { class: r.in_stock ? "" : "muted" },
          el("td", {}, r.vendor_origin ? el("a", { href: r.vendor_origin }, r.vendor_name) : r.vendor_name),
          el("td", { class: "num" }, `${formatAmount(r.list_price, r.currency)} / ${r.unit}`),
          el("td", { class: "num" }, r.in_stock ? dur(r.delivery_hours) : "sold out"))))),
      el("button", { class: "ghost", type: "button", onclick: () => prefill(item.sku, item.currency) }, "Haggle for this")));
  }
  const sel = $("#h-sku");
  const current = sel.value;
  // One option per item and currency: an sku listed in two currencies is two choices ("sku|currency"),
  // never one price. An sku with one currency keeps its plain value.
  sel.replaceChildren(...m.items().map((i) => el("option", { value: optionValue(m, i.sku, i.currency) }, `${i.name.split(",")[0]} (${i.sku})${i.currency === "NGN" ? "" : ` · ${i.currency}`}`)));
  if (current) sel.value = current;
  syncCurrency();
}

const optionValue = (m, sku, currency) => (m.items().filter((i) => i.sku === sku).length > 1 ? `${sku}|${currency}` : sku);
/** The chosen item and, when its sku has several, the chosen currency. */
function chosen() {
  const [sku, named] = $("#h-sku").value.split("|");
  return { sku, named, currency: named ?? App.page.items().find((i) => i.sku === sku)?.currency ?? "NGN" };
}

/** The budget field follows the chosen item's currency: its code and its smallest unit. */
function syncCurrency() {
  const { currency } = chosen();
  $("#h-max-currency").textContent = currency;
  $("#h-max").step = currency === "NGN" ? "1" : String(10 ** -CURRENCY_DECIMALS[currency]);
}

function prefill(sku, currency) {
  $("#h-sku").value = optionValue(App.page, sku, currency);
  syncCurrency();
  $("#haggle").scrollIntoView({ behavior: "smooth", block: "start" });
  $("#h-qty").focus();
}

const news = new News();
/** Read out by a screen reader, once. A new element each time, so the same words can be said again. */
const say = (text) => $("#news").replaceChildren(el("span", {}, text));

let drawn; // redrawn only when something changed, so a button keeps its focus and nothing is read out again
function renderNegotiations(m) {
  const list = $("#negotiations");
  const state = m.getState();
  const fresh = news.since(state);
  if (fresh.length) say(fresh.join(" "));
  const now = JSON.stringify(state.negotiations);
  if (now === drawn) return;
  drawn = now;
  list.replaceChildren();
  if (!state.negotiations.length) {
    list.append(el("p", { class: "muted" }, "No negotiations yet. Sellers never see your sealed maximum."));
    return;
  }
  for (const n of state.negotiations) {
    list.append(el("article", { class: `deal ${n.state.toLowerCase()}` },
      el("header", {},
        el("strong", {}, `${n.terms.quantity} × ${n.terms.sku}`),
        el("span", { class: `badge ${n.state.toLowerCase()}` }, n.state === "NO_AGREEMENT" ? "No agreement" : n.state === "SETTLED" ? "Settled" : "Offers ready")),
      n.agreement ? null : el("p", { class: "muted" }, n.message || ""),
      n.offers.length ? el("ol", { class: "offers" }, n.offers.map((o, i) => el("li", { class: o.state.toLowerCase() },
        el("div", {},
          el("strong", {}, o.seller), " · ", price(o, i === 0 && o.state === "OPEN" && n.state !== "SETTLED"),
          el("span", { class: "save" }, ` save ${formatAmount(o.saving, o.currency)}`),
          el("div", { class: "muted small" }, `list ${formatAmount(o.list_total, o.currency)} · delivers within ${dur(o.delivery_hours)} · ${o.state === "OPEN" ? `open until ${new Date(o.expires_at).toLocaleTimeString()}` : o.state.toLowerCase()}`)),
        o.state === "OPEN" && n.state !== "SETTLED"
          ? el("button", { type: "button", onclick: (ev) => manualAccept(o.offer_id, ev.currentTarget) }, "Accept")
          : null))) : null));
  }
}

function receiptCard(r) {
  const signature = !r.signature_verified_in_browser ? "Signature NOT verified" : r.verified_with === "pinned key" ? "Signature verified" : "Signature verified (dev key, not pinned)";
  return el("article", { class: "receipt", tabindex: "-1", "aria-label": `Receipt from ${r.seller}. ${signature}` },
    el("header", {}, el("strong", {}, r.seller), el("span", { class: `badge ${r.signature_verified_in_browser ? "settled" : "no_agreement"}`, title: `Checked in this browser with: ${r.verified_with}` }, signature)),
    el("p", {}, `${r.quantity} × ${r.item}: ${formatAmount(r.total, r.currency)} (list ${formatAmount(r.list_total, r.currency)})`),
    el("p", { class: "muted small" }, `Receipt ${r.receipt_id} · settlement ${r.settlement} · delivers within ${dur(r.delivery_hours)}`));
}

const cards = new Map(); // by receipt id. A receipt is drawn again only if it changed, so it keeps the focus
function renderReceipts(m) {
  const box = $("#receipts");
  m.getState().receipts.forEach((r, i) => {
    const now = JSON.stringify(r), old = cards.get(r.receipt_id);
    if (old?.now !== now) {
      old?.card.remove();
      cards.set(r.receipt_id, { now, card: receiptCard(r) });
    }
    const { card } = cards.get(r.receipt_id);
    if (box.children[i] !== card) box.insertBefore(card, box.children[i] ?? null);
  });
}

/** The button that was pressed is gone after a deal, so the visitor would be nowhere. Someone who went on to a field stays there. */
function focusReceipt(id, button) {
  const at = document.activeElement, card = cards.get(id)?.card;
  if (!card || (at && at !== document.body && at !== button)) return;
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: "nearest" }); // all of it: Firefox's own scroll stops at the top edge
}

async function manualAccept(offerId, button) {
  const check = App.page.checkAccept({ offer_id: offerId });
  if (!check.ok) { flash(check.reason, true); return; }
  const dlg = $("#confirm");
  $("#confirm-details").replaceChildren(...Object.entries(check.details).flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
  dlg.returnValue = "";
  dlg.showModal();
  dlg.addEventListener("close", async () => {
    if (dlg.returnValue !== "confirm") return;
    try {
      const r = await App.page.acceptOffer({ offer_id: offerId });
      flash(r.ok ? `Deal settled with ${r.seller}. Receipt ${r.receipt_id}.` : r.reason, !r.ok);
      if (r.ok) focusReceipt(r.receipt_id, button);
    } catch {
      // Outcome unknown (the arbiter's answer was lost). The purchase is never sent again; the page looks until it knows.
      flash("No answer from the arbiter, so it isn't known yet whether this purchase went through. Don't accept again: this page keeps asking and will say.", true);
      waiting = offerId;
      App.page.refreshCatalog();
    }
  }, { once: true });
}

let waiting = null; // the offer whose purchase got no answer
function sayWhatBecameOfIt(m) {
  const told = waiting && afterLookingAgain(m.getState(), waiting);
  if (!told) return;
  waiting = null;
  flash(told.text, told.error);
}

/** Ask the arbiter again when the market didn't load or a purchase got no answer. */
function lookAgain() {
  if (App.page.unsettled()) App.page.refreshCatalog();
}

function flash(text, isError = false) {
  const f = $("#flash");
  f.textContent = text;
  f.className = isError ? "flash error" : "flash";
  if (isError) say(text); // good news is in the page's state: renderNegotiations says it
}

async function onHaggle(ev) {
  ev.preventDefault();
  const { sku, named } = chosen();
  const args = {
    sku, ...(named ? { currency: named } : {}),
    quantity: Number($("#h-qty").value),
    max_total: Number($("#h-max").value),
    deliver_within_hours: Number($("#h-hours").value),
  };
  const btn = ev.submitter;
  btn.disabled = true;
  const r = await App.page.negotiate(args);
  btn.disabled = false;
  flash(r.ok ? (r.agreement ? `${r.offers.length} offer(s) ready below.` : "No seller could meet those terms.") : r.reason, !r.ok);
}

async function onVerify(ev) {
  ev.preventDefault();
  const id = $("#v-id").value.trim();
  const r = await App.page.verifyReceipt({ receipt_id: id });
  $("#v-out").textContent = !r.ok ? r.reason
    : r.valid ? `Valid: signed by the arbiter. ${r.quantity} × ${r.item} from ${r.seller} for ${formatAmount(r.total, r.currency)} (currency ${r.currency}, ${r.currency_id}, ${r.currency_decimals} decimals).`
    : "Invalid: this receipt does not match the arbiter's signature.";
}

async function loadPrices() {
  try {
    const { PriceCount } = await import("./price-count.js");
    prices = new PriceCount({ shown });
    await prices.prepare();
  } catch { /* prices stay plain */ }
}

export function start() {
  const m = App.page;
  m.onChange(() => { renderCatalog(m); renderNegotiations(m); renderReceipts(m); sayWhatBecameOfIt(m); });
  $("#haggle-form").addEventListener("submit", onHaggle);
  $("#h-sku").addEventListener("change", syncCurrency);
  $("#verify-form").addEventListener("submit", onVerify);
  $("#arbiter-host").textContent = new URL(m.client.baseUrl).host;
  $("#jwks-link").href = `${m.client.baseUrl}/.well-known/jwks.json`;
  $("#mcp-url").textContent = `${m.client.baseUrl}/mcp`;
  renderNegotiations(m);
  document.addEventListener("focusin", loadPrices, { once: true }); // the first field, in the form or the chat
  m.client.verifyCheckpoint().then((r) => {
    const status = $("#checkpoint-status");
    if (r.status === "rewound") status.textContent = "The arbiter reports that the audit log was rewound.";
    else if (r.valid) status.textContent = `Checkpoint for ${r.event_count} events at ${r.at}. Verified with ${r.key_source === "pinned" ? "the pinned key" : "a local development key (unpinned)"}.`;
    else if (!r.ok) status.textContent = "The latest checkpoint could not be loaded. Reload the page to try again.";
    else if (r.checkpoint === null) status.textContent = "No checkpoint has been published yet.";
    else status.textContent = "The latest checkpoint could not be verified.";
  }).catch(() => { $("#checkpoint-status").textContent = "Checkpoint unavailable."; });
  m.refreshCatalog();
  setInterval(() => { renderNegotiations(m); lookAgain(); }, 30_000); // offers expire
  addEventListener("online", lookAgain);
}

start();
