// The room plan's arranging tools (line up, space evenly, mirror, snap) and
// where a light lands on the floor, seen from above. Pure, so they're tested
// without a screen. Plan space is 0 to 1 across and down; `aspect` (width
// over depth) makes distances true.

import type { PatchedFixture } from "./types";
import type { Room, RoomThing } from "./show";
import { tr } from "../i18n";

export type Pos = { x: number; y: number };
type Placed = { id: string; plan: Pos };

const clamp = (v: number) => Math.max(0.005, Math.min(0.995, v));
const placed = (fs: PatchedFixture[]): Placed[] => fs.filter((f): f is PatchedFixture & { plan: Pos } => !!f.plan).map((f) => ({ id: f.id, plan: f.plan }));

/** Line the lights up on one row (`across`) or one column, at their average. */
export function lineUp(fs: PatchedFixture[], across: boolean): Record<string, Pos> {
  const ps = placed(fs);
  if (ps.length < 2) return {};
  const at = ps.reduce((n, p) => n + (across ? p.plan.y : p.plan.x), 0) / ps.length;
  return Object.fromEntries(ps.map((p) => [p.id, across ? { x: p.plan.x, y: at } : { x: at, y: p.plan.y }]));
}

/** Space the lights evenly between the outside two, along whichever way
 *  they spread more, keeping their order. */
export function spaceEvenly(fs: PatchedFixture[]): Record<string, Pos> {
  const ps = placed(fs);
  if (ps.length < 3) return {};
  const xs = ps.map((p) => p.plan.x), ys = ps.map((p) => p.plan.y);
  const across = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  const key = (p: Placed) => (across ? p.plan.x : p.plan.y);
  const sorted = [...ps].sort((a, b) => key(a) - key(b));
  const first = sorted[0].plan, last = sorted[sorted.length - 1].plan;
  return Object.fromEntries(
    sorted.map((p, i) => {
      const t = i / (sorted.length - 1);
      return [p.id, { x: first.x + (last.x - first.x) * t, y: first.y + (last.y - first.y) * t }];
    }),
  );
}

/** Mirror the lights left to right about the middle of the room, so a
 *  rig laid out on one side is copied to the other. */
export function mirrorPositions(fs: PatchedFixture[]): Record<string, Pos> {
  return Object.fromEntries(placed(fs).map((p) => [p.id, { x: clamp(1 - p.plan.x), y: p.plan.y }]));
}

/** Snap to a grid of `n` steps across (and as many as fit down). */
export function snap(p: Pos, n: number, aspect: number): Pos {
  const sx = 1 / n, sy = aspect / n;
  return { x: clamp(Math.round(p.x / sx) * sx), y: clamp(Math.round(p.y / sy) * sy) };
}

/** Unplaced lights set out in a row at `y`, centred, in address order. */
export function placeInRow(fs: PatchedFixture[], y: number, gap = 0.035): Record<string, Pos> {
  const sorted = [...fs].sort((a, b) => a.address - b.address);
  const width = gap * (sorted.length - 1);
  const start = Math.max(0.03, 0.5 - width / 2);
  const step = sorted.length > 1 ? Math.min(gap, 0.94 / (sorted.length - 1)) : 0;
  return Object.fromEntries(sorted.map((f, i) => [f.id, { x: clamp(start + step * i), y: clamp(y) }]));
}

/** Lights whose spot on the plan is inside the box from `a` to `b`. */
export function inBox(fs: PatchedFixture[], a: Pos, b: Pos): string[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return placed(fs).filter((p) => p.plan.x >= x0 && p.plan.x <= x1 && p.plan.y >= y0 && p.plan.y <= y1).map((p) => p.id);
}

/** How high a hanging light is, as a share of the room's depth. Only sets
 *  how far a tilted beam reaches on the plan. */
export const HANG_HEIGHT = 0.12;

/** Where a light's beam lands on the floor, seen from above: straight
 *  under it with no tilt, further out the more it tilts toward `yaw`.
 *  Floor lights point up, so they land where they stand. */
export function poolOf(at: Pos, aspect: number, aim: { yaw: number; tilt: number } | null, onFloor: boolean): Pos & { reach: number } {
  if (!aim || onFloor) return { ...at, reach: 0 };
  const tilt = Math.min(80, Math.abs(aim.tilt));
  const reach = Math.min(0.55, HANG_HEIGHT * Math.tan((tilt * Math.PI) / 180));
  // Into the room is down the plan; plan x is stretched by the aspect.
  const dir = (aim.tilt < 0 ? aim.yaw + 180 : aim.yaw) * (Math.PI / 180);
  return { x: at.x + (Math.sin(dir) * reach) / aspect, y: at.y + Math.cos(dir) * reach, reach };
}

/** A new thing for the room, dropped in the middle of the stage. */
export function newThing(kind: RoomThing["kind"], room: Room, extra: Partial<RoomThing> = {}): RoomThing {
  const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const base = { x: 0.5, y: 0.3 };
  if (kind === "platform") return { id, kind, x: 0.4, y: 0.2, w: 0.2, h: 0.12 / Math.max(0.6, room.aspect / 1.7), name: tr("Riser"), ...extra } as RoomThing;
  if (kind === "person") return { id, kind, ...base, who: "singer", name: "", ...extra } as RoomThing;
  return { id, kind: "label", ...base, text: tr("Label"), ...extra } as RoomThing;
}

/** The front edge of the stage on the plan: the platform nearest the room. */
export function stageFront(room: Room): number {
  const ps = room.things.filter((t) => t.kind === "platform") as Extract<RoomThing, { kind: "platform" }>[];
  return ps.length ? Math.max(...ps.map((p) => p.y + p.h)) : 0.5;
}
