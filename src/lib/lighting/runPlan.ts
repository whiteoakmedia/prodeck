// Lighting, Run: the room drawn as a stage plot (RunPlan.tsx). Each light is
// a small mark for its kind, and what it puts out is drawn as light. These
// are the parts that don't need a canvas: which mark, how the room fits the
// box, which light a tap means.

import type { FixtureKind } from "./types";
import type { Room } from "./show";

/** The mark a light gets: a dot for a wash, a lamp for a fixed spot, a ring
 *  with a lit core for a moving head, a bar for a strip, a pinprick for a
 *  house bulb, a dashed ring for a hazer. */
export type Glyph = "dot" | "lamp" | "head" | "bar" | "bulb" | "haze";

export function glyphOf(kind: FixtureKind, mover: boolean): Glyph {
  if (kind === "haze" || kind === "fog") return "haze";
  if (mover) return "head";
  if (kind === "strip" || kind === "batten") return "bar";
  if (kind === "dimmer") return "bulb";
  if (kind === "spot") return "lamp";
  return "dot";
}

/** Short words a stage plot uses for who stands where. */
export const WHO_LABEL: Record<string, string> = { drums: "DRUMS", keys: "KEYS", bass: "BASS", guitar: "GTR", singer: "VOX", speaker: "SPEAKER" };

/** The part of the room worth drawing, top to bottom (0 to 1): everything on
 *  the plan, with a little air, so an empty back wall or empty seats don't
 *  shrink the stage. */
export function planSpan(room: Room, lights: { x: number; y: number }[]): { y0: number; y1: number } {
  const ys: number[] = lights.map((p) => p.y);
  for (const t of room.things) {
    ys.push(t.y);
    if (t.kind === "platform") ys.push(t.y + t.h);
  }
  if (!ys.length) return { y0: 0, y1: 1 };
  const air = 0.05;
  const y0 = Math.max(0, Math.min(...ys) - air);
  const y1 = Math.min(1, Math.max(...ys) + air);
  // Never so thin it turns into a letterbox.
  return y1 - y0 < 0.3 ? { y0: Math.max(0, (y0 + y1) / 2 - 0.15), y1: Math.min(1, (y0 + y1) / 2 + 0.15) } : { y0, y1 };
}

export interface PlanBox {
  /** Left and top of the room's x 0 and y0, in px. */
  x: number;
  y: number;
  /** The room's full width in px, and the drawn part's height. */
  w: number;
  h: number;
  y0: number;
  y1: number;
}

/** Fits the room (plan x 0 to 1, y0 to y1) into a box, keeping its shape. */
export function fitPlan(width: number, height: number, aspect: number, span: { y0: number; y1: number }, pad: { x: number; top: number; bottom: number }): PlanBox {
  const aw = Math.max(1, width - pad.x * 2);
  const ah = Math.max(1, height - pad.top - pad.bottom);
  const tall = (span.y1 - span.y0) / aspect; // the drawn height, in room widths
  const w = Math.min(aw, ah / tall);
  const h = w * tall;
  return { x: (width - w) / 2, y: pad.top + (ah - h) / 2, w, h, y0: span.y0, y1: span.y1 };
}

export const toPx = (b: PlanBox, p: { x: number; y: number }) => ({ x: b.x + p.x * b.w, y: b.y + ((p.y - b.y0) / (b.y1 - b.y0)) * b.h });
export const fromPx = (b: PlanBox, x: number, y: number) => ({ x: (x - b.x) / b.w, y: b.y0 + ((y - b.y) / b.h) * (b.y1 - b.y0) });

/** The light nearest a tap, within `reach` px. */
export function hitLight<T extends { x: number; y: number }>(lights: T[], x: number, y: number, reach: number): T | null {
  let best: T | null = null;
  let bd = reach;
  for (const l of lights) {
    const d = Math.hypot(l.x - x, l.y - y);
    if (d <= bd) {
      bd = d;
      best = l;
    }
  }
  return best;
}

/** "rgb(r, g, b)" as numbers; grey if it isn't one. */
export function rgbOf(css: string): [number, number, number] {
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(css);
  return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128];
}

/** Lights out in the room in a line (a front pipe, a balcony rail): groups
 *  of three or more within a sliver of each other top to bottom, as the
 *  line they hang on. */
export function pipes(lights: { x: number; y: number }[], below: number): { y: number; x0: number; x1: number }[] {
  const out = lights.filter((l) => l.y > below).sort((a, b) => a.y - b.y);
  const rows: { x: number; y: number }[][] = [];
  for (const l of out) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(l.y - row[row.length - 1].y) < 0.015) row.push(l);
    else rows.push([l]);
  }
  return rows
    .filter((r) => r.length >= 3)
    .map((r) => ({ y: r.reduce((s, l) => s + l.y, 0) / r.length, x0: Math.min(...r.map((l) => l.x)) - 0.025, x1: Math.max(...r.map((l) => l.x)) + 0.025 }));
}
