import { describe, expect, it } from "vitest";
import { firstGap, importPatch, parsePatchList } from "../lib/lighting/patchImport";

const HEAD = "Universe\tAddress\tCount\tManufacturer\tModel\tMode\tChannels\tShort name\tComments";
const row = (u: number, a: number, maker: string, model: string, mode: string, ch: number, name: string) =>
  [u, String(a).padStart(3, "0"), 1, maker, model, mode, ch, name, ""].join("\t");

describe("patch list import", () => {
  it("reads rows by their headers, zero padded addresses included", () => {
    const rows = parsePatchList([HEAD, row(1, 9, "ETC", "ColorSource Spot V v1.1", "RGB", 3, "201")].join("\n"));
    expect(rows).toEqual([{ universe: 1, address: 9, maker: "ETC", model: "ColorSource Spot V v1.1", mode: "RGB", channels: 3, name: "201" }]);
  });

  it("expands a count into one fixture per unit", () => {
    const rows = parsePatchList([HEAD, ["1", "100", "3", "Generic", "Bulb", "Mode 1", "1", "B", ""].join("\t")].join("\n"));
    expect(rows.map((r) => [r.address, r.name])).toEqual([[100, "B 1"], [101, "B 2"], [102, "B 3"]]);
  });

  it("keeps universe 1 where it is and moves other universes into the first gap that fits", () => {
    const lines = [HEAD];
    // Universe 1: 1..175 full, 176..187 free, 188..512 full.
    lines.push(["1", "001", "175", "Generic", "Bulb", "Mode 1", "1", "A", ""].join("\t"));
    lines.push(["1", "188", "325", "Generic", "Bulb", "Mode 1", "1", "C", ""].join("\t"));
    for (let i = 0; i < 8; i++) lines.push(row(2, i + 1, "Generic", "Bulb", "Mode 1", 1, String(57 + i)));
    const r = importPatch(parsePatchList(lines.join("\n")));
    expect(r.problems).toEqual([]);
    const moved = r.fixtures.filter((f) => /^\d+$/.test(f.name));
    expect(moved.map((f) => f.address)).toEqual([176, 177, 178, 179, 180, 181, 182, 183]);
    expect(moved.every((f) => f.universe === 1)).toBe(true);
    expect(r.moved[0]).toEqual({ name: "57", from: "2.1", to: "1.176" });
  });

  it("says when there's no room, and flags overlaps", () => {
    const lines = [HEAD, ["1", "001", "512", "Generic", "Bulb", "Mode 1", "1", "A", ""].join("\t"), row(1, 5, "Generic", "Bulb", "Mode 1", 1, "X"), row(2, 1, "Generic", "Bulb", "Mode 1", 1, "Y")];
    const r = importPatch(parsePatchList(lines.join("\n")));
    expect(r.problems.some((p) => p.includes("X at 5 overlaps"))).toBe(true);
    expect(r.problems.some((p) => p.includes("No room left in universe 1 for Y"))).toBe(true);
  });

  it("finds gaps", () => {
    const used = new Array(513).fill(false);
    for (let c = 1; c <= 10; c++) used[c] = true;
    expect(firstGap(used, 3)).toBe(11);
    used.fill(true);
    expect(firstGap(used, 1)).toBe(0);
  });
});

import { importKeepingUniverses } from "../lib/lighting/patchImport";

describe("keeping each light's universe", () => {
  it("leaves lights where the list puts them and catches overlaps per universe", () => {
    const rows = [
      { universe: 1, address: 1, count: 1, maker: "A", model: "Par", mode: "m", channels: 4, name: "P1" },
      { universe: 2, address: 1, count: 1, maker: "A", model: "Par", mode: "m", channels: 4, name: "P2" },
      { universe: 2, address: 3, count: 1, maker: "A", model: "Par", mode: "m", channels: 4, name: "P3" },
      { universe: 9, address: 1, count: 1, maker: "A", model: "Par", mode: "m", channels: 4, name: "P9" },
    ];
    const r = importKeepingUniverses(rows as never, (x: { name: string }) => x.name);
    expect(r.fixtures.map((f) => `${f.universe}.${f.address}`)).toEqual(["1.1", "2.1", "2.3"]);
    expect(r.moved).toEqual([]);
    expect(r.problems).toHaveLength(2);
    expect(r.problems[0]).toMatch(/P3 at 2.3 overlaps/);
    expect(r.problems[1]).toMatch(/universe 9/);
  });
});
