// Starter looks: the moments every service has, made from the lights a
// church just added, so a new volunteer has something to press in minutes.
// They follow the house rules for good church lighting: faces always lit
// warm (except where the room is meant to be dark), one colour per moment,
// the house down while people are on stage, never ending in black. Pure.

import { aimToDmx, MOVE_PRESETS } from "./aim";
import type { FixtureValues } from "./dmx";
import { newEffect } from "./effects";
import type { Area, Look, LookCategory } from "./show";
import type { RGB } from "./themes";
import type { Mount, PatchedFixture } from "./types";
import { tr } from "../i18n";

const WARM: RGB = { r: 255, g: 214, b: 170 };
/** Faces: plain white (warm white looks orange on RGB LEDs). */
const WHITE: RGB = { r: 255, g: 255, b: 255 };
const AMBER: RGB = { r: 255, g: 150, b: 40 };
const DEEP_BLUE: RGB = { r: 20, g: 40, b: 255 };

export interface StarterRig {
  fixtures: PatchedFixture[];
  areas: Area[];
  /** Lights that can move. */
  moves: (f: PatchedFixture) => boolean;
  /** Lights with any colour channels (the rest only dim). */
  coloured: (f: PatchedFixture) => boolean;
  /** Hazers and fog: left to the schedule, not looks. */
  isHaze: (f: PatchedFixture) => boolean;
}

/** Colours for the worship looks: the main one and a second. */
export interface StarterColours {
  main: RGB;
  second: RGB;
}
export const DEFAULT_COLOURS: StarterColours = { main: { r: 30, g: 60, b: 255 }, second: { r: 150, g: 0, b: 255 } };

const scale = (c: RGB, k: number): RGB => ({ r: Math.round(c.r * k), g: Math.round(c.g * k), b: Math.round(c.b * k) });

/** The starter set, in service order. `taken` are names already in use:
 *  those looks are left out, so running it twice adds nothing twice. */
export function starterLooks(rig: StarterRig, colours: StarterColours = DEFAULT_COLOURS, taken: string[] = []): Look[] {
  const area = (id: string) => new Set(rig.areas.find((a) => a.id === id)?.fixtureIds ?? []);
  const front = area("front"), house = area("house");
  const lights = rig.fixtures.filter((f) => !rig.isHaze(f));
  // Left to right as the room sees it, for fans and alternating colours.
  const order = [...lights].sort((a, b) => (a.plan?.x ?? a.x) - (b.plan?.x ?? b.x));
  const movers = order.filter((f) => rig.moves(f) && !front.has(f.id));
  const stage = order.filter((f) => !rig.moves(f) && !front.has(f.id) && !house.has(f.id));

  const put = (f: PatchedFixture, level: number, colour?: RGB): FixtureValues =>
    rig.coloured(f) ? { intensity: level, color: colour ?? WARM } : { intensity: level };
  const pointAt = (f: PatchedFixture, i: number, n: number, preset: number): FixtureValues => {
    const a = MOVE_PRESETS[preset].at(i, n);
    return aimToDmx(f.mount as Partial<Mount> | undefined, a);
  };

  type Recipe = { name: string; category: LookCategory; fade: number; face: number; houseAt: number; stageAt: number; stageColour: (i: number) => RGB | undefined; moversAt: number; moverColour: (i: number) => RGB | undefined; preset: number; effect?: "pulse" | "sweep" };
  const alt = (i: number) => (i % 3 === 1 ? colours.second : colours.main);
  const recipes: Recipe[] = [
    { name: tr("Walk in"), category: "Before and after", fade: 5, face: 0.3, houseAt: 0.8, stageAt: 0.5, stageColour: () => AMBER, moversAt: 0.3, moverColour: () => AMBER, preset: 2 },
    { name: tr("Welcome"), category: "Speaking", fade: 3, face: 0.85, houseAt: 0.4, stageAt: 0.45, stageColour: () => scale(WARM, 0.9), moversAt: 0, moverColour: () => undefined, preset: 0 },
    { name: tr("Worship"), category: "Worship", fade: 3, face: 0.7, houseAt: 0.1, stageAt: 0.9, stageColour: alt, moversAt: 0.8, moverColour: alt, preset: 1, effect: "sweep" },
    { name: tr("Worship, quiet"), category: "Worship", fade: 4, face: 0.55, houseAt: 0.05, stageAt: 0.4, stageColour: () => colours.main, moversAt: 0.35, moverColour: () => colours.main, preset: 0, effect: "pulse" },
    { name: tr("Sermon"), category: "Speaking", fade: 4, face: 0.9, houseAt: 0.3, stageAt: 0.3, stageColour: () => DEEP_BLUE, moversAt: 0, moverColour: () => undefined, preset: 0 },
    { name: tr("Prayer"), category: "Speaking", fade: 5, face: 0.5, houseAt: 0.15, stageAt: 0.2, stageColour: () => DEEP_BLUE, moversAt: 0, moverColour: () => undefined, preset: 0 },
    { name: tr("Response"), category: "Worship", fade: 4, face: 0.6, houseAt: 0.15, stageAt: 0.5, stageColour: () => colours.main, moversAt: 0.4, moverColour: () => colours.second, preset: 2 },
    { name: tr("Announcements"), category: "Speaking", fade: 3, face: 0.85, houseAt: 0.5, stageAt: 0.4, stageColour: () => scale(WARM, 0.9), moversAt: 0, moverColour: () => undefined, preset: 0 },
    { name: tr("Walk out"), category: "Before and after", fade: 5, face: 0.4, houseAt: 1, stageAt: 0.5, stageColour: () => AMBER, moversAt: 0.3, moverColour: () => AMBER, preset: 2 },
  ];

  const takenSet = new Set(taken.map((t) => t.trim().toLowerCase()));
  const stamp = Date.now().toString(36);
  const out: Look[] = [];
  recipes.forEach((r, k) => {
    if (takenSet.has(r.name.toLowerCase())) return;
    const values: Record<string, FixtureValues> = {};
    for (const f of lights) {
      if (front.has(f.id)) values[f.id] = put(f, r.face, WHITE);
      else if (house.has(f.id)) values[f.id] = { intensity: r.houseAt };
    }
    stage.forEach((f, i) => (values[f.id] = put(f, r.stageAt, r.stageColour(i))));
    movers.forEach((f, i) => {
      values[f.id] = { ...put(f, r.moversAt, r.moverColour(i) ?? WARM), ...(r.moversAt > 0 ? pointAt(f, i, movers.length, r.preset) : {}) };
    });
    const effects = [];
    if (r.effect === "sweep" && movers.length) effects.push({ ...newEffect("sweep", movers.map((f) => f.id)), id: `fx${stamp}${k}` });
    if (r.effect === "pulse" && stage.length) effects.push({ ...newEffect("pulse", stage.map((f) => f.id)), id: `fx${stamp}${k}`, size: 0.3 });
    out.push({ id: `st${stamp}${k}`, name: r.name, category: r.category, fade: r.fade, trigger: { kind: "tap" }, values, effects });
  });
  return out;
}
