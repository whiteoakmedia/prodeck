import { describe, expect, it } from "vitest";
import { applyDesign, parseColour, rigBrief, type RigHelpers } from "../lib/lighting/designer";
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
    expect(r.values.f1.color).toEqual({ r: 255, g: 210, b: 160 });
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
  });
});
