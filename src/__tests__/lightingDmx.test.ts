import { describe, expect, it } from "vitest";
import { channelsFor, lookFromFrame, nearestWheelSlot, patchInfo } from "../lib/lighting/dmx";
import type { FixtureMode, PatchedFixture } from "../lib/lighting/types";

const fx = (address: number): PatchedFixture => ({ id: "a", name: "A", profileId: "x", mode: "m", universe: 1, address, x: 0, y: 0 });
const rgbw: FixtureMode = { name: "m", channels: [{ name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }, { name: "W", attr: "white" }] };
const dimRgb: FixtureMode = { name: "m", channels: [{ name: "Dim", attr: "intensity" }, { name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }] };
const mover: FixtureMode = {
  name: "m",
  channels: [
    { name: "Pan", attr: "pan", default: 128 },
    { name: "Pan fine", attr: "panFine" },
    { name: "Tilt", attr: "tilt", default: 128 },
    { name: "Tilt fine", attr: "tiltFine" },
    { name: "Colour", attr: "colorWheel", capabilities: [{ from: 0, to: 9, label: "Open" }, { from: 10, to: 19, label: "Red" }, { from: 20, to: 29, label: "Deep blue" }, { from: 30, to: 39, label: "Rainbow rotation" }] },
    { name: "Dimmer", attr: "intensity" },
  ],
};

describe("lighting channels", () => {
  it("takes white out of an RGBW mix and dims a fixture with no dimmer through its colours", () => {
    const ch = new Map(channelsFor(fx(10), rgbw, { color: { r: 255, g: 255, b: 100 }, intensity: 0.5 }));
    expect([ch.get(10), ch.get(11), ch.get(12), ch.get(13)]).toEqual([78, 78, 0, 50]);
  });

  it("uses the dimmer channel when there is one, colour at full", () => {
    const ch = new Map(channelsFor(fx(1), dimRgb, { color: { r: 255, g: 0, b: 0 }, intensity: 0.4 }));
    expect([ch.get(1), ch.get(2), ch.get(3)]).toEqual([102, 255, 0]);
  });

  it("lights a colour light white when it's told only how bright", () => {
    const ch = new Map(channelsFor(fx(1), dimRgb, { intensity: 0.6 }));
    expect([ch.get(1), ch.get(2), ch.get(3), ch.get(4)]).toEqual([153, 255, 255, 255]);
  });

  it("leaves the colour alone for a level laid over a look", () => {
    const ch = new Map(channelsFor(fx(1), dimRgb, { intensity: 0.6 }, "keep"));
    expect([ch.get(1), ch.get(2)]).toEqual([153, undefined]);
    // A light with no dimmer still needs its colours to show a level.
    const bare = new Map(channelsFor(fx(10), rgbw, { intensity: 0.5 }, "keep"));
    expect(bare.get(13)).toBe(128);
  });

  it("splits pan and tilt over coarse and fine, and picks the nearest wheel colour", () => {
    const ch = new Map(channelsFor(fx(100), mover, { pan: 0.5, tilt: 1, color: { r: 0, g: 40, b: 255 } }));
    expect([ch.get(100), ch.get(101), ch.get(102), ch.get(103)]).toEqual([128, 0, 255, 255]);
    expect(ch.get(104)).toBe(25);
    expect(nearestWheelSlot(mover.channels[4].capabilities!, { r: 255, g: 255, b: 255 })).toBe(5);
  });

  it("marks dimmers, and colours of dimmerless fixtures, as intensity; keeps defaults", () => {
    const info = patchInfo([fx(1), { ...fx(5), id: "b" }, { ...fx(20), id: "c" }], (f) => (f.id === "a" ? dimRgb : f.id === "b" ? rgbw : mover));
    expect(info.intensity).toEqual([1, 5, 6, 7, 8, 25]);
    expect(info.defaults[19]).toBe(128);
  });

  it("reads back what a fixture shows from the frame", () => {
    const frame = new Array(512).fill(0);
    frame[0] = 255; frame[1] = 255;
    const l = lookFromFrame(fx(1), dimRgb, frame);
    expect(l.level).toBe(1);
    expect(l.color).toBe("rgb(255, 0, 0)");
  });
});
