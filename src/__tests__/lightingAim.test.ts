import { describe, expect, it } from "vitest";
import { aimToDmx, dmxToAim, MOVE_PRESETS } from "../lib/lighting/aim";

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("pointing moving lights", () => {
  it("straight down is the middle of both ranges for a hanging light facing the room", () => {
    expect(aimToDmx(undefined, { yaw: 0, tilt: 0 })).toEqual({ pan: 0.5, tilt: 0.5 });
  });

  it("hanging and standing lights turn opposite ways for the same aim", () => {
    const hung = aimToDmx({ hang: "truss" }, { yaw: 54, tilt: 27 });
    const floor = aimToDmx({ hang: "floor" }, { yaw: 54, tilt: 27 });
    near(hung.pan, 0.6);
    near(floor.pan, 0.4);
    near(hung.tilt, 0.6);
  });

  it("a light facing the back is turned half way round, and flips fix the odd one", () => {
    const back = aimToDmx({ facing: "back" }, { yaw: 0, tilt: 0 });
    near(back.pan, 0.5 + 180 / 540);
    const flipped = aimToDmx({ flipTilt: true }, { yaw: 0, tilt: 27 });
    near(flipped.tilt, 0.4);
  });

  it("reads DMX back to the same angles, whatever the mounting", () => {
    for (const mount of [{}, { hang: "floor" as const }, { facing: "back" as const }, { flipPan: true, panRange: 630 }]) {
      const a = { yaw: -35, tilt: 40 };
      const back = dmxToAim(mount, aimToDmx(mount, a));
      near(back.yaw, a.yaw);
      near(back.tilt, a.tilt);
    }
  });

  it("fans out left to right, symmetrically", () => {
    const fan = MOVE_PRESETS.find((p) => p.name === "Fan out")!;
    expect(fan.at(0, 5).yaw).toBe(-30);
    expect(fan.at(4, 5).yaw).toBe(30);
    expect(fan.at(2, 5).yaw).toBe(0);
  });
});

import { bakeAim, resolveAim, type Aim, type Look } from "../lib/lighting/show";

describe("aim points", () => {
  const pulpit: Aim = { id: "a1", name: "Pulpit", positions: { s1: { pan: 0.4, tilt: 0.7 } } };

  it("a look using an aim point points where the aim point is now", () => {
    expect(resolveAim({ aim: "a1", intensity: 1 }, "s1", [pulpit])).toEqual({ aim: "a1", intensity: 1, pan: 0.4, tilt: 0.7 });
    const moved = { ...pulpit, positions: { s1: { pan: 0.45, tilt: 0.65 } } };
    expect(resolveAim({ aim: "a1" }, "s1", [moved]).pan).toBe(0.45);
  });

  it("a light the aim point doesn't know keeps its own pan and tilt", () => {
    expect(resolveAim({ aim: "a1", pan: 0.2 }, "other", [pulpit])).toEqual({ aim: "a1", pan: 0.2 });
  });

  it("deleting an aim point leaves looks pointing where it did", () => {
    const look: Look = { id: "l", name: "Sermon", category: "Speaking", fade: 3, trigger: { kind: "tap" }, effects: [], values: { s1: { aim: "a1", intensity: 1 }, w1: { intensity: 0.5 } } };
    const [baked] = bakeAim([look], pulpit);
    expect(baked.values.s1).toEqual({ intensity: 1, pan: 0.4, tilt: 0.7 });
    expect(baked.values.w1).toEqual({ intensity: 0.5 });
  });
});
