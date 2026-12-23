// Effects: what a volunteer picks (Pulse on these lights, at the song's
// tempo) turned into what the booth's engine runs (lighting.rs
// apply_effect): each light's brightness, colour and position channels, in
// order across the stage so a chase runs left to right. Pure, so it's tested
// without a rig.

import type { FixtureMode, PatchedFixture } from "./types";
import { firstChannel, hasDimmer } from "./dmx";
import { tr } from "../i18n";

export type EffectKind = "pulse" | "chase" | "bounce" | "sparkle" | "rainbow" | "colourJump" | "sweep" | "circle" | "figureEight" | "nod" | "flicker" | "lightning" | "strobe";

export const EFFECTS: { kind: EffectKind; name: string; what: string; moving?: boolean; colour?: boolean }[] = [
  { kind: "pulse", name: tr("Pulse"), what: tr("Brightness breathes") },
  { kind: "chase", name: tr("Chase"), what: tr("One after another") },
  { kind: "bounce", name: tr("Bounce"), what: tr("A chase across and back") },
  { kind: "sparkle", name: tr("Sparkle"), what: tr("Random lights twinkle") },
  { kind: "rainbow", name: tr("Rainbow"), what: tr("Colour travels across"), colour: true },
  { kind: "colourJump", name: tr("Colour jump"), what: tr("Colours snap round the wheel"), colour: true },
  { kind: "sweep", name: tr("Sweep"), what: tr("Movers swing side to side"), moving: true },
  { kind: "circle", name: tr("Circle"), what: tr("Movers trace a circle"), moving: true },
  { kind: "figureEight", name: tr("Figure eight"), what: tr("Movers trace an eight"), moving: true },
  { kind: "nod", name: tr("Nod"), what: tr("Movers tilt up and down"), moving: true },
  { kind: "flicker", name: tr("Flicker"), what: tr("Like candles") },
  { kind: "lightning", name: tr("Lightning"), what: tr("Random flashes, 3 a second at most") },
  { kind: "strobe", name: tr("Strobe"), what: tr("Flashes, 3 a second at most") },
];

/** An effect saved in a look. */
export interface LookEffect {
  id: string;
  kind: EffectKind;
  fixtureIds: string[];
  /** null: follow the song's tempo (or tap tempo). */
  bpm: number | null;
  /** Beats for one cycle. */
  beats: number;
  /** 0 to 1. */
  size: number;
  /** 0 (together) to 1 (spread across the cycle). */
  spread: number;
}

/** Starting settings that look right for each effect. */
export function newEffect(kind: EffectKind, fixtureIds: string[]): LookEffect {
  const d: Record<EffectKind, [number, number, number]> = {
    // beats, size, spread
    pulse: [4, 0.7, 0.5],
    chase: [4, 1, 1],
    bounce: [4, 1, 0],
    sparkle: [4, 0.8, 0],
    rainbow: [16, 1, 0.6],
    colourJump: [8, 1, 0.5],
    sweep: [8, 0.6, 0.35],
    circle: [8, 0.6, 0.5],
    figureEight: [16, 0.6, 0.25],
    nod: [8, 0.6, 0.3],
    flicker: [1, 0.6, 0],
    lightning: [1, 1, 0],
    strobe: [1, 1, 0],
  };
  const [beats, size, spread] = d[kind];
  return { id: `fx${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind, fixtureIds, bpm: null, beats, size, spread };
}

export interface EngineMember {
  dim: number[];
  rgb: [number, number, number] | null;
  pan: [number, number | null] | null;
  tilt: [number, number | null] | null;
}

export interface EngineEffect {
  id: string;
  kind: EffectKind;
  bpm: number;
  beats: number;
  size: number;
  spread: number;
  members: EngineMember[];
}

/** One light's channels for the engine. */
export function memberOf(f: PatchedFixture, m: FixtureMode): EngineMember {
  const at = (a: string) => {
    const i = m.channels.findIndex((c) => c.attr === a);
    return i >= 0 ? firstChannel(f) + i : null;
  };
  const dimmer = hasDimmer(m);
  const colourAttrs = ["red", "green", "blue", "white", "amber", "uv", "lime"];
  const dim = dimmer
    ? m.channels.flatMap((c, i) => (c.attr === "intensity" ? [firstChannel(f) + i] : []))
    : m.channels.flatMap((c, i) => (colourAttrs.includes(c.attr) ? [firstChannel(f) + i] : []));
  const r = at("red"), g = at("green"), b = at("blue");
  const pan = at("pan"), tilt = at("tilt");
  return {
    dim,
    rgb: r && g && b ? [r, g, b] : null,
    pan: pan ? [pan, at("panFine")] : null,
    tilt: tilt ? [tilt, at("tiltFine")] : null,
  };
}

/** Effects without these lights. An effect left with no lights is gone. */
export function withoutLights(effects: LookEffect[], ids: string[]): LookEffect[] {
  if (!ids.length) return effects;
  const off = new Set(ids);
  return effects.flatMap((e) => {
    const left = e.fixtureIds.filter((id) => !off.has(id));
    return left.length ? [{ ...e, fixtureIds: left }] : [];
  });
}

/** The shortest time a moving light takes for one sweep, circle or nod. */
export const MIN_MOVE_SECONDS = 6;

/** Beats for one cycle of an effect at this tempo. Moving lights keep to the
 *  tempo but err slower: below MIN_MOVE_SECONDS a cycle doubles its beats
 *  (half time, then quarter time), so it still lands on the music without
 *  whipping the heads round in a fast song. Other effects keep their beats. */
export function paceBeats(kind: EffectKind, beats: number, bpm: number): number {
  if (!EFFECTS.find((e) => e.kind === kind)?.moving || !(bpm > 0) || !(beats > 0)) return beats;
  let b = beats;
  while ((b * 60) / bpm < MIN_MOVE_SECONDS && b < 64) b *= 2;
  return b;
}

/** A look's effects for the engine, `prefix` naming the set ("look:", "edit:"). */
export function toEngine(
  effects: LookEffect[],
  fixtures: Map<string, PatchedFixture>,
  modeOf: (f: PatchedFixture) => FixtureMode | undefined,
  tempo: number,
  prefix: string,
): EngineEffect[] {
  return effects.flatMap((e) => {
    const members = e.fixtureIds
      .map((id) => fixtures.get(id))
      .filter((f): f is PatchedFixture => !!f)
      .sort((a, b) => a.x - b.x || a.address - b.address)
      .flatMap((f) => {
        const m = modeOf(f);
        return m ? [memberOf(f, m)] : [];
      });
    if (!members.length) return [];
    const bpm = e.bpm ?? tempo;
    return [{ id: `${prefix}${e.id}`, kind: e.kind, bpm, beats: paceBeats(e.kind, e.beats, bpm), size: e.size, spread: e.spread, members }];
  });
}

/** Tap tempo: beats a minute from the last few taps, or null until there
 *  are enough. A gap over 2 seconds starts again. */
export function tapTempo(taps: number[]): number | null {
  const recent: number[] = [];
  for (let i = taps.length - 1; i > 0; i--) {
    const gap = taps[i] - taps[i - 1];
    if (gap > 2000) break;
    recent.push(gap);
    if (recent.length === 4) break;
  }
  if (recent.length < 2) return null;
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  return Math.round(60000 / avg);
}
