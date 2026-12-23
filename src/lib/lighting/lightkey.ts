// Bringing a room layout across from a Lightkey project (.lightkeyproj, a
// keyed archive in a binary property list): where each light sits on its
// stage, which way the moving lights face, the platforms, the people and
// the labels. Its looks and cues come across too (readLightkeyLooks).

import { parseBplist, unarchive, type PlistValue } from "./bplist";
import type { Look, LookCategory, MidiKey, PersonKind, Room, RoomThing } from "./show";
import type { FixtureMode, PatchedFixture } from "./types";
import type { FixtureValues } from "./dmx";
import { newEffect, type EffectKind, type LookEffect } from "./effects";
import { mountOf } from "./aim";
import { fromLightkeyBeam, type BeamShape } from "./beams";
import { tr } from "../i18n";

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
  /** Its type's beams as Lightkey draws them (layout and spread). */
  beam?: Partial<BeamShape>;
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
    throw new Error(tr`That isn't a Lightkey project ProDeck can read (${e instanceof Error ? e.message : String(e)}, ${buf.byteLength} bytes).`);
  }
  // The stage with the most on it (a project keeps an empty second one).
  const stages = a.objects.filter((o) => a.className(o as PlistValue) === "LXStage");
  const items = stages.map((s) => a.list(a.obj(s as PlistValue)?.items)).sort((x, y) => y.length - x.length)[0] ?? [];
  if (!items.length) throw new Error(tr("That Lightkey project has nothing on its stage."));

  // Each light type's beam layout and spread, by the type's id.
  const beamOfType = new Map<string, Partial<BeamShape>>();
  const hex = (v: PlistValue | undefined) => {
    const b = a.obj(v)?.["NS.uuidbytes"];
    return b instanceof Uint8Array ? [...b].map((x) => x.toString(16).padStart(2, "0")).join("") : "";
  };
  for (const p of a.objects.filter((o) => a.className(o as PlistValue) === "LXFixtureProfile")) {
    const po = a.obj(p as PlistValue);
    if (!po) continue;
    const lay = po.beamLayout;
    const lo = a.obj(lay);
    const rings = a.list(lo?.beamsByRing).map((x) => a.deref(x)).filter((x): x is number => typeof x === "number");
    const shape = fromLightkeyBeam(a.className(lay) ?? undefined, {
      length: typeof lo?.length === "number" ? lo.length : undefined,
      numberOfCoronaBeams: typeof lo?.numberOfCoronaBeams === "number" ? lo.numberOfCoronaBeams : undefined,
      rings,
      spread: typeof po.beamSpread === "number" ? po.beamSpread : undefined,
    });
    if (shape) beamOfType.set(hex(po.UUID), shape);
  }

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
          ...(beamOfType.has(hex(fx.fixtureProfileUUID)) ? { beam: beamOfType.get(hex(fx.fixtureProfileUUID)) } : {}),
        },
      });
    } else if (cls?.endsWith("RectCanvasItem")) {
      const size = point(a.str(o.unrotatedSize));
      if (size) raws.push({ kind: "thing", at, size, make: (x, y, w, h) => ({ id, kind: "platform", x: x - w / 2, y: y - h / 2, w, h, name: tr("Riser") }) });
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
  if (front) front.name = tr("Stage");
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
): { fixtures: PatchedFixture[]; placed: number; parked: number; missing: string[]; beams: Record<string, Partial<BeamShape>> } {
  const byName = new Map(layout.lights.map((l) => [l.name.trim().toLowerCase(), l]));
  const byAddr = new Map(layout.lights.map((l) => [`${l.universe}.${l.address}`, l]));
  let placed = 0, parked = 0;
  const missing: string[] = [];
  const beams: Record<string, Partial<BeamShape>> = {};
  const out = fixtures.map((f) => {
    const l = byName.get(f.name.trim().toLowerCase()) ?? byAddr.get(`${f.universe}.${f.address}`);
    if (!l) {
      missing.push(f.name);
      return f;
    }
    if (l.beam && !beams[f.profileId]) beams[f.profileId] = l.beam;
    if (l.plan) placed++;
    else parked++;
    const next: PatchedFixture = { ...f, plan: l.plan ?? undefined };
    if (moves(f) && (l.turn !== 0 || l.flipPan)) next.mount = { ...(f.mount ?? {}), turn: l.turn, facing: Math.abs(l.turn) > 90 ? "back" : "audience", flipPan: l.flipPan };
    return next;
  });
  return { fixtures: out, placed, parked, missing, beams };
}

// ---- Looks ----------------------------------------------------------------
//
// Lightkey keeps each preset's settings in a second property list inside the
// project (fpStore): for every light (by its id) the features it sets and
// their values. Colours are three 16-bit numbers packed into one, pan and
// tilt are radians from the middle of their travel. Its cues play one or
// more presets, or a sequence of them; each becomes a ProDeck look.

export interface LightkeyLook {
  /** As Lightkey names the cue (or the preset, for ones no cue plays). */
  name: string;
  fade: number;
  values: Record<string, FixtureValues>;
  effects: LookEffect[];
  /** For a Lightkey sequence: its steps, each held for `hold` seconds. */
  steps?: { name: string; hold: number; values: Record<string, FixtureValues> }[];
  /** Steps that crossfade, in seconds (0 snaps). */
  stepFade?: number;
  /** The MIDI note that played the cue in Lightkey. */
  midi?: MidiKey;
  /** Lights in it that aren't in this rig. */
  missing: number;
}

type Values = Record<string, FixtureValues>;

/** Lightkey's colour: red, green and blue as 16 bits each, red highest. */
export function lightkeyColour(n: number): { r: number; g: number; b: number } {
  const v = Math.max(0, Math.round(n));
  const r = Math.floor(v / 2 ** 32) % 65536, g = Math.floor(v / 65536) % 65536, b = v % 65536;
  return { r: r >> 8, g: g >> 8, b: b >> 8 };
}

/** A white light's colour temperature as red, green and blue. */
export function kelvinColour(k: number): { r: number; g: number; b: number } {
  const t = Math.max(1000, Math.min(12000, k)) / 100;
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return { r: c(r), g: c(g), b: c(b) };
}

const EFFECT_OF: Record<string, EffectKind> = { "Intensity:1000": "chase", "Intensity:3000": "pulse", "Intensity:2000": "sparkle", "PanTilt:2000": "circle", "PanTilt:3000": "sweep", "PanTilt:1000": "nod", "Color:1000": "rainbow", "Color:2000": "colourJump", "Color:3000": "rainbow" };

/** Every cue in a Lightkey project, and the presets no cue plays, as looks
 *  for this rig. Lights are matched by name, then universe and address. */
export function readLightkeyLooks(
  buf: ArrayBuffer | Uint8Array,
  fixtures: PatchedFixture[],
  modeOf: (f: PatchedFixture) => FixtureMode | undefined,
): LightkeyLook[] {
  let a: ReturnType<typeof unarchive>;
  try {
    a = unarchive(parseBplist(buf));
  } catch (e) {
    throw new Error(tr`That isn't a Lightkey project ProDeck can read (${e instanceof Error ? e.message : String(e)}).`);
  }
  const uuid = (v: PlistValue | undefined) => {
    const b = a.obj(v)?.["NS.uuidbytes"];
    return b instanceof Uint8Array ? [...b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase() : null;
  };
  const dashless = (s: string) => s.replace(/-/g, "").toUpperCase();

  // Lightkey's lights to this rig's.
  const byName = new Map(fixtures.map((f) => [f.name.trim().toLowerCase(), f]));
  const byAddr = new Map(fixtures.map((f) => [`${f.universe}.${f.address}`, f]));
  const rig = new Map<string, PatchedFixture | null>();
  for (const o of a.objects) {
    if (a.className(o as PlistValue) !== "LXDMXFixture") continue;
    const fx = a.obj(o as PlistValue)!;
    const id = uuid(fx.UUID);
    if (!id) continue;
    const uni = a.obj(fx.universe);
    const u = typeof uni?.index === "number" ? uni.index : 1;
    const addr = (typeof fx.address === "number" ? fx.address : 0) + 1;
    rig.set(id, byName.get((a.str(fx.shortName) ?? "").trim().toLowerCase()) ?? byAddr.get(`${u}.${addr}`) ?? null);
  }

  const storeOf = (p: { [k: string]: PlistValue }) => {
    const raw = a.deref(p.fpStore);
    const data = raw instanceof Uint8Array ? raw : (a.obj(raw)?.["NS.data"] as Uint8Array | undefined);
    if (!(data instanceof Uint8Array)) return null;
    try {
      return parseBplist(data) as { umbrellaContainers?: Record<string, { definedFeatures?: string[]; fixtureContainer?: Record<string, number>; segmentContainers?: Record<string, unknown>[] }>; effects?: { effectClass?: number; feature?: string; extent?: Record<string, unknown> }[] };
    } catch {
      return null;
    }
  };

  const presetValues = (p: { [k: string]: PlistValue }, scale = 1): { values: Values; effects: LookEffect[]; missing: number } => {
    const store = storeOf(p);
    const values: Values = {};
    let missing = 0;
    for (const [key, c] of Object.entries(store?.umbrellaContainers ?? {})) {
      const f = rig.get(dashless(key));
      if (!f) {
        missing++;
        continue;
      }
      const m = modeOf(f);
      const feats = new Set(c.definedFeatures ?? []);
      const seg = (c.segmentContainers?.[0] ?? {}) as { intensity?: number; color?: number[]; colorTemperature?: number; panAngle?: number; tiltAngle?: number; shutterState?: number };
      const v: FixtureValues = {};
      if (feats.has("Intensity")) v.intensity = Math.max(0, Math.min(1, (typeof seg.intensity === "number" ? seg.intensity : 0) * scale));
      if (feats.has("Shutter") && seg.shutterState === 0) v.intensity = 0;
      if (feats.has("Color")) {
        if (Array.isArray(seg.color) && typeof seg.color[0] === "number") v.color = lightkeyColour(seg.color[0]);
        else if (typeof seg.colorTemperature === "number") v.color = kelvinColour(seg.colorTemperature);
      }
      if (feats.has("PanTilt") && typeof seg.panAngle === "number" && typeof seg.tiltAngle === "number") {
        const mt = mountOf(f.mount);
        const deg = (r: number) => (r * 180) / Math.PI;
        v.pan = Math.max(0, Math.min(1, 0.5 + deg(seg.panAngle) / mt.panRange));
        v.tilt = Math.max(0, Math.min(1, 0.5 + deg(seg.tiltAngle) / mt.tiltRange));
      }
      if (feats.has("Fog") && m) {
        const amount = Number(c.fixtureContainer?.fogAmount ?? 0);
        const raw: Record<number, number> = {};
        m.channels.forEach((ch, i) => {
          if (ch.attr === "haze" || ch.attr === "fog") raw[i + 1] = Math.round(Math.max(0, Math.min(1, amount)) * 255);
          if (ch.attr === "fan") raw[i + 1] = amount > 0 ? 128 : 0;
        });
        if (Object.keys(raw).length) v.raw = raw;
      }
      if (Object.keys(v).length) values[f.id] = v;
    }
    const effects: LookEffect[] = [];
    for (const e of store?.effects ?? []) {
      const kind = EFFECT_OF[`${e.feature}:${e.effectClass}`];
      const ids = Object.keys(e.extent ?? {}).map((k) => rig.get(dashless(k))?.id).filter((x): x is string => !!x);
      if (kind && ids.length) effects.push({ ...newEffect(kind, ids), id: `fx${Date.now().toString(36)}${effects.length}${Math.random().toString(36).slice(2, 5)}` });
    }
    return { values, effects, missing };
  };
  const merge = (into: Values, from: Values) => {
    for (const [id, v] of Object.entries(from)) into[id] = { ...into[id], ...v };
  };

  // MIDI notes that played cues.
  const midiOf = new Map<string, MidiKey>();
  for (const o of a.objects) {
    if (a.className(o as PlistValue) !== "LXBinding") continue;
    const b = a.obj(o as PlistValue)!;
    const t = a.obj(b.trigger);
    const params = a.obj(a.obj(b.action)?.params);
    if (!t || !params || a.className(b.trigger) !== "LXMIDITrigger") continue;
    const ks = Array.isArray(params["NS.keys"]) ? params["NS.keys"].map((k) => a.str(k)) : [];
    const vals = Array.isArray(params["NS.objects"]) ? params["NS.objects"] : [];
    const cue = uuid(vals[ks.indexOf("cueUUID")]);
    const cmd = typeof t.commandType === "number" ? t.commandType : 0x90;
    if (cue && typeof t.note === "number" && (cmd & 0xf0) === 0x90) midiOf.set(cue, { channel: (cmd & 0x0f) + 1, note: t.note });
  }

  const looks: LightkeyLook[] = [];
  const used = new Set<PlistValue>();
  for (const o of a.objects) {
    if (a.className(o as PlistValue) !== "LXCue") continue;
    const cue = a.obj(o as PlistValue)!;
    const name = (a.str(cue.name) ?? "").trim();
    if (!name) continue;
    const scale = typeof cue.intensity === "number" ? cue.intensity : 1;
    const fade = typeof cue.fadeInDuration === "number" ? Math.max(0, cue.fadeInDuration) : 1;
    const look: LightkeyLook = { name, fade, values: {}, effects: [], missing: 0 };
    for (const p of a.list(cue.presets)) {
      const po = a.obj(p);
      if (!po) continue;
      used.add(a.deref(p) as PlistValue);
      if (a.className(p) === "LXSequence") {
        const steps = a.list(po.childNodes).map((s) => a.obj(s)).filter((s): s is { [k: string]: PlistValue } => !!s);
        steps.forEach((s) => used.add(s as PlistValue));
        look.steps = steps.map((s) => {
          const r = presetValues(s, scale);
          look.missing = Math.max(look.missing, r.missing);
          look.effects.push(...r.effects);
          return { name: (a.str(s.name) ?? tr("Step")).trim(), hold: typeof s.duration === "number" && s.duration > 0 ? s.duration : 10, values: r.values };
        });
        look.stepFade = typeof po.crossfadeDuration === "number" ? po.crossfadeDuration : 0;
        if (look.steps[0]) merge(look.values, look.steps[0].values);
      } else {
        const r = presetValues(po, scale);
        merge(look.values, r.values);
        look.effects.push(...r.effects);
        look.missing = Math.max(look.missing, r.missing);
      }
    }
    const midi = midiOf.get(uuid(cue.UUID) ?? "");
    if (midi) look.midi = midi;
    if (Object.keys(look.values).length || look.effects.length) looks.push(look);
  }
  // Presets no cue plays that light a fair part of the rig are looks too
  // (In the Round, Video Announcements); one light's colour presets aren't.
  const names = new Set(looks.map((l) => l.name.toLowerCase()));
  for (const o of a.objects) {
    if (a.className(o as PlistValue) !== "LXPreset" || used.has(o as PlistValue)) continue;
    const po = a.obj(o as PlistValue)!;
    const name = (a.str(po.name) ?? "").trim();
    if (!name || name.startsWith("#") || names.has(name.toLowerCase())) continue;
    const r = presetValues(po);
    if (Object.keys(r.values).length < 4) continue;
    names.add(name.toLowerCase());
    looks.push({ name, fade: 1, values: r.values, effects: r.effects, missing: r.missing });
  }
  return looks;
}

/** Lightkey's looks as ProDeck looks. A sequence becomes a look that plays
 *  its steps in turn (each step a part of it) and starts again. */
export function lightkeyToLooks(found: LightkeyLook[], existing: Look[], taken: MidiKey[]): Look[] {
  const names = new Set(existing.map((l) => l.name.toLowerCase()));
  const keys = [...taken, ...existing.flatMap((l) => (l.midi ? [l.midi] : []))];
  const stamp = Date.now().toString(36);
  const out: Look[] = [];
  const category = (n: string): LookCategory =>
    /sermon|speak|message|preach|pastor|teach/i.test(n) ? "Speaking" : /pre.?serv|house|walk|announce|video|welcome|post|after|before|countdown/i.test(n) ? "Before and after" : /fog|haze|blackout/i.test(n) ? "Other" : "Worship";
  found.forEach((f, i) => {
    let name = f.name;
    while (names.has(name.toLowerCase())) name = `${name} (Lightkey)`;
    names.add(name.toLowerCase());
    const id = `look${stamp}lk${i}`;
    const look: Look = { id, name, category: category(f.name), fade: Math.round(f.fade * 10) / 10, trigger: { kind: "tap" }, values: f.values, effects: f.effects };
    if (f.midi && !keys.some((k) => k.channel === f.midi!.channel && k.note === f.midi!.note)) {
      look.midi = f.midi;
      keys.push(f.midi);
    }
    if (f.steps && f.steps.length > 1) {
      // The look holds the first step; each later step is a part played at
      // its time, and the whole thing starts over after the last one.
      look.song = name;
      const parts: Look[] = f.steps.slice(1).map((s, k) => ({ id: `${id}s${k + 1}`, name: `${name}: ${s.name}`, category: look.category, fade: f.stepFade ?? 0, trigger: { kind: "tap" }, values: s.values, effects: [], song: name, section: s.name }));
      let at = 0;
      look.cues = f.steps.slice(1).map((_, k) => ({ at: (at += f.steps![k].hold), lookId: parts[k].id }));
      const lastHold = f.steps[f.steps.length - 1].hold;
      look.then = { after: Math.max(1, lastHold - 1), lookId: id };
      out.push(look, ...parts);
      return;
    }
    out.push(look);
  });
  return out;
}
