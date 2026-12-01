import { describe, expect, it } from "vitest";
import { memberOf, newEffect, tapTempo, toEngine } from "../lib/lighting/effects";
import type { FixtureMode, PatchedFixture } from "../lib/lighting/types";

const fx = (id: string, address: number, x: number): PatchedFixture => ({ id, name: id, profileId: "p", mode: "m", universe: 1, address, x, y: 0 });
const rgb: FixtureMode = { name: "m", channels: [{ name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }] };
const mover: FixtureMode = { name: "m", channels: [{ name: "Pan", attr: "pan" }, { name: "Pan fine", attr: "panFine" }, { name: "Tilt", attr: "tilt" }, { name: "Dim", attr: "intensity" }] };

describe("lighting effects", () => {
  it("dims a dimmerless light through its colours and finds its RGB", () => {
    expect(memberOf(fx("a", 10, 0), rgb)).toEqual({ dim: [10, 11, 12], rgb: [10, 11, 12], pan: null, tilt: null });
  });

  it("dims a mover through its dimmer and finds pan with fine, tilt without", () => {
    expect(memberOf(fx("a", 100, 0), mover)).toEqual({ dim: [103], rgb: null, pan: [100, 101], tilt: [102, null] });
  });

  it("orders lights left to right on stage and follows the tempo unless set", () => {
    const lights = new Map([["r", fx("r", 20, 0.9)], ["l", fx("l", 10, 0.1)]]);
    const e = { ...newEffect("chase", ["r", "l"]), id: "x" };
    const [out] = toEngine([e], lights, () => rgb, 72, "look:");
    expect(out.id).toBe("look:x");
    expect(out.bpm).toBe(72);
    expect(out.members.map((m) => m.dim[0])).toEqual([10, 20]);
    expect(toEngine([{ ...e, bpm: 120 }], lights, () => rgb, 72, "look:")[0].bpm).toBe(120);
  });

  it("drops an effect with no lights left in the rig", () => {
    expect(toEngine([newEffect("pulse", ["gone"])], new Map(), () => rgb, 72, "look:")).toEqual([]);
  });

  it("reads tap tempo from the last taps, and starts again after a pause", () => {
    expect(tapTempo([0, 500])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0, 500, 1000, 5000, 5833, 6666])).toBe(72);
  });
});
