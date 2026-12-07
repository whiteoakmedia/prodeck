import { describe, expect, it } from "vitest";
import { addressSheet, blocks, clashes, dipSwitches, freeRun, lightAt, overruns, placeProblem, tidyAddresses, universesOf, usedIn } from "../lib/lighting/patchMap";
import type { PatchedFixture } from "../lib/lighting/types";

const fx = (id: string, address: number, size: number, universe = 1, kind = "par"): PatchedFixture & { size: number; kind: string } => ({
  id,
  name: id.toUpperCase(),
  profileId: `test/${kind}`,
  mode: `${size}ch`,
  universe,
  address,
  x: 0,
  y: 0,
  size,
  kind,
});
const sizeOf = (f: PatchedFixture) => (f as PatchedFixture & { size: number }).size;
const kindOf = (f: PatchedFixture) => (f as PatchedFixture & { kind: string }).kind;

describe("the patch map", () => {
  const rig = [fx("a", 1, 4), fx("b", 5, 4), fx("c", 7, 6), fx("d", 1, 1, 2)];

  it("lays each light out as a run of channels", () => {
    expect(blocks(rig, sizeOf).map((b) => [b.id, b.universe, b.start, b.end])).toEqual([
      ["a", 1, 1, 4],
      ["b", 1, 5, 8],
      ["c", 1, 7, 12],
      ["d", 2, 1, 1],
    ]);
    expect(universesOf(rig)).toEqual([1, 2]);
    expect(universesOf([fx("x", 1, 1, 3)])).toEqual([1, 3]);
  });

  it("finds lights that share channels", () => {
    expect(clashes(rig, sizeOf)).toEqual([{ universe: 1, channel: 7, ids: ["b", "c"] }]);
    expect(clashes([fx("a", 1, 4), fx("b", 10, 4)], sizeOf)).toEqual([]);
  });

  it("finds lights that run off the end", () => {
    expect(overruns([fx("a", 510, 4), fx("b", 1, 4)], sizeOf).map((f) => f.id)).toEqual(["a"]);
  });

  it("counts the channels in use", () => {
    expect(usedIn(rig, sizeOf, 1)).toBe(12);
    expect(usedIn(rig, sizeOf, 2)).toBe(1);
  });

  it("says where a light can go and why not", () => {
    expect(placeProblem(rig, sizeOf, "a", 1, 13)).toBeNull();
    expect(placeProblem(rig, sizeOf, "a", 1, 3)).toMatch(/overlaps B/);
    expect(placeProblem(rig, sizeOf, "a", 2, 1)).toMatch(/overlaps D/);
    expect(placeProblem(rig, sizeOf, "a", 1, 510)).toMatch(/no later than 509/);
    expect(placeProblem(rig, sizeOf, "a", 1, 0)).toMatch(/start at 1/);
    // A light moving onto part of itself is fine.
    expect(placeProblem([fx("a", 1, 4)], sizeOf, "a", 1, 2)).toBeNull();
  });

  it("knows what's on a channel and how much room follows", () => {
    expect(lightAt(rig, sizeOf, 1, 6)?.id).toBe("b");
    expect(lightAt(rig, sizeOf, 1, 13)).toBeUndefined();
    expect(freeRun(rig, sizeOf, 1, 13)).toBe(500);
    expect(freeRun(rig, sizeOf, 1, 3)).toBe(0);
  });
});

describe("tidying the addresses", () => {
  it("packs each universe from 1 in the order the lights sit", () => {
    const moves = tidyAddresses([fx("a", 10, 4), fx("b", 30, 4), fx("c", 5, 2, 1, "spot")], sizeOf, kindOf);
    expect(moves).toEqual([
      { id: "c", universe: 1, address: 1 },
      { id: "a", universe: 1, address: 3 },
      { id: "b", universe: 1, address: 7 },
    ]);
  });

  it("leaves lights already in place alone and fixes overlaps", () => {
    const moves = tidyAddresses([fx("a", 1, 4), fx("b", 3, 4)], sizeOf, kindOf);
    expect(moves).toEqual([{ id: "b", universe: 1, address: 5 }]);
  });

  it("can leave room after each kind of light", () => {
    const moves = tidyAddresses([fx("a", 1, 4), fx("b", 5, 4), fx("c", 9, 2, 1, "spot")], sizeOf, kindOf, 4);
    expect(moves).toEqual([{ id: "c", universe: 1, address: 13 }]);
  });

  it("spills into the next universe when one fills up", () => {
    const big = Array.from({ length: 3 }, (_, i) => fx(`m${i}`, 1 + i * 200, 200));
    const moves = tidyAddresses(big, sizeOf, kindOf);
    expect(moves).toEqual([{ id: "m2", universe: 2, address: 1 }]);
  });

  it("keeps a second universe its own", () => {
    const moves = tidyAddresses([fx("a", 9, 4), fx("b", 9, 4, 2)], sizeOf, kindOf);
    expect(moves).toEqual([
      { id: "a", universe: 1, address: 1 },
      { id: "b", universe: 2, address: 1 },
    ]);
  });
});

describe("the address sheet", () => {
  it("lists every light in channel order for a spreadsheet", () => {
    const sheet = addressSheet([fx("b", 9, 4), fx("a", 1, 8)], sizeOf, (f) => ({ maker: "Acme, Inc", model: "Par", mode: f.mode }));
    expect(sheet.split("\n")[0]).toBe("Universe,Address,Last channel,Name,Maker,Model,Mode,Channels");
    expect(sheet.split("\n")[1]).toBe('1,1,8,A,"Acme, Inc",Par,8ch,8');
    expect(sheet.split("\n")[2]).toBe('1,9,12,B,"Acme, Inc",Par,4ch,4');
  });

  it("works out DIP switches for lights without a display", () => {
    // 37 = 1 + 4 + 32: switches 1, 3 and 6.
    expect(dipSwitches(37).map((on, i) => (on ? i + 1 : 0)).filter(Boolean)).toEqual([1, 3, 6]);
    expect(dipSwitches(256)[8]).toBe(true);
  });
});
