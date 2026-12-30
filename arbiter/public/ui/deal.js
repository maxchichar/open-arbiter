// The deal instrument. Two limits go in, the real price rule answers, and the drawing follows.
// It makes no request, keeps nothing, and never writes a style: positions are SVG attributes.
// The functions above instrument() are pure; arbiter/test/deal.test.mjs holds them to arbiter/src/mechanism.js.

const naira = (kobo) => `₦${(kobo / 100).toLocaleString("en-US")}`;

/**
 * What one outcome tells the buyer about the seller's lowest price: it is above `from` and at most `to`.
 * hi is the buyer's own limit in whole steps. A price of p steps fits a floor in step 2p - hi or 2p - hi + 1.
 */
export function learned({ ask, max, step, top, price }) {
  const hi = Math.floor(Math.min(max, ask) / step);
  if (price === null) return { from: hi * step, to: top };
  const p = price / step;
  return { from: Math.max(0, 2 * p - hi - 1) * step, to: Math.min(2 * p - hi + 1, hi) * step };
}

/**
 * Where the legs meet, and whether they stand. Without a price they lie on the line, halfway between the limits. The
 * buyer's view puts them at the buyer's own limit instead: halfway would tell the buyer where the hidden one is.
 */
export const meets = ({ view, floor, max, price }) =>
  price !== null ? { at: price, up: true } : { at: view === "buyer" ? max : (floor + max) / 2, up: false };

/**
 * What the visitor just did, and what the price made of it. `was` and `price` are null when there was, or is, none.
 * `by` is null for the seller's limit in the buyer's view: how far it moved, or that it came back, would tell where it is.
 */
export function moved(who, by, was, price) {
  const did = by === null ? `You moved the ${who}’s limit.` : by ? `You moved the ${who}’s limit by ${naira(Math.abs(by))}.` : `The ${who}’s limit is back where it was.`;
  if (price === null) return `${did} ${was === null ? "The limits still don’t meet." : "The limits no longer meet, so there is no price."}`;
  if (was === null) return `${did} The limits meet, and the price is ${naira(price)}.`;
  return `${did} The price ${was === price ? "stayed at" : `moved from ${naira(was)} to`} ${naira(price)}.`;
}

/** The range from learned(), in words. */
export function knows(price, { from, to }, step) {
  if (price === null) return `With no agreement, the buyer can work out only that the seller’s lowest is above ${naira(from)} and, as on any listing at this price, at most ${naira(to)}.`;
  return `From this price, the buyer can work out that the seller’s lowest is above ${naira(from)} and at most ${naira(to)}. That is ${to - from > step ? "two price steps" : "one price step"}.`;
}

/** A value that settles without overshoot. Solved exactly, so 60 and 120 Hz screens agree. */
function settle(value, response) {
  const w = (2 * Math.PI) / response;
  let v = 0, to = value;
  return {
    get now() { return value; },
    aim(next) { to = next; },
    jump(next) { value = to = next; v = 0; },
    step(dt) {
      const d = value - to, k = v + w * d, e = Math.exp(-w * dt);
      value = to + (d + k * dt) * e; v = (v - w * k * dt) * e;
      if (Math.abs(value - to) < 0.05 && Math.abs(v) < 1) { value = to; v = 0; return false; }
      return true;
    },
  };
}

export function instrument(root, { resolve, unitStep, maxFloor }) {
  const q = (s) => root.querySelector(s), svg = q("svg"), stage = svg.parentElement, seller = q("[name=floor]"), buyer = q("[name=max]");
  const [legL, legR, pinLine, pinDot, footL, footR, band, digits] = [".rise-l", ".rise-r", ".pin", ".pin-dot", ".limit-l", ".limit-r", ".known", ".price"].map(q);
  const ask = Number(root.dataset.ask) * 100, step = unitStep(ask, { currency: "NGN" }), top = maxFloor(ask, { currency: "NGN" });
  const [low, high] = [Number(buyer.min) * 100, Number(buyer.max) * 100];
  const LEFT = 40, WIDTH = 920, BASE = 330, PEAK = 120;
  const x = (kobo) => LEFT + ((kobo - low) / (high - low)) * WIDTH;
  const kobo = (input) => Math.round(input.value * 100);
  // Only what changed is written, so a part that stays the same isn’t even painted again.
  const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v); };
  const put = (s, text) => { if (q(s).textContent !== text) q(s).textContent = text; };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const pin = settle(0, 0.22), rise = settle(PEAK, 0.34);
  let raf = 0, last = 0, price = null, wide = 0, half = 0;

  // A foot under a finger stands exactly there; its limit is the nearest ₦100. Otherwise it stands on its limit.
  const held = new Map(), foot = (input) => held.get(input) ?? x(kobo(input));

  function draw() {
    const a = foot(seller), b = foot(buyer), p = pin.now, y = rise.now;
    // In the buyer's view the seller's leg and foot have no place in the drawing, not even the one they had before.
    if (root.dataset.view === "both") {
      set(legL, { d: `M${a} ${BASE}L${p} ${y}` });
      set(footL, { transform: `translate(${a} ${BASE})` });
    } else { legL.removeAttribute("d"); footL.removeAttribute("transform"); }
    set(legR, { d: `M${b} ${BASE}L${p} ${y}` });
    set(pinLine, { d: `M${p} ${y}V${BASE}` });
    set(pinDot, { d: `M${p} ${BASE}h.01` });
    set(footR, { transform: `translate(${b} ${BASE})` });
    // The price stands over the meeting point and stops at the edges.
    if (wide) set(digits, { x: Math.max(half, Math.min(wide - half, (p / 1000) * wide)) });
  }
  function frame(t) {
    const dt = last ? Math.min(0.032, (t - last) / 1000) : 0.016; last = t;   // a first frame has nothing to count from
    const moving = [pin.step(dt), rise.step(dt)].some(Boolean);   // step both, always
    draw();
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  function measure() { wide = stage.clientWidth; half = digits.getComputedTextLength() / 2; }

  function update(glide, jump = !glide || still.matches) {
    const floor = kobo(seller), max = kobo(buyer), view = root.dataset.view;
    const { offers: [offer] } = resolve({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 1 },
      [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]);
    price = offer ? offer.total_cents : null;
    const range = learned({ ask, max, step, top, price }), { at, up } = meets({ view, floor, max, price });
    const said = offer ? naira(price) : "No agreement";
    root.dataset.outcome = offer ? "agreed" : "none";
    root.dataset.glide = glide && !still.matches ? "on" : "off";
    if (digits.textContent !== said) { digits.textContent = said; measure(); }
    set(band, { x: x(range.from), width: Math.max(0, x(range.to) - x(range.from)) });
    set(svg, { "aria-label": `${view === "buyer" ? "What the buyer sees: the buyer’s own limit, " : "Two sealed limits, "}${offer ? `one agreed price of ${said}` : "no agreement"}${view === "buyer" ? `, and a band from ${naira(range.from)} to ${naira(range.to)} where the seller’s lowest could be` : ""}` });
    put("[data-said]", knows(price, range, step));
    for (const [input, value] of [[seller, floor], [buyer, max]]) {
      input.setAttribute("aria-valuetext", naira(value));
      q(`[data-amount=${input.name}]`).textContent = naira(value);
    }
    const flat = rise.now === BASE && !up;                         // it lies there already: stay with the foot
    pin.aim(x(at)); rise.aim(up ? PEAK : BASE);
    if (flat) pin.jump(x(at));
    if (jump) {
      cancelAnimationFrame(raf); raf = 0;
      pin.jump(x(at)); rise.jump(up ? PEAK : BASE);
      return draw();
    }
    draw();                                                        // the foot stays under the finger
    if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  }

  // What happened is told from where the hand took hold, not from the last pixel.
  // `stood` is where each limit was after the last change: a screen reader can move a slider without a press or a focus first.
  let from = null;
  const stood = new Map([seller, buyer].map((input) => [input, kobo(input)]));
  const say = (text) => { q("[data-moved]").textContent = text; };
  const take = (input) => { from = { input, value: stood.get(input), price }; };
  function shift(input, glide) {
    if (from?.input !== input) take(input);
    stood.set(input, kobo(input));
    update(glide);
    const secret = input === seller && root.dataset.view === "buyer";
    say(moved(input === seller ? "seller" : "buyer", secret ? null : kobo(input) - from.value, from.price, price));
  }
  const announce = () => { q("[data-live]").textContent = `${q("[data-moved]").textContent} ${root.dataset.view === "buyer" ? q("[data-said]").textContent : ""}`; };

  // The sliders are the real controls. Keys place the drawing at once; a pointer lets it glide.
  let byKey = false;
  root.addEventListener("keydown", () => { byKey = true; }, true);
  root.addEventListener("pointerdown", () => { byKey = false; }, true);
  for (const input of [seller, buyer]) {
    input.addEventListener("focus", () => { if (!held.has(input)) take(input); });
    input.addEventListener("pointerdown", () => take(input));
    input.addEventListener("input", () => shift(input, !byKey));
    input.addEventListener("change", announce);                    // once per change, not once per pixel
    input.addEventListener("keydown", (e) => {                     // Page Up and Page Down: one price step, in every browser
      const by = { PageUp: step, PageDown: -step }[e.key];
      if (!by) return;
      e.preventDefault();
      if (from?.input !== input) take(input);
      input.value = (kobo(input) + by) / 100;
      shift(input, false); announce();
    });
  }
  // The feet can be dragged as well. A foot only moves its slider.
  for (const [el, input] of [[footL, seller], [footR, buyer]]) {
    // touch-action (page.css) isn't certain on a part of an SVG: without this the browser may take the finger to scroll.
    el.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    el.addEventListener("pointerdown", (e) => {
      if (e.button || held.has(input)) return;
      e.preventDefault();
      const at = (ev) => new DOMPoint(ev.clientX, 0).matrixTransform(svg.getScreenCTM().inverse()).x;
      const grip = at(e) - foot(input), ends = [x(input.min * 100), x(input.max * 100)];  // where on the foot it was taken
      el.setPointerCapture(e.pointerId);
      take(input); held.set(input, foot(input));
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const to = Math.max(ends[0], Math.min(ends[1], at(ev) - grip));
        held.set(input, to);
        input.value = (low + ((to - LEFT) / WIDTH) * (high - low)) / 100;
        shift(input, true);
      };
      const end = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        held.delete(input); draw(); announce();
        for (const [name, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.removeEventListener(name, f);
      };
      for (const [name, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.addEventListener(name, f);
    });
  }
  q("[name=side]").addEventListener("change", (e) => {
    root.dataset.view = e.target.checked ? "buyer" : "both";
    from = null;
    // The buyer's view is there at once: a movement from the other view's picture would start where the hidden limit put it.
    update(!byKey, byKey || still.matches || e.target.checked);
    say(e.target.checked ? "This is all the buyer has. Now move the seller’s limit inside the purple band." : "Both limits again. Drag either foot along the line.");
    announce();
  });

  update(false);
  new ResizeObserver(() => { measure(); draw(); }).observe(stage);
  document.fonts.ready.then(() => { measure(); draw(); });
  root.dataset.ready = "";
  return { asleep: () => raf === 0 };
}
