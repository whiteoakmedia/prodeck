import { describe, expect, it } from "vitest";
import { ASKS_FOR_DARK, FACES_MIN, FRONT_WHITE, applyDesign, designPlan, parseColour, rigBrief, type RigHelpers } from "../lib/lighting/designer";
import { readShow } from "../lib/lighting/show";
import type { FixtureMode, PatchedFixture } from "../lib/lighting/types";

const rgb: FixtureMode = { name: "m", channels: [{ name: "R", attr: "red" }, { name: "G", attr: "green" }, { name: "B", attr: "blue" }] };
const mover: FixtureMode = { name: "m", channels: [{ name: "Pan", attr: "pan" }, { name: "Tilt", attr: "tilt" }, { name: "Dim", attr: "intensity" }] };
const fx = (id: string, name: string, x: number, y: number): PatchedFixture => ({ id, name, profileId: "p", mode: "m", universe: 1, address: 1, x, y, plan: { x, y } });

const show = {
  ...readShow({}),
  fixtures: [fx("p1", "Par 1", 0.3, 0.2), fx("p2", "Par 2", 0.7, 0.2), fx("m1", "Spot 1", 0.5, 0.15), fx("f1", "Front 1", 0.5, 0.8)],
};
show.groups = [{ id: "g1", name: "Pars", fixtureIds: ["p1", "p2"] }];
show.areas = [{ id: "front", name: "Front light", level: 1, fixtureIds: ["f1"] }];
const h: RigHelpers = {
  kindOf: (f) => (f.id === "m1" ? "spot" : "par"),
  modeOf: (f) => (f.id === "m1" ? mover : rgb),
  moves: (f) => f.id === "m1",
  modelOf: () => "Test light",
};

describe("the lighting designer", () => {
  it("briefs the rig with groups, abilities and places", () => {
    const b = rigBrief(show, h);
    expect(b).toContain("- Pars: 2 lights");
    expect(b).toContain("- Front light: 1 lights (an area slider on Run)");
    expect(b).toMatch(/Spot 1: Test light \(moving light, spot/);
    expect(b).toMatch(/Front 1: .*out in the room/);
  });

  it("turns a designed look into lights, checking every name", () => {
    const r = applyDesign(
      {
        name: "Worship, blue",
        category: "Worship",
        fade: 4,
        lights: [
          { group: "pars", level: 80, colour: "deep blue" },
          { lights: ["Front 1"], level: 70, colour: "#ffd2a0" },
          { lights: ["Spot 1"], level: 100, point: { across: 0, out: 45 } },
          { group: "Lasers", level: 100 },
        ],
        effects: [{ kind: "pulse", group: "Pars", size: 40 }, { kind: "fireworks", group: "Pars" }],
        plays_on: { slide_group: "Chorus" },
      },
      show,
      h,
    );
    expect(r.values.p1).toEqual({ intensity: 0.8, color: { r: 30, g: 50, b: 200 } });
    // The front light drafts white, whatever colour the answer gave it.
    expect(r.values.f1.color).toEqual(FRONT_WHITE);
    expect(r.values.m1.tilt).toBeGreaterThan(0.5);
    expect(r.effects).toHaveLength(1);
    expect(r.effects[0].size).toBeCloseTo(0.4);
    expect(r.unknown).toEqual(["Lasers", "fireworks"]);
    expect(r.trigger).toEqual({ kind: "group", name: "Chorus" });
    expect(r.fade).toBe(4);
  });

  it("keeps whatever comes back within range", () => {
    const r = applyDesign({ name: "", category: "Party", fade: 500, lights: [{ group: "Pars", level: 250 }] }, show, h);
    expect(r.values.p1.intensity).toBe(1);
    expect(r.category).toBe("Worship");
    expect(r.fade).toBe(30);
    expect(r.name).toBe("New look");
  });

  it("reads colours by hex or name", () => {
    expect(parseColour("#FF8000")).toEqual({ r: 255, g: 128, b: 0 });
    expect(parseColour("Warm White")).toEqual({ r: 255, g: 200, b: 140 });
    expect(parseColour("plaid")).toBeUndefined();
    expect(parseColour("crimson")).toEqual({ r: 220, g: 20, b: 60 });
    expect(parseColour("Royal Blue")).toEqual({ r: 40, g: 70, b: 255 });
    expect(parseColour("blue and gold")).toEqual(parseColour("blue"));
    expect(parseColour("soft warm white")?.r).toBe(255);
    expect(parseColour("deep red")).toEqual({ r: 179, g: 21, b: 14 });
    expect(parseColour("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30 });
  });

  it("never leaves a colour light on at no colour", () => {
    const r = applyDesign({ name: "Christmas", lights: [{ group: "Pars", level: 80, colour: "festive shimmer" }, { lights: ["Spot 1"], level: 60, colour: "crimson" }, { lights: ["Front 1"], level: 70 }] }, show, h);
    expect(r.values.p1.color).toEqual(parseColour("crimson"));
    // The front light isn't filled with the look's colour: it's white.
    expect(r.values.f1.color).toEqual(FRONT_WHITE);
    expect(r.unknown).toEqual(['the colour "festive shimmer"']);
  });

  it("never leaves the people on stage in the dark", () => {
    const r = applyDesign({ name: "Blue", lights: [{ group: "Pars", level: 80, colour: "blue" }] }, show, h);
    expect(r.values.f1.intensity).toBeGreaterThanOrEqual(0.6);
    const lit = applyDesign({ name: "Lit", lights: [{ group: "Front light", level: 50 }] }, show, h);
    expect(lit.values.f1.intensity).toBe(0.5);
    const dark = applyDesign({ name: "Blackout", lights: [] }, show, h, { faces: false });
    expect(dark.values.f1).toBeUndefined();
  });

  it("drafts a song's looks as one song, and skips songs that already have looks", async () => {
    const calls: string[] = [];
    const complete = async (body: unknown) => {
      const b = JSON.stringify(body);
      calls.push(b);
      if (b.includes("sketch_service")) return { content: [{ type: "tool_use", name: "sketch_service", input: { overall: "warm", items: [] } }] };
      return {
        content: [
          {
            type: "tool_use",
            name: "make_looks",
            input: {
              looks: [
                { name: "Chorus", lights: [{ group: "Pars", level: 90, colour: "blue" }], plays_on: { slide_group: "Chorus", song: "wrong title" } },
                { name: "Main", lights: [{ group: "Pars", level: 60, colour: "blue" }], plays_on: { plan_item: "Holy Forever" } },
              ],
            },
          },
        ],
      };
    };
    const looks = await designPlan(
      [
        { title: "Holy Forever", type: "song" },
        { title: "Way Maker", type: "song" },
      ],
      "",
      show,
      h,
      complete,
      ["Verse", "Chorus", "Bridge"],
      undefined,
      ["way maker"],
    );
    expect(calls).toHaveLength(2); // the sketch, then Holy Forever only
    expect(looks.map((l) => [l.song, l.section ?? null])).toEqual([
      ["Holy Forever", null],
      ["Holy Forever", "Chorus"],
    ]);
    const chorus = applyDesign(looks[1], show, h);
    expect(chorus.trigger).toEqual({ kind: "group", name: "Chorus", song: "Holy Forever" });
    expect(chorus.section).toBe("Chorus");
    expect(applyDesign(looks[0], show, h).trigger).toEqual({ kind: "pco", title: "Holy Forever" });
  });
});

describe("notes for one plan item", () => {
  it("puts a song's own note in front of the drafter, for that song only", async () => {
    const bodies: string[] = [];
    const complete = async (body: unknown) => {
      const b = JSON.stringify(body);
      bodies.push(b);
      if (b.includes("sketch_service")) return { content: [{ type: "tool_use", name: "sketch_service", input: { overall: "", items: [] } }] };
      return { content: [{ type: "tool_use", name: "make_looks", input: { looks: [{ name: "x", lights: [] }] } }] };
    };
    await designPlan(
      [
        { title: "Song A", type: "song", ask: "deep red, no movers" },
        { title: "Welcome", type: "item" },
      ],
      "",
      show,
      h,
      complete,
      [],
    );
    const forA = bodies.find((b) => b.includes("this one plan item") && b.includes("Song A") && !b.includes("Welcome (item"));
    const forWelcome = bodies.find((b) => b.includes("this one plan item") && b.includes("Welcome (item"));
    expect(forA).toContain("deep red, no movers");
    expect(forWelcome).not.toContain("deep red, no movers");
  });
});

describe("faces and the dark", () => {
  it("drafts the front light white, whatever colour the answer gave it", () => {
    const warm = applyDesign({ name: "Worship", lights: [{ group: "Front light", level: 80, colour: "warm white" }] }, show, h);
    expect(warm.values.f1).toMatchObject({ intensity: 0.8, color: FRONT_WHITE });
    const none = applyDesign({ name: "Worship", lights: [] }, show, h);
    expect(none.values.f1).toMatchObject({ intensity: 0.6, color: FRONT_WHITE });
  });
  it("keeps a front light set low on purpose, never below a glow", () => {
    const low = applyDesign({ name: "Prayer", lights: [{ group: "Front light", level: 20 }] }, show, h);
    expect(low.values.f1.intensity).toBe(0.2);
    const tiny = applyDesign({ name: "Prayer", lights: [{ group: "Front light", level: 5 }] }, show, h);
    expect(tiny.values.f1.intensity).toBe(FACES_MIN);
  });
  it("hears a dark stage, not a dark colour", () => {
    for (const t of ["blackout for the prayer", "keep it dark", "all lights off", "go dark after the song", "pitch dark"]) expect(ASKS_FOR_DARK.test(t)).toBe(true);
    for (const t of ["dark blue wash on the band", "deep dark red", "keep it dark blue", "warm and bright"]) expect(ASKS_FOR_DARK.test(t)).toBe(false);
  });
});
