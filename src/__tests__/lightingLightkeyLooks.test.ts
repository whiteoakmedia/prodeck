import { describe, expect, it } from "vitest";
import { Uid } from "../lib/lighting/bplist";
import { kelvinColour, lightkeyColour, lightkeyToLooks, readLightkeyLooks, type LightkeyLook } from "../lib/lighting/lightkey";
import type { FixtureMode, PatchedFixture } from "../lib/lighting/types";
import { bplist, type V } from "./bplistWriter";

const fx = (id: string, name: string, address: number): PatchedFixture => ({ id, name, profileId: "x/y", mode: "m", universe: 1, address, x: 0, y: 0 });
const RIG = [fx("a", "W1", 1), fx("b", "W2", 11), fx("c", "Spot", 21), fx("d", "Hazer", 41), fx("e", "W3", 51)];
const MODE: FixtureMode = { name: "m", channels: [{ name: "Dim", attr: "intensity" }, { name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }] };
const HAZE: FixtureMode = { name: "m", channels: [{ name: "Haze", attr: "haze" }, { name: "Fan", attr: "fan" }] };
const modeOf = (f: PatchedFixture) => (f.id === "d" ? HAZE : MODE);

const UUIDS: Record<string, string> = { a: "11111111-0000-0000-0000-000000000001", b: "11111111-0000-0000-0000-000000000002", c: "11111111-0000-0000-0000-000000000003", d: "11111111-0000-0000-0000-000000000004", e: "11111111-0000-0000-0000-000000000005" };
const uuidBytes = (u: string) => new Uint8Array(u.replace(/-/g, "").match(/../g)!.map((h) => parseInt(h, 16)));
const colour = (r: number, g: number, b: number) => r * 2 ** 32 + g * 65536 + b;

/** A project with three cues (one a sequence), a preset no cue plays, a
 *  one-light colour preset, and a MIDI note on a cue. */
function project(): Uint8Array {
  const o: V[] = ["$null"];
  const put = (v: V) => (o.push(v), new Uid(o.length - 1));
  const cls = (name: string) => put({ $classname: name, $classes: [name, "NSObject"] });
  const arr = cls("NSArray"), uuidCls = cls("NSUUID");
  const uuid = (u: string) => put({ $class: uuidCls, "NS.uuidbytes": uuidBytes(u) });
  const uni = put({ $class: cls("LXDMXUniverse"), index: 1 });
  const fixCls = cls("LXDMXFixture");
  // Lightkey names W2 differently: it's found by its address.
  const lk: [string, string, number][] = [["a", "W1", 0], ["b", "Wash two", 10], ["c", "Spot", 20], ["d", "Hazer", 40], ["e", "W3", 50]];
  for (const [id, name, addr] of lk) put({ $class: fixCls, UUID: uuid(UUIDS[id]), shortName: put(name), address: addr, universe: uni });
  const presetCls = cls("LXPreset");
  const store = (u: Record<string, V>, effects: V[] = []) => put(bplist({ isMutable: false, umbrellaContainers: u, effects }));
  const preset = (name: string, u: Record<string, V>, extra: Record<string, V> = {}, effects: V[] = []) =>
    put({ $class: presetCls, name: put(name), UUID: uuid("22222222-0000-0000-0000-00000000000" + o.length % 10), fpStore: store(u, effects), childNodes: put({ $class: arr, "NS.objects": [] }), ...extra });
  const blue = preset(
    "Blue",
    {
      [UUIDS.a]: { definedFeatures: ["Intensity", "Color"], fixtureContainer: {}, segmentContainers: [{ intensity: 0.5, color: [colour(0, 0, 65535)] }] },
      [UUIDS.b]: { definedFeatures: ["Intensity"], fixtureContainer: {}, segmentContainers: [{}] },
      [UUIDS.c]: { definedFeatures: ["PanTilt", "Intensity"], fixtureContainer: {}, segmentContainers: [{ intensity: 1, panAngle: Math.PI / 2, tiltAngle: -Math.PI / 4 }] },
    },
    {},
    [{ effectClass: 1000, feature: "Intensity", extent: { [UUIDS.a]: { all: {} }, "99999999-0000-0000-0000-000000000000": { all: {} } } }],
  );
  const step = (name: string, level: number, duration: number) =>
    preset(name, { [UUIDS.a]: { definedFeatures: ["Intensity", "Color"], fixtureContainer: {}, segmentContainers: [{ intensity: level, colorTemperature: 3200 }] } }, { duration });
  const seq = put({ $class: cls("LXSequence"), name: put("Walk in"), crossfadeDuration: 3, childNodes: put({ $class: arr, "NS.objects": [step("Start", 1, 30), step("Middle", 0.6, 20), step("End", 0.3, 40)] }) });
  const fog = preset("Fog", { [UUIDS.d]: { definedFeatures: ["Fog"], fixtureContainer: { fogAmount: 0.5 }, segmentContainers: [{}] } });
  const cueCls = cls("LXCue");
  const cue = (name: string, id: string, presets: Uid[], fadeInDuration: number) => put({ $class: cueCls, name: put(name), UUID: uuid(id), intensity: 1, fadeInDuration, presets: put({ $class: arr, "NS.objects": presets }) });
  cue("Blue", "33333333-0000-0000-0000-000000000001", [blue], 2);
  cue("Walk in", "33333333-0000-0000-0000-000000000002", [seq], 1);
  cue("Fog on", "33333333-0000-0000-0000-000000000003", [fog], 0.5);
  // Played by no cue: a whole-rig preset comes across, a one-light one doesn't.
  const all = Object.fromEntries(["a", "b", "c", "e"].map((k) => [UUIDS[k], { definedFeatures: ["Intensity"], fixtureContainer: {}, segmentContainers: [{ intensity: 0.8 }] }]));
  preset("In the Round", all);
  preset("Light Green", { [UUIDS.a]: { definedFeatures: ["Color"], fixtureContainer: {}, segmentContainers: [{ color: [colour(38228, 65535, 32767)] }] } });
  const dict = cls("NSDictionary");
  put({
    $class: cls("LXBinding"),
    trigger: put({ $class: cls("LXMIDITrigger"), note: 5, channel: 0, commandType: 0x9f }),
    action: put({ $class: cls("LXAction"), params: put({ $class: dict, "NS.keys": [put("type"), put("cueUUID")], "NS.objects": [put("ToggleCue"), uuid("33333333-0000-0000-0000-000000000001")] }) }),
  });
  return bplist({ $archiver: "NSKeyedArchiver", $version: 100000, $top: { root: new Uid(1) }, $objects: o });
}

describe("Lightkey colours", () => {
  it("unpacks 16-bit red, green and blue", () => {
    expect(lightkeyColour(colour(65535, 65535, 65535))).toEqual({ r: 255, g: 255, b: 255 });
    expect(lightkeyColour(colour(38228, 65535, 32767))).toEqual({ r: 149, g: 255, b: 127 });
    expect(lightkeyColour(91684863)).toEqual({ r: 0, g: 5, b: 255 });
  });
  it("turns a colour temperature warm or cool", () => {
    const warm = kelvinColour(3200), cool = kelvinColour(8000);
    expect(warm.r).toBe(255);
    expect(warm.b).toBeLessThan(warm.g);
    expect(cool.b).toBeGreaterThan(warm.b);
  });
});

describe("readLightkeyLooks", () => {
  const found = readLightkeyLooks(project(), RIG, modeOf);
  const by = (n: string) => found.find((l) => l.name === n)!;

  it("brings each cue, and presets no cue plays that light a fair part of the rig", () => {
    expect(found.map((l) => l.name)).toEqual(["Blue", "Walk in", "Fog on", "In the Round"]);
  });
  it("matches lights by name, then address, and reads levels, colour and position", () => {
    const b = by("Blue");
    expect(b.fade).toBe(2);
    expect(b.values.a).toEqual({ intensity: 0.5, color: { r: 0, g: 0, b: 255 } });
    // A feature set with nothing in it is off.
    expect(b.values.b).toEqual({ intensity: 0 });
    // A quarter turn of 540 degrees of pan, an eighth of 270 of tilt.
    expect(b.values.c.pan).toBeCloseTo(0.5 + 90 / 540);
    expect(b.values.c.tilt).toBeCloseTo(0.5 - 45 / 270);
  });
  it("keeps effects on the lights in this rig, and the MIDI note", () => {
    const b = by("Blue");
    expect(b.effects).toHaveLength(1);
    expect(b.effects[0].kind).toBe("chase");
    expect(b.effects[0].fixtureIds).toEqual(["a"]);
    expect(b.midi).toEqual({ channel: 16, note: 5 });
  });
  it("reads a sequence's steps and the hazer's amount", () => {
    const w = by("Walk in");
    expect(w.steps!.map((s) => [s.name, s.hold])).toEqual([["Start", 30], ["Middle", 20], ["End", 40]]);
    expect(w.stepFade).toBe(3);
    expect(w.values.a.intensity).toBe(1);
    expect(by("Fog on").values.d.raw).toEqual({ 1: 128, 2: 128 });
  });
  it("refuses a file that isn't a project", () => {
    expect(() => readLightkeyLooks(new TextEncoder().encode("not a project, not at all, no, really not"), RIG, modeOf)).toThrow(/Lightkey/);
  });
});

describe("lightkeyToLooks", () => {
  const seq: LightkeyLook = {
    name: "Walk in",
    fade: 1,
    values: { a: { intensity: 1 } },
    effects: [],
    missing: 0,
    stepFade: 3,
    steps: [
      { name: "Start", hold: 30, values: { a: { intensity: 1 } } },
      { name: "Middle", hold: 20, values: { a: { intensity: 0.6 } } },
      { name: "End", hold: 40, values: { a: { intensity: 0.3 } } },
    ],
    midi: { channel: 16, note: 1 },
  };
  it("makes a sequence a look whose steps are its parts, starting over after the last", () => {
    const looks = lightkeyToLooks([seq], [], []);
    const [own, middle, end] = looks;
    expect(looks).toHaveLength(3);
    expect(own.song).toBe("Walk in");
    expect(own.section).toBeUndefined();
    expect([middle.section, end.section]).toEqual(["Middle", "End"]);
    expect(middle.fade).toBe(3);
    expect(own.cues).toEqual([
      { at: 30, lookId: middle.id },
      { at: 50, lookId: end.id },
    ]);
    expect(own.then).toEqual({ after: 39, lookId: own.id });
    expect(own.category).toBe("Before and after");
  });
  it("renames a look whose name is taken and skips a MIDI note already in use", () => {
    const taken = [{ id: "x", name: "Walk in", category: "Other" as const, fade: 1, trigger: { kind: "tap" as const }, values: {}, effects: [], midi: { channel: 16, note: 1 } }];
    const [own] = lightkeyToLooks([seq], taken, []);
    expect(own.name).toBe("Walk in (Lightkey)");
    expect(own.midi).toBeUndefined();
    const plain = lightkeyToLooks([{ ...seq, steps: undefined, name: "Sermon Lights", midi: { channel: 16, note: 9 } }], [], [{ channel: 16, note: 2 }]);
    expect(plain).toHaveLength(1);
    expect(plain[0].midi).toEqual({ channel: 16, note: 9 });
    expect(plain[0].category).toBe("Speaking");
  });
});
