// The lighting designer: describe a look in words, or hand it the
// Planning Center plan, and Claude drafts looks for this rig. Claude only
// sees a plain brief of the rig (groups, light types, where each light is
// on the room plan, what can change colour or move) and answers through a
// fixed shape; turning that answer into looks is plain code here, so
// nothing it says can reach the lights except through known groups,
// lights, levels and colours. Volunteers then change what they like and
// save. Calls go through the booth (Ask ProDeck's key and monthly cap).

import type { FixtureValues } from "./dmx";
import { EFFECTS, newEffect, type EffectKind, type LookEffect } from "./effects";
import { aimToDmx, wrapDeg } from "./aim";
import { CATEGORIES, stageBounds, type LookCategory, type Show, type Trigger } from "./show";
import type { FixtureKind, FixtureMode, PatchedFixture } from "./types";
import { language, tr } from "../i18n";

export interface RigHelpers {
  kindOf: (f: PatchedFixture) => FixtureKind;
  modeOf: (f: PatchedFixture) => FixtureMode | undefined;
  moves: (f: PatchedFixture) => boolean;
  modelOf: (f: PatchedFixture) => string;
}

/** One look as the designer answers it. */
export interface DesignedLook {
  name: string;
  category?: string;
  fade?: number;
  why?: string;
  lights: { group?: string; lights?: string[]; level: number; colour?: string; point?: { across: number; out: number } | string }[];
  effects?: { kind: string; group?: string; lights?: string[]; size?: number; beats?: number }[];
  plays_on?: { plan_item?: string; slide_group?: string; song?: string };
  /** Set by designPlan, not the model: the song this look belongs to, and
   *  the part of it. */
  song?: string;
  section?: string;
}

/** Sections a song can get its own look for when drafting from the plan,
 *  in song order. None picked: one look per song. Sections left out borrow
 *  a look as lookForGroup does (show.ts). */
export const SONG_SECTIONS = ["Intro", "Verse", "Pre Chorus", "Chorus", "Bridge", "Refrain", "Tag", "Interlude", "Outro"];
export const DEFAULT_SECTIONS = ["Verse", "Chorus", "Bridge"];

/** What the drafter is told a song gets. */
export function songRule(sections: string[]): string {
  if (!sections.length) return "A song gets one look.";
  return (
    `A song gets a main look plus a look for each of these sections it has: ${sections.join(", ")}. ` +
    "Leave out any it doesn't have, and make no looks for other sections: those borrow one (a pre chorus the verse's, a refrain or tag the chorus's, the rest the main look). " +
    "Section looks set plays_on.slide_group to the section name as written here and plays_on.song to the song's exact title. Name them like 'Way Maker, Chorus'. " +
    "Same colour throughout: verses gentler, choruses fuller, the bridge the most movement. Front light on the people in every one."
  );
}

/** Whether a light hangs or stands out in the room, in front of the stage. */
function outInRoom(f: PatchedFixture, show: Show): boolean {
  return !!f.plan && f.plan.y > stageBounds(show.room).front + 0.03;
}

/** A drafted light's yaw. Across 0 means "where this light is for": into
 *  the room for a light over the stage, back at the stage for one out in the
 *  room. Taken as "into the room" for every light, the drafts pointed the
 *  movers out front at the congregation (Cornerstone, 2026-12-03). Left and
 *  right stay as the room sees them. */
export function draftYaw(across: number, outFront: boolean): number {
  const a = Math.max(-170, Math.min(170, across));
  return outFront ? wrapDeg(180 - a) : a;
}

/** Where a light is, in words a designer uses. */
function placeWords(f: PatchedFixture, show: Show): string {
  if (!f.plan) return "not placed on the plan";
  const b = stageBounds(show.room);
  const across = f.plan.x < b.left + (b.right - b.left) / 3 ? "left" : f.plan.x > b.right - (b.right - b.left) / 3 ? "right" : "centre";
  if (f.plan.y > b.front + 0.03) return `out in the room, ${across}`;
  const depth = (f.plan.y - b.back) / Math.max(0.05, b.front - b.back);
  return `${depth < 0.4 ? "upstage" : depth > 0.7 ? "downstage" : "mid stage"} ${across}`;
}

/** What a light can do: colour mixing, a white-only lamp, a colour wheel. */
function colourWords(m: FixtureMode | undefined): string {
  if (!m) return "unknown";
  const has = (a: string) => m.channels.some((c) => c.attr === a);
  if (has("red") && has("green") && has("blue")) return "full colour";
  if (has("colorWheel")) return "colour wheel";
  if (has("white") || has("cto")) return "white only";
  return "white only";
}

/** The rig, briefly, for the designer. Left to right as the room sees it. */
export function rigBrief(show: Show, h: RigHelpers): string {
  const lines: string[] = [];
  lines.push("GROUPS (use these names):");
  for (const a of show.areas) lines.push(`- ${a.name}: ${a.fixtureIds.length} lights (an area slider on Run)`);
  for (const g of show.groups) if (!show.areas.some((a) => a.name === g.name)) lines.push(`- ${g.name}: ${g.fixtureIds.length} lights`);
  lines.push("", "LIGHTS (name: type, what it can do, where it is):");
  const sorted = [...show.fixtures].sort((a, b) => (a.plan?.y ?? 9) - (b.plan?.y ?? 9) || (a.plan?.x ?? a.x) - (b.plan?.x ?? b.x));
  for (const f of sorted) {
    const k = h.kindOf(f);
    if (k === "haze" || k === "fog") continue;
    lines.push(`- ${f.name}: ${h.modelOf(f)} (${h.moves(f) ? "moving light, " : ""}${k}, ${colourWords(h.modeOf(f))}), ${placeWords(f, show)}`);
  }
  const people = show.room.things.filter((t) => t.kind === "person" || t.kind === "label");
  if (people.length) {
    lines.push("", "ON THE ROOM PLAN:");
    for (const t of people) {
      const b = stageBounds(show.room);
      const x = t.x < 0.4 ? "left" : t.x > 0.6 ? "right" : "centre";
      const y = t.y > b.front + 0.03 ? "in the room" : "on stage";
      lines.push(`- ${t.kind === "person" ? (t.name || t.who) : t.text}: ${y}, ${x}`);
    }
  }
  if (show.aims.length) lines.push("", `AIM POINTS (moving lights can point at these by name): ${show.aims.map((a) => a.name).join(", ")}`);
  return lines.join("\n");
}

const COLOUR_NAMES: Record<string, [number, number, number]> = {
  red: [255, 30, 20], scarlet: [255, 36, 0], crimson: [220, 20, 60], ruby: [200, 10, 60], maroon: [150, 10, 30], burgundy: [140, 10, 40], wine: [130, 10, 50],
  rose: [255, 60, 120], coral: [255, 110, 80], salmon: [255, 120, 100], peach: [255, 170, 120],
  amber: [255, 130, 0], orange: [255, 110, 0], sunset: [255, 90, 30], copper: [220, 110, 50], bronze: [200, 120, 50],
  warm: [255, 175, 70], "warm white": [255, 200, 140], tungsten: [255, 180, 100], candle: [255, 150, 60], candlelight: [255, 150, 60],
  gold: [255, 190, 50], golden: [255, 190, 50], champagne: [255, 225, 170], cream: [255, 240, 200], ivory: [255, 245, 220],
  yellow: [255, 230, 40], lime: [160, 255, 30], green: [40, 200, 80], emerald: [0, 200, 100], forest: [20, 120, 40], mint: [120, 255, 180],
  teal: [0, 200, 190], turquoise: [40, 220, 200], aqua: [0, 255, 220], cyan: [0, 220, 255], sky: [80, 210, 255], ice: [170, 220, 255], azure: [0, 130, 255],
  blue: [60, 100, 255], "royal blue": [40, 70, 255], cobalt: [20, 60, 230], sapphire: [20, 50, 200], "deep blue": [30, 50, 200], navy: [20, 30, 140], "congo blue": [30, 0, 160],
  indigo: [75, 0, 200], purple: [150, 100, 255], violet: [120, 60, 255], lavender: [190, 160, 255], lilac: [200, 160, 255], plum: [140, 40, 140], mauve: [200, 120, 200], orchid: [220, 110, 220],
  magenta: [255, 0, 200], fuchsia: [255, 0, 180], pink: [255, 90, 180], "hot pink": [255, 40, 160], blush: [255, 170, 190],
  uv: [100, 0, 255], ultraviolet: [100, 0, 255],
  white: [255, 255, 255], "cool white": [220, 235, 255], daylight: [230, 240, 255], silver: [210, 220, 235],
};
const NAMES_LONGEST = Object.keys(COLOUR_NAMES).sort((a, b) => b.length - a.length);

/** "#ff8800", "ff8800", "rgb(255, 136, 0)" or a colour in words ("deep
 *  crimson", "soft gold", "blue and gold" takes the first) to RGB. */
export function parseColour(c: string | undefined): { r: number; g: number; b: number } | undefined {
  if (!c) return undefined;
  const s = c.trim().toLowerCase();
  const hex = /#?\b([0-9a-f]{6})\b/.exec(s);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgb = /(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(s);
  if (rgb) return { r: Math.min(255, +rgb[1]), g: Math.min(255, +rgb[2]), b: Math.min(255, +rgb[3]) };
  // The first colour named, longest name first so "warm white" beats "white".
  let found: { at: number; name: string } | null = null;
  for (const name of NAMES_LONGEST) {
    const m = new RegExp(`\\b${name}\\b`).exec(s);
    if (m && (!found || m.index < found.at || (m.index === found.at && name.length > found.name.length))) found = { at: m.index, name };
  }
  if (!found) return undefined;
  let [r, g, b] = COLOUR_NAMES[found.name];
  const before = s.slice(0, found.at);
  if (/\b(light|pale|soft|pastel|baby)\s*$/.test(before)) [r, g, b] = [r, g, b].map((x) => Math.round(x + (255 - x) * 0.45)) as [number, number, number];
  else if (/\b(deep|dark|rich)\s*$/.test(before)) [r, g, b] = [r, g, b].map((x) => Math.round(x * 0.7)) as [number, number, number];
  return { r, g, b };
}

/** Words that ask for the stage itself to be dark ("blackout", "lights
 *  off", "keep it dark"), not a dark colour ("dark blue"). */
export const ASKS_FOR_DARK = /\b(black ?out|darkness|lights? (?:off|out)|all off|everything off|(?:go|goes|going|keep it|keep everything|stays?|all|fully|completely|totally|pitch) dark|in the dark|dark stage|stage dark)\b(?!\s*(?:red|blue|green|purple|amber|orange|pink|teal|cyan|gold|yellow|magenta|violet|white))/i;

/** The least a drafted front light gives the people on stage. */
export const FACES_MIN = 0.15;

/** The look Build should show for a designed look: lights, effects and
 *  settings, with every name checked against this rig. */
/** The front light's colour in drafted looks. */
export const FRONT_WHITE = { r: 255, g: 255, b: 255 };

export function applyDesign(d: DesignedLook, show: Show, h: RigHelpers, opts: { faces?: boolean } = {}): {
  name: string;
  category: LookCategory;
  fade: number;
  values: Record<string, FixtureValues>;
  effects: LookEffect[];
  trigger: Trigger;
  unknown: string[];
  song?: string;
  section?: string;
} {
  const norm = (s: string) => s.trim().toLowerCase();
  const groupIds = (name: string) => [...show.areas, ...show.groups].find((g) => norm(g.name) === norm(name))?.fixtureIds;
  const byName = new Map(show.fixtures.map((f) => [norm(f.name), f]));
  const unknown: string[] = [];
  const targets = (group?: string, lights?: string[]) => {
    const ids = new Set<string>();
    if (group) {
      const g = groupIds(group);
      if (g) g.forEach((x) => ids.add(x));
      else unknown.push(group);
    }
    for (const n of lights ?? []) {
      const f = byName.get(norm(n));
      if (f) ids.add(f.id);
      else unknown.push(n);
    }
    return [...ids];
  };
  const values: Record<string, FixtureValues> = {};
  // A light with a colour ProDeck can't read (or none) takes the look's main
  // colour, so a colour light is never left on at no colour, which is dark.
  const parsed = (d.lights ?? []).map((l) => parseColour(l.colour));
  const counts = new Map<string, { c: { r: number; g: number; b: number }; n: number }>();
  for (const c of parsed) if (c) counts.set(JSON.stringify(c), { c, n: (counts.get(JSON.stringify(c))?.n ?? 0) + 1 });
  const main = [...counts.values()].sort((a, b) => b.n - a.n)[0]?.c ?? { r: 255, g: 214, b: 170 };
  (d.lights ?? []).forEach((l, n) => {
    const level = Math.max(0, Math.min(1, (l.level ?? 0) / 100));
    if (l.colour && !parsed[n]) unknown.push(`the colour "${l.colour}"`);
    const colour = parsed[n] ?? main;
    for (const id of targets(l.group, l.lights)) {
      const f = show.fixtures.find((x) => x.id === id)!;
      const v: FixtureValues = { ...(values[id] ?? {}), intensity: level };
      v.color = colour;
      if (l.point && h.moves(f)) {
        if (typeof l.point === "string") {
          const aim = show.aims.find((a) => norm(a.name) === norm(l.point as string));
          if (aim?.positions[id]) v.aim = aim.id;
        } else {
          Object.assign(v, aimToDmx(f.mount, { yaw: draftYaw(l.point.across, outInRoom(f, show)), tilt: Math.max(0, Math.min(120, l.point.out)) }));
        }
      }
      values[id] = v;
    }
  });
  const kinds = new Set(EFFECTS.map((e) => e.kind));
  const effects: LookEffect[] = [];
  for (const e of d.effects ?? []) {
    if (!kinds.has(e.kind as EffectKind)) {
      unknown.push(e.kind);
      continue;
    }
    const ids = targets(e.group, e.lights);
    if (!ids.length) continue;
    const fx = newEffect(e.kind as EffectKind, ids);
    if (typeof e.size === "number") fx.size = Math.max(0.05, Math.min(1, e.size / 100));
    if (typeof e.beats === "number") fx.beats = Math.max(0.5, Math.min(64, e.beats));
    effects.push(fx);
  }
  // Faces stay lit: if the front light isn't on the people, put it on,
  // white, whatever the answer said.
  if (opts.faces !== false) {
    const front = [...show.areas, ...show.groups].find((g) => g.id === "front" || norm(g.name) === "front light")?.fixtureIds ?? [];
    // The front light is white in every drafted look. "Warm white" came out
    // orange on RGB LEDs (Cornerstone's ColorSource Spots, 2026-12-08); a
    // church that wants it warm sets that once in Setup, Set colours.
    for (const id of front) if (values[id]) values[id] = { ...values[id], color: FRONT_WHITE };
    // A front light left off comes on; one set low on purpose (prayer,
    // communion) keeps its level, never below a glow faces still show in.
    if (front.length && !front.some((id) => (values[id]?.intensity ?? 0) > 0)) {
      for (const id of front) values[id] = { ...(values[id] ?? {}), intensity: 0.6, color: FRONT_WHITE };
    } else {
      for (const id of front) {
        const v = values[id];
        if (v && (v.intensity ?? 0) > 0 && (v.intensity ?? 0) < FACES_MIN) values[id] = { ...v, intensity: FACES_MIN };
      }
    }
  }
  const category = (CATEGORIES as readonly string[]).includes(d.category ?? "") ? (d.category as LookCategory) : "Worship";
  const trigger: Trigger = d.plays_on?.slide_group
    ? { kind: "group", name: d.plays_on.slide_group, ...(d.plays_on.song ? { song: d.plays_on.song } : {}) }
    : d.plays_on?.plan_item
      ? { kind: "pco", title: d.plays_on.plan_item }
      : { kind: "tap" };
  return {
    name: (d.name || "New look").slice(0, 60),
    category,
    fade: Math.max(0, Math.min(30, d.fade ?? 3)),
    values,
    effects,
    trigger,
    unknown,
    ...(d.song ? { song: d.song } : {}),
    ...(d.song && d.section ? { section: d.section } : {}),
  };
}

const lookSchema = {
  type: "object",
  properties: {
    name: { type: "string", description: "Short, plain: 'Worship, warm', 'Sermon', 'Walk in'." },
    category: { type: "string", enum: [...CATEGORIES] },
    fade: { type: "number", description: "Seconds to fade in, usually 2 to 5." },
    why: { type: "string", description: "One sentence on the idea, for the volunteer." },
    lights: {
      type: "array",
      description: "What each group or light does. Lights not listed are off.",
      items: {
        type: "object",
        properties: {
          group: { type: "string", description: "A group name from the brief." },
          lights: { type: "array", items: { type: "string" }, description: "Light names from the brief, when a group is too broad." },
          level: { type: "number", description: "Brightness 0 to 100." },
          colour: { type: "string", description: "Give one for every light. Hex like #ff9a40 is safest; names like warm white, amber, deep blue, purple, crimson, gold also work." },
          point: {
            description: "Moving lights only: an aim point name, or angles.",
            anyOf: [
              { type: "string" },
              { type: "object", properties: { across: { type: "number", description: "-90 left to 90 right, as the room sees it. 0 is the way the light is for: into the room for a light over the stage, back at the stage for a light out in the room." }, out: { type: "number", description: "0 straight down to 110 well out" } }, required: ["across", "out"] },
            ],
          },
        },
        required: ["level"],
      },
    },
    effects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: EFFECTS.map((e) => e.kind) },
          group: { type: "string" },
          lights: { type: "array", items: { type: "string" } },
          size: { type: "number", description: "0 to 100, how strong." },
          beats: { type: "number", description: "Beats for one cycle at the song's tempo." },
        },
        required: ["kind"],
      },
    },
    plays_on: {
      type: "object",
      properties: {
        plan_item: { type: "string", description: "Exact plan item title" },
        slide_group: { type: "string", description: "Verse, Chorus, Bridge..." },
        song: { type: "string", description: "With slide_group: the song's exact plan item title, so it fires only on that song's slides." },
      },
    },
  },
  required: ["name", "lights"],
};

export const LOOK_TOOL = { name: "make_look", description: "Draft one lighting look for this rig.", input_schema: lookSchema };
export const LOOKS_TOOL = {
  name: "make_looks",
  description: "Draft the lighting looks for a service plan, in service order.",
  input_schema: { type: "object", properties: { looks: { type: "array", items: lookSchema } }, required: ["looks"] },
};

export const DESIGNER_SYSTEM = `You light church services with the rig described below. Draft looks a volunteer will check and adjust.
- Only use the group and light names in the brief. Lights you don't mention are off, so every look lists everything that should be on.
- Faces first: the front light stays on the people on stage in every look, white, 60 to 90. Never leave the stage dark and never end a song or item in a blackout.
- A song keeps one colour (or one colour with one accent) all the way through. Its parts change brightness, focus, movement and effects, not the colour.
- Keep the house lights low during worship and up for walk in, announcements and dismissal.
- Colour on the stage wash and the back lights; the front light is always white.
- Moving lights: point them with across and out angles, or an aim point by name. Lights out in the room are there to light the stage: across 0 points them back at it.
- Effects sparingly; slow ones (pulse, sweep, rainbow) for worship. Strobe and lightning only when asked.
- Fades: 2 to 5 seconds, longer for quiet moments.`;

type Complete = (body: Record<string, unknown>) => Promise<unknown>;

function toolInput(res: unknown, name: string): unknown {
  const content = (res as { content?: { type: string; name?: string; input?: unknown; text?: string }[] })?.content ?? [];
  const block = content.find((c) => c.type === "tool_use" && c.name === name);
  if (block) return block.input;
  // A model that answered in words: take a JSON object out of the text.
  const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  const m = /\{[\s\S]*\}/.exec(text);
  if (m) {
    try {
      return JSON.parse(m[0]);
    } catch {
      /* fall through */
    }
  }
  throw new Error(tr("The designer didn't send a look back. Try again, or say it another way."));
}

/** Every designer call: the tool offered (not forced, which models that
 *  think first don't allow), asked for firmly, at low effort so a volunteer
 *  isn't kept waiting. */
function request(system: string, user: string, tool: { name: string }, max: number) {
  return {
    system: `${system}\n\nAnswer only by calling the ${tool.name} tool, once.${language() === "es" ? "\n\nThe person reads Spanish (Rioplatense, voseo). Write look names and every note in Spanish. Keep section names, categories and light names exactly as given." : ""}`,
    messages: [{ role: "user", content: user }],
    tools: [tool],
    tool_choice: { type: "auto" },
    output_config: { effort: "low" },
    max_tokens: max,
  };
}

/** Run `fn` over `items`, `n` at a time, in order. */
async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

/** One look from a description. */
export async function designLook(text: string, show: Show, h: RigHelpers, complete: Complete): Promise<DesignedLook> {
  const res = await complete(request(`${DESIGNER_SYSTEM}\n\n${rigBrief(show, h)}`, text, LOOK_TOOL, 6000));
  return toolInput(res, "make_look") as DesignedLook;
}

const SKETCH_TOOL = {
  name: "sketch_service",
  description: "Sketch the lighting for a whole service: one short idea per plan item, so the looks hang together.",
  input_schema: {
    type: "object",
    properties: {
      overall: { type: "string", description: "The service's look in a sentence: palette and arc." },
      items: { type: "array", items: { type: "object", properties: { title: { type: "string" }, idea: { type: "string", description: "Colours, energy and focus for this item, a sentence or two." } }, required: ["title", "idea"] } },
    },
    required: ["overall", "items"],
  },
};

type PlanItem = { title: string; type: string; description?: string; bpm?: number; sections?: string[]; /** What the person wants for this item; it wins. */ ask?: string };

/** Looks for a service plan: first a sketch of the whole service so it hangs
 *  together, then each item's looks in a call of its own (four at a time),
 *  so a long plan never outruns one request. `progress` counts items done. */
export async function designPlan(
  items: PlanItem[],
  direction: string,
  show: Show,
  h: RigHelpers,
  complete: Complete,
  sections: string[] = [],
  progress?: (done: number, total: number) => void,
  /** Songs that already have looks: left out, so their looks are reused. */
  skipSongs: string[] = [],
): Promise<DesignedLook[]> {
  const skip = new Set(skipSongs.map((x) => x.trim().toLowerCase()));
  items = items.filter((i) => !(/song/i.test(i.type) && skip.has(i.title.trim().toLowerCase())));
  if (!items.length) return [];
  const brief = rigBrief(show, h);
  const describe = (i: PlanItem, n: number) =>
    `${n + 1}. ${i.title} (${i.type}${i.bpm ? `, ${i.bpm} bpm` : ""})${i.sections?.length ? ` sections: ${i.sections.join(", ")}` : ""}${i.description ? `\n   notes: ${i.description.replace(/\s+/g, " ").slice(0, 300)}` : ""}${i.ask?.trim() ? `\n   WHAT THEY WANT HERE (follow this): ${i.ask.trim().slice(0, 400)}` : ""}`;
  const plan = items.map(describe).join("\n");
  progress?.(0, items.length);
  const sketchRes = await complete(request(`${DESIGNER_SYSTEM}\n\n${brief}`, `${direction ? `Direction: ${direction}\n\n` : ""}Sketch the lighting for this service plan:\n${plan}`, SKETCH_TOOL, 6000));
  const sketch = toolInput(sketchRes, "sketch_service") as { overall?: string; items?: { title: string; idea: string }[] };
  const ideaFor = (title: string) => sketch.items?.find((x) => x.title.trim().toLowerCase() === title.trim().toLowerCase())?.idea ?? "";
  const rule = songRule(sections);
  let done = 0;
  const per = await pool(items, 4, async (item, n) => {
    const song = /song/i.test(item.type);
    const user = `${direction ? `Direction: ${direction}\n` : ""}The whole service: ${sketch.overall ?? ""}\nThis item's idea: ${ideaFor(item.title)}\n\nDraft the looks for this one plan item:\n${describe(item, n)}\n\nSet plays_on.plan_item to "${item.title}" on its main look. ${song ? rule : "It gets one look."}`;
    try {
      const res = await complete(request(`${DESIGNER_SYSTEM}\n\n${brief}`, user, LOOKS_TOOL, 7000));
      const out = toolInput(res, "make_looks") as { looks?: DesignedLook[] };
      const looks = Array.isArray(out.looks) ? out.looks : [];
      // A song's looks belong to it, whatever the answer called them.
      if (song)
        for (const l of looks) {
          l.song = item.title;
          if (l.plays_on?.slide_group) {
            l.section = l.plays_on.slide_group;
            l.plays_on.song = item.title;
          } else l.plays_on = { plan_item: item.title };
        }
      // The song's own look first, then its parts.
      return song ? [...looks.filter((l) => !l.section), ...looks.filter((l) => l.section)] : looks;
    } catch {
      return [];
    } finally {
      progress?.(++done, items.length);
    }
  });
  const looks = per.flat();
  if (!looks.length) throw new Error(tr("The designer didn't send any looks back. Try again in a minute."));
  return looks;
}
