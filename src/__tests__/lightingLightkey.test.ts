import { describe, expect, it } from "vitest";
import { parseBplist, Uid } from "../lib/lighting/bplist";
import { bplist, type V } from "./bplistWriter";
import { applyLightkey, readLightkeyLayout } from "../lib/lighting/lightkey";
import type { PatchedFixture } from "../lib/lighting/types";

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
