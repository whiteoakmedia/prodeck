// Lights that match the screens: the main colours of what ProPresenter is
// showing (read from its video output over NDI) put on the stage's colour
// lights, so a blue and gold background makes a blue and gold stage with no
// looks built for it. Front light and the house never change, and a look
// can keep its own colours. Screens that are mostly white, black or words
// give no colour, and the look's own colours stay. Pure, so it's tested
// without a screen.

import type { FixtureValues } from "./dmx";
import type { RGB } from "./themes";

export interface ScreenMatch {
  /** The NDI source ProPresenter sends its output as; empty when not set up. */
  source: string;
  /** The lights that take the screen's colours, picked one by one (areas
   *  and groups are shortcuts that tick theirs). Left out: the stage wash
   *  and movers areas, never the front light or the house. */
  lights?: string[];
  /** Seconds to fade to a new colour. */
  fade: number;
}

export const emptyScreenMatch = (): ScreenMatch => ({ source: "", fade: 3 });

/** The lights that follow, left to right as the room sees them. */
export function screenFollowers(
  sc: Pick<ScreenMatch, "lights">,
  fixtures: { id: string; x: number; plan?: { x: number } }[],
  areas: { id: string; fixtureIds: string[] }[],
  frontIds: string[],
): string[] {
  let ids: Set<string>;
  if (sc.lights) ids = new Set(sc.lights);
  else {
    const never = new Set([...frontIds, ...(areas.find((a) => a.id === "house")?.fixtureIds ?? [])]);
    ids = new Set(areas.filter((a) => a.id === "stage" || a.id === "movers").flatMap((a) => a.fixtureIds).filter((id) => !never.has(id)));
  }
  return fixtures
    .filter((f) => ids.has(f.id))
    .sort((a, b) => (a.plan?.x ?? a.x) - (b.plan?.x ?? b.x))
    .map((f) => f.id);
}

const hsv = (r: number, g: number, b: number) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max / 255 };
};
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
export const hueOfColour = (c: RGB) => hsv(c.r, c.g, c.b).h;

/** The screen's main colours, most of it first, at most two. RGBA pixels,
 *  any size (a small copy of the frame is plenty). */
export function screenColours(px: Uint8ClampedArray, w: number, h: number): RGB[] {
  const BINS = 12;
  const weight = new Array<number>(BINS).fill(0);
  const sum = Array.from({ length: BINS }, () => ({ r: 0, g: 0, b: 0 }));
  const n = w * h;
  let lit = 0;
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    const { h: hue, s, v } = hsv(r, g, b);
    if (v >= 0.15) lit++;
    // Dark, grey and white pixels (words, black bars) have no colour to give.
    if (v < 0.15 || s < 0.3) continue;
    const wt = s * v;
    const bin = Math.floor(((hue + 15) % 360) / 30);
    weight[bin] += wt;
    sum[bin].r += r * wt;
    sum[bin].g += g * wt;
    sum[bin].b += b * wt;
  }
  const total = weight.reduce((a, b) => a + b, 0);
  // Judge the lit part of the screen, not the black around it: a dark
  // background with coloured streaks still has a colour. White words, grey
  // and white slides, or a speck of colour give nothing: keep the look's.
  if (!n || total < n * 0.03 || total < lit * 0.08) return [];
  const order = weight.map((wt, i) => ({ wt, i })).sort((a, b) => b.wt - a.wt);
  const vivid = (i: number): RGB => {
    const c = { r: sum[i].r / weight[i], g: sum[i].g / weight[i], b: sum[i].b / weight[i] };
    // A light shows a colour at its fullest: the brightest channel to full.
    const k = 255 / Math.max(1, c.r, c.g, c.b);
    return { r: Math.round(c.r * k), g: Math.round(c.g * k), b: Math.round(c.b * k) };
  };
  const main = vivid(order[0].i);
  const out = [main];
  const second = order.slice(1).find((o) => o.wt >= order[0].wt * 0.25 && hueGap(o.i * 30, order[0].i * 30) >= 60);
  if (second) out.push(vivid(second.i));
  return out;
}

/** Slow off the mark and slow into the new colour (a straight fade starts
 *  and stops with a jolt). */
export const easeInOut = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

const fromHsv = (h: number, s: number, v: number): RGB => {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
};

/** `t` of the way from one colour to another, round the colour wheel the
 *  short way, so the stage stays vivid on the way. Straight across in RGB,
 *  blue to yellow went through grey and red to cyan through a dim white,
 *  which read as a flicker when the screens changed (Cornerstone,
 *  2026-12-03). A white or grey end takes the other end's hue. */
export function blendColour(a: RGB, b: RGB, t: number): RGB {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const x = hsv(a.r, a.g, a.b), y = hsv(b.r, b.g, b.b);
  const hx = x.s < 0.08 ? y.h : x.h, hy = y.s < 0.08 ? x.h : y.h;
  let d = hy - hx;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return fromHsv((hx + d * t + 360) % 360, x.s + (y.s - x.s) * t, x.v + (y.v - x.v) * t);
}

/** A look on its way from one set of colours to another: `to` with the
 *  colour of each light in `ids` blended from what it had in `from`. */
export function blendValues(from: Record<string, FixtureValues>, to: Record<string, FixtureValues>, ids: string[], t: number): Record<string, FixtureValues> {
  const out = { ...to };
  for (const id of ids) {
    const a = from[id]?.color, b = to[id]?.color;
    if (a && b) out[id] = { ...to[id], color: blendColour(a, b, t) };
  }
  return out;
}

/** Worth changing the stage for: a new number of colours, or one that has
 *  moved round the colour wheel by a noticeable amount. */
export function screenChanged(prev: RGB[], next: RGB[]): boolean {
  if (prev.length !== next.length) return true;
  return prev.some((c, i) => hueGap(hueOfColour(c), hueOfColour(next[i])) > 20);
}

/** A look's values with the screen's colours on `ids` (ordered left to
 *  right), over the look's own colours. A light the look has off (or
 *  leaves out) stays off: the screen only ever recolours, it never turns a
 *  light on. Brightness stays the look's. With two colours, every third
 *  lit light takes the second. */
export function withScreenColours(values: Record<string, FixtureValues>, colours: RGB[], ids: string[]): Record<string, FixtureValues> {
  if (!colours.length) return values;
  const out = { ...values };
  let n = 0;
  for (const id of ids) {
    const v = values[id];
    if (!v) continue;
    const lit = (v.intensity ?? 0) > 0.02 || (v.intensity === undefined && !!v.color && Math.max(v.color.r, v.color.g, v.color.b) > 10);
    if (!lit) continue;
    const to = colours.length > 1 && n % 3 === 1 ? colours[1] : colours[0];
    n++;
    // A light with no dimmer is dimmed by its colour: keep its level.
    const level = v.intensity === undefined && v.color ? Math.max(v.color.r, v.color.g, v.color.b) / 255 : 1;
    out[id] = { ...v, color: { r: Math.round(to.r * level), g: Math.round(to.g * level), b: Math.round(to.b * level) } };
  }
  return out;
}

/** Lights with a set colour (Setup) take it in every look, after the
 *  screens. A light the look has off stays off, and one with no dimmer
 *  keeps its level. */
export function withSetColours(values: Record<string, FixtureValues>, set: Record<string, RGB>): Record<string, FixtureValues> {
  const ids = Object.keys(set).filter((id) => values[id]);
  if (!ids.length) return values;
  const out = { ...values };
  for (const id of ids) {
    const v = values[id];
    const lit = (v.intensity ?? 0) > 0.02 || (v.intensity === undefined && !!v.color && Math.max(v.color.r, v.color.g, v.color.b) > 10);
    if (!lit) continue;
    const to = set[id];
    const level = v.intensity === undefined && v.color ? Math.max(v.color.r, v.color.g, v.color.b) / 255 : 1;
    out[id] = { ...v, color: { r: Math.round(to.r * level), g: Math.round(to.g * level), b: Math.round(to.b * level) } };
  }
  return out;
}
