// A lighting show: the rig, its groups and areas, the looks people build and
// what plays them, and the hazer's schedule. Saved at the booth as
// lighting.json (settings.rs). Pure helpers here; the store
// (lightingStore.tsx) holds the live copy.

import type { FixtureKind, PatchedFixture } from "./types";
import type { FixtureValues } from "./dmx";
import type { LookEffect } from "./effects";

export interface Group {
  id: string;
  name: string;
  fixtureIds: string[];
}

/** An area slider on Run: everything in it dims together. */
export interface Area extends Group {
  /** 0 to 1. */
  level: number;
}

export type LookCategory = "Worship" | "Speaking" | "Before and after" | "Other";
export const CATEGORIES: LookCategory[] = ["Worship", "Speaking", "Before and after", "Other"];

/** What plays a look by itself. Slides never move the lights unless linked. */
export type Trigger =
  | { kind: "tap" }
  | { kind: "pco"; title: string }
  | { kind: "pro"; presentation: string; slide: number };

/** A saved look: what each fixture in it does. Only what it changes. */
export interface Look {
  id: string;
  name: string;
  category: LookCategory;
  /** Seconds to fade in. */
  fade: number;
  trigger: Trigger;
  values: Record<string, FixtureValues>;
  /** Effects that run while this look is on stage. */
  effects: LookEffect[];
}

/** A time the hazer runs. */
export type HazeTime =
  | { id: string; on: boolean; kind: "weekly"; day: number; from: string; to: string }
  | { id: string; on: boolean; kind: "service"; before: number; after: number };

/** A position taught once ("Pulpit"): where each light points for it. */
export interface Aim {
  id: string;
  name: string;
  /** By fixture id: DMX pan and tilt, 0 to 1. */
  positions: Record<string, { pan: number; tilt: number }>;
}

/** A light's values with its aim point turned into pan and tilt. */
export function resolveAim(v: FixtureValues, fixtureId: string, aims: Aim[]): FixtureValues {
  if (!v.aim) return v;
  const pos = aims.find((a) => a.id === v.aim)?.positions[fixtureId];
  return pos ? { ...v, pan: pos.pan, tilt: pos.tilt } : v;
}

/** Deleting an aim point: looks that used it keep where it pointed. */
export function bakeAim(looks: Look[], aim: Aim): Look[] {
  return looks.map((l) => {
    if (!Object.values(l.values).some((v) => v.aim === aim.id)) return l;
    const values: Record<string, FixtureValues> = {};
    for (const [id, v] of Object.entries(l.values)) {
      if (v.aim !== aim.id) values[id] = v;
      else {
        const { aim: _drop, ...rest } = resolveAim(v, id, [aim]);
        values[id] = rest;
      }
    }
    return { ...l, values };
  });
}

export interface Show {
  version: 2;
  fixtures: PatchedFixture[];
  groups: Group[];
  areas: Area[];
  /** In service order: GO goes down this list. */
  looks: Look[];
  haze: { level: number; times: HazeTime[] };
  /** Build and Setup ask for this PIN when set. */
  lockPin: string;
  /** Fixtures the last import moved, until someone dismisses the notice. */
  moved: { name: string; from: string; to: string }[];
  /** Positions taught once and used by name in looks. */
  aims: Aim[];
}

export function emptyShow(): Show {
  return {
    version: 2,
    fixtures: [],
    groups: [],
    areas: [],
    looks: [],
    haze: {
      level: 0.25,
      times: [
        { id: "h1", on: false, kind: "service", before: 20, after: 15 },
        { id: "h2", on: false, kind: "weekly", day: 0, from: "09:10", to: "12:40" },
      ],
    },
    lockPin: "",
    moved: [],
    aims: [],
  };
}

/** A show read from disk, repaired enough to use whatever it holds. */
export function readShow(raw: unknown): Show {
  const s = emptyShow();
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Partial<Show> & { looks?: Partial<Look>[] };
  if (Array.isArray(r.fixtures)) s.fixtures = r.fixtures;
  if (Array.isArray(r.groups)) s.groups = r.groups;
  if (Array.isArray(r.areas)) s.areas = r.areas;
  if (Array.isArray(r.looks))
    s.looks = r.looks
      .filter((l) => l && l.id && l.values)
      .map((l) => ({
        id: l.id!,
        name: l.name || "Look",
        category: CATEGORIES.includes(l.category as LookCategory) ? (l.category as LookCategory) : "Other",
        fade: typeof l.fade === "number" ? l.fade : 3,
        trigger: l.trigger ?? { kind: "tap" },
        values: l.values!,
        effects: Array.isArray(l.effects) ? l.effects : [],
      }));
  if (r.haze && Array.isArray(r.haze.times)) s.haze = { level: r.haze.level ?? 0.25, times: r.haze.times };
  if (typeof r.lockPin === "string") s.lockPin = r.lockPin;
  if (Array.isArray(r.moved)) s.moved = r.moved;
  if (Array.isArray(r.aims)) s.aims = r.aims.filter((a) => a && a.id && a.positions);
  return s;
}

const ROW_OF: Record<FixtureKind, number> = {
  spot: 0, beam: 0, wash: 0, par: 1, batten: 2, strip: 2, dimmer: 3, haze: 3, fog: 3, other: 2,
};

/** Rows on the stage view, the audience at the bottom: movers on the back
 *  truss, pars on the mid truss, strips and battens on the floor, house
 *  bulbs and smoke out front. Front lights (fixed spots) hang out front. */
export const ROW_Y = [0.22, 0.4, 0.66, 0.8];

/** Lay fixtures out in rows by what they are, in address order. People drag
 *  them to where they really hang afterwards. */
export function autoLayout(fixtures: PatchedFixture[], kindOf: (f: PatchedFixture) => FixtureKind, moves: (f: PatchedFixture) => boolean): PatchedFixture[] {
  const rows: PatchedFixture[][] = [[], [], [], [], []];
  for (const f of [...fixtures].sort((a, b) => a.address - b.address)) {
    const k = kindOf(f);
    const r = k === "spot" && !moves(f) ? 4 : ROW_OF[k] ?? 2;
    rows[r].push(f);
  }
  const ys = [...ROW_Y, 0.8];
  const placed = new Map<string, { x: number; y: number }>();
  // Front spots share the front row with the house: front spots left of
  // centre stage, house split either side.
  rows[3] = [...rows[3], ...rows[4]];
  rows.slice(0, 4).forEach((row, r) => {
    row.forEach((f, i) => {
      const x = row.length === 1 ? 0.5 : 0.05 + (0.9 * i) / (row.length - 1);
      const deep = row.length > 18 && i % 2 === 1 ? 0.045 : 0;
      placed.set(f.id, { x, y: ys[r] + deep });
    });
  });
  return fixtures.map((f) => ({ ...f, ...(placed.get(f.id) ?? {}) }));
}

const KIND_GROUP: Partial<Record<FixtureKind, string>> = {
  spot: "Spots", beam: "Beams", wash: "Moving washes", par: "Pars", strip: "Strips", batten: "Strips", dimmer: "House", haze: "Haze and fog", fog: "Haze and fog",
};

/** Starting groups: one per kind and one per model with more than one unit
 *  ("Rogue R1 Spot"), so a whole set of lights is one tap. */
export function autoGroups(fixtures: PatchedFixture[], kindOf: (f: PatchedFixture) => FixtureKind, modelOf: (f: PatchedFixture) => string, moves: (f: PatchedFixture) => boolean): Group[] {
  const groups = new Map<string, string[]>();
  const add = (name: string, id: string) => groups.set(name, [...(groups.get(name) ?? []), id]);
  for (const f of fixtures) if (moves(f)) add("Movers", f.id);
  for (const f of fixtures) {
    const k = kindOf(f);
    const name = k === "spot" && !moves(f) ? "Front light" : KIND_GROUP[k];
    if (name && !(name === "Spots" && !moves(f))) add(name, f.id);
  }
  const byModel = new Map<string, string[]>();
  for (const f of fixtures) byModel.set(modelOf(f), [...(byModel.get(modelOf(f)) ?? []), f.id]);
  for (const [model, ids] of byModel) if (ids.length > 1 && !groups.has(model)) groups.set(model, ids);
  return [...groups.entries()].map(([name, fixtureIds], i) => ({ id: `g${i + 1}`, name, fixtureIds }));
}

/** The four area sliders on Run: Front light, Stage wash, Movers, House. */
export function autoAreas(fixtures: PatchedFixture[], kindOf: (f: PatchedFixture) => FixtureKind, moves: (f: PatchedFixture) => boolean): Area[] {
  const pick = (test: (f: PatchedFixture, k: FixtureKind) => boolean) => fixtures.filter((f) => test(f, kindOf(f))).map((f) => f.id);
  const areas: Area[] = [
    { id: "front", name: "Front light", level: 1, fixtureIds: pick((f, k) => k === "spot" && !moves(f)) },
    { id: "stage", name: "Stage wash", level: 1, fixtureIds: pick((f, k) => !moves(f) && ["par", "wash", "strip", "batten"].includes(k)) },
    { id: "movers", name: "Movers", level: 1, fixtureIds: pick((f) => moves(f)) },
    { id: "house", name: "House", level: 1, fixtureIds: pick((_, k) => k === "dimmer") },
  ];
  return areas.filter((a) => a.fixtureIds.length > 0);
}

/** The look after `id` in service order, wrapping to nothing at the end. */
export function nextLook(looks: Look[], id: string | null): Look | null {
  if (!looks.length) return null;
  const i = looks.findIndex((l) => l.id === id);
  return looks[i + 1] ?? null;
}
