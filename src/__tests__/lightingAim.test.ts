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
    near(Math.abs(back.pan - 0.5), 180 / 540);
    const flipped = aimToDmx({ flipTilt: true }, { yaw: 0, tilt: 27 });
    near(flipped.tilt, 0.4);
  });

  it("turning a light round doesn't change which way its pan goes", () => {
    // 30 degrees to the right as the room sees it is 30 more pan either way.
    const front = aimToDmx({}, { yaw: 30, tilt: 20 }).pan - aimToDmx({}, { yaw: 0, tilt: 20 }).pan;
    const back = aimToDmx({ facing: "back" }, { yaw: 30, tilt: 20 }).pan - aimToDmx({ facing: "back" }, { yaw: 0, tilt: 20 }).pan;
    near(front, back);
  });

  it("a light turned to face the right side pans a quarter turn to face the room", () => {
    near(aimToDmx({ turn: 90 }, { yaw: 0, tilt: 0 }).pan, 0.5 - 90 / 540);
    near(aimToDmx({ turn: 90 }, { yaw: 90, tilt: 0 }).pan, 0.5);
    near(dmxToAim({ turn: 90 }, { pan: 0.5, tilt: 0.5 }).yaw, 90);
  });

  it("reads DMX back to the same angles, whatever the mounting", () => {
    for (const mount of [{}, { hang: "floor" as const }, { facing: "back" as const }, { flipPan: true, panRange: 630 }, { turn: -120, hang: "floor" as const }]) {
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

import { aimToDial, dialToAim } from "../lib/lighting/aim";

describe("the round Point pad", () => {
  it("centre is straight down, down the pad is into the room, right is right, the edge is the reach", () => {
    expect(dialToAim({ x: 0, y: 0 }, 135)).toEqual({ yaw: 0, tilt: 0 });
    const room = dialToAim({ x: 0, y: 0.5 }, 120);
    near(room.yaw, 0);
    near(room.tilt, 60);
    near(dialToAim({ x: 1, y: 0 }, 135).yaw, 90);
    near(Math.abs(dialToAim({ x: 0, y: -1 }, 135).yaw), 180);
    near(dialToAim({ x: 3, y: 4 }, 100).tilt, 100);
  });

  it("goes back and forth to the same spot, and a backward tilt shows on the far side", () => {
    const p = aimToDial({ yaw: -40, tilt: 50 }, 135);
    const a = dialToAim(p, 135);
    near(a.yaw, -40);
    near(a.tilt, 50);
    const back = aimToDial({ yaw: 0, tilt: -45 }, 90);
    near(back.y, -0.5);
  });
});

import { beamYaw, stageBeamAngle } from "../lib/lighting/aim";
import { draftYaw } from "../lib/lighting/designer";

describe("beams drawn the way they go", () => {
  it("leans a beam toward the side of the room it points at, in the Stage view", () => {
    // Hanging: CSS turns clockwise, so a beam to the room's right turns anticlockwise.
    expect(stageBeamAngle({ yaw: 55, tilt: 54 }, false)).toBeLessThan(0);
    expect(stageBeamAngle({ yaw: -55, tilt: 54 }, false)).toBeGreaterThan(0);
    // Standing on the floor the beam starts pointing up (180), and leans the same way.
    expect(stageBeamAngle({ yaw: 55, tilt: 30 }, true)).toBeGreaterThan(180);
    // A negative tilt throws the beam the other way.
    expect(stageBeamAngle({ yaw: 55, tilt: -30 }, false)).toBeGreaterThan(0);
    // Straight at the back wall shows straight.
    expect(Math.abs(stageBeamAngle({ yaw: 180, tilt: 40 }, false))).toBeLessThan(1e-9);
  });

  it("knows which way a beam goes across the room", () => {
    expect(beamYaw({ yaw: 30, tilt: 20 })).toBe(30);
    expect(beamYaw({ yaw: 30, tilt: -20 })).toBe(-150);
  });

  it("points drafted lights out in the room back at the stage", () => {
    expect(draftYaw(0, false)).toBe(0);
    expect(draftYaw(0, true)).toBe(180);
    // Right stays right as the room sees it: back toward the stage, leaning right.
    expect(draftYaw(30, true)).toBe(150);
    expect(draftYaw(-30, true)).toBe(-150);
  });
});

import { MIN_MOVE_SECONDS, paceBeats } from "../lib/lighting/effects";

describe("moving lights keep to the tempo, slower rather than faster", () => {
  it("doubles a movement's beats until a cycle takes long enough", () => {
    expect(paceBeats("circle", 8, 72)).toBe(8); // 6.7 s already
    expect(paceBeats("circle", 8, 120)).toBe(16); // 4 s became 8 s
    expect(paceBeats("nod", 4, 140)).toBe(16);
    expect((paceBeats("sweep", 2, 180) * 60) / 180).toBeGreaterThanOrEqual(MIN_MOVE_SECONDS);
  });
  it("leaves brightness and colour effects as set", () => {
    expect(paceBeats("pulse", 4, 140)).toBe(4);
    expect(paceBeats("chase", 1, 140)).toBe(1);
  });
});
