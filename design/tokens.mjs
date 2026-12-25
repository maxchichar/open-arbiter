// The tokens each theme sets, the pairs that must be readable, and the contrast formula (WCAG 2.2, 1.4.3).
import { readFileSync } from "node:fs";

export const MODES = ["light", "dark"];
const BACKS = ["background", "surface", "card", "sunken"];
const STATES = ["success", "warning", "destructive"];
export const TOKENS = [...BACKS, "foreground", "muted-foreground", "border", "input", "primary", "primary-hover", "primary-foreground", "link",
  "accent", "accent-foreground", "ring", "mark", ...STATES.flatMap((s) => [s, `${s}-tint`]), "band", "band-foreground"];

/** { light: { token: "#rrggbb" }, dark: {…} } of themes/<name>.css. */
export function readTheme(name) {
  const css = readFileSync(new URL(`themes/${name}.css`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const [light, dark] = css.split("@media (prefers-color-scheme: dark)");
  if (dark === undefined) throw new Error(`${name}: no dark mode`);
  const values = (part) => Object.fromEntries([...part.matchAll(/--([\w-]+):\s*(#[^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  return { light: values(light), dark: values(dark) };
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** What is drawn on what: text needs 4.5:1, the edge of a field, the focus outline and marks need 3:1. */
export function pairs() {
  const on = (min, fronts, backs) => fronts.flatMap((front) => backs.map((back) => ({ front, back, min })));
  return [
    ...on(4.5, ["foreground", "muted-foreground", "link", ...STATES], BACKS),
    ...on(4.5, ["primary-foreground"], ["primary", "primary-hover"]),
    ...on(4.5, ["accent-foreground", "link", "muted-foreground", "foreground"], ["accent"]),
    ...on(4.5, ["band-foreground"], ["band"]),
    ...STATES.flatMap((s) => on(4.5, [s, "foreground", "muted-foreground"], [`${s}-tint`])),
    ...on(3, ["input", "ring", "mark"], BACKS),
  ];
}
