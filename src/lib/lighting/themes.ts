// Colour themes: a palette for a season or a series ("Christmas: deep red
// and gold"), put on any looks at once. Each look keeps its shape (which
// lights are on, how bright, what moves); only its colours change. Its main
// colour becomes the theme's first, its second colour the theme's second,
// and so on. White and the warm light on people's faces stay as they are.
// Pure, so it's tested without a rig.

import type { FixtureValues } from "./dmx";
import type { Look } from "./show";
import { tr } from "../i18n";

export type RGB = { r: number; g: number; b: number };

export interface Theme {
  id: string;
  name: string;
  /** Main colour first, then the others. */
  colours: RGB[];
}

export const SEASONS: Theme[] = [
  { id: "christmas", name: tr("Christmas"), colours: [{ r: 200, g: 16, b: 32 }, { r: 255, g: 176, b: 50 }, { r: 20, g: 140, b: 60 }] },
  { id: "advent", name: tr("Advent"), colours: [{ r: 110, g: 40, b: 210 }, { r: 30, g: 60, b: 220 }] },
  { id: "lent", name: tr("Lent"), colours: [{ r: 120, g: 40, b: 170 }, { r: 60, g: 20, b: 120 }] },
  { id: "easter", name: tr("Easter"), colours: [{ r: 255, g: 200, b: 90 }, { r: 255, g: 150, b: 40 }, { r: 180, g: 120, b: 255 }] },
  { id: "pentecost", name: tr("Pentecost"), colours: [{ r: 255, g: 30, b: 10 }, { r: 255, g: 120, b: 0 }] },
  { id: "ocean", name: tr("Ocean"), colours: [{ r: 20, g: 80, b: 255 }, { r: 0, g: 200, b: 190 }] },
  { id: "sunrise", name: tr("Sunrise"), colours: [{ r: 255, g: 110, b: 20 }, { r: 255, g: 60, b: 140 }] },
];

const hueOf = ({ r, g, b }: RGB): number => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const satOf = ({ r, g, b }: RGB) => {
  const max = Math.max(r, g, b);
  return max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
};
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** Pale colours and whites (faces, tungsten looks) aren't a look's colour. */
export const isColour = (c: RGB) => satOf(c) >= 0.35 && Math.max(c.r, c.g, c.b) >= 40;

/** A look's colours, most used first, each with the lights that have it.
 *  Colours within 35 degrees of hue count as one. */
export function lookColours(values: Record<string, FixtureValues>, skip: (id: string) => boolean = () => false): { hue: number; ids: string[] }[] {
  const groups: { hue: number; ids: string[] }[] = [];
  for (const [id, v] of Object.entries(values)) {
    if (!v.color || skip(id) || !isColour(v.color)) continue;
    const h = hueOf(v.color);
    const g = groups.find((x) => hueGap(x.hue, h) <= 35);
    if (g) g.ids.push(id);
    else groups.push({ hue: h, ids: [id] });
  }
  return groups.sort((a, b) => b.ids.length - a.ids.length);
}

/** The look in the theme's colours. A light keeps its own brightness in
 *  its colour (lights with no dimmer are dimmed by their colour). */
export function recolourLook(look: Look, theme: Theme, isFront: (id: string) => boolean): { look: Look; changed: number } {
  if (!theme.colours.length) return { look, changed: 0 };
  const groups = lookColours(look.values, isFront);
  const values = { ...look.values };
  let changed = 0;
  groups.forEach((g, i) => {
    const to = theme.colours[i % theme.colours.length];
    for (const id of g.ids) {
      const from = values[id].color!;
      const scale = Math.max(from.r, from.g, from.b) / Math.max(1, to.r, to.g, to.b);
      const c = { r: Math.round(Math.min(255, to.r * scale)), g: Math.round(Math.min(255, to.g * scale)), b: Math.round(Math.min(255, to.b * scale)) };
      values[id] = { ...values[id], color: c };
      changed++;
    }
  });
  return { look: changed ? { ...look, values } : look, changed };
}

/** Plain words for the plan drafter: "deep red (#c81020) and gold (#ffb032)". */
export function describeTheme(t: Theme): string {
  const names = t.colours.map((c) => `${nameOf(c)} (${hexOf(c)})`);
  return names.length > 1 ? tr`${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}

const NAMES: [number, string][] = [
  [0, "red"], [20, "orange red"], [32, "orange"], [45, "gold"], [60, "yellow"], [100, "lime"], [130, "green"], [165, "teal"],
  [190, "cyan"], [210, "sky blue"], [230, "blue"], [255, "deep blue"], [275, "purple"], [300, "magenta"], [330, "pink"], [350, "red"],
];
export function nameOf(c: RGB): string {
  if (!isColour(c)) return Math.max(c.r, c.g, c.b) > 200 && c.b < c.r * 0.8 ? "warm white" : "white";
  const h = hueOf(c);
  const best = NAMES.reduce((a, b) => (hueGap(b[0], h) < hueGap(a[0], h) ? b : a));
  const deep = Math.max(c.r, c.g, c.b) < 190 && best[1] !== "deep blue" ? "deep " : "";
  return deep + best[1];
}

export const hexOf = (c: RGB) => `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
export function fromHex(h: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
