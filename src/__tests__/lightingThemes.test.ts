import { describe, expect, it } from "vitest";
import { SEASONS, describeTheme, fromHex, hexOf, isColour, lookColours, nameOf, recolourLook } from "../lib/lighting/themes";
import { rehearsal, lookWarnings } from "../lib/lighting/rehearse";
import { readTime, showTime, timecodeLook, type Look } from "../lib/lighting/show";

const look = (id: string, values: Look["values"], extra: Partial<Look> = {}): Look => ({ id, name: id, category: "Worship", fade: 2, trigger: { kind: "tap" }, values, effects: [], ...extra });
const BLUE = { r: 0, g: 40, b: 255 }, PURPLE = { r: 150, g: 0, b: 255 }, WARM = { r: 255, g: 210, b: 170 };

describe("themes", () => {
  const christmas = SEASONS.find((t) => t.id === "christmas")!;

  it("finds a look's colours, most used first, leaving whites out", () => {
    const g = lookColours({ a: { color: BLUE }, b: { color: { r: 10, g: 60, b: 250 } }, c: { color: PURPLE }, d: { color: WARM }, e: { intensity: 1 } });
    expect(g.map((x) => x.ids)).toEqual([["a", "b"], ["c"]]);
    expect(isColour(WARM)).toBe(false);
  });

  it("puts the main colour on the theme's first and the second on its second", () => {
    const l = look("Song", { a: { intensity: 1, color: BLUE }, b: { intensity: 1, color: BLUE }, c: { intensity: 0.5, color: PURPLE }, f: { intensity: 0.8, color: WARM } });
    const r = recolourLook(l, christmas, () => false);
    expect(r.changed).toBe(3);
    // At the light's own colour level (full here), in the theme's hue.
    expect(r.look.values.a.color).toEqual({ r: 255, g: 20, b: 41 });
    expect(r.look.values.c.color).toEqual(christmas.colours[1]);
    // Faces' warm white and levels stay.
    expect(r.look.values.f).toEqual(l.values.f);
    expect(r.look.values.c.intensity).toBe(0.5);
  });

  it("keeps a dimmerless light's brightness in its colour, and leaves front lights alone", () => {
    const l = look("Dim", { a: { color: { r: 0, g: 20, b: 128 } }, front: { color: BLUE, intensity: 1 } });
    const r = recolourLook(l, christmas, (id) => id === "front");
    const c = r.look.values.a.color!;
    expect(Math.max(c.r, c.g, c.b)).toBe(128);
    expect(r.look.values.front.color).toEqual(BLUE);
  });

  it("does nothing to a look with no colours", () => {
    const l = look("White", { a: { intensity: 1, color: WARM } });
    expect(recolourLook(l, christmas, () => false)).toEqual({ look: l, changed: 0 });
  });

  it("names colours in plain words for the drafter", () => {
    expect(nameOf({ r: 200, g: 16, b: 32 })).toBe("red");
    expect(nameOf({ r: 255, g: 176, b: 50 })).toBe("orange");
    expect(nameOf(WARM)).toBe("warm white");
    expect(describeTheme({ id: "x", name: "X", colours: [{ r: 30, g: 60, b: 220 }, { r: 255, g: 176, b: 50 }] })).toBe("blue (#1e3cdc) and orange (#ffb032)");
    expect(fromHex(hexOf(PURPLE))).toEqual(PURPLE);
    expect(fromHex("nope")).toBeNull();
  });
});

describe("rehearsal", () => {
  const front = ["f1"];
  const own = look("Way Maker", { f1: { intensity: 0.7 }, w: { intensity: 1, color: BLUE } }, { song: "Way Maker", trigger: { kind: "pco", title: "Way Maker" } });
  const chorus = look("Way Maker: Chorus", { f1: { intensity: 0.7 }, w: { intensity: 1, color: PURPLE } }, { song: "Way Maker", section: "Chorus" });
  const dark = look("Way Maker: Bridge", { w: { intensity: 1, color: BLUE } }, { song: "Way Maker", section: "Bridge" });
  const looks = [own, chorus, dark];

  it("walks each item and each song's parts in arrangement order", () => {
    const steps = rehearsal(
      [
        { id: "1", title: "Welcome", type: "item" },
        { id: "h", title: "Worship", type: "header" },
        { id: "2", title: "Way Maker", type: "song", sections: ["Verse 1", "Chorus 1", "Chorus 2", "Verse 2", "Chorus 3", "Bridge"] },
        { id: "3", title: "Goodness of God", type: "song" },
      ],
      looks,
      front,
    );
    expect(steps.map((s) => [s.part ?? s.item, s.look?.name ?? null])).toEqual([
      ["Welcome", null],
      ["Way Maker", "Way Maker"],
      // Verse 1 has no look of its own: the song's look is already on, so
      // it isn't a step. Chorus 2 changes nothing either.
      ["Chorus 1", "Way Maker: Chorus"],
      // Verse 2 goes back to the song's own look, so Chorus 3 plays again.
      ["Verse 2", "Way Maker"],
      ["Chorus 3", "Way Maker: Chorus"],
      ["Bridge", "Way Maker: Bridge"],
      ["Goodness of God", null],
    ]);
    expect(steps[5].warnings).toEqual(["Faces are dark: no front light"]);
    expect(steps[6].warnings).toEqual(["No looks for this song yet"]);
    expect(steps[0].warnings).toEqual([]);
  });

  it("flags a moment left in the last song's look", () => {
    const steps = rehearsal([{ id: "2", title: "Way Maker", type: "song" }, { id: "3", title: "Message", type: "item" }], looks, front);
    expect(steps[steps.length - 1].warnings).toEqual(["Still in Way Maker's look"]);
  });

  it("uses the song's parts in list order when the plan has no arrangement", () => {
    const steps = rehearsal([{ id: "2", title: "Way Maker", type: "song" }], looks, front);
    expect(steps.map((s) => s.part ?? s.item)).toEqual(["Way Maker", "Chorus", "Bridge"]);
  });

  it("flags a look with nothing lit, but not a look meant to be dark", () => {
    expect(lookWarnings(look("Empty", { w: { intensity: 0 } }), front)).toEqual(["Nothing is lit"]);
    expect(lookWarnings(look("Prayer", { w: { intensity: 0.4 } }), front)).toEqual([]);
  });
});

describe("timecode", () => {
  it("reads and shows hours", () => {
    expect(readTime("1:02:05")).toBe(3725);
    expect(readTime("2:05")).toBe(125);
    expect(readTime("90")).toBe(90);
    expect(showTime(3725)).toBe("1:02:05");
    expect(showTime(125)).toBe("2:05");
  });
  it("starts a timecode sequence near its cues only", () => {
    const l = look("Song", {}, { cueClock: "timecode", cues: [{ at: 3600, lookId: "x" }, { at: 3700, lookId: "y" }] });
    const other = look("Look clock", {}, { cues: [{ at: 0, lookId: "x" }] });
    expect(timecodeLook([other, l], 3599)?.id).toBe("Song");
    expect(timecodeLook([other, l], 3709)?.id).toBe("Song");
    expect(timecodeLook([other, l], 3720)).toBeNull();
    expect(timecodeLook([other, l], 10)).toBeNull();
  });
});
