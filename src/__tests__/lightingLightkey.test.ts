import { describe, expect, it } from "vitest";
import { parseBplist, Uid } from "../lib/lighting/bplist";
import { applyLightkey, readLightkeyLayout } from "../lib/lighting/lightkey";
import type { PatchedFixture } from "../lib/lighting/types";

// A small binary property list writer, just enough to make test files.
type V = null | boolean | number | string | Uid | V[] | { [k: string]: V };
function bplist(root: V): Uint8Array {
  const objs: V[] = [];
  const refs: number[][] = [];
  const add = (v: V): number => {
    const i = objs.length;
    objs.push(v);
    refs.push([]);
    if (Array.isArray(v)) refs[i] = v.map(add);
    else if (v && typeof v === "object" && !(v instanceof Uid)) {
      const ks = Object.keys(v);
      refs[i] = [...ks.map((k) => add(k)), ...ks.map((k) => add(v[k]))];
    }
    return i;
  };
  add(root);
  const out: number[] = [..."bplist00"].map((c) => c.charCodeAt(0));
  const offsets: number[] = [];
  const count = (marker: number, n: number) => (n < 15 ? out.push(marker | n) : out.push(marker | 0xf, 0x11, n >> 8, n & 0xff));
  objs.forEach((v, i) => {
    offsets.push(out.length);
    if (v === null) out.push(0x00);
    else if (typeof v === "boolean") out.push(v ? 0x09 : 0x08);
    else if (typeof v === "number" && Number.isInteger(v)) {
      const b = new DataView(new ArrayBuffer(8));
      b.setBigInt64(0, BigInt(v));
      out.push(0x13, ...new Uint8Array(b.buffer));
    } else if (typeof v === "number") {
      const b = new DataView(new ArrayBuffer(8));
      b.setFloat64(0, v);
      out.push(0x23, ...new Uint8Array(b.buffer));
    } else if (typeof v === "string") {
      count(0x50, v.length);
      out.push(...[...v].map((c) => c.charCodeAt(0)));
    } else if (v instanceof Uid) out.push(0x80, v.n);
    else if (Array.isArray(v)) {
      count(0xa0, v.length);
      refs[i].forEach((r) => out.push(r >> 8, r & 0xff));
    } else {
      count(0xd0, Object.keys(v).length);
      refs[i].forEach((r) => out.push(r >> 8, r & 0xff));
    }
  });
  const table = out.length;
  offsets.forEach((o) => out.push((o >> 24) & 0xff, (o >> 16) & 0xff, (o >> 8) & 0xff, o & 0xff));
  const u64 = (n: number) => [0, 0, 0, 0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  out.push(0, 0, 0, 0, 0, 0, 4, 2, ...u64(objs.length), ...u64(0), ...u64(table));
  return new Uint8Array(out);
}

/** A keyed archive the way a Lightkey project stores its stage. */
function project(): Uint8Array {
  const o: V[] = ["$null"];
  const put = (v: V) => (o.push(v), new Uid(o.length - 1));
  const cls = (name: string) => put({ $classname: name, $classes: [name, "NSObject"] });
  const arrCls = cls("NSArray");
  const uni = put({ $class: cls("LXDMXUniverse"), index: 1 });
  const fixCls = cls("LXDMXFixture"), itemCls = cls("LXFixtureStageItem");
  const light = (name: string, address: number, x: number, y: number, home = -Math.PI / 2, inverted = 0) =>
    put({ $class: itemCls, center: put(`{${x}, ${y}}`), panHomeAngle: home, panInverted: inverted, fixture: put({ $class: fixCls, shortName: put(name), address, universe: uni }) });
  const items = [
    put({ $class: cls("Lightkey.RectCanvasItem"), center: put("{0, 0}"), unrotatedSize: put("{200, 100}") }),
    put({ $class: cls("Lightkey.ImageCanvasItem"), center: put("{-50, 20}"), artworkIdentifier: put("Artwork-Musicians-DrummerTemplate"), unrotatedSize: put("{20, 20}") }),
    put({ $class: cls("LXTextCanvasItem"), center: put("{0, -80}"), contents: put({ $class: cls("NSTextStorage"), NSString: put({ $class: cls("NSMutableString"), "NS.string": "Front truss" }) }) }),
    light("W1", 0, -60, 30),
    light("W2", 10, 60, 30, Math.PI, 1),
    light("F1", 20, 0, -90),
    // Parked in a column off to the side.
    ...Array.from({ length: 6 }, (_, i) => light(`P${i}`, 100 + i, -400, i * 15)),
  ];
  put({ $class: cls("LXStage"), items: put({ $class: arrCls, "NS.objects": items }) });
  return bplist({ $archiver: "NSKeyedArchiver", $version: 100000, $top: { root: new Uid(1) }, $objects: o });
}

describe("reading a Lightkey project", () => {
  it("reads a binary property list with references", () => {
    const v = parseBplist(bplist({ a: [1, 2.5, "x", true, null], b: new Uid(7) })) as Record<string, unknown>;
    expect(v.a).toEqual([1, 2.5, "x", true, null]);
    expect((v.b as Uid).n).toBe(7);
  });

  it("refuses something that isn't one", () => {
    expect(() => readLightkeyLayout(new TextEncoder().encode("hello, not a project at all, really not"))).toThrow(/Lightkey/);
  });

  it("brings the stage across: lights, platform, people and labels, the stage at the top", () => {
    const r = readLightkeyLayout(project());
    const w1 = r.lights.find((l) => l.name === "W1")!;
    const f1 = r.lights.find((l) => l.name === "F1")!;
    expect(w1.address).toBe(1);
    expect(w1.universe).toBe(1);
    expect(w1.plan!.y).toBeLessThan(f1.plan!.y);
    expect(r.lights.filter((l) => !l.plan).map((l) => l.name)).toEqual(["P0", "P1", "P2", "P3", "P4", "P5"]);
    expect(r.room.things.map((t) => t.kind)).toEqual(["platform", "person", "label"]);
    expect(r.room.things[0]).toMatchObject({ name: "Stage" });
    expect(r.room.things[2]).toMatchObject({ text: "Front truss" });
    expect(r.room.aspect).toBeGreaterThan(1);
  });

  it("turns moving lights the way they face in Lightkey and matches lights by name", () => {
    const r = readLightkeyLayout(project());
    const w2 = r.lights.find((l) => l.name === "W2")!;
    expect(w2.turn).toBe(-90);
    expect(w2.flipPan).toBe(true);
    const rig: PatchedFixture[] = [
      { id: "1", name: "W2", profileId: "p", mode: "m", universe: 1, address: 300, x: 0, y: 0 },
      { id: "2", name: "Other", profileId: "p", mode: "m", universe: 1, address: 21, x: 0, y: 0 },
      { id: "3", name: "Nope", profileId: "p", mode: "m", universe: 1, address: 400, x: 0, y: 0 },
    ];
    const out = applyLightkey(rig, r, (f) => f.id === "1");
    expect(out.fixtures[0].mount).toMatchObject({ turn: -90, flipPan: true });
    expect(out.fixtures[1].plan).toEqual(r.lights.find((l) => l.name === "F1")!.plan);
    expect(out.missing).toEqual(["Nope"]);
    expect(out.placed).toBe(2);
  });
});
