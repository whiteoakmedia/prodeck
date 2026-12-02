// From what a volunteer sets (this colour, this bright, point there) to DMX
// channel values, through each fixture's profile, and back from the DMX
// going out to what the stage view draws. Pure, so it's tested without a rig.

import type { Attr, FixtureMode, PatchedFixture } from "./types";

export type ModeOf = (f: PatchedFixture) => FixtureMode | undefined;

/** What the programmer or a look holds for one fixture. Everything optional:
 *  a look only holds what it changes. */
export interface FixtureValues {
  /** 0 to 1. */
  intensity?: number;
  /** 0 to 255 each. */
  color?: { r: number; g: number; b: number };
  /** 0 to 1 across each axis' full range. */
  pan?: number;
  tilt?: number;
  /** An aim point by id (Show.aims): wins over pan and tilt, so re-aiming
   *  the point moves every look that uses it. */
  aim?: string;
  /** By channel number within the fixture (1 based): gobo, prism, zoom... */
  raw?: Record<number, number>;
}

const COLOR_ATTRS: Attr[] = ["red", "green", "blue", "white", "amber", "uv", "lime", "cyan", "magenta", "yellow"];

export const hasDimmer = (m: FixtureMode) => m.channels.some((c) => c.attr === "intensity");

/** One DMX universe, and how many ProDeck mixes (lighting.rs). */
export const DMX = 512;
export const UNIVERSES = 8;
/** A light's universe, kept in range. */
export const universeOf = (f: PatchedFixture) => Math.max(1, Math.min(UNIVERSES, Math.round(f.universe) || 1));
/** The engine's channel number for a light's first channel: universes run
 *  end to end, so universe 2's channel 1 is 513. */
export const firstChannel = (f: PatchedFixture) => (universeOf(f) - 1) * DMX + f.address;
/** A channel inside the light's own universe (one can't spill into the next). */
const inUniverse = (f: PatchedFixture, i: number) => f.address + i >= 1 && f.address + i <= DMX;

/** Defaults for every universe in use, and which channels the masters scale. */
export function patchInfo(fixtures: PatchedFixture[], modeOf: ModeOf): { defaults: number[]; intensity: number[]; trims: [number, number, number, boolean][] } {
  const used = Math.max(1, ...fixtures.map(universeOf));
  const defaults = new Array(DMX * used).fill(0);
  const intensity: number[] = [];
  const trims: [number, number, number, boolean][] = [];
  for (const f of fixtures) {
    const m = modeOf(f);
    if (!m) continue;
    const dimmer = hasDimmer(m);
    m.channels.forEach((c, i) => {
      if (!inUniverse(f, i)) return;
      const ch = firstChannel(f) + i;
      defaults[ch - 1] = c.default ?? 0;
      // Fixtures with no dimmer: their colour channels are the brightness.
      if (c.attr === "intensity" || (!dimmer && COLOR_ATTRS.includes(c.attr))) {
        intensity.push(ch);
        // Only the lamp's own dimmer is trimmed, never a colour mix.
        const d = f.dimming;
        if (d && c.attr === "intensity") trims.push([ch, clamp(d.from * 255), clamp(d.to * 255), !!d.switchOnly]);
      }
    });
  }
  return { defaults, intensity, trims };
}

const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

/** Hue in degrees and saturation 0 to 1 of an RGB colour. */
export function hueSat(c: { r: number; g: number; b: number }): { hue: number; sat: number } {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let hue = 0;
  if (d > 0) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return { hue, sat: max === 0 ? 0 : d / max };
}

const WHEEL_WORDS: [RegExp, number][] = [
  [/red/i, 0], [/orange|amber/i, 30], [/yellow/i, 55], [/green/i, 120], [/cyan|turquoise|aqua/i, 180],
  [/blue/i, 225], [/purple|lavender|violet|uv/i, 270], [/magenta|pink/i, 310],
];

/** The colour wheel slot nearest a colour, from the wheel's capability labels. */
export function nearestWheelSlot(caps: { from: number; to: number; label: string }[], c: { r: number; g: number; b: number }): number | undefined {
  const { hue, sat } = hueSat(c);
  const slots = caps.filter((k) => !/rotat|scroll|rainbow|split|half|shake|random|auto/i.test(k.label));
  if (sat < 0.25) {
    const open = slots.find((k) => /open|white|no colou?r/i.test(k.label));
    return open ? Math.round((open.from + open.to) / 2) : undefined;
  }
  let best: { v: number; d: number } | undefined;
  for (const k of slots) {
    const w = WHEEL_WORDS.find(([re]) => re.test(k.label));
    if (!w) continue;
    const d = Math.min(Math.abs(w[1] - hue), 360 - Math.abs(w[1] - hue));
    if (!best || d < best.d) best = { v: Math.round((k.from + k.to) / 2), d };
  }
  return best?.v;
}

/** The channel values one fixture needs for `v`: [absolute channel, value]. */
/** `bare` says what a light told only how bright does with its colour:
 *  "white" for looks (a colour light with a dimmer would otherwise sit dark),
 *  "keep" for levels layered over a look (the schedule, house up), which
 *  must leave the look's colour alone. */
export function channelsFor(f: PatchedFixture, m: FixtureMode, v: FixtureValues, bare: "white" | "keep" = "white"): [number, number][] {
  const out = new Map<number, number>();
  const set = (i: number, val: number) => {
    if (inUniverse(f, i)) out.set(firstChannel(f) + i, clamp(val));
  };
  const idx = (a: Attr) => m.channels.findIndex((c) => c.attr === a);
  const dimmer = hasDimmer(m);
  const level = v.intensity;
  if (level !== undefined && dimmer) set(idx("intensity"), level * 255);

  // Colour: straight onto RGB, white taken out of the mix where the fixture
  // has a white LED; a wheel picks its nearest slot.
  // Told only how bright: white, as on any console. (A colour light with a
  // dimmer and no colour would otherwise sit dark.)
  const col = v.color ?? (level !== undefined && (bare === "white" || !dimmer) ? { r: 255, g: 255, b: 255 } : undefined);
  if (col) {
    let { r, g, b } = col;
    let w = 0;
    if (idx("white") >= 0 && idx("red") >= 0) {
      w = Math.min(r, g, b);
      r -= w; g -= w; b -= w;
    } else if (idx("white") >= 0) w = Math.max(r, g, b);
    const scale = !dimmer && level !== undefined ? level : 1;
    const parts: Partial<Record<Attr, number>> = { red: r, green: g, blue: b, white: w, amber: 0, uv: 0, lime: 0 };
    m.channels.forEach((c, i) => {
      if (c.attr in parts) set(i, (parts[c.attr] ?? 0) * scale);
    });
    const wheel = idx("colorWheel");
    if (wheel >= 0) {
      const slot = nearestWheelSlot(m.channels[wheel].capabilities ?? [], col);
      if (slot !== undefined) set(wheel, slot);
    }
  } else if (level !== undefined && !dimmer) {
    // A dimmerless fixture told only "brighter": scale the colour it already has.
    m.channels.forEach((c, i) => {
      if (COLOR_ATTRS.includes(c.attr)) set(i, (c.default ?? 255) * level);
    });
  }

  // Position: 16 bit across coarse and fine.
  const pos = (val: number | undefined, coarse: Attr, fine: Attr) => {
    if (val === undefined) return;
    const x = Math.round(Math.max(0, Math.min(1, val)) * 65535);
    if (idx(coarse) >= 0) set(idx(coarse), x >> 8);
    if (idx(fine) >= 0) set(idx(fine), x & 0xff);
  };
  pos(v.pan, "pan", "panFine");
  pos(v.tilt, "tilt", "tiltFine");

  for (const [k, val] of Object.entries(v.raw ?? {})) set(Number(k) - 1, val);
  return [...out.entries()];
}

/** What the stage view draws for one fixture, from the DMX going out. */
export function lookFromFrame(f: PatchedFixture, m: FixtureMode | undefined, frame: number[]): { color: string; level: number; pan?: number; tilt?: number } {
  if (!m) return { color: "#3a4c60", level: 0 };
  const at = (a: Attr) => {
    const i = m.channels.findIndex((c) => c.attr === a);
    return i >= 0 ? frame[firstChannel(f) - 1 + i] ?? 0 : undefined;
  };
  const dim = at("intensity");
  let r = at("red"), g = at("green"), b = at("blue");
  const w = at("white") ?? 0, a = at("amber") ?? 0;
  let level: number;
  if (r === undefined && g === undefined && b === undefined) {
    // No colour mixing: a bulb glows warm; a wheel fixture shows its slot.
    const warm = m.channels.length === 1;
    const slot = wheelColor(m, (i) => frame[firstChannel(f) - 1 + i] ?? 0);
    [r, g, b] = slot ?? (warm ? [255, 190, 120] : [240, 240, 255]);
    level = (dim ?? 0) / 255;
  } else {
    r = Math.min(255, (r ?? 0) + w + a);
    g = Math.min(255, (g ?? 0) + w + a * 0.6);
    b = Math.min(255, (b ?? 0) + w);
    const peak = Math.max(r, g, b);
    level = dim !== undefined ? (dim / 255) * (peak > 0 ? 1 : 0) : peak / 255;
    if (peak > 0) { r = (r / peak) * 255; g = (g / peak) * 255; b = (b / peak) * 255; }
  }
  const pan = at("pan"), tilt = at("tilt");
  return {
    color: `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`,
    level,
    pan: pan !== undefined ? pan / 255 : undefined,
    tilt: tilt !== undefined ? tilt / 255 : undefined,
  };
}

/** The colour a wheel (or colour macro) is on, from its slot's label. */
export function wheelColor(m: FixtureMode, value: (channelIndex: number) => number): [number, number, number] | undefined {
  const i = m.channels.findIndex((c) => c.attr === "colorWheel" || c.attr === "colorMacro");
  if (i < 0) return undefined;
  const v = value(i);
  const cap = m.channels[i].capabilities?.find((k) => v >= k.from && v <= k.to);
  if (!cap) return undefined;
  if (/open|white|no colou?r/i.test(cap.label)) return [240, 240, 255];
  const w = WHEEL_WORDS.find(([re]) => re.test(cap.label));
  if (!w) return undefined;
  const h = w[1] / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const [rr, gg, bb] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  return [Math.round(rr * 255), Math.round(gg * 255), Math.round(bb * 255)];
}
