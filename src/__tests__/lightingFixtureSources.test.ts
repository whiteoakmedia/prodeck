import { describe, expect, it } from "vitest";
import { candidatesFor, kindFromType, matchMode, oflToProfile, qxfToProfile, searchIndex, type IndexEntry } from "../lib/lighting/fixtureSources";
import { freeAddress } from "../lib/lighting/show";
import type { PatchedFixture } from "../lib/lighting/types";

// Made-up lights in each library's format.
const ofl = {
  name: "Test Wash 7",
  categories: ["Color Changer"],
  availableChannels: {
    Dimmer: { capability: { type: "Intensity" } },
    "Dimmer fine": { capability: { type: "Intensity" } },
    Red: { capability: { type: "ColorIntensity", color: "Red" } },
    Green: { capability: { type: "ColorIntensity", color: "Green" } },
    Blue: { capability: { type: "ColorIntensity", color: "Blue" } },
    Strobe: {
      capabilities: [
        { dmxRange: [0, 9], type: "ShutterStrobe", shutterEffect: "Closed" },
        { dmxRange: [10, 19], type: "ShutterStrobe", shutterEffect: "Open" },
        { dmxRange: [20, 255], type: "ShutterStrobe", shutterEffect: "Strobe" },
      ],
    },
    Pan: { fineChannelAliases: ["Pan fine"], capability: { type: "Pan" } },
  },
  modes: [
    { name: "4 channel", channels: ["Red", "Green", "Blue", "Dimmer"] },
    { name: "7 channel", channels: ["Dimmer", "Red", "Green", "Blue", "Strobe", "Pan", "Pan fine"] },
    { name: "Pixels", channels: ["Dimmer", { insert: "matrixChannels" }] },
  ],
};

const qxf = `<?xml version="1.0" encoding="UTF-8"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
 <Manufacturer>Testco</Manufacturer>
 <Model>Spot 9</Model>
 <Type>Moving Head</Type>
 <Channel Name="Pan" Preset="PositionPan"/>
 <Channel Name="Pan fine" Preset="PositionPanFine"/>
 <Channel Name="Tilt"><Group Byte="0">Tilt</Group></Channel>
 <Channel Name="Dimmer" Preset="IntensityMasterDimmer"/>
 <Channel Name="Red"><Group Byte="0">Intensity</Group><Colour>Red</Colour></Channel>
 <Channel Name="Shutter">
  <Group Byte="0">Shutter</Group>
  <Capability Min="0" Max="19">Closed</Capability>
  <Capability Min="20" Max="24">Open</Capability>
 </Channel>
 <Channel Name="Gobo">
  <Group Byte="0">Gobo</Group>
  <Capability Min="0" Max="9">Open</Capability>
  <Capability Min="10" Max="19">Star</Capability>
 </Channel>
 <Channel Name="Zoom"><Group Byte="0">Beam</Group></Channel>
 <Mode Name="Basic">
  <Channel Number="1">Tilt</Channel>
  <Channel Number="0">Pan</Channel>
  <Channel Number="2">Dimmer</Channel>
 </Mode>
 <Mode Name="Extended">
  <Channel Number="0">Pan</Channel><Channel Number="1">Pan fine</Channel><Channel Number="2">Tilt</Channel>
  <Channel Number="3">Dimmer</Channel><Channel Number="4">Red</Channel><Channel Number="5">Shutter</Channel>
  <Channel Number="6">Gobo</Channel><Channel Number="7">Zoom</Channel>
 </Mode>
</FixtureDefinition>`;

describe("lights from the fixture libraries", () => {
  it("reads an Open Fixture Library light, skipping pixel-mapped modes", () => {
    const p = oflToProfile(ofl, "Testco");
    expect(p).toMatchObject({ id: "testco/test-wash-7", maker: "Testco", model: "Test Wash 7", kind: "par" });
    expect(p.modes.map((m) => m.name)).toEqual(["4 channel", "7 channel"]);
    const seven = p.modes[1].channels;
    expect(seven.map((c) => c.attr)).toEqual(["intensity", "red", "green", "blue", "shutter", "pan", "panFine"]);
    expect(seven[4].default).toBe(10);
    expect(seven[4].capabilities?.map((c) => c.label)).toEqual(["Closed", "Open", "Strobe"]);
    expect(seven[5].default).toBe(128);
  });

  it("reads a QLC+ light, channels in their numbered order", () => {
    const p = qxfToProfile(qxf);
    expect(p).toMatchObject({ id: "testco/spot-9", kind: "spot" });
    expect(p.modes[0].channels.map((c) => c.attr)).toEqual(["pan", "tilt", "intensity"]);
    const ext = p.modes[1].channels;
    expect(ext.map((c) => c.attr)).toEqual(["pan", "panFine", "tilt", "intensity", "red", "shutter", "gobo", "zoom"]);
    expect(ext[5].default).toBe(20);
    expect(ext[6].capabilities?.[1].label).toBe("Star");
  });

  it("names kinds the way the stage view draws them", () => {
    expect(kindFromType("Moving Head", "Rogue R2 Wash")).toBe("wash");
    expect(kindFromType("Moving Head", "Pointe Beam")).toBe("beam");
    expect(kindFromType("Color Changer", "COLORado Batten 72")).toBe("batten");
    expect(kindFromType("Hazer", "Jem Compact")).toBe("haze");
    expect(kindFromType("Dimmer", "4 channel pack")).toBe("dimmer");
  });

  it("picks the patch list's mode by name, or by channel count", () => {
    const p = oflToProfile(ofl, "Testco");
    expect(matchMode(p, "7 Channel")?.name).toBe("7 channel");
    expect(matchMode(p, "Mode 2", 4)?.name).toBe("4 channel");
    expect(matchMode(p, "Mode 9", 12)).toBeUndefined();
  });
});

describe("searching for lights", () => {
  const entries: IndexEntry[] = [
    ["Chauvet", "Rogue R2 Wash", "Moving Head", "q", "a"],
    ["Chauvet Professional", "Rogue R2 Wash", "Moving Head", "o", "b"],
    ["Chauvet", "Rogue R1 Spot", "Moving Head", "q", "c"],
    ["Martin", "Rush MH 3 Beam", "Moving Head", "q", "d"],
  ];

  it("matches every word, best first, and shows a light in both libraries once", () => {
    const hits = searchIndex(entries, "rogue wash");
    expect(hits.map((h) => h[4])).toEqual(["a"]);
    expect(searchIndex(entries, "rogue").length).toBe(2);
    expect(searchIndex(entries, "")).toEqual([]);
  });

  it("finds candidates for a patch list's maker and model", () => {
    expect(candidatesFor(entries, "Chauvet", "Rogue R1 Spot").map((e) => e[4])).toEqual(["c"]);
    expect(candidatesFor(entries, "Robe", "Rogue R1 Spot")).toEqual([]);
  });
});

describe("free addresses", () => {
  const fx = (address: number): PatchedFixture => ({ id: String(address), name: "", profileId: "p", mode: "m", universe: 1, address, x: 0, y: 0 });

  it("finds the first run of channels nothing else uses", () => {
    const rig = [fx(1), fx(5), fx(20)];
    expect(freeAddress(rig, () => 4, 4)).toBe(9);
    expect(freeAddress(rig, () => 4, 11)).toBe(9);
    expect(freeAddress(rig, () => 4, 12)).toBe(24);
    expect(freeAddress([], () => 1, 3)).toBe(1);
    expect(freeAddress([fx(1)], () => 512, 1)).toBe(0);
  });
});

import { runningDefault } from "../lib/lighting/fixtureSources";
import { LIBRARY } from "../lib/lighting/library";
import { patchInfo } from "../lib/lighting/dmx";

describe("hazers that need their heater on", () => {
  it("holds a control channel in its heater-on range", () => {
    expect(runningDefault([{ from: 0, to: 50, label: "Idle" }, { from: 151, to: 200, label: "Heater off and shutdown" }, { from: 201, to: 255, label: "Heater on (normal operation)" }])).toBe(228);
    expect(runningDefault([{ from: 0, to: 255, label: "No function" }])).toBeUndefined();
  });

  it("sends the Jem Compact Hazer Pro its heater on at rest, so turning haze on makes haze", () => {
    const jem = LIBRARY.find((p) => p.id === "martin/jem-compact-hazer-pro")!;
    const info = patchInfo([{ id: "h", name: "Hazer", profileId: jem.id, mode: "Mode 1", universe: 1, address: 100, x: 0, y: 0 }], () => jem.modes[0]);
    expect(info.defaults[99]).toBe(0);
    expect(info.defaults[101]).toBeGreaterThanOrEqual(201);
  });
});

import { makeProfile } from "../pages/lighting/MakeLight";

describe("a light made from its manual", () => {
  it("becomes a profile with its channels in order and its rest values", () => {
    const p = makeProfile("Testco", "Par 9", "par", "", [
      { name: "Dimmer", attr: "intensity", rest: 0 },
      { name: "Red", attr: "red", rest: 0 },
      { name: "Shutter", attr: "shutter", rest: 255 },
    ]);
    expect(p.id).toBe("custom/testco/par-9");
    expect(p.modes[0].name).toBe("3 channel");
    expect(p.modes[0].channels.map((c) => c.attr)).toEqual(["intensity", "red", "shutter"]);
    expect(p.modes[0].channels[2].default).toBe(255);
    expect(p.modes[0].channels[0].default).toBeUndefined();
  });
});
