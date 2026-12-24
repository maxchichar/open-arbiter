// Seller console: seal list and lowest prices with the arbiter. Moved out of vendor.html so the
// page runs under a CSP with no inline script.
import { arbiterUrl } from "./config.js";
import { formatAmount, fromMinor, toMinor, CURRENCY_DECIMALS } from "./money.js";
const base = arbiterUrl().replace(/\/+$/, "");
const $ = (s) => document.querySelector(s);
const shown = (minor, currency) => formatAmount(fromMinor(minor, currency), currency);
/** The price fields follow the chosen currency: its code and its smallest unit. */
function syncCurrency() {
  const c = $("#currency").value;
  for (const s of document.querySelectorAll(".price-currency")) s.textContent = c;
  for (const id of ["#ask", "#floor"]) $(id).step = c === "NGN" ? "1" : String(10 ** -CURRENCY_DECIMALS[c]);
}
$("#currency").addEventListener("change", syncCurrency);
$("#host").textContent = new URL(base).host;
// P1.6: the arbiter's /health first, so a misconfigured deployment shows before a seller signs in.
fetch(`${base}/health`, { cache: "no-store" }).then(async (r) => {
  const h = await r.json();
  $("#arbiter-health").textContent = h.ok
    ? `Arbiter healthy · signing key ${h.key.kid ?? "(dev, made on first receipt)"} · database at ${h.migrations.applied}`
    : `Arbiter not ready: ${h.error}. Sealing prices may fail until it is fixed.`;
}, () => { $("#arbiter-health").textContent = "Arbiter unreachable."; });
let key = sessionStorage.getItem("oja-vendor-key") || "";
const api = (method, body) => fetch(`${base}/v1/listings`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: body && JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, data: await r.json() }));
async function load() {
  const r = await api("GET");
  if (!r.ok) { $("#who").textContent = r.data.message; $("#who").className = "flash error"; return; }
  sessionStorage.setItem("oja-vendor-key", key);
  $("#who").textContent = `Signed in as ${r.data.vendor.name}.`;
  $("#who").className = "flash";
  $("#listing").hidden = false; $("#mine").hidden = false;
  $("#rows").replaceChildren(...r.data.listings.map((l) => {
    const tr = document.createElement("tr");
    for (const [v, cls] of [[`${l.title} (${l.sku})`, ""], [shown(l.ask_cents, l.currency), "num"], [shown(l.floor_cents, l.currency), "num"], [`${l.delivery_hours} h`, "num"], [l.stock, "num"]]) {
      const td = document.createElement("td"); td.textContent = v; td.className = cls; tr.append(td);
    }
    tr.addEventListener("click", () => {
      $("#sku").value = l.sku; $("#unit").value = l.unit; $("#title").value = l.title;
      $("#currency").value = l.currency; syncCurrency(); // a listing keeps its currency; the arbiter refuses a change
      $("#ask").value = fromMinor(l.ask_cents, l.currency); $("#floor").value = fromMinor(l.floor_cents, l.currency); $("#hours").value = l.delivery_hours; $("#stock").value = l.stock;
    });
    return tr;
  }));
}
$("#login").addEventListener("submit", (e) => { e.preventDefault(); key = $("#key").value.trim(); load(); });
$("#listing").addEventListener("submit", async (e) => {
  e.preventDefault();
  const currency = $("#currency").value;
  const ask = toMinor($("#ask").value, currency), floor = toMinor($("#floor").value, currency);
  if (ask === null || floor === null) {
    $("#saved").textContent = `Give both prices in ${currency}, with at most ${CURRENCY_DECIMALS[currency]} decimal places.`;
    $("#saved").className = "flash error";
    return;
  }
  const r = await api("PUT", {
    sku: $("#sku").value.trim(), unit: $("#unit").value.trim(), title: $("#title").value.trim(), currency,
    ask_cents: ask, floor_cents: floor,
    delivery_hours: Number($("#hours").value), stock: Number($("#stock").value),
  });
  $("#saved").textContent = r.ok ? `Sealed ${r.data.sku}.` : r.data.message;
  $("#saved").className = r.ok ? "flash" : "flash error";
  if (r.ok) load();
});
if (key) { $("#key").value = key; load(); }
