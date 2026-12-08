import { describe, expect, it } from "vitest";
import { screenChanged, screenColours, screenFollowers, withScreenColours, withSetColours } from "../lib/lighting/screen";
import { beatTempo, keepBeats } from "../lib/lighting/beats";
import { starterLooks, DEFAULT_COLOURS } from "../lib/lighting/starter";
import { addEntry, readLog, reportFor, type LogEntry } from "../lib/lighting/servicelog";
import { countUsage, emptyUsage, hoursText, readUsage, tankLeft } from "../lib/lighting/usage";
import { describeCc, faderFor, faderLevel, learnFader } from "../lib/lighting/faders";
import { beamOf, cellOffsets, defaultBeam, fromLightkeyBeam } from "../lib/lighting/beams";
import { readShow } from "../lib/lighting/show";
import type { FixtureMode, PatchedFixture } from "../lib/lighting/types";

/** A frame filled with `parts` of colours, as [r, g, b, share of the screen]. */
function frame(parts: [number, number, number, number][], w = 40, h = 20): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  let i = 0;
  for (const [r, g, b, share] of parts) {
    const n = Math.round(w * h * share);
    for (let k = 0; k < n && i < w * h; k++, i++) px.set([r, g, b, 255], i * 4);
  }
  for (; i < w * h; i++) px.set([0, 0, 0, 255], i * 4);
  return px;
}

describe("colours from the screens", () => {
  it("finds a screen's main colour and makes it vivid", () => {
    const c = screenColours(frame([[20, 40, 120, 1]]), 40, 20);
    expect(c).toHaveLength(1);
    expect(c[0].b).toBe(255);
    expect(c[0].r).toBeLessThan(60);
  });

  it("finds a second colour when there's plenty of it, far round the wheel", () => {
    const c = screenColours(frame([[0, 0, 200, 0.6], [220, 160, 0, 0.4]]), 40, 20);
    expect(c).toHaveLength(2);
    expect(c[0].b).toBe(255);
    expect(c[1].r).toBe(255);
  });

  it("gives nothing for words on black or a white slide", () => {
    expect(screenColours(frame([[255, 255, 255, 0.08]]), 40, 20)).toEqual([]);
    expect(screenColours(frame([[250, 250, 250, 1]]), 40, 20)).toEqual([]);
  });

  it("finds the colour in a dark background with coloured streaks", () => {
    // Like a motion background: mostly dim grey, thin orange streaks.
    const c = screenColours(frame([[200, 110, 30, 0.12], [40, 42, 50, 0.7]]), 40, 20);
    expect(c).toHaveLength(1);
    expect(c[0].r).toBe(255);
    expect(c[0].b).toBeLessThan(80);
  });

  it("ignores a speck of colour on black", () => {
    expect(screenColours(frame([[200, 110, 30, 0.02]]), 40, 20)).toEqual([]);
    expect(screenColours(frame([[255, 255, 255, 0.1], [200, 110, 30, 0.01]]), 40, 20)).toEqual([]);
  });

  it("only counts a real change", () => {
    const blue = { r: 0, g: 0, b: 255 };
    expect(screenChanged([blue], [{ r: 10, g: 0, b: 255 }])).toBe(false);
    expect(screenChanged([blue], [{ r: 255, g: 0, b: 0 }])).toBe(true);
    expect(screenChanged([blue], [])).toBe(true);
  });

  it("recolours only lit lights, keeps levels, and alternates a second colour", () => {
    const values = {
      a: { intensity: 0.8, color: { r: 255, g: 0, b: 0 } },
      b: { intensity: 0.8, color: { r: 255, g: 0, b: 0 } },
      c: { intensity: 0, color: { r: 255, g: 0, b: 0 } },
      d: { color: { r: 128, g: 0, b: 0 } },
      front: { intensity: 1, color: { r: 255, g: 214, b: 170 } },
    };
    const blue = { r: 0, g: 0, b: 255 }, gold = { r: 255, g: 200, b: 0 };
    const out = withScreenColours(values, [blue, gold], ["a", "b", "c", "d"]);
    expect(out.a.color).toEqual(blue);
    expect(out.a.intensity).toBe(0.8);
    expect(out.b.color).toEqual(gold);
    expect(out.c).toBe(values.c);
    // No dimmer: the colour carries the level.
    expect(out.d.color).toEqual({ r: 0, g: 0, b: 128 });
    expect(out.front).toBe(values.front);
    expect(withScreenColours(values, [], ["a"])).toBe(values);
  });
});

describe("which lights follow the screens", () => {
  const fixtures = [
    { id: "w2", x: 0.8 },
    { id: "w1", x: 0.2 },
    { id: "m1", x: 0.5, plan: { x: 0.5 } },
    { id: "f1", x: 0.5 },
    { id: "h1", x: 0.9 },
  ];
  const areas = [
    { id: "front", fixtureIds: ["f1"] },
    { id: "stage", fixtureIds: ["w1", "w2", "f1"] },
    { id: "movers", fixtureIds: ["m1"] },
    { id: "house", fixtureIds: ["h1"] },
  ];

  it("starts with the stage wash and movers, never the front light or house, left to right", () => {
    expect(screenFollowers({}, fixtures, areas, ["f1"])).toEqual(["w1", "m1", "w2"]);
  });

  it("follows exactly the lights picked, front light included if picked", () => {
    expect(screenFollowers({ lights: ["w2", "f1"] }, fixtures, areas, ["f1"])).toEqual(["f1", "w2"]);
    expect(screenFollowers({ lights: [] }, fixtures, areas, ["f1"])).toEqual([]);
  });

  it("brings an old area choice across as its lights", () => {
    const s = readShow({ areas, screen: { source: "S", areaIds: ["stage", "front"], fade: 2 } });
    expect(s.screen.lights).toEqual(["w1", "w2", "f1"]);
  });

  it("never turns on a following light the look has off", () => {
    const blue = { r: 0, g: 0, b: 255 };
    const scene = { w1: { intensity: 0, color: { r: 255, g: 0, b: 0 } }, m1: { intensity: 1, color: { r: 255, g: 0, b: 0 } } };
    const out = withScreenColours(scene, [blue], ["w1", "w2", "m1"]);
    expect(out.w1).toEqual(scene.w1);
    expect(out.w2).toBeUndefined();
    expect(out.m1.color).toEqual(blue);
  });
});

describe("tempo from beats", () => {
  const beats = (bpm: number, n: number, from = 0, every = 1) => Array.from({ length: n }, (_, i) => from + i * every * (60000 / bpm));

  it("hears a steady tempo", () => {
    const t = beats(120, 10);
    expect(beatTempo(t, t[t.length - 1])).toBe(120);
  });

  it("reads a kick on every other beat as the same tempo", () => {
    const t = beats(130, 8, 0, 2);
    expect(beatTempo(t, t[t.length - 1])).toBe(130);
  });

  it("waits for enough steady beats", () => {
    expect(beatTempo(beats(120, 4), 1500)).toBeNull();
    const ragged = [0, 400, 1100, 1300, 2200, 2500, 3400, 3500];
    expect(beatTempo(ragged, 3500)).toBeNull();
  });

  it("forgets beats older than a few seconds", () => {
    const t = beats(120, 10);
    expect(beatTempo(t, t[t.length - 1] + 20000)).toBeNull();
    let kept: number[] = [];
    for (let i = 0; i < 100; i++) kept = keepBeats(kept, i * 50);
    expect(kept.length).toBeLessThanOrEqual(64);
    expect(kept[kept.length - 1]).toBe(99 * 50);
  });
});

describe("starter looks", () => {
  const rgb: FixtureMode = { name: "m", channels: [{ name: "D", attr: "intensity" }, { name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }] };
  void rgb;
  const fx = (id: string, x: number): PatchedFixture => ({ id, name: id, profileId: "p", mode: "m", universe: 1, address: 1, x, y: 0.2, plan: { x, y: 0.2 } });
  const fixtures = [fx("par1", 0.2), fx("par2", 0.8), fx("spot1", 0.5), fx("front1", 0.5), fx("house1", 0.9), fx("haze1", 0.1)];
  const rig = {
    fixtures,
    areas: [
      { id: "front", name: "Front light", level: 1, fixtureIds: ["front1"] },
      { id: "house", name: "House lights", level: 1, fixtureIds: ["house1"] },
    ],
    moves: (f: PatchedFixture) => f.id === "spot1",
    coloured: (f: PatchedFixture) => f.id !== "house1",
    isHaze: (f: PatchedFixture) => f.id === "haze1",
  };

  it("makes the usual moments with faces lit white and the hazer left alone", () => {
    const looks = starterLooks(rig, DEFAULT_COLOURS);
    expect(looks.map((l) => l.name)).toEqual(["Walk in", "Welcome", "Worship", "Worship, quiet", "Sermon", "Prayer", "Response", "Announcements", "Walk out"]);
    for (const l of looks) {
      expect(l.values.front1.intensity).toBeGreaterThan(0);
      expect(l.values.front1.color).toEqual({ r: 255, g: 255, b: 255 });
      expect(l.values.haze1).toBeUndefined();
    }
    const worship = looks.find((l) => l.name === "Worship")!;
    expect(worship.values.par1.color).toEqual(DEFAULT_COLOURS.main);
    expect(worship.values.house1.intensity).toBeLessThan(0.2);
    expect(worship.effects.some((e) => e.kind === "sweep")).toBe(true);
    expect(new Set(looks.map((l) => l.id)).size).toBe(looks.length);
  });

  it("skips names already taken", () => {
    const looks = starterLooks(rig, DEFAULT_COLOURS, ["worship", " Sermon "]);
    expect(looks.map((l) => l.name)).not.toContain("Worship");
    expect(looks.map((l) => l.name)).not.toContain("Sermon");
    expect(looks).toHaveLength(7);
  });
});

describe("the lighting log", () => {
  const at = (min: number) => 1_000_000_000_000 + min * 60_000;

  it("drops a repeat within a few seconds and very old entries", () => {
    let log: LogEntry[] = [];
    log = addEntry(log, { at: at(0), kind: "look", text: "Worship" });
    log = addEntry(log, { at: at(0) + 2000, kind: "look", text: "Worship" });
    expect(log).toHaveLength(1);
    log = addEntry(log, { at: at(60 * 24 * 50), kind: "look", text: "Sermon" });
    expect(log.map((e) => e.text)).toEqual(["Sermon"]);
  });

  it("reports a service: looks, who played them, warnings and haze minutes", () => {
    const log: LogEntry[] = [
      { at: at(-5), kind: "haze", text: "on" },
      { at: at(1), kind: "look", text: "Walk in", by: "auto" },
      { at: at(10), kind: "look", text: "Worship", by: "hand" },
      { at: at(12), kind: "warning", text: "Worship leaves the front light off" },
      { at: at(20), kind: "haze", text: "off" },
      { at: at(30), kind: "hand", text: "Changed 3 lights by hand" },
      { at: at(90), kind: "look", text: "Next week", by: "hand" },
    ];
    const r = reportFor(log, at(0), at(60));
    expect(r.looks.map((l) => l.text)).toEqual(["Walk in", "Worship"]);
    expect(r.byHand).toBe(1);
    expect(r.auto).toBe(1);
    expect(r.warnings).toHaveLength(1);
    expect(r.changes).toHaveLength(1);
    expect(r.hazeMinutes).toBe(20);
  });

  it("reads back only good entries", () => {
    expect(readLog("not json")).toEqual([]);
    expect(readLog(JSON.stringify([{ at: 1, kind: "look", text: "A" }, { at: "x" }]))).toHaveLength(1);
  });
});

describe("hazer and lamp hours", () => {
  it("counts the hazer and each lit light", () => {
    let u = emptyUsage();
    u = countUsage(u, 60, true, ["a"]);
    u = countUsage(u, 60, false, ["a", "b"]);
    expect(u.hazeSinceFill).toBe(60);
    expect(u.lights).toEqual({ a: 120, b: 60 });
  });

  it("says how full the tank is only when the tank's hours are known", () => {
    const u = { ...emptyUsage(), hazeSinceFill: 3600 };
    expect(tankLeft(u, 0)).toBeNull();
    expect(tankLeft(u, 4)).toBeCloseTo(0.75);
    expect(tankLeft({ ...u, hazeSinceFill: 99999 }, 4)).toBe(0);
  });

  it("writes hours plainly and survives bad saved data", () => {
    expect(hoursText(45 * 60)).toBe("45 min");
    expect(hoursText(2 * 3600 + 600)).toBe("2 h 10 min");
    expect(hoursText(3 * 3600)).toBe("3 h");
    expect(readUsage("{oops")).toEqual(emptyUsage());
  });
});

describe("MIDI faders", () => {
  it("learns a fader, taking it off any other job", () => {
    const k = { channel: 1, cc: 7 };
    let f = learnFader({}, "all", k);
    f = learnFader(f, "haze", k);
    expect(f).toEqual({ haze: k });
    expect(faderFor(f, { channel: 1, cc: 7 })).toBe("haze");
    expect(faderFor(f, { channel: 2, cc: 7 })).toBeNull();
    expect(describeCc(k)).toBe("Fader 7 on channel 1");
  });

  it("makes the ends of the fader easy to reach", () => {
    expect(faderLevel(1)).toBe(0);
    expect(faderLevel(126)).toBe(1);
    expect(faderLevel(64)).toBeCloseTo(0.5, 1);
  });
});

describe("beam shapes", () => {
  const strip: FixtureMode = { name: "m", channels: ["1", "2", "3", "4"].flatMap((n) => [{ name: `R${n}`, attr: "red" as const }, { name: `G${n}`, attr: "green" as const }, { name: `B${n}`, attr: "blue" as const }]) };

  it("guesses a strip's cells and no beam for haze", () => {
    expect(defaultBeam("batten", strip)).toEqual({ layout: "strip", cells: 4, spread: 30 });
    expect(defaultBeam("haze", undefined).layout).toBe("none");
    expect(defaultBeam("spot", undefined)).toEqual({ layout: "single", cells: 1, spread: 15 });
  });

  it("uses the church's own setting, kept in range", () => {
    expect(beamOf({ layout: "ring", cells: 500 }, "wash", undefined)).toEqual({ layout: "ring", cells: 64, spread: 25 });
    expect(beamOf({ spread: 8 }, "spot", undefined)).toEqual({ layout: "single", cells: 1, spread: 8 });
    expect(beamOf(undefined, "par", undefined).layout).toBe("single");
  });

  it("brings Lightkey's beam layouts across", () => {
    expect(fromLightkeyBeam("LXStripBeamLayout", { length: 3, spread: 22 })).toEqual({ layout: "strip", cells: 3, spread: 22 });
    expect(fromLightkeyBeam("LXCoronaBeamLayout", { numberOfCoronaBeams: 24 })).toEqual({ layout: "ring", cells: 24 });
    expect(fromLightkeyBeam("LXRingsBeamLayout", { rings: [1, 6] })).toEqual({ layout: "rings", cells: 7 });
    expect(fromLightkeyBeam("LXNoBeamLayout", {})).toEqual({ layout: "none", cells: 0 });
    expect(fromLightkeyBeam("Unknown", {})).toBeNull();
  });

  it("lays out a strip's cells end to end and a ring's round the light", () => {
    expect(cellOffsets({ layout: "strip", cells: 3, spread: 30 }).map((c) => c.x)).toEqual([-1, 0, 1]);
    const ring = cellOffsets({ layout: "ring", cells: 4, spread: 30 });
    expect(ring).toHaveLength(4);
    for (const c of ring) expect(Math.hypot(c.x, c.y)).toBeCloseTo(1);
  });
});

describe("the show keeps the new settings", () => {
  it("fills defaults and keeps good saved values", () => {
    const empty = readShow({});
    expect(empty.screen).toEqual({ source: "", fade: 3 });
    expect(empty.faders).toEqual({});
    expect(empty.beams).toEqual({});
    const s = readShow({
      screen: { source: "PRO (Screens)", lights: ["w1", 3], fade: 1 },
      faders: { all: { channel: 1, cc: 7 }, bad: { channel: "x" } },
      beams: { p1: { layout: "strip", cells: 3 } },
      haze: { tankHours: 6 },
      looks: [{ id: "l1", name: "A", category: "Worship", fade: 1, trigger: { kind: "tap" }, values: {}, effects: [], ownColours: true }],
    });
    expect(s.screen.source).toBe("PRO (Screens)");
    expect(s.screen.lights).toEqual(["w1"]);
    expect(s.faders).toEqual({ all: { channel: 1, cc: 7 } });
    expect(s.beams.p1).toEqual({ layout: "strip", cells: 3 });
    expect(s.haze.tankHours).toBe(6);
    expect(s.looks[0].ownColours).toBe(true);
  });
});

import { withoutLights } from "../lib/lighting/effects";

describe("effects off one or two lights", () => {
  const fx = (id: string, ids: string[]) => ({ id, kind: "pulse" as const, fixtureIds: ids, bpm: null, beats: 4, size: 1, spread: 0 });
  it("takes just those lights out and drops an effect left empty", () => {
    const out = withoutLights([fx("a", ["f1", "f2", "f3"]), fx("b", ["f2"])], ["f2"]);
    expect(out.map((e) => [e.id, e.fixtureIds])).toEqual([["a", ["f1", "f3"]]]);
  });
  it("changes nothing with no lights picked", () => {
    const list = [fx("a", ["f1"])];
    expect(withoutLights(list, [])).toBe(list);
  });
});

describe("set colours", () => {
  const warm = { r: 255, g: 200, b: 140 };
  it("gives lit lights their set colour, keeps the look's brightness, leaves off alone", () => {
    const out = withSetColours(
      { f1: { intensity: 0.7, color: { r: 0, g: 0, b: 255 } }, f2: { intensity: 0 }, f3: { intensity: 1, color: { r: 255, g: 0, b: 0 } } },
      { f1: warm, f2: warm },
    );
    expect(out.f1).toEqual({ intensity: 0.7, color: warm });
    expect(out.f2).toEqual({ intensity: 0 });
    expect(out.f3.color).toEqual({ r: 255, g: 0, b: 0 });
  });
  it("wins over the screens' colours", () => {
    const screened = withScreenColours({ f1: { intensity: 1, color: { r: 255, g: 255, b: 255 } } }, [{ r: 0, g: 0, b: 255 }], ["f1"]);
    expect(withSetColours(screened, { f1: warm }).f1.color).toEqual(warm);
  });
  it("is read back from the show file, dropping bad colours", () => {
    const s = readShow({ setColours: { f1: warm, f2: { r: 300, g: 0, b: 0 }, f3: "x" } });
    expect(s?.setColours).toEqual({ f1: warm });
  });
});

import { blendColour, blendValues, easeInOut } from "../lib/lighting/screen";
describe("screen colour glide", () => {
  it("goes round the colour wheel, staying vivid, not through grey", () => {
    const mid = blendColour({ r: 0, g: 0, b: 255 }, { r: 255, g: 255, b: 0 }, 0.5);
    // Blue to yellow straight across in RGB is grey (128,128,128).
    expect(Math.max(mid.r, mid.g, mid.b) - Math.min(mid.r, mid.g, mid.b)).toBeGreaterThan(200);
  });
  it("takes the short way round", () => {
    // Red to magenta passes through pink, not green.
    const mid = blendColour({ r: 255, g: 0, b: 0 }, { r: 255, g: 0, b: 255 }, 0.5);
    expect(mid.g).toBe(0);
    expect(mid.r).toBe(255);
  });
  it("ends exactly on both colours and keeps a white end's hue", () => {
    const a = { r: 10, g: 200, b: 30 };
    const b = { r: 255, g: 255, b: 255 };
    expect(blendColour(a, b, 0)).toEqual(a);
    expect(blendColour(a, b, 1)).toEqual(b);
    const mid = blendColour(a, b, 0.5);
    expect(mid.g).toBeGreaterThan(mid.r);
  });
  it("eases in and out", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
  });
  it("blends only the following lights' colours", () => {
    const from = { a: { intensity: 1, color: { r: 255, g: 0, b: 0 } }, b: { intensity: 1, color: { r: 255, g: 0, b: 0 } } };
    const to = { a: { intensity: 0.5, color: { r: 0, g: 0, b: 255 } }, b: { intensity: 1, color: { r: 0, g: 0, b: 255 } } };
    const out = blendValues(from, to, ["a"], 0.5);
    expect(out.a.intensity).toBe(0.5);
    expect(out.a.color!.g).toBe(0);
    expect(out.a.color!.r).toBeGreaterThan(200);
    expect(out.b).toEqual(to.b);
  });
});
