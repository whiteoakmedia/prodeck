import { describe, expect, it } from "vitest";
import { parsePatchList, splitFields } from "../lib/lighting/patchImport";
import { addressSheet } from "../lib/lighting/patchMap";
import { isVistaShow, readRigFile } from "../lib/lighting/rigFile";
import { changeProfile, rowsOf } from "../pages/lighting/MakeLight";
import type { FixtureProfile, PatchedFixture } from "../lib/lighting/types";

describe("reading patch lists", () => {
  it("splits spreadsheet quoting", () => {
    expect(splitFields('1,"Acme, Inc","Say ""hi""",x', ",")).toEqual(["1", "Acme, Inc", 'Say "hi"', "x"]);
    expect(splitFields("a\tb", "\t")).toEqual(["a", "b"]);
  });

  it("reads a comma separated list", () => {
    const rows = parsePatchList('﻿Universe,Address,Manufacturer,Model,Mode,Channels,Name\r\n1,17,"Chauvet, DJ",SlimPAR Pro H,12ch,12,Front left\r\n');
    expect(rows).toEqual([{ universe: 1, address: 17, maker: "Chauvet, DJ", model: "SlimPAR Pro H", mode: "12ch", channels: 12, name: "Front left" }]);
  });

  it("still reads a tab separated list", () => {
    const rows = parsePatchList("Universe\tAddress\tCount\tManufacturer\tModel\tMode\tChannels\tShort name\n1\t1\t2\tAcme\tPar\t4ch\t4\tPar");
    expect(rows.map((r) => [r.address, r.name])).toEqual([
      [1, "Par 1"],
      [5, "Par 2"],
    ]);
  });

  it("reads ProDeck's own address sheet back in", () => {
    const fx: PatchedFixture[] = [{ id: "a", name: "Wash, left", profileId: "x/par", mode: "8ch", universe: 2, address: 9, x: 0, y: 0 }];
    const sheet = addressSheet(fx, () => 8, () => ({ maker: "Acme", model: "Par", mode: "8ch" }));
    expect(parsePatchList(sheet)).toEqual([{ universe: 2, address: 9, maker: "Acme", model: "Par", mode: "8ch", channels: 8, name: "Wash, left" }]);
  });
});

describe("picking a rig file", () => {
  it("knows a Vista show by its first bytes", () => {
    expect(isVistaShow(new Uint8Array([0, 0, 0, 0xab, 0, 0, 0, 0, 1]))).toBe(true);
    expect(isVistaShow(new TextEncoder().encode("Universe\tAddress\n"))).toBe(false);
  });

  it("reads a patch list file and says when it has nothing", async () => {
    const good = await readRigFile("rig.csv", new TextEncoder().encode("Universe,Address,Model,Mode,Channels\n1,1,Par,4ch,4\n"));
    expect(good.rows).toHaveLength(1);
    expect(good.from).toBe("the patch list");
    const empty = await readRigFile("notes.txt", new TextEncoder().encode("hello"));
    expect(empty.rows).toHaveLength(0);
    expect(empty.problems[0]).toMatch(/header row/);
  });
});

describe("changing a light type's channels", () => {
  const par: FixtureProfile = {
    id: "acme/par",
    maker: "Acme",
    model: "Par",
    kind: "par",
    modes: [
      { name: "3ch", channels: [{ name: "Red", attr: "red" }, { name: "Green", attr: "green" }, { name: "Blue", attr: "blue" }] },
      { name: "1ch", channels: [{ name: "Dimmer", attr: "intensity", default: 0 }] },
    ],
    source: "Open Fixture Library",
  };

  it("opens a mode's channels as form rows", () => {
    expect(rowsOf(par, "3ch").map((r) => r.attr)).toEqual(["red", "green", "blue"]);
    expect(rowsOf(par, "missing").map((r) => r.attr)).toEqual(["red", "green", "blue"]);
  });

  it("keeps the id and the other modes", () => {
    const rows = [...rowsOf(par, "3ch"), { name: "Dimmer", attr: "intensity" as const, rest: 255 }];
    const p = changeProfile(par, "3ch", "par", "4ch", rows);
    expect(p.id).toBe("acme/par");
    expect(p.modes.map((m) => m.name)).toEqual(["4ch", "1ch"]);
    expect(p.modes[0].channels[3]).toEqual({ name: "Dimmer", attr: "intensity", default: 255 });
    expect(p.source).toBe("Changed in ProDeck");
  });

  it("leaves a light made in ProDeck marked as made here", () => {
    const own = { ...par, source: "Made in ProDeck" };
    expect(changeProfile(own, "1ch", "par", "1ch", rowsOf(own, "1ch")).source).toBe("Made in ProDeck");
  });
});
