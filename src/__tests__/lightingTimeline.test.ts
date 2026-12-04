import { describe, expect, it } from "vitest";
import { cueRuler, lookRuns, playlistItems, slidePos } from "../lib/lighting/timeline";
import type { Look } from "../lib/lighting/show";

const look = (id: string) => ({ id, name: id, values: {} }) as unknown as Look;

describe("lookRuns", () => {
  it("joins slides that play the same look, and marks where looks start", () => {
    const a = look("a");
    const b = look("b");
    const runs = lookRuns([
      { look: null, changes: false },
      { look: a, changes: true },
      { look: a, changes: false },
      { look: b, changes: true },
    ]);
    expect(runs.map((r) => [r.from, r.to, r.look?.id ?? null, r.starts])).toEqual([
      [0, 1, null, false],
      [1, 3, "a", true],
      [3, 4, "b", true],
    ]);
  });
  it("is empty for no slides", () => expect(lookRuns([])).toEqual([]));
});

describe("slidePos", () => {
  it("sits in the middle of the slide on screen", () => {
    expect(slidePos(0, 4)).toBe(0.125);
    expect(slidePos(3, 4)).toBe(0.875);
  });
  it("stays inside the item when the index runs past it or isn't known", () => {
    expect(slidePos(9, 4)).toBe(0.875);
    expect(slidePos(null, 4)).toBe(0);
    expect(slidePos(2, 0)).toBe(0);
  });
});

describe("cueRuler", () => {
  it("runs a little past the last cue and sorts the cues", () => {
    const r = cueRuler([{ at: 100, lookId: "b" }, { at: 0, lookId: "a" }], 50);
    expect(r.span).toBe(108);
    expect(r.marks.map((m) => m.lookId)).toEqual(["a", "b"]);
    expect(r.pos).toBeCloseTo(50 / 108);
  });
  it("stretches when the clock runs past the end", () => {
    const r = cueRuler([{ at: 20, lookId: "a" }], 60);
    expect(r.span).toBe(60);
    expect(r.pos).toBe(1);
  });
});

describe("playlistItems", () => {
  it("reads items with their presentation and arrangement", () => {
    const its = playlistItems({
      items: [
        { id: { uuid: "i1", name: "Welcome" }, type: "header" },
        { id: { uuid: "i2", name: "No One" }, type: "presentation", presentation_info: { presentation_uuid: "p2", arrangement_uuid: "a2" } },
        { id: { name: "no id" } },
      ],
    });
    expect(its).toEqual([
      { itemUuid: "i1", presUuid: "", plIndex: 0, arrangementUuid: "", name: "Welcome", type: "header" },
      { itemUuid: "i2", presUuid: "p2", plIndex: 1, arrangementUuid: "a2", name: "No One", type: "presentation" },
    ]);
  });
});
