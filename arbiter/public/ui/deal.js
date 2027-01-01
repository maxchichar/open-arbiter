// The deal instrument and the hunt for its hidden limit. The real price rule answers, and the drawings follow.
// They make no request, keep nothing, and never write a style: positions are SVG attributes.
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

/** Where the legs meet, and whether they stand. Without a price they lie on the line, halfway between the limits. */
export const meets = (floor, max, price) => (price !== null ? { at: price, up: true } : { at: (floor + max) / 2, up: false });

/** What came of moving a limit by `by`. `was` and `price` are null when there was, or is, no price. */
export function moved(by, was, price) {
  if (price !== null && price !== was) return `New price: ${naira(price)}.`;
  const did = by ? `Moved ${naira(Math.abs(by))}. ` : "";
  if (price !== null) return `${did}Price unchanged.`;
  return was === null ? `${did}Still no agreement.` : "The limits don’t meet.";
}

/** The buyer's most for one bag, in naira: in this order, then again. Each deal asks for one bag more than the last, because the same terms are the same negotiation. */
export const BUDGETS = [86_400, 88_000, 80_000, 81_600, 84_800, 83_200, 89_600, 78_400, 76_800, 75_200, 73_600, 72_000];

/** What a buyer who has made n deals knows after one more: `known` narrowed by what that deal tells. */
export function another(known, n, floor, { ask, step, top, resolve }) {
  const quantity = n + 1, max = BUDGETS[n % BUDGETS.length] * 100;
  const { offers: [offer] } = resolve({ sku: "x", quantity, max_total_cents: max * quantity, deliver_within_hours: 1 },
    [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: quantity, delivery_hours: 1 }]);
  const told = learned({ ask, max, step, top, price: offer ? offer.total_cents / quantity : null });
  return { from: Math.max(known.from, told.from), to: Math.min(known.to, told.to) };
}

/** The hunt's words, from what the buyer has and nothing else. `still` is how many deals have not narrowed it. */
export function hunted({ from, to }, n, still) {
  const wide = naira(to - from), range = `${from ? `above ${naira(from)}, ` : ""}at most ${naira(to)}`;
  return {
    range,
    wide: n ? wide : "",
    count: n ? `${n} ${n === 1 ? "deal" : "deals"}. ${still ? "Still" : "Down to"} ${wide}.` : "",
    enough: still > 2 ? `${wide}. That’s as close as it gets.` : "",
    label: `The seller’s lowest is ${range}.`,
  };
}

/** A value that settles without overshoot. Solved exactly, so 60 and 120 Hz screens agree. */
function settle(value, response) {
  const w = (2 * Math.PI) / response;
  let v = 0, to = value;
  return {
    get now() { return value; },
    get to() { return to; },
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

const HUNDRED = 10_000; // ₦100, in kobo: the sliders' own step
const LEFT = 40, WIDTH = 920, BASE = 330, PEAK = 120;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Only what changed is written, so a part that stays the same isn’t even painted again.
const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v); };
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };

/** Draws until every spring has settled. */
function animate(springs, draw) {
  let raf = 0, last = 0;
  function frame(t) {
    const dt = last ? Math.min(0.032, (t - last) / 1000) : 0.016; last = t;   // a first frame has nothing to count from
    const moving = springs.map((s) => s.step(dt)).some(Boolean);              // step them all, always
    draw();
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  return {
    go() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };
}

/** The large amount: it stands over a place on the line and stops at the edges. */
function amount(digits, stage, redraw) {
  let wide = 0, half = 0;
  const measure = () => { wide = stage.clientWidth; half = digits.getComputedTextLength() / 2 + 2; };   // the tight letters reach a little further
  const again = () => { measure(); redraw(); };
  new ResizeObserver(again).observe(stage);
  document.fonts.ready.then(again);
  return {
    say(text) { if (digits.textContent !== text) { digits.textContent = text; measure(); } },
    over(x) { if (wide) set(digits, { x: Math.max(half, Math.min(wide - half, (x / 1000) * wide)) }); },
  };
}

/** The listing that both drawings are about, on one scale. */
function listing(root, { unitStep, maxFloor }) {
  const ask = Number(root.dataset.ask) * 100, buyer = root.querySelector("[name=max]"), low = Number(buyer.min) * 100, high = Number(buyer.max) * 100;
  return { ask, low, high, step: unitStep(ask, { currency: "NGN" }), top: maxFloor(ask, { currency: "NGN" }), x: (kobo) => LEFT + ((kobo - low) / (high - low)) * WIDTH };
}

/** `sealed` is told the seller's limit, at the start and at every change. */
export function instrument(root, rule, sealed) {
  const q = (s) => root.querySelector(s), svg = q("svg"), stage = svg.parentElement, seller = q("[name=floor]"), buyer = q("[name=max]");
  const [legL, legR, pinLine, pinDot, footL, footR] = [".rise-l", ".rise-r", ".pin", ".pin-dot", ".limit-l", ".limit-r"].map(q);
  const { ask, low, high, step, x } = listing(root, rule), kobo = (input) => Math.round(input.value * 100);
  const pin = settle(0, 0.22), rise = settle(PEAK, 0.34), motion = animate([pin, rise], draw), price = amount(q(".price"), stage, draw);
  let agreed = null;

  // A foot under a finger stands exactly there; its limit is the nearest ₦100. Otherwise it stands on its limit.
  const held = new Map(), foot = (input) => held.get(input) ?? x(kobo(input));

  function draw() {
    const a = foot(seller), b = foot(buyer), p = pin.now, y = rise.now;
    set(legL, { d: `M${a} ${BASE}L${p} ${y}` });
    set(legR, { d: `M${b} ${BASE}L${p} ${y}` });
    set(pinLine, { d: `M${p} ${y}V${BASE}` });
    set(pinDot, { d: `M${p} ${BASE}h.01` });
    set(footL, { transform: `translate(${a} ${BASE})` });
    set(footR, { transform: `translate(${b} ${BASE})` });
    price.over(p);
  }

  function update(glide) {
    const floor = kobo(seller), max = kobo(buyer);
    const { offers: [offer] } = rule.resolve({ sku: "x", quantity: 1, max_total_cents: max, deliver_within_hours: 1 },
      [{ vendor_id: "v", sku: "x", ask_cents: ask, floor_cents: floor, stock: 1, delivery_hours: 1 }]);
    agreed = offer ? offer.total_cents : null;
    const { at, up } = meets(floor, max, agreed), said = offer ? naira(agreed) : "No agreement", jump = !glide || still();
    root.dataset.outcome = offer ? "agreed" : "none";
    root.dataset.glide = jump ? "off" : "on";
    price.say(said);
    set(svg, { "aria-label": `Two sealed limits, ${offer ? `one agreed price of ${said}` : "no agreement"}` });
    for (const [input, value] of [[seller, floor], [buyer, max]]) {
      input.setAttribute("aria-valuetext", naira(value));
      q(`[data-amount=${input.name}]`).textContent = naira(value);
    }
    const flat = rise.now === BASE && !up;                         // it lies there already: stay with the foot
    pin.aim(x(at)); rise.aim(up ? PEAK : BASE);
    if (flat || jump) pin.jump(x(at));
    if (jump) { motion.stop(); rise.jump(up ? PEAK : BASE); }
    draw();                                                        // the foot stays under the finger
    sealed(floor);
    if (!jump) motion.go();
  }

  // What happened is told from where the hand took hold, not from the last pixel.
  // `stood` is where each limit was after the last change: a screen reader can move a slider without a press or a focus first.
  let from = null;
  const stood = new Map([seller, buyer].map((input) => [input, kobo(input)]));
  const take = (input) => { from = { input, value: stood.get(input), price: agreed }; };
  function shift(input, glide) {
    if (from?.input !== input) take(input);
    stood.set(input, kobo(input));
    update(glide);
    put(q("[data-moved]"), moved(kobo(input) - from.value, from.price, agreed));
  }
  const announce = () => { q("[data-live]").textContent = q("[data-moved]").textContent; };
  /** A foot goes to a place on the line; its slider takes the nearest amount. */
  const place = (input, to) => { input.value = (low + ((to - LEFT) / WIDTH) * (high - low)) / 100; shift(input, true); };

  // The sliders are the real controls: they lie over the line, unseen, and keys and screen readers use them. Keys place the
  // drawing at once; a pointer lets it glide.
  for (const input of [seller, buyer]) {
    input.addEventListener("focus", () => { if (!held.has(input)) take(input); });
    input.addEventListener("input", () => shift(input, false));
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
  const across = (e) => new DOMPoint(e.clientX, 0).matrixTransform(svg.getScreenCTM().inverse()).x;
  for (const [el, input] of [[footL, seller], [footR, buyer]]) {
    // touch-action (page.css) isn't certain on a part of an SVG: without this the browser may take the finger to scroll.
    el.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    el.addEventListener("pointerdown", (e) => {
      if (e.button || held.has(input)) return;
      e.preventDefault();
      const grip = across(e) - foot(input), ends = [x(input.min * 100), x(input.max * 100)];  // where on the foot it was taken
      el.setPointerCapture(e.pointerId);
      take(input); held.set(input, foot(input));
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const to = Math.max(ends[0], Math.min(ends[1], across(ev) - grip));
        held.set(input, to);
        place(input, to);
      };
      const end = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        held.delete(input); draw(); announce();
        for (const [name, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.removeEventListener(name, f);
      };
      for (const [name, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.addEventListener(name, f);
    });
  }
  // Without dragging: a press on the line brings the nearer foot there.
  q(".track").addEventListener("click", (e) => {
    const to = across(e), input = Math.abs(to - foot(seller)) <= Math.abs(to - foot(buyer)) ? seller : buyer;
    take(input); place(input, to); announce();
  });

  update(false);
  root.dataset.ready = "";
}

/** The buyer's side: the limit is sealed, and every deal narrows where it could be, down to one price step and no further. */
export function hunt(root, deal, rule) {
  const q = (s) => root.querySelector(s), svg = q("svg");
  const { ask, low, step, top, x } = listing(deal, rule), all = { from: 0, to: top };
  // The line ends just past the lowest step that any limit here can be narrowed to. Below that there is only "at most".
  const edge = (kobo) => Math.max(-LEFT, x(kobo));
  const [band, ring, open, reseal] = [".known", ".sealed", "[data-show]", "[data-seal]"].map(q);
  // The one place that knows the limit. Nothing below writes it, or anything worked out from it, but through `known`, until it is opened.
  let limit = 0, given = null, known = all, n = 0, same = 0;
  const left = settle(-LEFT, 0.25), right = settle(x(top), 0.25), ringX = settle(500, 0.4), ringY = settle(60, 0.4);
  const motion = animate([left, right, ringX, ringY], draw), wide = amount(q(".price"), svg.parentElement, draw);

  function draw() {
    set(band, { x: left.now, width: Math.max(0, right.now - left.now) });
    set(ring, { transform: `translate(${ringX.now} ${ringY.now})` });
    wide.over((left.now + right.now) / 2);
  }
  function show(glide) {
    const words = hunted(known, n, same);
    left.aim(edge(known.from)); right.aim(edge(known.to));
    wide.say(words.wide);
    put(q("[data-range]"), words.range); put(q("[data-count]"), words.count); put(q("[data-enough]"), words.enough);
    set(svg, { "aria-label": words.label });
    if (glide && !still()) return motion.go();
    motion.stop();
    for (const s of [left, right, ringX, ringY]) s.jump(s.to);
    draw();
  }
  function seal(kobo, glide) {
    limit = kobo; known = all; n = same = 0;
    delete root.dataset.open;
    ringX.aim(500); ringY.aim(60);
    show(glide);
  }

  q("[data-deal]").addEventListener("click", () => {
    const next = another(known, n, limit, { ask, step, top, resolve: rule.resolve });
    same = next.from === known.from && next.to === known.to ? same + 1 : 0;
    known = next; n++;
    show(true);
  });
  open.addEventListener("click", () => {
    reseal.focus();                                                // before its own button goes
    root.dataset.open = "";
    ringX.aim(x(limit)); ringY.aim(BASE);
    show(true);
    put(q("[data-count]"), `It was ${naira(limit)}.`);
  });
  reseal.addEventListener("click", () => {
    seal(low + Math.floor(Math.random() * ((top - low) / HUNDRED + 1)) * HUNDRED, true);
  });
  root.dataset.ready = "";
  // It hunts for the limit that the visitor sealed in the instrument. Move that one, and the hunt starts again.
  return (kobo) => { if (kobo !== given) seal(given = kobo, false); };
}
