import { describe, expect, it } from "vitest";
import { fitPlan, fromPx, glyphOf, hitLight, pipes, planSpan, rgbOf, toPx } from "../lib/lighting/runPlan";
import type { Room } from "../lib/lighting/show";

const room: Room = {
  aspect: 1.6,
  things: [
    { id: "s", kind: "platform", name: "Stage", x: 0.1, y: 0.2, w: 0.8, h: 0.2 },
    { id: "p", kind: "person", name: "", who: "singer", x: 0.5, y: 0.3 },
  ],
};

describe("Run plan", () => {
  it("gives each kind of light its own mark", () => {
    expect(glyphOf("par", false)).toBe("dot");
    expect(glyphOf("wash", false)).toBe("dot");
    expect(glyphOf("spot", false)).toBe("lamp");
    expect(glyphOf("spot", true)).toBe("head");
    expect(glyphOf("beam", true)).toBe("head");
    expect(glyphOf("strip", false)).toBe("bar");
    expect(glyphOf("batten", false)).toBe("bar");
    expect(glyphOf("dimmer", false)).toBe("bulb");
    expect(glyphOf("haze", false)).toBe("haze");
    expect(glyphOf("fog", true)).toBe("haze");
  });

  it("draws only the part of the room with something in it", () => {
    const s = planSpan(room, [{ x: 0.5, y: 0.6 }]);
    expect(s.y0).toBeCloseTo(0.15);
    expect(s.y1).toBeCloseTo(0.65);
    expect(planSpan({ aspect: 1.6, things: [] }, [])).toEqual({ y0: 0, y1: 1 });
  });

  it("never squeezes a thin room into a letterbox", () => {
    const s = planSpan({ aspect: 1.6, things: [] }, [{ x: 0.5, y: 0.5 }]);
    expect(s.y1 - s.y0).toBeCloseTo(0.3);
  });

  it("fits the room into its box and keeps its shape", () => {
    const b = fitPlan(1000, 600, 2, { y0: 0, y1: 1 }, { x: 0, top: 0, bottom: 0 });
    // A 2:1 room in a 1000 by 600 box is as wide as the box.
    expect(b.w).toBe(1000);
    expect(b.h).toBe(500);
    expect(b.y).toBe(50);
    const tall = fitPlan(1000, 300, 2, { y0: 0, y1: 1 }, { x: 0, top: 0, bottom: 0 });
    expect(tall.h).toBe(300);
    expect(tall.w).toBe(600);
    expect(tall.x).toBe(200);
  });

  it("turns room places into pixels and back", () => {
    const b = fitPlan(800, 500, 1.6, { y0: 0.2, y1: 0.8 }, { x: 20, top: 30, bottom: 10 });
    const p = toPx(b, { x: 0.3, y: 0.5 });
    const back = fromPx(b, p.x, p.y);
    expect(back.x).toBeCloseTo(0.3);
    expect(back.y).toBeCloseTo(0.5);
  });

  it("picks the nearest light within reach, or none", () => {
    const ls = [
      { id: "a", x: 10, y: 10 },
      { id: "b", x: 30, y: 10 },
    ];
    expect(hitLight(ls, 26, 11, 12)?.id).toBe("b");
    expect(hitLight(ls, 12, 9, 12)?.id).toBe("a");
    expect(hitLight(ls, 100, 100, 12)).toBeNull();
  });

  it("reads colours", () => {
    expect(rgbOf("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
    expect(rgbOf("nonsense")).toEqual([128, 128, 128]);
  });

  it("finds the pipes lights out front hang on", () => {
    const front = [0.2, 0.3, 0.4, 0.5].map((x) => ({ x, y: 0.6 + x * 0.01 }));
    const lone = { x: 0.5, y: 0.8 };
    const onStage = [0.2, 0.3, 0.4].map((x) => ({ x, y: 0.3 }));
    const ps = pipes([...front, lone, ...onStage], 0.45);
    expect(ps).toHaveLength(1);
    expect(ps[0].x0).toBeCloseTo(0.175);
    expect(ps[0].x1).toBeCloseTo(0.525);
  });
});
