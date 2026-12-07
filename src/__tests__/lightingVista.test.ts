import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { importPatch, parsePatchList } from "../lib/lighting/patchImport";
import { encodeQString, parseVistaBody, parseVistaShow, splitMode, vistaPatchList, vistaPatchRows } from "../lib/lighting/vista";

// A small synthetic Vista 3 show, built byte by byte the way Vista writes one
// (Qt QDataStream, big endian). Every name and address here is made up.

type Part = Uint8Array | number[];
const cat = (...parts: Part[]): Uint8Array => {
  const arrs = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrs) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const u8 = (v: number) => [v & 0xff];
const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
const zeros = (n: number) => new Uint8Array(n);
const str = (s: string | null) => (s === null ? u32(0xffffffff) : encodeQString(s));

interface TypeDef {
  maker: string;
  name: string;
  params: string[]; // "1,2:Pan" style names, plus virtual ones without numbers
}

/** A FixtureType written inline: class name, ids, header strings, then
 *  parameters with the clutter real definitions have between them, including
 *  a decoy that looks like the start of a patch. */
function typeDef(t: TypeDef, objId: number): Uint8Array {
  const params = t.params.flatMap((p) => [str(p), zeros(13), u32(1), zeros(9), str(p.replace(/^[\d,]+:/, "")), zeros(7), str(p), u32(0xffffffff), u32(1)]);
  return cat(
    str("FixtureType"),
    u32(objId),
    u32(0x1234abcd),
    str(t.maker),
    str(t.name),
    str(t.name.slice(0, 8)),
    str("Luminaire"),
    str("LED"),
    str(null),
    ...params,
    str("USER NOTES:\nnone"),
    // Decoy: two bytes of 1 and a run of zeros, then something shaped like a
    // patch entry, then more definition. A naive scan would take this.
    [1, 1],
    zeros(500),
    u32(1), u32(1), u32(0), u32(77), u32(0),
    zeros(40),
    str("WheelCollection"),
    u32(2),
    zeros(64),
  );
}

interface Slot {
  u: number; // 0 based universe
  s: number; // 0 based slot
}

interface FxDef {
  id: number;
  number: number;
  typeId: number;
  type: TypeDef;
  inlineType?: boolean;
  label?: string;
  /** One patch entry per parameter; an empty array is an unpatched parameter. */
  patch: Slot[][];
  children?: number[];
  /** A non default colour before the child list (archive 171 only). */
  colour?: boolean;
  /** One (id 0, flag 1) item in the 124 small lists, as dimmers have. */
  smallItem?: boolean;
  /** An inline FixtureTransform in the 124 small lists. */
  transform?: boolean;
}

/** A Fixture record from its class name to the end of its closing list. */
function fixture(f: FxDef, archive: 169 | 171): Uint8Array {
  const preamble =
    archive === 171
      ? cat(u8(1), f.colour ? cat(u8(0), [0xff, 0x02, 0x00, 0xff]) : u8(1), u8(1), u8(1))
      : cat(u8(1), u8(1));
  const kids = f.children ?? [];
  const small: Part[] = [];
  for (let i = 0; i < 124; i++) {
    if (i === 4 && f.transform) small.push(u32(1), u32(0x0abc0def), u8(1), str("FixtureTransform"), [0xc2, 0xc8, 0, 0, 0, 0x42, 0xc8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0], ...(archive === 169 ? [[0]] : []));
    else if (i === 63 && f.smallItem) small.push(u32(1), u32(0), u8(1));
    else small.push(u32(0));
  }
  const patch = f.patch.flatMap((slots) => (slots.length ? [u32(1), u32(slots.length), ...slots.flatMap((s, i) => [u32(s.u), u32(s.s), u32(i)])] : [u32(0)]));
  return cat(
    str("Fixture"),
    u32(f.id),
    u32(6),
    str(f.label ?? null),
    str(null),
    str(null),
    u16(f.number),
    u32(6),
    u8(0),
    zeros(12),
    preamble,
    u32(kids.length),
    ...kids.flatMap((k) => [u32(k), u8(0)]),
    u32(f.typeId),
    u8(f.inlineType ? 1 : 0),
    f.inlineType ? typeDef(f.type, f.typeId ^ 0x5555) : [],
    u8(1),
    u8(1),
    ...small,
    ...patch,
    zeros(469), // odd on purpose: real files pad to no particular boundary
    u32(1),
    str(f.type.name),
    u32(0),
    u32(0),
    u32(0),
  );
}

const SPOT: TypeDef = { maker: "Acme", name: "Beamer 8 Channel", params: ["Virtual Intensity", "1,2:Pan", "3:Intensity", "4:Red", "5:Green", "6:Blue", "7:Shutter Strobe", "8:Control"] };
const DIMMER: TypeDef = { maker: "Generic", name: "Dimmer", params: ["1:Intensity"] };
const MOVER: TypeDef = { maker: "Acme", name: "Twin Head Basic", params: ["7:Pan", "8:Tilt"] };
const CELL_A: TypeDef = { maker: "Acme", name: "Twin Head Basic - Element 1", params: ["1:Red#1", "2:Green#1", "3:Blue#1"] };
const CELL_B: TypeDef = { maker: "Acme", name: "Twin Head Basic - Element 2", params: ["4:Red#2", "5:Green#2", "6:Blue#2"] };

const run = (start: number, n: number, u = 0) => Array.from({ length: n }, (_, i) => [{ u, s: start + i }]);

/** The fixtures in the show's map, and one spare outside it. */
function show(archive: 169 | 171): Uint8Array {
  const T_SPOT = 0x7b000001;
  const T_DIM = 0x7b000002;
  const inMap: FxDef[] = [
    // Inline type, 16 bit pan (both slots in one entry), universe 1 address 11.
    { id: 0x1001, number: 101, typeId: T_SPOT, type: SPOT, inlineType: true, patch: [[], [{ u: 0, s: 11 }, { u: 0, s: 10 }], ...run(12, 6)] },
    // Same type by reference, on universe 2 at address 1.
    { id: 0x1002, number: 102, typeId: T_SPOT, type: SPOT, patch: [[], [{ u: 1, s: 1 }, { u: 1, s: 0 }], ...run(2, 6, 1)], transform: true },
    // A second type, inline, with a colour and a small list item.
    { id: 0x1003, number: 7, typeId: T_DIM, type: DIMMER, inlineType: true, label: "House left", patch: [[{ u: 0, s: 99 }]], colour: archive === 171, smallItem: true },
    // Unpatched: its one parameter has no slots.
    { id: 0x1004, number: 8, typeId: T_DIM, type: DIMMER, patch: [[]], smallItem: true },
    // A two element light: the cells first, then the parent pointing at them.
    { id: 0x1005, number: 50, typeId: 0x7b000003, type: CELL_A, inlineType: true, patch: run(200, 3) },
    { id: 0x1006, number: 50, typeId: 0x7b000004, type: CELL_B, inlineType: true, patch: run(203, 3) },
    { id: 0x1007, number: 50, typeId: 0x7b000005, type: MOVER, inlineType: true, children: [0x1005, 0x1006], patch: run(206, 2) },
  ];
  const map = cat(u32(inMap.length), ...inMap.flatMap((f) => [u32(f.id), u32(f.id), u8(1), fixture(f, archive)]));
  // After the map, a group lists fixtures: references, then a spare light
  // that only exists here (in no patch) written inline.
  const spare: FxDef = { id: 0x2001, number: 900, typeId: T_DIM, type: DIMMER, patch: [[{ u: 0, s: 10 }]] };
  const group = cat(str("Group"), u32(3), u32(0x1001), u8(0), u32(0x1002), u8(0), u32(spare.id), u8(1), fixture(spare, archive));
  return cat(str("Schedule"), zeros(20), map, zeros(33), group, zeros(16));
}

function file(body: Uint8Array, archive: 169 | 171): Uint8Array {
  const head = cat(u32(archive === 171 ? 0xab : 0xa9), str(`Saved on Mon Jan 5 10:00:00 2026, archive version ${archive}, software history: 3.4.0`), u32(3), u32(5), u32(1234), u32(0));
  return cat(head, deflateSync(body));
}

describe("Vista 3 show import", () => {
  it("reads the patch: inline and referenced types, 16 bit, second universe, elements", async () => {
    const s = await parseVistaShow(file(show(171), 171));
    expect(s.savedWith).toContain("archive version 171");
    expect(s.fixtures).toEqual([
      { number: 7, typeName: "Dimmer", maker: "Generic", model: "Dimmer", mode: "", universe: 1, address: 100, channels: 1, label: "House left" },
      { number: 50, typeName: "Twin Head Basic", maker: "Acme", model: "Twin Head", mode: "Basic", universe: 1, address: 201, channels: 8 },
      { number: 101, typeName: "Beamer 8 Channel", maker: "Acme", model: "Beamer", mode: "8 Channel", universe: 1, address: 11, channels: 8 },
      { number: 102, typeName: "Beamer 8 Channel", maker: "Acme", model: "Beamer", mode: "8 Channel", universe: 2, address: 1, channels: 8 },
    ]);
  });

  it("lists what it couldn't place, in plain words", async () => {
    const s = await parseVistaShow(file(show(171), 171));
    expect(s.problems).toEqual([
      "Fixture 8 (Dimmer) has no DMX address in the show, so it was left out.",
      "1 fixture saved in the file isn't in the show's patch (spare or deleted lights), so it was skipped.",
    ]);
    for (const p of s.problems) expect(p).not.toMatch(/[-–—]/);
  });

  it("reads 2024 files (archive 169) the same way", async () => {
    const a = await parseVistaShow(file(show(169), 169));
    const b = await parseVistaShow(file(show(171), 171));
    expect(a.fixtures.map(({ number, universe, address, channels }) => ({ number, universe, address, channels }))).toEqual(
      b.fixtures.map(({ number, universe, address, channels }) => ({ number, universe, address, channels })),
    );
  });

  it("parses an already inflated body", () => {
    expect(parseVistaBody(show(171)).fixtures.map((f) => f.number)).toEqual([7, 50, 101, 102]);
  });

  it("never throws on a file that isn't a show", async () => {
    expect((await parseVistaShow(new Uint8Array([1, 2, 3]))).problems[0]).toContain("doesn't look like a Vista 3 show");
    const broken = file(show(171), 171).slice(0, 400);
    const s = await parseVistaShow(broken);
    expect(s.fixtures).toEqual([]);
    expect(s.problems.length).toBeGreaterThan(0);
  });

  it("turns into patch rows the existing import takes", async () => {
    const s = await parseVistaShow(file(show(171), 171));
    const rows = vistaPatchRows(s);
    expect(rows[3]).toEqual({ universe: 2, address: 1, maker: "Acme", model: "Beamer", mode: "8 Channel", channels: 8, name: "102" });
    // The text form reads back to the same rows.
    expect(parsePatchList(vistaPatchList(s))).toEqual(rows);
    // Keeping universes, everything lands where Vista had it.
    const kept = importPatch(rows, (r) => r.name, true);
    expect(kept.problems).toEqual([]);
    expect(kept.fixtures.map((f) => `${f.name}@${f.universe}.${f.address}`)).toEqual(["7@1.100", "50@1.201", "101@1.11", "102@2.1"]);
    // One universe: the universe 2 light moves into the first gap.
    expect(importPatch(rows, (r) => r.name).moved).toEqual([{ name: "102", from: "2.1", to: "1.1" }]);
  });

  it("splits only obvious modes off a type name", () => {
    expect(splitMode("Spot 300 16 Channel")).toEqual({ model: "Spot 300", mode: "16 Channel" });
    expect(splitMode("Party Par 38 Ch.05")).toEqual({ model: "Party Par 38", mode: "Ch.05" });
    expect(splitMode("Beam Mini Mode 1")).toEqual({ model: "Beam Mini", mode: "Mode 1" });
    expect(splitMode("LED - RGBW 8 bit")).toEqual({ model: "LED - RGBW", mode: "8 bit" });
    expect(splitMode("Wash 7 Tour RGBW+S")).toEqual({ model: "Wash 7 Tour RGBW+S", mode: "" });
    expect(splitMode("Dimmer")).toEqual({ model: "Dimmer", mode: "" });
  });
});
