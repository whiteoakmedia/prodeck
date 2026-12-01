// Bringing a room layout across from a Lightkey project (.lightkeyproj, a
// keyed archive in a binary property list): where each light sits on its
// stage, which way the moving lights face, the platforms, the people and
// the labels. Looks and cues stay behind; they're built again in Build.

import { parseBplist, unarchive, type PlistValue } from "./bplist";
import type { PersonKind, Room, RoomThing } from "./show";
import type { PatchedFixture } from "./types";

export interface LightkeyLight {
  /** Its short name in Lightkey, which the patch list export uses too. */
  name: string;
  universe: number;
  /** 1 to 512. */
  address: number;
  /** Null when it was parked off to the side rather than placed. */
  plan: { x: number; y: number } | null;
  /** Which way its front faces, in the room plan's degrees (0 the room). */
  turn: number;
  flipPan: boolean;
}

export interface LightkeyLayout {
  lights: LightkeyLight[];
  room: Room;
}

const point = (s: string | null): [number, number] | null => {
  const m = s && /\{\s*(-?[\d.e+-]+)\s*,\s*(-?[\d.e+-]+)\s*\}/i.exec(s);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

const PERSON: [RegExp, PersonKind][] = [
  [/drum/i, "drums"],
  [/key|piano/i, "keys"],
  [/bass/i, "bass"],
  [/guitar/i, "guitar"],
  [/sing|vocal/i, "singer"],
  [/speak|pastor|podium|lectern/i, "speaker"],
];

export function readLightkeyLayout(buf: ArrayBuffer | Uint8Array): LightkeyLayout {
  let a: ReturnType<typeof unarchive>;
  try {
    a = unarchive(parseBplist(buf));
  } catch (e) {
    throw new Error(`That isn't a Lightkey project ProDeck can read (${e instanceof Error ? e.message : String(e)}, ${buf.byteLength} bytes).`);
  }
  // The stage with the most on it (a project keeps an empty second one).
  const stages = a.objects.filter((o) => a.className(o as PlistValue) === "LXStage");
  const items = stages.map((s) => a.list(a.obj(s as PlistValue)?.items)).sort((x, y) => y.length - x.length)[0] ?? [];
  if (!items.length) throw new Error("That Lightkey project has nothing on its stage.");

  type Raw = { kind: "light"; light: Omit<LightkeyLight, "plan">; at: [number, number] } | { kind: "thing"; at: [number, number]; size?: [number, number]; make: (x: number, y: number, w: number, h: number) => RoomThing | null };
  const raws: Raw[] = [];
  let n = 0;
  for (const it of items) {
    const o = a.obj(it);
    const cls = a.className(it);
    const at = point(a.str(o?.center));
    if (!o || !at) continue;
    const id = `lk${++n}`;
    if (cls === "LXFixtureStageItem") {
      const fx = a.obj(o.fixture);
      if (!fx) continue;
      const uni = a.obj(fx.universe);
      const home = typeof o.panHomeAngle === "number" ? o.panHomeAngle : -Math.PI / 2;
      // Lightkey measures from the right, counter-clockwise, y up the screen.
      const turn = Math.round((Math.atan2(Math.cos(home), -Math.sin(home)) * 180) / Math.PI);
      raws.push({
        kind: "light",
        at,
        light: {
          name: a.str(fx.shortName) ?? "",
          universe: typeof uni?.index === "number" ? uni.index : typeof fx.universe === "number" ? fx.universe : 1,
          address: (typeof fx.address === "number" ? fx.address : 0) + 1,
          turn: turn === -180 ? 180 : turn,
          flipPan: !!o.panInverted,
        },
      });
    } else if (cls?.endsWith("RectCanvasItem")) {
      const size = point(a.str(o.unrotatedSize));
      if (size) raws.push({ kind: "thing", at, size, make: (x, y, w, h) => ({ id, kind: "platform", x: x - w / 2, y: y - h / 2, w, h, name: "Riser" }) });
    } else if (cls?.endsWith("ImageCanvasItem")) {
      const art = a.str(o.artworkIdentifier) ?? "";
      const who = PERSON.find(([re]) => re.test(art))?.[1];
      if (who) raws.push({ kind: "thing", at, make: (x, y) => ({ id, kind: "person", x, y, who, name: "" }) });
    } else if (cls === "LXTextCanvasItem") {
      const text = a.str(a.obj(o.contents)?.NSString ?? o.contents)?.trim();
      if (text) raws.push({ kind: "thing", at, make: (x, y) => ({ id, kind: "label", x, y, text }) });
    }
  }

  // Lights left in a tidy column off to the side of every platform were
  // parked, not placed.
  const platforms = raws.filter((r): r is Extract<Raw, { kind: "thing" }> & { size: [number, number] } => r.kind === "thing" && !!r.size);
  const outside = (x: number) => platforms.length > 0 && platforms.every((p) => Math.abs(x - p.at[0]) > p.size[0] / 2 + 20);
  const lights = raws.filter((r): r is Extract<Raw, { kind: "light" }> => r.kind === "light");
  const parked = new Set<Raw>();
  for (const l of lights) {
    if (parked.has(l) || !outside(l.at[0])) continue;
    const column = lights.filter((m) => Math.abs(m.at[0] - l.at[0]) <= 14);
    if (column.length >= 6) column.forEach((m) => parked.add(m));
  }

  // Fit everything that's placed into the plan, with a margin.
  const kept = raws.filter((r) => !parked.has(r));
  const xs: number[] = [], ys: number[] = [];
  for (const r of kept) {
    const [w, h] = r.kind === "thing" && r.size ? r.size : [0, 0];
    xs.push(r.at[0] - w / 2, r.at[0] + w / 2);
    ys.push(r.at[1] - h / 2, r.at[1] + h / 2);
  }
  if (!xs.length) xs.push(0, 1), ys.push(0, 1);
  const padX = (Math.max(...xs) - Math.min(...xs)) * 0.06 + 10, padY = (Math.max(...ys) - Math.min(...ys)) * 0.08 + 10;
  const minX = Math.min(...xs) - padX, maxX = Math.max(...xs) + padX, minY = Math.min(...ys) - padY, maxY = Math.max(...ys) + padY;
  const W = maxX - minX, D = maxY - minY;
  const px = (x: number) => (x - minX) / W, py = (y: number) => (maxY - y) / D;

  const things: RoomThing[] = [];
  for (const r of kept) if (r.kind === "thing") {
    const [w, h] = r.size ?? [0, 0];
    const t = r.make(px(r.at[0]), py(r.at[1]), w / W, h / D);
    if (t) things.push(t);
  }
  // The platform nearest the room is the stage.
  const plats = things.filter((t): t is Extract<RoomThing, { kind: "platform" }> => t.kind === "platform");
  const front = plats.sort((p, q) => q.y + q.h - (p.y + p.h))[0];
  if (front) front.name = "Stage";
  // Platforms underneath, people and labels on top.
  things.sort((p, q) => (p.kind === "platform" ? 0 : 1) - (q.kind === "platform" ? 0 : 1));

  return {
    room: { aspect: Math.max(0.5, Math.min(4, W / D)), things },
    lights: lights.map((l) => ({ ...l.light, plan: parked.has(l) ? null : { x: px(l.at[0]), y: py(l.at[1]) } })),
  };
}

/** Put a Lightkey layout onto the rig: each light matched by its name, or
 *  by universe and address. Moving lights also take which way they face. */
export function applyLightkey(
  fixtures: PatchedFixture[],
  layout: LightkeyLayout,
  moves: (f: PatchedFixture) => boolean,
): { fixtures: PatchedFixture[]; placed: number; parked: number; missing: string[] } {
  const byName = new Map(layout.lights.map((l) => [l.name.trim().toLowerCase(), l]));
  const byAddr = new Map(layout.lights.map((l) => [`${l.universe}.${l.address}`, l]));
  let placed = 0, parked = 0;
  const missing: string[] = [];
  const out = fixtures.map((f) => {
    const l = byName.get(f.name.trim().toLowerCase()) ?? byAddr.get(`${f.universe}.${f.address}`);
    if (!l) {
      missing.push(f.name);
      return f;
    }
    if (l.plan) placed++;
    else parked++;
    const next: PatchedFixture = { ...f, plan: l.plan ?? undefined };
    if (moves(f) && (l.turn !== 0 || l.flipPan)) next.mount = { ...(f.mount ?? {}), turn: l.turn, facing: Math.abs(l.turn) > 90 ? "back" : "audience", flipPan: l.flipPan };
    return next;
  });
  return { fixtures: out, placed, parked, missing };
}
