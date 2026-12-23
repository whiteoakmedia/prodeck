// Pointing moving lights the way they're hung. Volunteers think in "straight
// down", "fan out", "into the room"; a fixture thinks in pan and tilt DMX,
// which mean different things for a light hanging under a truss, one
// standing on the floor, or one turned round on the pipe. This turns one
// into the other, both ways. Pure, so it's tested without a rig.
//
// The angles:
//   tilt  degrees from the light's own axis (straight down when hanging,
//         straight up on the floor) toward where it points.
//   yaw   which way it points across the room, seen from above: 0 into the
//         room, negative to the left and positive to the right as the room
//         sees it, 180 to the back wall.
//
// Turning a light round on its pipe doesn't change which way its pan turns;
// hanging it upside down does.

import type { Mount } from "./types";
import { tr } from "../i18n";

export const DEFAULT_MOUNT: Mount = { hang: "truss", facing: "audience", flipPan: false, flipTilt: false, panRange: 540, tiltRange: 270 };

export function mountOf(m: Partial<Mount> | undefined): Mount {
  return { ...DEFAULT_MOUNT, ...(m ?? {}) };
}

/** Which way the light's front faces, in yaw degrees. */
export function turnOf(m: Partial<Mount> | undefined): number {
  const mm = mountOf(m);
  return wrapDeg(mm.turn ?? (mm.facing === "back" ? 180 : 0));
}

/** Degrees into -180 (exclusive) to 180. */
export function wrapDeg(deg: number): number {
  const x = ((deg % 360) + 360) % 360;
  return x > 180 ? x - 360 : x;
}

/** Pan direction, and the DMX pan that points the way the room faces. */
function axes(m: Mount) {
  let panSign = m.hang === "truss" ? 1 : -1;
  if (m.flipPan) panSign = -panSign;
  let centre = 0.5 - (panSign * turnOf(m)) / m.panRange;
  // Out of range after turning round: go the other way round instead.
  while (centre > 1) centre -= 360 / m.panRange;
  while (centre < 0) centre += 360 / m.panRange;
  return { panSign, centre, tiltSign: m.flipTilt ? -1 : 1 };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Angles to DMX pan and tilt (0 to 1 across each axis' range). */
export function aimToDmx(mount: Partial<Mount> | undefined, a: { yaw: number; tilt: number }): { pan: number; tilt: number } {
  const m = mountOf(mount);
  const { panSign, centre, tiltSign } = axes(m);
  return {
    pan: clamp01(centre + (panSign * a.yaw) / m.panRange),
    tilt: clamp01(0.5 + (tiltSign * a.tilt) / m.tiltRange),
  };
}

/** DMX pan and tilt back to angles, for the stage view and the room plan. */
export function dmxToAim(mount: Partial<Mount> | undefined, d: { pan: number; tilt: number }): { yaw: number; tilt: number } {
  const m = mountOf(mount);
  const { panSign, centre, tiltSign } = axes(m);
  const yaw = wrapDeg((d.pan - centre) * m.panRange * panSign);
  return { yaw, tilt: ((d.tilt - 0.5) * m.tiltRange) / tiltSign };
}

/** Which way a beam goes across the room, seen from above, in yaw degrees.
 *  A negative tilt throws it the other way. */
export function beamYaw(a: { yaw: number; tilt: number }): number {
  return wrapDeg(a.tilt < 0 ? a.yaw + 180 : a.yaw);
}

/** The Stage view's CSS rotation for a beam, seen from the room. The beam is
 *  drawn hanging from its light (standing up from it for a floor light) and
 *  CSS turns clockwise, so a beam going to the room's right has to turn
 *  anticlockwise when it hangs. Drawn the other way, every mover's beam in
 *  the Stage view went the opposite way to the room plan and the real light
 *  (2026-12-03). A beam aimed at the back wall shows straight. */
export function stageBeamAngle(a: { yaw: number; tilt: number }, floor: boolean): number {
  const lean = 65 * Math.sin((beamYaw(a) * Math.PI) / 180);
  return floor ? 180 + lean : -lean;
}

/** The Move buttons, as angles for light `i` of `n`, left to right. */
export const MOVE_PRESETS: { name: string; at: (i: number, n: number) => { yaw: number; tilt: number } }[] = [
  { name: tr("Straight down"), at: () => ({ yaw: 0, tilt: 0 }) },
  { name: tr("Fan out"), at: (i, n) => ({ yaw: n > 1 ? (i / (n - 1) - 0.5) * 60 : 0, tilt: 22 }) },
  { name: tr("Into the room"), at: (i, n) => ({ yaw: n > 1 ? (i / (n - 1) - 0.5) * 30 : 0, tilt: 75 }) },
  { name: tr("Cross over"), at: (i, n) => ({ yaw: n > 1 ? (0.5 - i / (n - 1)) * 50 : 0, tilt: 30 }) },
];

/** The round Point pad, laid out like the room plan: the centre is
 *  straight down (straight up for a floor light), the direction from the
 *  centre is where the beam goes across the room (down the pad into the
 *  room, up the pad toward the back wall), and the distance from the
 *  centre is how far it tilts, the edge being `reach` degrees. Pad points
 *  run -1 to 1 across and down. */
export function dialToAim(p: { x: number; y: number }, reach: number): { yaw: number; tilt: number } {
  const r = Math.min(1, Math.hypot(p.x, p.y));
  return { yaw: r < 1e-6 ? 0 : (Math.atan2(p.x, p.y) * 180) / Math.PI, tilt: r * reach };
}

export function aimToDial(a: { yaw: number; tilt: number }, reach: number): { x: number; y: number } {
  const r = Math.min(1, Math.abs(a.tilt) / reach);
  const yaw = ((a.tilt < 0 ? a.yaw + 180 : a.yaw) * Math.PI) / 180;
  return { x: Math.sin(yaw) * r, y: Math.cos(yaw) * r };
}
