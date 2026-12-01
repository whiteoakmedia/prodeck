// Pointing moving lights the way they're hung. Volunteers think in "straight
// down", "fan out", "into the room"; a fixture thinks in pan and tilt DMX,
// which mean different things for a light hanging under a truss, one
// standing on the floor, or one turned round on the pipe. This turns one
// into the other, both ways. Pure, so it's tested without a rig.
//
// The angles:
//   tilt  degrees from the light's own axis (straight down when hanging,
//         straight up on the floor) toward the room.
//   yaw   degrees left (negative) or right (positive) as the audience sees it.

import type { Mount } from "./types";

export const DEFAULT_MOUNT: Mount = { hang: "truss", facing: "audience", flipPan: false, flipTilt: false, panRange: 540, tiltRange: 270 };

export function mountOf(m: Partial<Mount> | undefined): Mount {
  return { ...DEFAULT_MOUNT, ...(m ?? {}) };
}

/** Which way pan and tilt go for this mounting, and where "facing the room" is. */
function axes(m: Mount) {
  // Hanging upside down mirrors left and right; facing the back wall
  // mirrors them again and turns the light half way round.
  let panSign = m.hang === "truss" ? 1 : -1;
  if (m.facing === "back") panSign = -panSign;
  if (m.flipPan) panSign = -panSign;
  const panCentre = 0.5 + (m.facing === "back" ? 180 / m.panRange : 0);
  const tiltSign = m.flipTilt ? -1 : 1;
  return { panSign, panCentre, tiltSign };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Angles to DMX pan and tilt (0 to 1 across each axis' range). */
export function aimToDmx(mount: Partial<Mount> | undefined, a: { yaw: number; tilt: number }): { pan: number; tilt: number } {
  const m = mountOf(mount);
  const { panSign, panCentre, tiltSign } = axes(m);
  let centre = panCentre;
  // Out of range after turning round: go the other way round instead.
  if (centre > 1) centre -= 360 / m.panRange;
  return {
    pan: clamp01(centre + (panSign * a.yaw) / m.panRange),
    tilt: clamp01(0.5 + (tiltSign * a.tilt) / m.tiltRange),
  };
}

/** DMX pan and tilt back to angles, for the stage view. */
export function dmxToAim(mount: Partial<Mount> | undefined, d: { pan: number; tilt: number }): { yaw: number; tilt: number } {
  const m = mountOf(mount);
  const { panSign, panCentre, tiltSign } = axes(m);
  let centre = panCentre;
  if (centre > 1) centre -= 360 / m.panRange;
  let yaw = ((d.pan - centre) * m.panRange) / panSign;
  yaw = ((((yaw + 180) % 360) + 360) % 360) - 180;
  return { yaw, tilt: ((d.tilt - 0.5) * m.tiltRange) / tiltSign };
}

/** The Move buttons, as angles for light `i` of `n`, left to right. */
export const MOVE_PRESETS: { name: string; at: (i: number, n: number) => { yaw: number; tilt: number } }[] = [
  { name: "Straight down", at: () => ({ yaw: 0, tilt: 0 }) },
  { name: "Fan out", at: (i, n) => ({ yaw: n > 1 ? (i / (n - 1) - 0.5) * 60 : 0, tilt: 22 }) },
  { name: "Into the room", at: (i, n) => ({ yaw: n > 1 ? (i / (n - 1) - 0.5) * 30 : 0, tilt: 75 }) },
  { name: "Cross over", at: (i, n) => ({ yaw: n > 1 ? (0.5 - i / (n - 1)) * 50 : 0, tilt: 30 }) },
];
