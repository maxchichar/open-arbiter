// The footer's name: small squares of glass, part-filled with liquid. They move away from a pointer, a press
// sends a ring through them, and pulling past the end of the page stretches them. Decoration only.
export function liquidName(root) {
  const canvas = root.querySelector("canvas"), pause = root.querySelector("button"), c = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)"), dark = matchMedia("(prefers-color-scheme: dark)");
  let dots = [], colours = [], W = 0, H = 0, size = 3, raf = 0, last = 0, clock = 0, seen = false, pull = 0, stretch = 0, speed = 0, release = 0;
  let pointer = null, rings = [];

  function build() {
    const box = canvas.getBoundingClientRect(), css = getComputedStyle(root), ratio = Math.min(devicePixelRatio || 1, 2);
    if (!box.width) return;
    W = box.width; H = box.height; size = Math.max(2, W / 330);
    canvas.width = W * ratio; canvas.height = H * ratio; c.setTransform(ratio, 0, 0, ratio, 0, 0);
    colours = [...["--input", "--primary", "--primary-hover"].map((n) => css.getPropertyValue(n)), getComputedStyle(canvas).color];
    const map = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
    map.font = `700 100px ${css.getPropertyValue("--face-display")}`;
    map.font = `700 ${(100 * W * 0.97) / map.measureText("OPENARBITER").width}px ${css.getPropertyValue("--face-display")}`;
    map.textAlign = "center"; map.fillText("OPENARBITER", W / 2, H - size * 3);
    const { data, width } = map.getImageData(0, 0, W, H);
    dots = []; rings = []; stretch = speed = pull = 0;
    for (let y = size / 2; y < H; y += size) for (let x = size / 2; x < W; x += size) {
      if (data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] > 127) dots.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
    }
    draw();
  }
  function draw() {
    const top = dots.length ? dots[0].hy : 0, deep = H - top, s = size * 0.8;
    const level = (x) => top + deep * (0.34 + 0.13 * Math.sin(x / W * 9 + clock) + 0.07 * Math.sin(x / W * 17 - clock * 1.6));
    const groups = [[], [], [], []];
    for (const d of dots) {
      const away = Math.abs(d.x - d.hx) + Math.abs(d.y - d.hy), under = d.hy - level(d.hx);
      groups[away > size * 2 ? 3 : under < 0 ? 0 : under < deep * 0.13 ? 3 : under < deep * 0.3 ? 2 : 1].push(d);
    }
    c.clearRect(0, 0, W, H);
    groups.forEach((g, i) => { c.fillStyle = colours[i]; for (const d of g) c.fillRect(d.x - s / 2, H - (H - d.y) * (1 + stretch) - s / 2, s, s * (1 + stretch)); });
  }
  function frame(now) {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016), reach = W * 0.075, flowing = seen && pause.getAttribute("aria-pressed") === "false"; last = now;
    if (flowing) clock += dt * 0.9;
    let busy = Boolean(pointer) || rings.length > 0;
    rings = rings.filter((r) => (r.at += dt * W * 0.75) < W);
    for (const d of dots) {
      let ax = (d.hx - d.x) * 90, ay = (d.hy - d.y) * 90;
      if (pointer) {
        const dx = d.x - pointer.x, dy = d.y - pointer.y, far = Math.hypot(dx, dy) || 1;
        if (far < reach) { const f = (1 - far / reach) * W * 14; ax += dx / far * f; ay += dy / far * f; }
      }
      for (const r of rings) {
        const dx = d.hx - r.x, dy = d.hy - r.y, far = Math.hypot(dx, dy) || 1, near = 1 - Math.abs(far - r.at) / (W * 0.04);
        if (near > 0) { const f = near * (1 - r.at / W) * W * 5; ax += dx / far * f; ay += dy / far * f; }
      }
      const drag = Math.exp(-9 * dt);
      d.vx = (d.vx + ax * dt) * drag; d.vy = (d.vy + ay * dt) * drag; d.x += d.vx * dt; d.y += d.vy * dt;
      if (Math.abs(d.vx) + Math.abs(d.vy) + Math.abs(d.x - d.hx) + Math.abs(d.y - d.hy) < 0.15) { d.x = d.hx; d.y = d.hy; d.vx = d.vy = 0; } else busy = true;
    }
    speed = (speed + (pull - stretch) * 110 * dt) * Math.exp(-11 * dt); stretch = Math.max(0, stretch + speed * dt);
    if (stretch + Math.abs(speed) + pull < 0.002) stretch = speed = 0; else busy = true;
    draw();
    raf = seen && !still.matches && (flowing || busy) ? requestAnimationFrame(frame) : 0;
  }
  const wake = () => { if (!raf && seen && !still.matches) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  const at = (e) => { const b = canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  canvas.addEventListener("pointermove", (e) => { pointer = at(e); wake(); });
  for (const n of ["pointerleave", "pointercancel"]) canvas.addEventListener(n, () => { pointer = null; });
  canvas.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") pointer = null; });
  canvas.addEventListener("pointerdown", (e) => { rings = [...rings.slice(-3), { ...at(e), at: 0 }]; wake(); });
  // Only listens. The page's own scrolling is never blocked or changed.
  let finger = 0;
  const tug = (by) => {
    if (by <= 0 || innerHeight + scrollY < document.documentElement.scrollHeight - 4) return;
    pull = Math.min(0.35, pull + by * 0.0015); clearTimeout(release); release = setTimeout(() => { pull = 0; }, 140); wake();
  };
  addEventListener("wheel", (e) => tug(e.deltaY), { passive: true });
  addEventListener("touchstart", (e) => { finger = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", (e) => { const y = e.touches[0].clientY; tug((finger - y) * 2); finger = y; }, { passive: true });

  pause.addEventListener("click", () => { pause.setAttribute("aria-pressed", String(pause.getAttribute("aria-pressed") === "false")); wake(); });
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (!seen) pointer = null; wake(); }).observe(canvas);
  for (const query of [dark, still]) query.addEventListener("change", () => { build(); wake(); });
  // Until the font is there, and if the squares can't be made, the plain name stays.
  document.fonts.load('700 100px "Space Grotesk"', "OPENARBITER").then(() => {
    root.dataset.ready = "";
    try { build(); new ResizeObserver(build).observe(canvas); } catch { delete root.dataset.ready; }
  });
}
