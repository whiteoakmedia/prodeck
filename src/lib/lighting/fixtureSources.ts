// Lights from the two free fixture libraries, turned into ProDeck profiles,
// so a church can add whatever it owns rather than only what ships with
// ProDeck:
//   Open Fixture Library (open-fixture-library.org, MIT): JSON per light.
//   QLC+ fixture library (qlcplus.org, Apache 2.0): XML (.qxf) per light.
// The searchable index (fixture-index.json, scripts/fixture-index.mjs) ships
// with the app; a light's definition is fetched when it's added and then
// kept in the show file. Pure apart from DOMParser, so it's tested here.

import type { Attr, Capability, ChannelDef, FixtureKind, FixtureMode, FixtureProfile } from "./types";
import { tr } from "../i18n";

export type SourceKey = "o" | "q";
/** [maker, model, type, source, ref] */
export type IndexEntry = [string, string, string, SourceKey, string];

export const SOURCE_NAMES: Record<SourceKey, string> = { o: "Open Fixture Library", q: "QLC+ library" };

export function sourceUrl(src: SourceKey, ref: string): string {
  return src === "o"
    ? `https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master/fixtures/${ref}.json`
    : `https://raw.githubusercontent.com/mcallegari/qlcplus/master/resources/fixtures/${ref}`;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const profileIdFor = (maker: string, model: string) => `${slug(maker)}/${slug(model)}`;

/** What kind of light a library's category or type means for ProDeck. */
export function kindFromType(type: string, name: string): FixtureKind {
  const t = type.toLowerCase(), n = name.toLowerCase();
  if (t.includes("moving head") || t.includes("scanner")) return /wash/.test(n) ? "wash" : /beam/.test(n) ? "beam" : "spot";
  if (t.includes("dimmer")) return "dimmer";
  if (t.includes("hazer")) return "haze";
  if (t.includes("smoke") || t.includes("fog")) return /haz/.test(n) ? "haze" : "fog";
  if (t.includes("bar") || t.includes("pixel")) return /batten/.test(n) ? "batten" : "strip";
  if (t.includes("color changer") || t.includes("strobe") || t.includes("blinder")) return /batten/.test(n) ? "batten" : /strip|bar/.test(n) ? "strip" : "par";
  return "other";
}

const COLOURS: Record<string, Attr> = {
  red: "red", green: "green", blue: "blue", white: "white", "warm white": "white", "cold white": "white", "cool white": "white",
  amber: "amber", uv: "uv", lime: "lime", cyan: "cyan", magenta: "magenta", yellow: "yellow",
};

/** Name hints when the type alone doesn't say. */
function attrFromName(name: string, fallback: Attr): Attr {
  const n = name.toLowerCase();
  if (/zoom/.test(n)) return "zoom";
  if (/focus/.test(n)) return "focus";
  if (/iris/.test(n)) return "iris";
  if (/frost/.test(n)) return "frost";
  if (/prism/.test(n)) return /rot/.test(n) ? "prismRotate" : "prism";
  if (/gobo/.test(n)) return /rot|spin/.test(n) ? "goboRotate" : /2/.test(n) ? "gobo2" : "gobo";
  if (/colou?r\s*(wheel)?/.test(n) && !/macro|temp/.test(n)) return "colorWheel";
  if (/shutter|strobe/.test(n)) return "shutter";
  return fallback;
}

const FINE: Partial<Record<Attr, Attr>> = { pan: "panFine", tilt: "tiltFine" };

/** Where a hazer's or fogger's control channel must sit to make anything:
 *  its "heater on" or "normal operation" range. Undefined when it has none. */
export function runningDefault(caps: Capability[]): number | undefined {
  const c = caps.find((x) => /heater on|heat on|heating on|normal operation|normal mode|dmx mode|fog on|enable/i.test(x.label) && !/off|shut/i.test(x.label));
  return c ? Math.round((c.from + c.to) / 2) : undefined;
}

// ------------------------------------------------------- Open Fixture Library

type OflCap = {
  type: string;
  color?: string;
  comment?: string;
  dmxRange?: [number, number];
  shutterEffect?: string;
  slotNumber?: number;
  wheel?: string;
  effectName?: string;
};
type OflChannel = { capability?: OflCap; capabilities?: OflCap[]; fineChannelAliases?: string[]; defaultValue?: number | string; dmxValueResolution?: string };
type OflFixture = {
  name: string;
  categories?: string[];
  availableChannels?: Record<string, OflChannel>;
  modes?: { name: string; shortName?: string; channels: (string | null | object)[] }[];
  wheels?: Record<string, { slots?: { type: string; name?: string; colors?: string[] }[] }>;
};

function oflAttr(chName: string, caps: OflCap[], category: string): Attr {
  for (const c of caps) {
    switch (c.type) {
      case "Intensity":
        return "intensity";
      case "ColorIntensity":
        return COLOURS[(c.color ?? "").toLowerCase()] ?? "other";
      case "ColorPreset":
        return "colorMacro";
      case "ColorTemperature":
        return "cto";
      case "Pan":
      case "PanContinuous":
        return "pan";
      case "Tilt":
      case "TiltContinuous":
        return "tilt";
      case "PanTiltSpeed":
        return "ptSpeed";
      case "ShutterStrobe":
      case "StrobeSpeed":
      case "StrobeDuration":
        return "shutter";
      case "Zoom":
      case "BeamAngle":
        return "zoom";
      case "Focus":
        return "focus";
      case "Iris":
      case "IrisEffect":
        return "iris";
      case "Frost":
      case "FrostEffect":
        return "frost";
      case "Prism":
        return "prism";
      case "PrismRotation":
        return "prismRotate";
      case "WheelSlot":
      case "WheelShake":
      case "WheelSlotRotation":
      case "WheelRotation": {
        const w = `${c.wheel ?? ""} ${chName}`.toLowerCase();
        if (/colou?r/.test(w)) return "colorWheel";
        if (/prism/.test(w)) return c.type === "WheelRotation" ? "prismRotate" : "prism";
        if (c.type === "WheelSlotRotation" || c.type === "WheelRotation") return "goboRotate";
        return /2/.test(w) ? "gobo2" : "gobo";
      }
      case "Fog":
      case "FogOutput":
        return category.toLowerCase().includes("hazer") ? "haze" : "fog";
      case "Effect":
      case "SoundSensitivity":
        return "effect";
      case "EffectSpeed":
      case "Speed":
        return "effectSpeed";
      case "Maintenance":
        return "control";
    }
  }
  return attrFromName(chName, "other");
}

function oflLabel(c: OflCap, f: OflFixture, chName: string): string {
  if (c.comment) return c.comment;
  if (c.type === "ShutterStrobe") return c.shutterEffect === "Open" ? "Open" : c.shutterEffect === "Closed" ? "Closed" : c.shutterEffect ?? "Strobe";
  if (c.type === "WheelSlot" && c.slotNumber) {
    const slot = f.wheels?.[c.wheel ?? chName]?.slots?.[Math.floor(c.slotNumber) - 1];
    if (slot) return slot.name ?? (slot.type === "Open" ? "Open" : `${slot.type} ${Math.floor(c.slotNumber)}`);
  }
  if (c.type === "ColorIntensity" && c.color) return c.color;
  if (c.effectName) return c.effectName;
  return c.type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

const pct = (v: number | string | undefined): number | undefined =>
  v === undefined ? undefined : typeof v === "number" ? v : /%$/.test(v) ? Math.round((parseFloat(v) / 100) * 255) : Number(v);

/** `raw` is the library's JSON for one light, parsed. */
export function oflToProfile(raw: unknown, maker: string): FixtureProfile {
  const f = raw as OflFixture;
  const category = (f.categories ?? [])[0] ?? "";
  const defs = new Map<string, ChannelDef>();
  for (const [name, ch] of Object.entries(f.availableChannels ?? {})) {
    const caps = ch.capabilities ?? (ch.capability ? [ch.capability] : []);
    const attr = oflAttr(name, caps, category);
    const scale = ch.dmxValueResolution === "16bit" ? 1 / 257 : 1;
    const capabilities: Capability[] = caps
      .filter((c) => c.dmxRange)
      .map((c) => ({ from: Math.round(c.dmxRange![0] * scale), to: Math.round(c.dmxRange![1] * scale), label: oflLabel(c, f, name) }));
    let def = pct(ch.defaultValue);
    if (def === undefined && attr === "shutter") def = capabilities.find((c) => /open/i.test(c.label))?.from;
    if (def === undefined && (attr === "pan" || attr === "tilt")) def = 128;
    if (def === undefined && (attr === "control" || attr === "other")) def = runningDefault(capabilities);
    defs.set(name, { name, attr, ...(def !== undefined ? { default: Math.max(0, Math.min(255, def)) } : {}), ...(capabilities.length > 1 ? { capabilities } : {}) });
    for (const alias of ch.fineChannelAliases ?? []) defs.set(alias, { name: alias, attr: FINE[attr] ?? "other" });
  }
  const modes: FixtureMode[] = [];
  for (const m of f.modes ?? []) {
    // Pixel-mapped modes list their channels by template; ProDeck can't use those yet.
    if (m.channels.some((c) => c !== null && typeof c !== "string")) continue;
    modes.push({
      name: m.name,
      channels: (m.channels as (string | null)[]).map((c, i) => (c === null ? { name: `Unused ${i + 1}`, attr: "other" as Attr } : defs.get(c) ?? { name: c, attr: attrFromName(c, "other") })),
    });
  }
  return { id: profileIdFor(maker, f.name), maker, model: f.name, kind: kindFromType(category, f.name), modes, source: SOURCE_NAMES.o };
}

// ------------------------------------------------------------------ QLC+

const QLC_PRESET: [RegExp, Attr][] = [
  [/^IntensityMasterDimmerFine$|^IntensityDimmerFine$/, "other"],
  [/^IntensityMasterDimmer$|^IntensityDimmer$/, "intensity"],
  [/^Intensity(Red|Green|Blue|White|Amber|UV|Lime|Cyan|Magenta|Yellow)Fine$/, "other"],
  [/^PositionPanFine$/, "panFine"],
  [/^PositionTiltFine$/, "tiltFine"],
  [/^PositionPan/, "pan"],
  [/^PositionTilt/, "tilt"],
  [/^SpeedPanTilt/, "ptSpeed"],
  [/^ColorMacro/, "colorMacro"],
  [/^ColorWheel/, "colorWheel"],
  [/^ColorCT/, "cto"],
  [/^GoboWheel/, "gobo"],
  [/^GoboIndex|^GoboRotation/, "goboRotate"],
  [/^Shutter|^Strobe/, "shutter"],
  [/^BeamZoom/, "zoom"],
  [/^BeamFocus/, "focus"],
  [/^PrismRotation/, "prismRotate"],
  [/^Prism/, "prism"],
];

function qlcAttr(name: string, preset: string | null, group: string | null, colour: string | null, fine: boolean): Attr {
  if (preset) {
    const colourPreset = /^Intensity(Red|Green|Blue|White|Amber|UV|Lime|Cyan|Magenta|Yellow)$/.exec(preset);
    if (colourPreset) return COLOURS[colourPreset[1].toLowerCase()] ?? "other";
    for (const [re, attr] of QLC_PRESET) if (re.test(preset)) return attr;
  }
  switch (group) {
    case "Intensity":
      if (fine) return "other";
      return colour ? COLOURS[colour.toLowerCase()] ?? "other" : /dim|master|intens/i.test(name) || !colour ? "intensity" : "other";
    case "Pan":
      return fine ? "panFine" : "pan";
    case "Tilt":
      return fine ? "tiltFine" : "tilt";
    case "Colour":
      return attrFromName(name, "colorWheel") === "colorWheel" || /colou?r/i.test(name) ? (/macro/i.test(name) ? "colorMacro" : "colorWheel") : "colorWheel";
    case "Gobo":
      return attrFromName(name, "gobo");
    case "Shutter":
      return "shutter";
    case "Speed":
      return /pan|tilt|p\/t|movement/i.test(name) ? "ptSpeed" : "effectSpeed";
    case "Prism":
      return attrFromName(name, "prism");
    case "Beam":
      return attrFromName(name, "zoom");
    case "Effect":
      return "effect";
    case "Maintenance":
      return "control";
  }
  return attrFromName(name, "other");
}

export function qxfToProfile(xml: string): FixtureProfile {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error(tr("That fixture file couldn't be read."));
  const kids = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.localName === tag);
  const root = doc.documentElement;
  const text = (tag: string) => kids(root, tag)[0]?.textContent?.trim() ?? "";
  const maker = text("Manufacturer"), model = text("Model"), type = text("Type");
  const defs = new Map<string, ChannelDef>();
  for (const ch of kids(root, "Channel")) {
    const name = ch.getAttribute("Name") ?? "";
    const preset = ch.getAttribute("Preset");
    const g = kids(ch, "Group")[0];
    const fine = /Fine$/.test(preset ?? "") || g?.getAttribute("Byte") === "1";
    const attr = qlcAttr(name, preset, g?.textContent?.trim() ?? null, kids(ch, "Colour")[0]?.textContent?.trim() ?? null, fine);
    const capabilities: Capability[] = kids(ch, "Capability").map((c) => ({ from: Number(c.getAttribute("Min") ?? 0), to: Number(c.getAttribute("Max") ?? 255), label: c.textContent?.trim() || c.getAttribute("Preset") || "" }));
    let def: number | undefined;
    if (attr === "shutter") def = capabilities.find((c) => /open/i.test(c.label))?.from;
    if (attr === "pan" || attr === "tilt") def = 128;
    if (def === undefined && (attr === "control" || attr === "other")) def = runningDefault(capabilities);
    defs.set(name, { name, attr, ...(def !== undefined ? { default: def } : {}), ...(capabilities.length > 1 ? { capabilities } : {}) });
  }
  const modes: FixtureMode[] = kids(root, "Mode").map((m) => {
    const chans = kids(m, "Channel")
      .sort((a, b) => Number(a.getAttribute("Number")) - Number(b.getAttribute("Number")))
      .map((c) => c.textContent?.trim() ?? "");
    return { name: m.getAttribute("Name") ?? "Mode", channels: chans.map((n) => defs.get(n) ?? { name: n, attr: attrFromName(n, "other") }) };
  });
  return { id: profileIdFor(maker, model), maker, model, kind: kindFromType(type, model), modes, source: SOURCE_NAMES.q };
}

// ----------------------------------------------------------------- search

let index: IndexEntry[] | null = null;

/** The index, loaded the first time someone searches. */
export async function fixtureIndex(): Promise<IndexEntry[]> {
  if (!index) index = ((await import("./fixture-index.json")).default as unknown as { entries: IndexEntry[] }).entries;
  return index;
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

/** Entries matching every word typed, best first: model starting with a
 *  word, then maker matches. Both libraries often have the same light; the
 *  first one wins and the other is dropped. */
export function searchIndex(entries: IndexEntry[], q: string, limit = 40): IndexEntry[] {
  const qs = words(q);
  if (!qs.length) return [];
  const scored: [number, IndexEntry][] = [];
  for (const e of entries) {
    const hay = words(`${e[0]} ${e[1]}`);
    if (!qs.every((w) => hay.some((h) => h.startsWith(w)))) continue;
    const model = words(e[1]);
    const score = qs.reduce((n, w) => n + (model.some((m) => m === w) ? 3 : model.some((m) => m.startsWith(w)) ? 2 : 1), 0) - e[1].length / 100;
    scored.push([score, e]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const seen = new Set<string>();
  const out: IndexEntry[] = [];
  for (const [, e] of scored) {
    const k = `${words(e[0])[0]}|${words(e[1]).join(" ")}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Turn a fetched definition into a profile. */
export function toProfile(src: SourceKey, body: string, maker: string): FixtureProfile {
  if (src === "o") return oflToProfile(JSON.parse(body), maker);
  return qxfToProfile(body);
}

/** Fetch a light's definition from its library and turn it into a profile. */
export async function fetchProfile(e: IndexEntry, get: (url: string) => Promise<string> = (u) => fetch(u).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`))))): Promise<FixtureProfile> {
  const [maker, , , src, ref] = e;
  let body: string;
  try {
    body = await get(sourceUrl(src, ref));
  } catch {
    throw new Error(tr("That light's details couldn't be downloaded. Check this computer is online and try again."));
  }
  // Open Fixture Library renames point at the new file.
  if (src === "o") {
    const j = JSON.parse(body) as { redirectTo?: string };
    if (j.redirectTo) body = await get(sourceUrl("o", j.redirectTo));
  }
  const p = toProfile(src, body, maker);
  if (!p.modes.length) throw new Error(tr`${p.model} only has pixel-mapped modes, which ProDeck can't run yet.`);
  return p;
}

/** The mode a patch list names: by name, else the only one with that many channels. */
export function matchMode(p: FixtureProfile, name: string, channels?: number): FixtureMode | undefined {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const byName = p.modes.find((m) => n(m.name) === n(name)) ?? p.modes.find((m) => n(name).length > 1 && (n(m.name).includes(n(name)) || n(name).includes(n(m.name))));
  if (byName && (!channels || byName.channels.length === channels)) return byName;
  if (channels) {
    const sized = p.modes.filter((m) => m.channels.length === channels);
    if (sized.length >= 1) return sized[0];
  }
  return byName;
}

/** The index entries most likely to be this maker and model. */
export function candidatesFor(entries: IndexEntry[], maker: string, model: string): IndexEntry[] {
  const mk = words(maker)[0] ?? "";
  return searchIndex(entries, model, 12).filter((e) => !mk || words(e[0]).some((w) => w.startsWith(mk) || mk.startsWith(w)));
}
