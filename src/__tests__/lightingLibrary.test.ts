import { describe, expect, it } from "vitest";
import { LIBRARY, findProfile, modeOf } from "../lib/lighting/library";
import type { Attr } from "../lib/lighting/types";

// The church's patch list: maker, model, mode, channel count.
const RIG: [string, string, string, number][] = [
  ["Generic", "Bulb", "Mode 1", 1],
  ["ETC", "ColorSource Spot V v1.1", "RGB", 3],
  ["Chauvet", "COLORado 1-Quad Tour", "AR2.S", 6],
  ["Generic", "PAR Wash (RGBW)", "Mode 1", 4],
  ["Chauvet", "COLORado Batten 72 Tour", "ARC1", 3],
  ["Chauvet", "Rogue R1 Spot", "Mode 2", 16],
  ["American DJ", "Mega QA PAR38", "Mode 1", 1],
  ["American DJ", "Mega QA PAR38", "Mode 5", 5],
  ["American DJ", "Mega QA PAR38", "Mode 8", 8],
  ["Chauvet", "COLORstrip", "Mode 1", 4],
  ["Chauvet", "COLORstrip Mini", "Mode 1", 4],
  ["Chauvet", "Rogue R2 Wash", "15CH", 15],
  ["Robe", "Robin Spikie", "Mode 1", 27],
  ["Martin", "RUSH MH 10 Beam FX", "Basic", 24],
  ["Blizzard Lighting", "Colorise Zoom", "Mode 4", 11],
  ["Generic", "Fog Machine", "Mode 1", 1],
  ["Martin", "Jem Compact Hazer Pro", "Mode 1", 3],
];

// Every Attr exactly once: the compiler fails this if types.ts gains or loses one.
const ATTRS = {
  intensity: 1, red: 1, green: 1, blue: 1, white: 1, amber: 1, uv: 1, lime: 1, cyan: 1, magenta: 1, yellow: 1,
  cto: 1, colorWheel: 1, colorMacro: 1, pan: 1, panFine: 1, tilt: 1, tiltFine: 1, ptSpeed: 1, gobo: 1,
  goboRotate: 1, gobo2: 1, prism: 1, prismRotate: 1, focus: 1, zoom: 1, iris: 1, frost: 1, shutter: 1,
  strobe: 1, effect: 1, effectSpeed: 1, control: 1, haze: 1, fan: 1, fog: 1, other: 1,
} satisfies Record<Attr, 1>;
const VALID = new Set(Object.keys(ATTRS));

describe("lighting fixture library", () => {
  it.each(RIG)("%s %s in %s has %i channels", (maker, model, mode, count) => {
    const p = findProfile(maker, model);
    expect(p, `${maker} ${model}`).toBeDefined();
    const m = modeOf(p!, mode);
    expect(m, `${maker} ${model} ${mode}`).toBeDefined();
    expect(m!.channels.length).toBe(count);
  });

  it("matches maker, model and mode in any case", () => {
    const p = findProfile("chauvet", "rogue r2 wash");
    expect(p?.model).toBe("Rogue R2 Wash");
    expect(modeOf(p!, "15ch")?.name).toBe("15CH");
    expect(findProfile("Chauvet", "Rogue R3 Wash")).toBeUndefined();
    expect(modeOf(p!, "Mode 9")).toBeUndefined();
  });

  it("gives every profile a unique id", () => {
    const ids = LIBRARY.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
  });

  it("uses only valid attrs, defaults and capability ranges", () => {
    for (const p of LIBRARY) {
      for (const m of p.modes) {
        for (const c of m.channels) {
          const where = `${p.id} ${m.name} ${c.name}`;
          expect(VALID.has(c.attr), `${where}: ${c.attr}`).toBe(true);
          if (c.default !== undefined) {
            expect(c.default, where).toBeGreaterThanOrEqual(0);
            expect(c.default, where).toBeLessThanOrEqual(255);
          }
          let last = -1;
          for (const k of c.capabilities ?? []) {
            expect(k.from, `${where} ${k.label}`).toBeGreaterThan(last);
            expect(k.to, `${where} ${k.label}`).toBeGreaterThanOrEqual(k.from);
            expect(k.to, `${where} ${k.label}`).toBeLessThanOrEqual(255);
            last = k.to;
          }
        }
      }
    }
  });

  it("parks moving heads centred with the shutter open", () => {
    for (const p of LIBRARY) {
      for (const m of p.modes) {
        for (const c of m.channels) {
          if (c.attr === "pan" || c.attr === "tilt") expect(c.default).toBe(128);
          if (c.attr === "shutter") {
            const open = c.capabilities?.find((k) => c.default! >= k.from && c.default! <= k.to);
            expect(open?.label, `${p.id} ${c.name}`).toMatch(/open/i);
          }
        }
      }
    }
  });
});

import { patchInfo } from "../lib/lighting/dmx";
import { profileById } from "../lib/lighting/library";
describe("Rogue R2 Wash", () => {
  it("opens wide when a look doesn't set the zoom", () => {
    const p = profileById("chauvet/rogue-r2-wash")!;
    const m = p.modes.find((x) => x.name === "15CH")!;
    const zoom = m.channels.findIndex((c) => c.attr === "zoom");
    const { defaults } = patchInfo([{ id: "w", name: "w", profileId: p.id, mode: "15CH", address: 1, universe: 1, x: 0, y: 0 } as never], () => m);
    expect(defaults[zoom]).toBeGreaterThan(150);
  });
});
