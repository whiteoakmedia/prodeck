// ProDeck Lighting's live state on the booth screen. The booth's engine
// (lighting.rs) mixes and fades at 40 frames a second; this store tells it
// what: the look on stage, the area sliders, the hazer, what Build is
// editing. It also follows the service: a look linked to a Planning Center
// item or a ProPresenter slide plays when that item or slide goes live, and
// nothing else moves the lights by itself. Desktop only for now.

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  IS_WEB as IS_WEB_CLIENT,
  lightingGo,
  lightingSetMaster,
  lightingSetQuit,
  lightingSetOutputs,
  lightingSetSolo,
  lightingSetDeckState,
  on,
  lightingSetPatch,
  lightingSetPlayback,
  lightingRemovePlayback,
  lightingSetProgrammer,
  lightingSetScale,
  lightingSetEffects,
  lightingState,
  loadLighting,
  saveLighting,
  lightingCopySave,
  lightingCopies,
  type LightingSnapshot,
  ppGet,
  ndiStart,
  ndiStop,
} from "./lib/tauri";
import { blendValues, easeInOut, screenChanged, screenColours, screenFollowers, withScreenColours, withSetColours } from "./lib/lighting/screen";
import { beatTempo, keepBeats } from "./lib/lighting/beats";
import { addEntry, readLog, type LogEntry, type LogKind } from "./lib/lighting/servicelog";
import { countUsage, readUsage, tankLeft, type Usage } from "./lib/lighting/usage";
import { faderFor, faderLevel, learnFader } from "./lib/lighting/faders";
import { beamOf, type BeamShape } from "./lib/lighting/beams";
import { starterLooks, type StarterColours } from "./lib/lighting/starter";
import { lookWarnings } from "./lib/lighting/rehearse";
import type { RGB } from "./lib/lighting/themes";
import { findProfile, modeOf as modeOfProfile, profileById, setShowProfiles } from "./lib/lighting/library";
import { channelsFor, firstChannel, patchInfo, type FixtureValues } from "./lib/lighting/dmx";
import { announcementLeads, itemLookToPlay, slideCueLook, autoAreas, autoGroups, autoLayout, bakeAim, cueAt, emptyShow, followMedia, frontLights, cueOnSlide, groupKey, lightsCue, lookForGroup, lookNamed, lookOutline, onLinkedSlide, moveInOutline, nextLook, prevLook, removeLooks, readShow, resolveAim, sameMidi, timecodeLook, type Aim, type CueClock, type Look, type MidiKey, type Room, type Show } from "./lib/lighting/show";
import { applyLightkey, lightkeyToLooks, readLightkeyLayout, readLightkeyLooks, type LightkeyLook } from "./lib/lighting/lightkey";
import { recolourLook, type Theme } from "./lib/lighting/themes";
import { aimToDmx, wrapDeg } from "./lib/lighting/aim";
import { importPatch, parsePatchList, type ImportResult, type PatchRow } from "./lib/lighting/patchImport";
import { hazeNow, hazeValue } from "./lib/lighting/haze";
import { allServices, firedBetween, nextStart, runningNow, type ScheduleItem, type Service } from "./lib/lighting/schedule";
import { EFFECTS, tapTempo, toEngine, withoutLights, type LookEffect } from "./lib/lighting/effects";
import type { FixtureKind, FixtureMode, FixtureProfile, Mount, PatchedFixture } from "./lib/lighting/types";
import { tr } from "./lib/i18n";

/** How long Planning Center's live item has to sit still before its look
 *  plays. Long enough to skip a stray item from a poll that was already on
 *  its way, short enough to go unnoticed. */
const ITEM_SETTLE_MS = 800;

/** The lights a schedule level aims at: "area:<id>" or "group:<id>". */
export function targetFixtures(show: Show, target: string): string[] {
  const [kind, id] = target.split(":");
  const list = kind === "area" ? show.areas : show.groups;
  return list.find((x) => x.id === id)?.fixtureIds ?? [];
}

/** A light type a patch list named that ProDeck doesn't know yet. */
export interface UnknownType {
  maker: string;
  model: string;
  mode: string;
  /** From the patch list, to pick the right mode; 0 when it didn't say. */
  channels: number;
  ids: string[];
}
import { usePco } from "./pcoStore";
import { useProDeck } from "./store";
import { activeAnnouncementDeck, activePresentation, announcementSlideIndex, currentSlideIndex, currentTotalCues } from "./lib/status";
import { slidesForActivePresentation } from "./lib/slideOrder";
import { IS_DEMO } from "./lib/demo";

// Phones and browsers don't drive the lights yet; the demo plays along.
const IS_WEB = IS_WEB_CLIENT && !IS_DEMO;

export function profileOf(f: PatchedFixture): FixtureProfile | undefined {
  const exact = profileById(f.profileId);
  if (exact) return exact;
  const [maker, ...rest] = f.profileId.split("/");
  return findProfile(maker, rest.join("/"));
}
export function modeOf(f: PatchedFixture): FixtureMode | undefined {
  const p = profileOf(f);
  return p ? modeOfProfile(p, f.mode) : undefined;
}
export const kindOf = (f: PatchedFixture): FixtureKind => profileOf(f)?.kind ?? "other";
export const moves = (f: PatchedFixture) => !!modeOf(f)?.channels.some((c) => c.attr === "pan");

interface LightingStore {
  show: Show;
  /** With a label, Undo can take it back ("changing the schedule"). */
  updateShow: (fn: (s: Show) => Show, label?: string, keys?: (keyof Show)[]) => void;
  snapshot: LightingSnapshot | null;
  watchOutput: () => () => void;

  // Run
  currentId: string | null;
  /** Service over left the house up. */
  houseUp: boolean;
  go: (lookId: string) => void;
  goNext: () => void;
  goBack: () => void;
  follow: boolean;
  setFollow: (b: boolean) => void;
  allLights: number;
  setAllLights: (n: number) => void;
  setAreaLevel: (id: string, level: number) => void;
  blackout: boolean;
  setBlackout: (b: boolean) => void;
  serviceOver: () => void;
  haze: { on: boolean; why: "manual" | "schedule" | "off"; until: number | null; present: boolean };
  /** Beats a minute effects follow: tapped, else the live song's, else 72. */
  tempo: { bpm: number; from: "tap" | "clock" | "click" | "band" | "song" | "default" };
  /** Seconds of MIDI timecode from a backing-track rig, while it runs. */
  timecode: number | null;
  /** What the schedule is doing now and next. */
  /** Every service a week either side of now, Planning Center's and the
   *  church's own. */
  services: Service[];
  scheduleNow: { running: { item: ScheduleItem; end: number }[]; next: { item: ScheduleItem; at: number } | null; skipped: { id: string; at: number } | null };
  /** The playing look's effects, by name, unless stopped. */
  effectsRunning: string[];
  /** Stop the playing look's effects until the next look plays. */
  stopEffects: () => void;
  /** Lights in the playing look's effects right now. */
  effectLights: string[];
  /** Take these lights out of the playing look's effects until the next
   *  look plays. The rest keep going. */
  stopEffectsFor: (ids: string[]) => void;
  tap: () => void;
  clearTap: () => void;
  setHazeManual: (on: boolean) => void;

  // Lock
  unlocked: boolean;
  unlock: (pin: string) => boolean;
  lock: () => void;

  // Build
  selected: string[];
  /** How Run and Build draw the stage: the room plan from above, or the
   *  front picture. One choice for every screen on this computer. */
  view: "room" | "stage";
  setView: (v: "room" | "stage") => void;
  setSelected: (ids: string[]) => void;
  programmer: Record<string, FixtureValues>;
  setForSelected: (v: FixtureValues) => void;
  /** Set values on these lights, whatever is picked. */
  setFor: (ids: string[], v: FixtureValues) => void;
  /** Setup: light just these, full and open white, moving lights straight
   *  down, so they can be found in the room. An empty list turns them off. */
  setHighlight: (ids: string[]) => void;
  editingId: string | null;
  /** Start editing a look (null = a new one): its values go live on stage. */
  editLook: (id: string | null) => void;
  /** Put a drafted look into Build (values and effects), not yet saved. */
  loadDraft: (values: Record<string, FixtureValues>, effects: LookEffect[]) => void;
  /** Add finished looks to the end of the list (drafted from the plan). */
  addLooks: (looks: Look[]) => void;
  /** Waiting for a MIDI note to learn: "go", "back", "blackout", "house" or
   *  "look:<id>". The next note pressed is saved for it. */
  midiLearn: string | null;
  setMidiLearn: (target: string | null) => void;
  /** A copy of a look, right after it, opened for editing. */
  duplicateLook: (id: string) => void;
  buildMode: "live" | "preview";
  setBuildMode: (m: "live" | "preview") => void;
  /** Build tells the store it's open, for Live's from-black stage. */
  setBuildOpen: (open: boolean) => void;
  /** In Preview only: the look being built, as it would go out. */
  previewFrame: number[] | null;
  /** A service is on now (Planning Center live, or inside a service time). */
  inService: boolean;
  saveLook: (fields: Pick<Look, "name" | "category" | "fade" | "trigger" | "then" | "cues" | "cueClock" | "ownColours">) => Look | null;
  /** A look about to follow on by itself, and when. */
  followOn: { lookId: string; at: number } | null;
  /** A sequence playing: the look that started it, the cue it's on (-1 =
   *  before the first) and its clock in seconds. */
  sequence: { ownerId: string; idx: number; t: number; clock: CueClock } | null;
  stopSequence: () => void;
  /** Effects in the look being built, running live on stage. */
  editEffects: LookEffect[];
  setEditEffects: (fx: LookEffect[]) => void;
  cancelEdit: () => void;
  deleteLook: (id: string) => void;
  deleteLooks: (ids: string[]) => void;
  moveLook: (id: string, by: -1 | 1) => void;

  // Aim points and mounting
  /** Save where these lights point now (from the programmer) as an aim point. */
  teachAim: (name: string, ids: string[]) => Aim | null;
  /** Re-aim an aim point to where these lights point now. */
  reaim: (aimId: string, ids: string[]) => void;
  deleteAim: (aimId: string) => void;
  setMount: (ids: string[], patch: Partial<Mount>) => void;

  // Setup
  /** `keepUniverses`: each light stays in its own universe instead of
   *  everything fitting into universe 1. */
  importList: (text: string, keepUniverses?: boolean) => ImportResult & { unknown: UnknownType[] };
  /** The same from rows any importer made (a Vista show, a patch list).
   *  `from` names the source for the backup copy ("the Vista show"). */
  importRows: (rows: PatchRow[], keepUniverses?: boolean, from?: string) => ImportResult & { unknown: UnknownType[] };
  /** Move lights to new addresses (the patch map). One undo step. */
  repatch: (moves: { id: string; universe: number; address: number }[], label?: string) => void;
  /** Rename one light. */
  renameLight: (id: string, name: string) => void;
  /** Keep a profile from the fixture libraries in this show. */
  addProfile: (p: FixtureProfile) => void;
  /** Add `count` of a light from the next free address (or `start`). */
  addLights: (o: { profile: FixtureProfile; mode: string; count: number; start: number; name: string; universe?: number }) => PatchedFixture[];
  removeLights: (ids: string[]) => void;
  /** Lights the patch list named but ProDeck didn't know: use this profile. */
  adoptProfile: (ids: string[], profile: FixtureProfile, mode: string) => void;
  /** Place lights on the room plan (null takes them off it). */
  setPlan: (positions: Record<string, { x: number; y: number } | null>) => void;
  /** Which way these lights' fronts face, in degrees (0 the room). */
  setTurn: (ids: string[], turn: number) => void;
  updateRoom: (fn: (r: Room) => Room) => void;
  /** Bring the room layout across from a Lightkey project file. */
  importLightkey: (file: ArrayBuffer) => { placed: number; parked: number; missing: string[] };
  /** A Lightkey project's cues and looks, for picking which to bring in. */
  readLightkeyLooks: (file: ArrayBuffer) => LightkeyLook[];
  addLightkeyLooks: (found: LightkeyLook[]) => number;

  /** Take back the last change to the looks (and a few others). */
  undo: () => void;
  /** What Undo would take back ("deleting 3 looks"), or null. */
  undoLabel: string | null;
  /** Keep a copy of the whole setup on this computer before a big change. */
  saveCopy: (label: string) => Promise<void>;
  /** Put these looks in a theme's colours. */
  recolour: (ids: string[], theme: Theme) => number;
  /** Setup's light test: just this light on (at `level`), or none. */
  testLight: (id: string | null, level?: number) => void;
  /** What the lights would show for these values, for previews. */
  frameOf: (values: Record<string, FixtureValues>) => number[];

  /** The stage's colours following ProPresenter's screens. */
  screen: { on: boolean; colours: RGB[]; status: "off" | "waiting" | "ok" | "error"; error: string };
  setScreenOn: (on: boolean) => void;
  /** The starter looks for this rig, added to the end of the list. */
  addStarterLooks: (colours?: StarterColours) => number;
  /** The hazer's and lights' hours on this computer. */
  usage: Usage;
  /** How full the hazer's tank probably is, 0 to 1, or null when its size isn't set. */
  tankLeft: number | null;
  markHazerFilled: () => void;
  /** How a light's beams look (its type's setting, else the default). */
  beamFor: (f: PatchedFixture) => BeamShape;
  /** Set (or with null, forget) how a light type's beams look. */
  setBeam: (profileId: string, shape: Partial<BeamShape> | null) => void;
}

const Ctx = createContext<LightingStore | null>(null);

export function LightingProvider({ children }: { children: ReactNode }) {
  const [show, setShow] = useState<Show>(emptyShow);
  // Lights a church brought in from the fixture libraries, known everywhere.
  setShowProfiles(show.profiles);
  const [loaded, setLoaded] = useState(false);
  const [snapshot, setSnapshot] = useState<LightingSnapshot | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [houseUp, setHouseUp] = useState(false);
  const [follow, setFollow] = useState(true);
  const [allLights, setAllLights] = useState(1);
  const [blackout, setBlackout] = useState(false);
  /** Counts every change sent to the stage, so a colour glide from the
   *  screens stops the moment anything else changes the lights. */
  const glide = useRef(0);
  const [hazeManual, setHazeManualState] = useState<{ on: boolean; since: number } | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setViewState] = useState<"room" | "stage">(() => {
    try {
      return localStorage.getItem("lx-view") === "stage" ? "stage" : "room";
    } catch {
      return "room";
    }
  });
  const setView = (v: "room" | "stage") => {
    setViewState(v);
    try {
      localStorage.setItem("lx-view", v);
    } catch {
      /* private window */
    }
  };
  const [programmer, setProgrammer] = useState<Record<string, FixtureValues>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  // Build's stage mode: Live shows only the look being built, from black;
  // Preview only leaves the stage alone and draws the look on screen.
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildMode, setBuildModeState] = useState<"live" | "preview">(() => {
    try {
      return localStorage.getItem("lx-build-mode") === "preview" ? "preview" : "live";
    } catch {
      return "live";
    }
  });
  const setBuildMode = (m: "live" | "preview") => {
    setBuildModeState(m);
    try {
      localStorage.setItem("lx-build-mode", m);
    } catch {
      /* private window */
    }
  };
  const previewing = buildOpen && buildMode === "preview";
  const [editEffects, setEditEffects] = useState<LookEffect[]>([]);
  const [taps, setTaps] = useState<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const showRef = useRef(show);
  showRef.current = show;

  // Undo: what the last few changes replaced, newest last. Each keeps only
  // the parts of the show it changed, so taking back a deleted look doesn't
  // also take back an area slider moved since.
  const [undoStack, setUndoStack] = useState<{ label: string; before: Partial<Show>; at: number }[]>([]);
  const remember = (label: string, keys: (keyof Show)[] = ["looks"]) => {
    const cur = showRef.current;
    const before = Object.fromEntries(keys.map((k) => [k, cur[k]])) as Partial<Show>;
    setUndoStack((st) => {
      const last = st[st.length - 1];
      // The steps of one change (typing, nudging) are one Undo.
      if (last && last.label === label && Date.now() - last.at < 2000) return st;
      return [...st.slice(-29), { label, before, at: Date.now() }];
    });
  };
  // Copies on disk before big changes, so they can be put back even after
  // a restart (Setup, Backup lists them).
  const loadedRef = useRef(false);
  loadedRef.current = loaded;
  const saveCopy = async (label: string) => {
    if (IS_WEB || !loadedRef.current) return;
    await lightingCopySave(label, JSON.stringify(showRef.current)).catch(() => {});
  };

  // Load once. A file that won't read keeps the empty show in memory and is
  // never saved over (loaded stays false), so nothing on disk is lost.
  useEffect(() => {
    if (IS_WEB) return;
    loadLighting()
      .then((raw) => {
        const read = readShow(raw);
        setShow(read);
        setLoaded(true);
        // A copy at the start of each day, whatever changes after.
        if (read.fixtures.length || read.looks.length)
          lightingCopies()
            .then((cs) => {
              if (!cs.length || Date.now() / 1000 - cs[0].at > 20 * 3600) return lightingCopySave(tr("Start of the day"), JSON.stringify(read));
            })
            .catch(() => {});
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => saveLighting(show).catch(() => {}), 600);
    return () => clearTimeout(t);
  }, [show, loaded]);

  const byId = useMemo(() => new Map(show.fixtures.map((f) => [f.id, f])), [show.fixtures]);
  const toChannels = (vals: Record<string, FixtureValues>, bare: "white" | "keep" = "white"): [number, number][] => {
    const out: [number, number][] = [];
    for (const [id, v] of Object.entries(vals)) {
      const f = byId.get(id);
      const m = f && modeOf(f);
      if (f && m) out.push(...channelsFor(f, m, resolveAim(v, id, showRef.current.aims), bare));
    }
    return out;
  };

  // The engine learns the patch: defaults, what the masters scale, what snaps.
  useEffect(() => {
    if (IS_WEB) return;
    const info = patchInfo(show.fixtures, modeOf);
    const snap: number[] = [];
    for (const f of show.fixtures) {
      modeOf(f)?.channels.forEach((c, i) => {
        if (["colorWheel", "colorMacro", "gobo", "gobo2", "prism", "effect", "control", "shutter", "strobe"].includes(c.attr)) snap.push(firstChannel(f) + i);
      });
    }
    lightingSetPatch({ ...info, snap }).catch(() => {});
  }, [show.fixtures]);

  // Area sliders: each area's intensity channels at its level.
  useEffect(() => {
    if (IS_WEB) return;
    const { intensity } = patchInfo(show.fixtures, modeOf);
    const isI = new Set(intensity);
    const scale: [number, number][] = [];
    for (const a of show.areas) {
      for (const id of a.fixtureIds) {
        const f = byId.get(id);
        const m = f && modeOf(f);
        if (!f || !m) continue;
        m.channels.forEach((_, i) => isI.has(firstChannel(f) + i) && scale.push([firstChannel(f) + i, a.level]));
      }
    }
    lightingSetScale(scale).catch(() => {});
  }, [show.areas, show.fixtures, byId]);

  useEffect(() => {
    if (IS_WEB) return;
    lightingSetMaster(allLights, blackout).catch(() => {});
  }, [allLights, blackout]);

  useEffect(() => {
    if (IS_WEB) return;
    lightingSetQuit(show.quitDark).catch(() => {});
  }, [show.quitDark]);

  const hasRig = show.fixtures.length > 0;
  useEffect(() => {
    if (IS_WEB) return;
    // No lights added yet: leave any DMX box alone. Another lighting app on
    // this computer may be using it, and opening it would black out its show.
    lightingSetOutputs(show.output.usb && hasRig, show.output.net).catch(() => {});
  }, [show.output, hasRig]);

  // Build: the programmer sits over the stage while editing.
  const progFrame = useRef(0);
  useEffect(() => {
    if (IS_WEB) return;
    cancelAnimationFrame(progFrame.current);
    progFrame.current = requestAnimationFrame(() => lightingSetProgrammer(previewing ? [] : toChannels(programmer)).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programmer, byId, previewing]);
  // Setup's light test shows one light at a time, from black, like Build's Live.
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (IS_WEB) return;
    lightingSetSolo(testing || (buildOpen && buildMode === "live")).catch(() => {});
  }, [buildOpen, buildMode, testing]);

  // The schedule and the hazer, checked every 10 seconds.
  useEffect(() => {
    const iv = setInterval(() => setTick((n) => n + 1), 10_000);
    return () => clearInterval(iv);
  }, []);
  const pco = usePco();
  const planMs = pco.items.filter((i) => i.type !== "header").reduce((n, i) => n + (i.length || 0) * 1000, 0) || 75 * 60_000;
  const now = Date.now();
  // Planning Center's service times, and the church's own weekly ones.
  const services = allServices(
    pco.serviceTimes.filter((t) => t.ts).map((t) => ({ start: t.ts, end: t.ts + planMs })),
    show.serviceTimes,
    now,
  );
  const hazers = show.fixtures.filter((f) => kindOf(f) === "haze");
  const hazeRun = show.schedule.filter((x) => x.what.kind === "haze").map((x) => runningNow(x, services, now)).find(Boolean) ?? null;
  const hz = hazeNow(now, hazeRun, hazeManual);

  // Levels on the schedule hold their lights at least that bright while
  // they run; each is its own fader in the engine.
  const levelRuns = show.schedule.filter((x) => x.what.kind === "level" && runningNow(x, services, now));
  const levelKey = levelRuns.map((x) => `${x.id}:${(x.what as { level: number }).level}:${(x.what as { target: string }).target}`).join("|");
  const schedFaders = useRef(new Set<string>());
  useEffect(() => {
    if (IS_WEB || !loaded) return;
    const want = new Set<string>();
    for (const item of levelRuns) {
      if (item.what.kind !== "level") continue;
      const ids = targetFixtures(showRef.current, item.what.target);
      const vals: Record<string, FixtureValues> = {};
      for (const id of ids) vals[id] = { intensity: item.what.level };
      const id = `sched:${item.id}`;
      want.add(id);
      lightingSetPlayback(id, 1, toChannels(vals, "keep")).catch(() => {});
    }
    for (const id of schedFaders.current) if (!want.has(id)) lightingRemovePlayback(id).catch(() => {});
    schedFaders.current = want;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelKey, loaded, show.areas, show.groups]);

  // Looks and all off on the schedule: each fires once when its time comes.
  const lastCheck = useRef(Date.now() - 60_000);
  const [skipped, setSkipped] = useState<{ id: string; at: number } | null>(null);
  useEffect(() => {
    if (IS_WEB || !loaded) return;
    const from = lastCheck.current, to = Date.now();
    lastCheck.current = to;
    const busy = Object.keys(programmer).length > 0 || editingId !== null || to - lastByHand.current < 15 * 60_000;
    for (const item of showRef.current.schedule) {
      if (!firedBetween(item, services, from, to)) continue;
      if (item.skipIfBusy && busy) {
        setSkipped({ id: item.id, at: to });
        continue;
      }
      if (item.what.kind === "look") go(item.what.lookId, "auto");
      if (item.what.kind === "off") {
        cancelFollowOn();
        setSequence(null);
        setCurrentId(null);
        setHouseUp(false);
        glide.current++;
        lightingGo([], 3).catch(() => {});
        sendLookEffects(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, loaded]);
  useEffect(() => {
    if (IS_WEB) return;
    const vals: Record<string, FixtureValues> = {};
    for (const f of hazers) {
      const m = modeOf(f);
      if (!m) continue;
      const raw: Record<number, number> = {};
      m.channels.forEach((c, i) => {
        if (c.attr === "haze" || c.attr === "fog") raw[i + 1] = hazeValue(c, hz.on, show.haze.level);
        if (c.attr === "fan") raw[i + 1] = hz.on ? 128 : 0;
      });
      vals[f.id] = { raw };
    }
    lightingSetPlayback("haze", 1, toChannels(vals)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hz.on, show.haze.level, hazers.map((f) => f.id).join(","), tick]);

  // What's going out: ten times a second while a view shows it.
  const [watching, setWatching] = useState(0);
  useEffect(() => {
    if (IS_WEB) return;
    let alive = true;
    const get = () => lightingState().then((s) => alive && setSnapshot(s)).catch(() => {});
    get();
    const iv = setInterval(get, watching > 0 ? 100 : 3000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [watching]);

  // Tempo for effects: tapped beats the tracks rig's MIDI clock, which
  // beats the beats heard on the desk's feed (the click, else the kick
  // drum), which beat the song's tempo in the plan, which beats the default.
  const [clockBpm, setClockBpm] = useState<{ bpm: number; at: number } | null>(null);
  const clockLive = clockBpm && now - clockBpm.at < 5000 ? clockBpm.bpm : null;
  const beatsRef = useRef<{ click: number[]; band: number[] }>({ click: [], band: [] });
  const [beatBpm, setBeatBpm] = useState<{ bpm: number; from: "click" | "band"; at: number } | null>(null);
  const beatLive = beatBpm && now - beatBpm.at < 6000 ? beatBpm : null;
  const songBpm = pco.items.find((i) => i.id === pco.liveItemId)?.bpm;
  const tempo = tapBpm
    ? { bpm: tapBpm, from: "tap" as const }
    : clockLive
      ? { bpm: Math.round(clockLive), from: "clock" as const }
      : beatLive
        ? { bpm: beatLive.bpm, from: beatLive.from }
        : songBpm
          ? { bpm: songBpm, from: "song" as const }
          : { bpm: 72, from: "default" as const };
  // Lights taken out of the playing look's effects, until the next look.
  const [effectsOff, setEffectsOff] = useState<string[]>([]);
  const sendLookEffects = (look: Look | null | undefined, off: string[] = []) => {
    if (IS_WEB) return;
    lightingSetEffects("look:", look ? toEngine(withoutLights(look.effects, off), byId, modeOf, tempo.bpm, "look:") : []).catch(() => {});
  };
  // The playing look's effects follow its saved list and the tempo. While
  // that same look is open in Build, Build's copy runs instead, so taking an
  // effect out there takes it off the stage. Stopped stays stopped until
  // the next look plays.
  const [effectsStopped, setEffectsStopped] = useState(false);
  const liveLook = show.looks.find((l) => l.id === currentId);
  useEffect(() => {
    sendLookEffects(effectsStopped || (editingId && editingId === currentId) ? null : liveLook, effectsOff);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tempo.bpm, liveLook, editingId, currentId, effectsStopped, effectsOff]);
  // Build's effects preview live on stage.
  useEffect(() => {
    if (IS_WEB) return;
    lightingSetEffects("edit:", previewing ? [] : toEngine(editEffects, byId, modeOf, tempo.bpm, "edit:")).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editEffects, byId, tempo.bpm, previewing]);

  const setFor = (ids: string[], v: FixtureValues) =>
    setProgrammer((p) => {
      const n = { ...p };
      for (const id of ids) n[id] = { ...n[id], ...v, raw: { ...(n[id]?.raw ?? {}), ...(v.raw ?? {}) } };
      return n;
    });

  // When someone last played a look by hand: the schedule's "skip if
  // someone's running the lights" looks at this.
  const lastByHand = useRef(0);
  // Follow-on: a look with `then` plays the next one by itself. Any other
  // change to the stage cancels it.
  const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [followOn, setFollowOn] = useState<{ lookId: string; at: number } | null>(null);
  const cancelFollowOn = () => {
    if (followTimer.current) clearTimeout(followTimer.current);
    followTimer.current = null;
    setFollowOn(null);
  };
  const deleteLooks = (ids: string[]) => {
    const what = ids.length === 1 ? tr`deleting ${showRef.current.looks.find((l) => l.id === ids[0])?.name ?? tr("a look")}` : tr`deleting ${ids.length} looks`;
    void saveCopy(tr`Before ${what}`);
    remember(what);
    // Its slide cues (the Show tab) go with it.
    setShow((s) => ({ ...s, looks: removeLooks(s.looks, ids), slideCues: s.slideCues.filter((c) => !ids.includes(c.lookId)) }));
    if (editingId && ids.includes(editingId)) {
      setEditingId(null);
      setProgrammer({});
      setEditEffects([]);
    }
  };
  const armThen = (look: Look) => {
    if (!look.then) return;
    const target = look.then.lookId ?? nextLook(showRef.current.looks, look.id)?.id ?? null;
    // Only a sequence may start itself again (a loop, as Lightkey's do).
    if (!target || (target === look.id && !look.cues?.length)) return;
    const at = Date.now() + look.then.after * 1000;
    followTimer.current = setTimeout(() => goRef.current(target, "auto"), look.then.after * 1000);
    setFollowOn({ lookId: target, at });
  };
  const go = (lookId: string, by: "hand" | "auto" | "cue" = "hand", fadeOver?: number) => {
    const look = showRef.current.looks.find((l) => l.id === lookId);
    if (!look) return;
    cancelFollowOn();
    // A look with cues starts its sequence; any other look (not played by
    // the sequence itself) ends the one running.
    if (by !== "cue") setSequence(look.cues?.length && !IS_WEB ? { ownerId: look.id, idx: -1, t: 0, clock: look.cueClock ?? "look", startedAt: Date.now() } : null);
    // Then counts from the look starting; for a sequence, from its end
    // (armed by the sequence), and a look a cue plays never starts one.
    if (by !== "cue" && !look.cues?.length) armThen(look);
    if (by === "hand") lastByHand.current = Date.now();
    setCurrentId(lookId);
    setHouseUp(false);
    setBlackout(false);
    setEffectsStopped(false);
    setEffectsOff([]);
    glide.current++;
    if (!IS_WEB) lightingGo(toChannels(withScreen(look)), fadeOver ?? look.fade).catch(() => {});
    sendLookEffects(look);
    log("look", look.name, by === "hand" ? "hand" : by === "cue" ? "sequence" : "auto");
    if (inServiceRef.current) for (const w of lookWarnings(look, frontLights(showRef.current))) log("warning", `${look.name}: ${w}`);
  };

  // The sequence clock: from when its look started, or the time of the
  // video or audio playing in ProPresenter. Each tick plays the cue whose
  // time has come, so jumping the media back or forward lands right too.
  const [sequence, setSequence] = useState<{ ownerId: string; idx: number; t: number; clock: CueClock; startedAt: number } | null>(null);
  const seqRef = useRef(sequence);
  seqRef.current = sequence;
  // The tracks rig's MIDI timecode: its last reading and when it came.
  const tcRef = useRef<{ t: number; at: number } | null>(null);
  const [timecode, setTimecode] = useState<number | null>(null);
  const lastTcLook = useRef<string | null>(null);
  const blackoutRef = useRef(blackout);
  blackoutRef.current = blackout;
  // The runner calls the latest go (fixtures, tempo), not the one from when
  // the sequence started.
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!sequence || IS_WEB) return;
    const layer = sequence.clock === "audio" ? "audio" : "presentation";
    // Media clock: follow the media that's playing when the sequence starts
    // (or starts within its first few seconds), and end when that media is
    // gone or has stopped for half a minute.
    let media: string | null = null;
    let stoppedSince: number | null = null;
    let ticks = 0;
    let busy = false;
    const end = (owner: Look | undefined) => {
      setSequence(null);
      if (owner) armThen(owner);
    };
    const timer = setInterval(async () => {
      const sq = seqRef.current;
      if (!sq || busy) return;
      const owner = showRef.current.looks.find((l) => l.id === sq.ownerId);
      if (!owner?.cues?.length) return setSequence(null);
      let t = (Date.now() - sq.startedAt) / 1000;
      if (sq.clock === "timecode") {
        // MIDI timecode: between its updates the clock runs on; held when
        // it pauses; over after half a minute without it.
        const tc = tcRef.current;
        const age = tc ? Date.now() - tc.at : Infinity;
        if (age > 30_000) return Date.now() - sq.startedAt > 30_000 ? end(owner) : undefined;
        if (age > 1000) return;
        t = tc!.t + age / 1000;
      } else if (sq.clock !== "look") {
        busy = true;
        try {
          if (ticks++ % 5 === 0 || media === null) {
            const cur = (await ppGet(`transport/${layer}/current`)) as { uuid?: string; is_playing?: boolean } | null;
            const f = followMedia({ media, stoppedSince }, cur, Date.now(), sq.startedAt);
            media = f.media;
            stoppedSince = f.stoppedSince;
            if (f.end) {
              busy = false;
              return end(owner);
            }
          }
          if (media === null) {
            busy = false;
            return;
          }
          const r = await ppGet(`transport/${layer}/time`);
          t = typeof r === "number" ? r : Number.NaN;
        } catch {
          t = Number.NaN;
        } finally {
          busy = false;
        }
        if (!Number.isFinite(t) || seqRef.current !== sq) return;
      }
      let idx = cueAt(owner.cues, t);
      if (idx !== sq.idx) {
        // In a blackout the cue waits; it plays when the blackout lifts.
        if (blackoutRef.current) idx = sq.idx;
        else if (idx < 0) goRef.current(owner.id, "cue");
        else goRef.current(owner.cues[idx].lookId, "cue", owner.cues[idx].fade);
      }
      const last = Math.max(...owner.cues.map((c) => c.at));
      // Counting from the look: done once the last cue has played.
      if (sq.clock === "look" && t > last + 1 && idx === cueAt(owner.cues, last)) return end(owner);
      if (idx !== sq.idx || Math.floor(t) !== Math.floor(sq.t)) setSequence({ ...sq, idx, t });
    }, 200);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequence?.ownerId, sequence?.startedAt]);

  // House up, everything else down: the room left the same way every time.
  const houseUpNow = (fade: number) => {
    cancelFollowOn();
    const house = new Set(showRef.current.areas.find((a) => a.id === "house")?.fixtureIds ?? []);
    const vals: Record<string, FixtureValues> = {};
    for (const f of showRef.current.fixtures) vals[f.id] = { intensity: house.has(f.id) ? 1 : 0 };
    setCurrentId(null);
    setSequence(null);
    setHouseUp(true);
    log("house", tr("House lights up"));
    setBlackout(false);
    glide.current++;
    if (!IS_WEB) lightingGo(toChannels(vals, "keep"), fade).catch(() => {});
    sendLookEffects(null);
  };

  // Come back as we were. ProDeck remembers what's on stage on this
  // computer; after a crash, an update or a restart it puts it back (if it
  // was in the last 12 hours) instead of leaving the room dark.
  const restored = useRef(false);
  useEffect(() => {
    if (IS_WEB || !loaded || restored.current) return;
    restored.current = true;
    let last: { lookId: string | null; houseUp: boolean; blackout: boolean; at: number } | null = null;
    try {
      last = JSON.parse(localStorage.getItem("lx-live") ?? "null");
    } catch {
      last = null;
    }
    if (!last || Date.now() - last.at > 12 * 60 * 60_000) return;
    const t = setTimeout(() => {
      if (last!.houseUp) houseUpNow(2);
      else if (last!.lookId && showRef.current.looks.some((l) => l.id === last!.lookId)) go(last!.lookId, "auto");
      if (last!.blackout) setBlackout(true);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  useEffect(() => {
    if (IS_WEB || !loaded || !restored.current) return;
    try {
      localStorage.setItem("lx-live", JSON.stringify({ lookId: currentId, houseUp, blackout, at: Date.now() }));
    } catch {
      /* private window */
    }
  }, [currentId, houseUp, blackout, loaded, tick]);

  // Follow the service: only looks linked to this item or slide play.
  const { status } = useProDeck();
  const proName = activePresentation(status).name;
  const proUuid = activePresentation(status).uuid;
  const proSlide = currentSlideIndex(status);
  const slides = useMemo(() => slidesForActivePresentation(status.activePresentation, currentTotalCues(status)), [status.activePresentation, status.slideIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveTitle = pco.items.find((i) => i.id === pco.liveItemId)?.title ?? null;
  const currentRef = useRef(currentId);
  currentRef.current = currentId;
  const followRef = useRef(follow);
  followRef.current = follow;
  // What ProPresenter is on, for code that runs a moment after a render.
  const proRef = useRef({ proName, proUuid, proSlide, slides });
  proRef.current = { proName, proUuid, proSlide, slides };
  // The look on stage came from a slide in this file (its notes, a look
  // dropped on it, a slide link). It holds when that file's Planning Center
  // item comes live, even after ProPresenter has moved on to the next file
  // of the same item (a sermon's title file, then its notes). Without this
  // the Sermon item's look replaced Sermon Lights minutes into the sermon.
  const slideHold = useRef<{ file: string; lookId: string } | null>(null);
  const lastItemTitle = useRef<string | null | undefined>(undefined);
  const catchingUp = pco.catchingUp;
  useEffect(() => {
    // "Follow ProPresenter" walks Planning Center Live one item at a time to
    // catch up, and every item it passes shows up as live for a moment. Only
    // where it lands counts: wait while it walks, then for the live item to
    // sit still.
    if (catchingUp) return;
    const t = setTimeout(() => {
      if (liveTitle === lastItemTitle.current) return;
      lastItemTitle.current = liveTitle;
      if (!followRef.current) return;
      const l = itemLookToPlay(showRef.current.looks, showRef.current.slideCues, liveTitle, currentRef.current, slideHold.current, proRef.current);
      if (l) goRef.current(l.id, "auto");
    }, ITEM_SETTLE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveTitle, catchingUp]);
  // A slide linked to a look plays it; otherwise entering a new slide group
  // (Verse, Chorus, Bridge) plays the look linked to that group, once.
  const liveGroup = proSlide !== null ? slides[proSlide]?.group ?? null : null;
  const lastGroup = useRef<string | null>(null);
  useEffect(() => {
    if (!followRef.current || !proName || proSlide === null) return;
    const key = liveGroup ? `${proName}|${groupKey(liveGroup)}` : null;
    // "lights: Sermon" in the slide's notes plays that look, on that slide.
    const asked = lightsCue(slides[proSlide]?.notes);
    if (asked) {
      const l = lookNamed(showRef.current.looks, asked);
      if (l) {
        lastGroup.current = key;
        slideHold.current = { file: proName, lookId: l.id };
        go(l.id, "auto");
        return;
      }
      log("warning", tr`A slide in ${proName} asks for a look called ${asked}, and there's no look by that name`);
    }
    // A look dropped on this slide in the Show tab.
    const cue = cueOnSlide(showRef.current.slideCues, proName, proUuid, proSlide, slides);
    const dropped = cue ? showRef.current.looks.find((l) => l.id === cue.lookId) : undefined;
    if (dropped) {
      lastGroup.current = key;
      slideHold.current = { file: proName, lookId: dropped.id };
      go(dropped.id, "auto");
      return;
    }
    const exact = showRef.current.looks.find((x) => x.trigger.kind === "pro" && onLinkedSlide(x.trigger, proName, proSlide, slides));
    if (exact) {
      lastGroup.current = key;
      slideHold.current = { file: proName, lookId: exact.id };
      go(exact.id, "auto");
      return;
    }
    if (!key || key === lastGroup.current) return;
    lastGroup.current = key;
    // This song's own look for the group wins over an every-song one; a
    // section with no look borrows one (a tag the chorus's, an intro the
    // song's own). A look already on stays as it is.
    const byGroup = lookForGroup(showRef.current.looks, proName, liveGroup!);
    if (byGroup && byGroup.id !== currentRef.current) go(byGroup.id, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proName, proSlide, liveGroup]);

  // The announcements layer: pre-service and walk-out loops often run there,
  // and moving through them never touches the slides layer above. A look put
  // on one of their slides plays too, but only while the slides layer is
  // empty or the loop went up after the slides layer last moved, so a loop
  // left running under the service can't pull the lights away from it.
  const annDeck = activeAnnouncementDeck(status);
  const annSlide = announcementSlideIndex(status);
  const annSlides = useMemo(() => slidesForActivePresentation((status.activeAnnouncement as { announcement?: unknown } | null)?.announcement ?? null), [status.activeAnnouncement]);
  const proMovedAt = useRef(0);
  const annUpAt = useRef(0);
  useEffect(() => {
    proMovedAt.current = Date.now();
  }, [proName, proSlide]);
  useEffect(() => {
    annUpAt.current = annDeck.uuid || annDeck.name ? Date.now() : 0;
  }, [annDeck.uuid, annDeck.name]);
  useEffect(() => {
    if (!followRef.current || !annDeck.name || annSlide === null) return;
    if (!announcementLeads(proRef.current.proSlide, annUpAt.current, proMovedAt.current)) return;
    const l = slideCueLook(showRef.current.looks, showRef.current.slideCues, annDeck.name, annDeck.uuid, annSlide, annSlides);
    // A loop comes round to the same slide again and again: once is enough.
    if (!l || l.id === currentRef.current) return;
    slideHold.current = { file: annDeck.name, lookId: l.id };
    go(l.id, "auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annDeck.name, annDeck.uuid, annSlide]);

  // Stream Deck (through Companion's /api/deck/lighting-* URLs) and MIDI
  // notes. Both act like a volunteer pressing the same button on Run.
  const [midiLearn, setMidiLearn] = useState<string | null>(null);
  const actRef = useRef<(what: string, n?: number, text?: string) => void>(() => {});
  actRef.current = (what, n = 0, text = "") => {
    const looks = showRef.current.looks;
    if (what === "go") {
      const nx = nextLook(looks, currentId);
      if (nx) go(nx.id);
    } else if (what === "back") {
      const p = prevLook(looks, currentId);
      if (p) go(p.id);
    } else if (what === "look") {
      // Numbered as Run shows them: a song's parts don't take numbers.
      const l = n > 0 ? lookOutline(looks)[n - 1]?.look : looks.find((x) => x.name.trim().toLowerCase() === text.trim().toLowerCase());
      if (l) go(l.id);
    } else if (what === "blackout") setBlackout((b) => !b);
    else if (what === "blackout-on") setBlackout(true);
    else if (what === "blackout-off") setBlackout(false);
    else if (what === "house") houseUpNow(3);
    else if (what === "haze-on") setHazeManualState({ on: true, since: Date.now() });
    else if (what === "haze-off") setHazeManualState({ on: false, since: Date.now() });
    else if (what === "stop-effects") setEffectsStopped(true);
    else if (what === "follow-on") setFollow(true);
    else if (what === "follow-off") setFollow(false);
  };
  const learnRef = useRef(midiLearn);
  learnRef.current = midiLearn;
  useEffect(() => {
    if (IS_WEB) return;
    const offs = [
      on<{ action: string; n: number; text: string }>("lighting:deck", (d) => actRef.current(d.action, d.n, d.text)),
      on<{ kind: string; channel: number; data1: number; data2: number }>("midi:message", (m) => {
        const learning = learnRef.current;
        if (m.kind === "cc") {
          const k = { channel: m.channel, cc: m.data1 };
          if (learning?.startsWith("fader:")) {
            setMidiLearn(null);
            setShow((s) => ({ ...s, faders: learnFader(s.faders, learning.slice(6), k) }));
            return;
          }
          const target = faderFor(showRef.current.faders, k);
          if (!target) return;
          const level = faderLevel(m.data2);
          if (target === "all") setAllLights(level);
          else if (target === "haze") setShow((s) => ({ ...s, haze: { ...s.haze, level } }));
          else if (target.startsWith("area:")) setShow((s) => ({ ...s, areas: s.areas.map((a) => (a.id === target.slice(5) ? { ...a, level } : a)) }));
          return;
        }
        if (m.kind !== "note_on") return;
        const key: MidiKey = { channel: m.channel, note: m.data1 };
        if (learning?.startsWith("fader:")) return;
        if (learning) {
          setMidiLearn(null);
          setShow((s) =>
            learning.startsWith("look:")
              ? { ...s, looks: s.looks.map((l) => (l.id === learning.slice(5) ? { ...l, midi: key } : l)) }
              : { ...s, midi: { ...s.midi, [learning]: key } },
          );
          return;
        }
        const sm = showRef.current.midi;
        if (sameMidi(sm.go, key)) return actRef.current("go");
        if (sameMidi(sm.back, key)) return actRef.current("back");
        if (sameMidi(sm.blackout, key)) return actRef.current("blackout");
        if (sameMidi(sm.house, key)) return actRef.current("house");
        const l = showRef.current.looks.find((x) => sameMidi(x.midi, key));
        if (l) go(l.id, "auto");
      }),
      on<{ t?: number }>("follow:beat", (b) => heardBeat("click", typeof b?.t === "number" ? b.t : Date.now())),
      on<{ t?: number }>("lighting:beat", (b) => heardBeat("band", typeof b?.t === "number" ? b.t : Date.now())),
      on<number>("midi:tempo", (bpm) => setClockBpm((p) => (p && Math.abs(p.bpm - bpm) < 0.5 && Date.now() - p.at < 2000 ? p : { bpm, at: Date.now() }))),
      on<boolean>("midi:transport", (playing) => {
        if (!playing) setClockBpm(null);
      }),
      on<number>("midi:timecode", (t) => {
        tcRef.current = { t, at: Date.now() };
        setTimecode((p) => (p !== null && Math.floor(p) === Math.floor(t) ? p : t));
        // Timecode reaching a sequence's span starts it, once on the way in.
        const l = timecodeLook(showRef.current.looks, t);
        const entering = !!l && l.id !== lastTcLook.current;
        lastTcLook.current = l?.id ?? null;
        if (entering && followRef.current && seqRef.current?.ownerId !== l!.id) goRef.current(l!.id, "auto");
      }),
    ];
    return () => offs.forEach((u) => u.then((fn) => fn()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // What Stream Deck keys show: the look on stage, blackout, haze.
  useEffect(() => {
    if (IS_WEB) return;
    const look = show.looks.find((l) => l.id === currentId);
    const outline = lookOutline(show.looks);
    const idx = outline.findIndex((o) => o.look.id === currentId || o.parts.some((p) => p.id === currentId));
    lightingSetDeckState({
      look: look?.name ?? (houseUp ? tr("House up") : ""),
      number: idx >= 0 ? idx + 1 : 0,
      next: nextLook(show.looks, currentId)?.name ?? "",
      blackout,
      haze: hz.on,
      follow,
      looks: outline.map((o) => o.look.name),
    }).catch(() => {});
  }, [currentId, houseUp, blackout, hz.on, follow, show.looks]);

  // ---- The lighting log (Analytics shows it after a service) ----
  const logRef = useRef<LogEntry[]>([]);
  const logSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (IS_WEB) return;
    try {
      logRef.current = readLog(localStorage.getItem("lx-log"));
    } catch {
      logRef.current = [];
    }
  }, []);
  const log = (kind: LogKind, text: string, by?: string) => {
    if (IS_WEB) return;
    logRef.current = addEntry(logRef.current, { at: Date.now(), kind, text, ...(by ? { by } : {}) });
    if (logSave.current) clearTimeout(logSave.current);
    logSave.current = setTimeout(() => {
      try {
        localStorage.setItem("lx-log", JSON.stringify(logRef.current));
      } catch {
        /* storage full or blocked: the log is a nicety */
      }
    }, 1500);
  };
  const inServiceNow = !!pco.liveItemId || services.some((x) => now >= x.start - 30 * 60_000 && now < x.end);
  const inServiceRef = useRef(inServiceNow);
  inServiceRef.current = inServiceNow;
  const firstLog = useRef(true);
  useEffect(() => {
    if (firstLog.current) return;
    log("blackout", blackout ? "Blackout" : tr("Blackout off"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blackout]);
  useEffect(() => {
    if (firstLog.current) return;
    log("haze", hz.on ? "on" : "off");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hz.on]);
  // Changes by hand on Run: area sliders and live changes, once they settle.
  const areaKey = show.areas.map((a) => `${a.id}:${a.level}`).join("|");
  const lastAreas = useRef<Record<string, number>>({});
  useEffect(() => {
    const t = setTimeout(() => {
      const prev = lastAreas.current;
      const nowLv: Record<string, number> = {};
      for (const a of showRef.current.areas) {
        nowLv[a.id] = a.level;
        if (!firstLog.current && prev[a.id] !== undefined && Math.abs(prev[a.id] - a.level) >= 0.05) log("hand", tr`${a.name} at ${Math.round(a.level * 100)}%`);
      }
      lastAreas.current = nowLv;
    }, 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey]);
  const liveCount = buildOpen || editingId ? 0 : Object.keys(programmer).length;
  useEffect(() => {
    if (firstLog.current || !liveCount) return;
    const t = setTimeout(() => log("hand", tr`Changed ${liveCount === 1 ? tr("a light") : tr`${liveCount} lights`} by hand`), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveCount]);
  useEffect(() => {
    if (loaded) setTimeout(() => (firstLog.current = false), 4000);
  }, [loaded]);

  // ---- Beats heard on the desk's feed ----
  function heardBeat(from: "click" | "band", t: number) {
    const b = beatsRef.current;
    // The click wins: a kick drum is only listened to without one.
    if (from === "band" && b.click.length && t - b.click[b.click.length - 1] < 5000) return;
    b[from] = keepBeats(b[from], t);
    const bpm = beatTempo(b[from], t);
    if (bpm) setBeatBpm((p) => (p && p.from === from && Math.abs(p.bpm - bpm) < 1 && Date.now() - p.at < 2000 ? p : { bpm, from, at: Date.now() }));
  }

  // ---- The screens' colours ----
  const [screenOn, setScreenOnState] = useState(() => {
    try {
      return localStorage.getItem("lx-screen") === "on";
    } catch {
      return false;
    }
  });
  const [screenCols, setScreenCols] = useState<RGB[]>([]);
  const [screenStatus, setScreenStatus] = useState<{ status: "off" | "waiting" | "ok" | "error"; error: string }>({ status: "off", error: "" });
  const screenActive = screenOn && !!show.screen.source && !IS_WEB;
  const screenIds = useMemo(() => screenFollowers(show.screen, show.fixtures, show.areas, frontLights(show)), [show.fixtures, show.areas, show.groups, show.screen]);
  const screenRef = useRef<{ cols: RGB[]; ids: string[] }>({ cols: [], ids: [] });
  screenRef.current = { cols: screenActive ? screenCols : [], ids: screenIds };
  function withScreen(look: Look, cols: RGB[] = screenRef.current.cols): Record<string, FixtureValues> {
    const sc = screenRef.current;
    const vals = look.ownColours || !cols.length ? look.values : withScreenColours(look.values, cols, sc.ids);
    return withSetColours(vals, showRef.current.setColours);
  }
  useEffect(() => {
    if (!screenActive) {
      setScreenCols([]);
      setScreenStatus({ status: "off", error: "" });
      return;
    }
    const source = show.screen.source;
    let alive = true;
    let port = 0;
    let busy = false;
    let pending: { cols: RGB[]; n: number } | null = null;
    let current: RGB[] = [];
    // When a picture last came, and when we last asked NDI for the source.
    // The receiver gives up if the source isn't on the network when it
    // starts (a renamed NDI output, or ProPresenter restarting), and this
    // used to sit on "Looking for the screens" for good.
    let lastFrame = Date.now();
    let asked = 0;
    // Asked again only once the receiver itself has gone (its port stops
    // answering): asking a live one adds a viewer that's never stopped.
    let gone = false;
    setScreenStatus({ status: "waiting", error: "" });
    const ask = () => {
      asked = Date.now();
      ndiStart(source)
        .then((p) => {
          port = p;
          gone = false;
        })
        .catch((e) => alive && setScreenStatus({ status: "error", error: String(e) }));
    };
    ask();
    const iv = setInterval(async () => {
      if (busy) return;
      const quiet = Date.now() - lastFrame;
      if (quiet > 8000) {
        setScreenStatus((st) =>
          st.status === "error" && st.error.includes(`"${source}"`) ? st : { status: "error", error: tr`Can't find the screen "${source}" on the network. Check ProPresenter's NDI output is on, or pick the screen again in Setup, Connections.` },
        );
        if ((gone || !port) && Date.now() - asked > 10_000) ask();
      }
      if (!port) return;
      busy = true;
      try {
        const r = await fetch(`http://127.0.0.1:${port}/frame.jpg`, { cache: "no-store" }).catch((e) => {
          gone = true;
          throw e;
        });
        if (!r.ok) throw new Error(tr("no picture yet"));
        const bmp = await createImageBitmap(await r.blob(), { resizeWidth: 48, resizeHeight: 27 });
        const c = new OffscreenCanvas(48, 27);
        const ctx = c.getContext("2d");
        if (!ctx) throw new Error("no canvas");
        ctx.drawImage(bmp, 0, 0);
        const cols = screenColours(ctx.getImageData(0, 0, 48, 27).data, 48, 27);
        if (!alive) return;
        lastFrame = Date.now();
        setScreenStatus((st) => (st.status === "ok" ? st : { status: "ok", error: "" }));
        // A new colour has to hold for two looks in a row: slide
        // transitions and flashes don't move the stage. Going back to the
        // look's own colours waits longer (about two seconds), so a dark
        // moment in a moving background doesn't flicker the stage.
        if (!screenChanged(current, cols)) pending = null;
        else if (pending && !screenChanged(pending.cols, cols)) {
          if (++pending.n >= (cols.length ? 2 : 4)) {
            current = cols;
            pending = null;
            setScreenCols(cols);
          }
        } else pending = { cols, n: 1 };
      } catch {
        /* the next frame will do */
      } finally {
        busy = false;
      }
    }, 500);
    return () => {
      alive = false;
      clearInterval(iv);
      ndiStop(source).catch(() => {});
    };
  }, [screenActive, show.screen.source]);
  // A new screen colour (or turning it off) recolours the look on stage.
  // A changed set colour (Setup) does the same.
  const screenKey = `${screenActive ? screenCols.map((c) => `${c.r},${c.g},${c.b}`).join("|") : "off"}#${JSON.stringify(show.setColours)}`;
  const firstScreen = useRef(true);
  // The screen colours on stage now, to glide from.
  const shownCols = useRef<RGB[]>([]);
  useEffect(() => {
    const was = shownCols.current;
    shownCols.current = screenRef.current.cols;
    if (firstScreen.current) {
      firstScreen.current = false;
      return;
    }
    if (IS_WEB || blackout || houseUp || !currentId) return;
    const look = showRef.current.looks.find((l) => l.id === currentId);
    if (!look) return;
    const secs = showRef.current.screen.fade;
    const to = withScreen(look);
    const run = ++glide.current;
    if (secs < 0.3) {
      lightingGo(toChannels(to), secs).catch(() => {});
      return;
    }
    // Glide round the colour wheel, eased, a small step at a time (the
    // engine fades each step straight, so the steps join up smoothly).
    const from = withScreen(look, was);
    const ids = screenRef.current.ids;
    // Each step fades over the time the last one took: if macOS slows the
    // timer (a hidden window), the steps still run into each other.
    const t0 = performance.now();
    const STEP = 80;
    let last = t0;
    const tick = () => {
      if (glide.current !== run) return;
      const now = performance.now();
      const t = Math.min(1, (now - t0) / (secs * 1000));
      const over = Math.min(1, Math.max(STEP, now - last) / 1000);
      last = now;
      lightingGo(toChannels(t < 1 ? blendValues(from, to, ids, easeInOut(t)) : to), over).catch(() => {});
      if (t < 1) setTimeout(tick, STEP);
    };
    tick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);

  // ---- Hours: the hazer's tank and each light ----
  const [usage, setUsage] = useState<Usage>(() => {
    try {
      return readUsage(localStorage.getItem("lx-usage"));
    } catch {
      return readUsage(null);
    }
  });
  const usageRef = useRef(usage);
  usageRef.current = usage;
  const hazeOnRef = useRef(hz.on);
  hazeOnRef.current = hz.on;
  const snapRef = useRef(snapshot);
  snapRef.current = snapshot;
  useEffect(() => {
    if (IS_WEB) return;
    const iv = setInterval(() => {
      const frame = snapRef.current?.frame ?? [];
      const { intensity } = patchInfo(showRef.current.fixtures, modeOf);
      const isI = new Set(intensity);
      const lit: string[] = [];
      for (const f of showRef.current.fixtures) {
        const m = modeOf(f);
        if (!m) continue;
        const first = firstChannel(f);
        if (m.channels.some((_, i) => isI.has(first + i) && (frame[first + i - 1] ?? 0) > 12)) lit.push(f.id);
      }
      const next = countUsage(usageRef.current, 60, hazeOnRef.current, lit);
      setUsage(next);
      try {
        localStorage.setItem("lx-usage", JSON.stringify(next));
      } catch {
        /* blocked storage: hours are a nicety */
      }
    }, 60_000);
    return () => clearInterval(iv);
  }, []);

  const store: LightingStore = {
    show,
    updateShow: (fn, label, keys) => {
      if (label) remember(label, keys ?? (Object.keys(showRef.current) as (keyof Show)[]));
      setShow((s) => fn(s));
    },
    snapshot,
    watchOutput: () => {
      setWatching((n) => n + 1);
      return () => setWatching((n) => n - 1);
    },

    currentId,
    houseUp,
    go: (id) => go(id),
    goNext: () => {
      const n = nextLook(showRef.current.looks, currentId);
      if (n) go(n.id);
    },
    goBack: () => {
      const p = prevLook(showRef.current.looks, currentId);
      if (p) go(p.id);
    },
    follow,
    setFollow,
    allLights,
    setAllLights,
    setAreaLevel: (id, level) => setShow((s) => ({ ...s, areas: s.areas.map((a) => (a.id === id ? { ...a, level } : a)) })),
    blackout,
    setBlackout,
    serviceOver: () => {
      log("over", tr("Service over"));
      houseUpNow(3);
      setHazeManualState({ on: false, since: Date.now() });
    },
    haze: { ...hz, present: hazers.length > 0 },
    setHazeManual: (on) => setHazeManualState({ on, since: Date.now() }),
    tempo,
    timecode: tcRef.current && now - tcRef.current.at < 3000 ? timecode : null,
    tap: () => {
      const now = Date.now();
      const next = [...taps.filter((t) => now - t < 8000), now].slice(-6);
      setTaps(next);
      const bpm = tapTempo(next);
      if (bpm && bpm >= 40 && bpm <= 220) setTapBpm(bpm);
    },
    clearTap: () => {
      setTaps([]);
      setTapBpm(null);
    },

    unlocked: unlocked || !show.lockPin,
    unlock: (pin) => {
      const ok = !show.lockPin || pin === show.lockPin;
      if (ok) setUnlocked(true);
      return ok;
    },
    lock: () => setUnlocked(false),

    selected,
    followOn,
    sequence: sequence ? { ownerId: sequence.ownerId, idx: sequence.idx, t: sequence.t, clock: sequence.clock } : null,
    stopSequence: () => setSequence(null),
    services,
    scheduleNow: (() => {
      const running = show.schedule.flatMap((item) => {
        const r = runningNow(item, services, now);
        return r ? [{ item, end: r.end }] : [];
      });
      const next = show.schedule
        .map((item) => ({ item, at: nextStart(item, services, now) }))
        .filter((x): x is { item: ScheduleItem; at: number } => x.at !== null)
        .sort((a, b) => a.at - b.at)[0] ?? null;
      return { running, next, skipped };
    })(),
    effectsRunning: effectsStopped || !liveLook ? [] : [...new Set(withoutLights(liveLook.effects, effectsOff).map((e) => e.kind))].map((k) => EFFECTS.find((x) => x.kind === k)?.name ?? k),
    stopEffects: () => setEffectsStopped(true),
    effectLights: effectsStopped || !liveLook ? [] : [...new Set(withoutLights(liveLook.effects, effectsOff).flatMap((e) => e.fixtureIds))],
    stopEffectsFor: (ids) => setEffectsOff((off) => [...new Set([...off, ...ids])]),
    view: show.fixtures.some((f) => f.plan) ? view : "stage",
    setView,
    setSelected,
    programmer,
    setForSelected: (v) => setFor(selected, v),
    setFor,
    setHighlight: (ids) =>
      setProgrammer(
        Object.fromEntries(
          ids.map((id) => {
            const f = byId.get(id);
            const v: FixtureValues = { intensity: 1, color: { r: 255, g: 255, b: 255 } };
            if (f && moves(f)) Object.assign(v, aimToDmx(f.mount, { yaw: 0, tilt: 0 }));
            return [id, v];
          }),
        ),
      ),
    editingId,
    midiLearn,
    setMidiLearn,
    loadDraft: (values, effects) => {
      setSelected([]);
      setProgrammer(JSON.parse(JSON.stringify(values)));
      setEditEffects(effects.map((e) => ({ ...e })));
    },
    addLooks: (looks) => {
      if (looks.length >= 3) void saveCopy(tr`Before adding ${looks.length} looks`);
      remember(looks.length === 1 ? tr`adding ${looks[0].name}` : tr`adding ${looks.length} looks`);
      setShow((s) => ({ ...s, looks: [...s.looks, ...looks] }));
    },
    duplicateLook: (id) => {
      const src = showRef.current.looks.find((l) => l.id === id);
      if (!src) return;
      remember(tr`copying ${src.name}`);
      // The copy fires only when tapped. A copy of a song's own look stands
      // alone (a song has one); a copy of a part stays in the song.
      const { song: _s, section: _p, ...plain } = JSON.parse(JSON.stringify(src)) as Look;
      const copy: Look = { ...(src.section ? { ...plain, song: src.song, section: tr`${src.section} copy` } : plain), id: `look${Date.now()}`, name: tr`${src.name} copy`, trigger: { kind: "tap" } };
      setShow((s) => {
        const i = s.looks.findIndex((l) => l.id === id);
        const looks = [...s.looks];
        looks.splice(i + 1, 0, copy);
        return { ...s, looks };
      });
      setEditingId(copy.id);
      setSelected([]);
      setProgrammer(JSON.parse(JSON.stringify(copy.values)));
      setEditEffects(copy.effects.map((e) => ({ ...e })));
    },
    buildMode,
    setBuildMode,
    setBuildOpen,
    previewFrame: previewing
      ? (() => {
          const f = patchInfo(show.fixtures, modeOf).defaults.slice();
          for (const [ch, v] of toChannels(programmer)) if (ch >= 1 && ch <= f.length) f[ch - 1] = v;
          return f;
        })()
      : null,
    inService: !!pco.liveItemId || services.some((x) => now >= x.start - 30 * 60_000 && now < x.end),
    editLook: (id) => {
      const look = id ? showRef.current.looks.find((l) => l.id === id) : null;
      setEditingId(id);
      setSelected([]);
      setProgrammer(look ? JSON.parse(JSON.stringify(look.values)) : {});
      setEditEffects(look ? look.effects.map((e) => ({ ...e })) : []);
    },
    editEffects,
    setEditEffects,
    saveLook: (fields) => {
      // A new look needs something in it; an existing one can be emptied,
      // for instance by removing its last effect.
      if (!editingId && Object.keys(programmer).length === 0 && editEffects.length === 0) return null;
      const values = JSON.parse(JSON.stringify(programmer)) as Record<string, FixtureValues>;
      const existing = editingId ? showRef.current.looks.find((l) => l.id === editingId) : null;
      const effects = editEffects.map((e) => ({ ...e }));
      const { then, ownColours, ...rest } = fields;
      const base = existing ? { ...existing, ...rest, values, effects } : { id: `look${Date.now()}`, ...rest, values, effects };
      const coloured: Look = ownColours ? { ...(base as Look), ownColours: true } : (({ ownColours: _o, ...l }) => l)(base as Look);
      const withThen: Look = then ? { ...coloured, then } : (({ then: _t, ...l }) => l)(coloured);
      const look: Look = withThen.cues?.length ? (withThen.cueClock === "look" ? (({ cueClock: _c, ...l }) => l)(withThen) : withThen) : (({ cues: _q, cueClock: _c, ...l }) => l)(withThen);
      remember(tr`saving ${look.name}`);
      setShow((s) => ({ ...s, looks: existing ? s.looks.map((l) => (l.id === look.id ? look : l)) : [...s.looks, look] }));
      setEditingId(look.id);
      return look;
    },
    cancelEdit: () => {
      setEditingId(null);
      setSelected([]);
      setProgrammer({});
      setEditEffects([]);
    },
    deleteLook: (id) => deleteLooks([id]),
    deleteLooks,
    moveLook: (id, by) => {
      remember(tr("moving a look"));
      setShow((s) => ({ ...s, looks: moveInOutline(s.looks, id, by) }));
    },

    teachAim: (name, ids) => {
      const positions: Aim["positions"] = {};
      for (const id of ids) {
        const v = resolveAim(programmer[id] ?? {}, id, showRef.current.aims);
        if (v.pan !== undefined && v.tilt !== undefined) positions[id] = { pan: v.pan, tilt: v.tilt };
      }
      if (!Object.keys(positions).length) return null;
      const aim: Aim = { id: `aim${Date.now()}`, name: name.trim() || tr("Aim point"), positions };
      setShow((s) => ({ ...s, aims: [...s.aims, aim] }));
      // The lights now use it, so a look saved from here follows it.
      setProgrammer((p) => {
        const n = { ...p };
        for (const id of Object.keys(positions)) n[id] = { ...n[id], aim: aim.id };
        return n;
      });
      return aim;
    },
    reaim: (aimId, ids) =>
      setShow((s) => ({
        ...s,
        aims: s.aims.map((a) => {
          if (a.id !== aimId) return a;
          const positions = { ...a.positions };
          for (const id of ids) {
            const v = programmer[id];
            if (v?.pan !== undefined && v.tilt !== undefined) positions[id] = { pan: v.pan, tilt: v.tilt };
          }
          return { ...a, positions };
        }),
      })),
    deleteAim: (aimId) => {
      remember(tr("deleting an aim point"), ["aims", "looks"]);
      setShow((s) => {
        const aim = s.aims.find((a) => a.id === aimId);
        return aim ? { ...s, aims: s.aims.filter((a) => a.id !== aimId), looks: bakeAim(s.looks, aim) } : s;
      });
    },
    setMount: (ids, patch) =>
      setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (ids.includes(f.id) ? { ...f, mount: { ...(f.mount ?? {}), ...patch } } : f)) })),

    importList: (text, keepUniverses = false) => store.importRows(parsePatchList(text), keepUniverses, tr("the patch list")),
    importRows: (rows, keepUniverses = false, from = tr("the patch list")) => {
      const result = importPatch(rows, (r) => r.name || r.model, keepUniverses);
      const fixtures = result.fixtures.map((f) => {
        const [maker, ...rest] = f.profileId.split("/");
        const p = findProfile(maker, rest.join("/"));
        return p ? { ...f, profileId: p.id } : f;
      });
      const unknown = fixtures.filter((f) => !modeOf(f));
      const problems = result.problems;
      // Lights ProDeck doesn't know yet, one entry per type, for "Find them".
      const types = new Map<string, UnknownType>();
      for (const f of unknown) {
        const [maker, ...rest] = f.profileId.split("/");
        const key = `${f.profileId}|${f.mode}`;
        const row = rows.find((r) => (r.name || r.model) === f.name) ?? rows.find((r) => r.model === rest.join("/"));
        const t = types.get(key) ?? { maker, model: rest.join("/"), mode: f.mode, channels: row?.channels ?? 0, ids: [] };
        t.ids.push(f.id);
        types.set(key, t);
      }
      // A re-import keeps what it can: each light's mounting and its spot on
      // the room plan, matched by
      // address and fixture type.
      const old = new Map(showRef.current.fixtures.map((f) => [`${f.universe || 1}|${f.address}|${f.profileId}|${f.mode}`, f]));
      if (showRef.current.fixtures.length) void saveCopy(tr`Before importing ${from}`);
      remember(tr`importing ${from}`, ["fixtures", "groups", "areas", "moved"]);
      const laidNew = autoLayout(fixtures, kindOf, moves);
      const laid = laidNew.map((f) => {
        const o = old.get(`${f.universe || 1}|${f.address}|${f.profileId}|${f.mode}`);
        return o ? { ...f, ...(o.mount ? { mount: o.mount } : {}), ...(o.plan ? { plan: o.plan } : {}) } : f;
      });
      setShow((s) => ({
        ...s,
        fixtures: laid,
        groups: autoGroups(laid, kindOf, (f) => profileOf(f)?.model ?? f.profileId, moves),
        areas: autoAreas(laid, kindOf, moves),
        moved: result.moved,
      }));
      setSelected([]);
      setProgrammer({});
      return { ...result, fixtures: laid, problems, unknown: [...types.values()] };
    },
    repatch: (moves, label = moves.length === 1 ? tr("moving a light") : tr`moving ${moves.length} lights`) => {
      if (!moves.length) return;
      remember(label, ["fixtures"]);
      const to = new Map(moves.map((m) => [m.id, m]));
      setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (to.has(f.id) ? { ...f, universe: to.get(f.id)!.universe, address: to.get(f.id)!.address } : f)) }));
    },
    renameLight: (id, name) => {
      const n = name.trim();
      if (!n) return;
      setShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.id === id ? { ...f, name: n.slice(0, 40) } : f)) }));
    },
    addProfile: (p) => {
      setShowProfiles([p, ...showRef.current.profiles.filter((x) => x.id !== p.id)]);
      setShow((s) => ({ ...s, profiles: [p, ...s.profiles.filter((x) => x.id !== p.id)] }));
    },
    addLights: ({ profile, mode, count, start, name, universe = 1 }) => {
      const m = modeOfProfile(profile, mode);
      if (!m) return [];
      const base = Date.now().toString(36);
      const made: PatchedFixture[] = Array.from({ length: count }, (_, i) => ({
        id: `fx${base}${i}`,
        name: count === 1 ? name : `${name} ${i + 1}`,
        profileId: profile.id,
        mode: m.name,
        universe,
        address: start + i * m.channels.length,
        x: 0.5,
        y: 0.5,
      }));
      setShow((s) => {
        const all = [...s.fixtures, ...made];
        const laid = new Map(autoLayout(all, kindOf, moves).map((f) => [f.id, f]));
        const fixtures = all.map((f) => (made.some((n) => n.id === f.id) ? laid.get(f.id) ?? f : f));
        const levels = new Map(s.areas.map((a) => [a.id, a.level]));
        return {
          ...s,
          fixtures,
          groups: autoGroups(fixtures, kindOf, (f) => profileOf(f)?.model ?? f.profileId, moves),
          areas: autoAreas(fixtures, kindOf, moves).map((a) => ({ ...a, level: levels.get(a.id) ?? a.level })),
        };
      });
      return made;
    },
    removeLights: (ids) => {
      void saveCopy(tr`Before removing ${ids.length === 1 ? tr("a light") : tr`${ids.length} lights`}`);
      remember(ids.length === 1 ? tr("removing a light") : tr`removing ${ids.length} lights`, ["fixtures", "groups", "areas"]);
      setShow((s) => {
        const fixtures = s.fixtures.filter((f) => !ids.includes(f.id));
        const levels = new Map(s.areas.map((a) => [a.id, a.level]));
        return {
          ...s,
          fixtures,
          groups: autoGroups(fixtures, kindOf, (f) => profileOf(f)?.model ?? f.profileId, moves),
          areas: autoAreas(fixtures, kindOf, moves).map((a) => ({ ...a, level: levels.get(a.id) ?? a.level })),
        };
      });
    },
    adoptProfile: (ids, profile, mode) => {
      setShowProfiles([profile, ...showRef.current.profiles.filter((x) => x.id !== profile.id)]);
      setShow((s) => {
        const fixtures = s.fixtures.map((f) => (ids.includes(f.id) ? { ...f, profileId: profile.id, mode } : f));
        const levels = new Map(s.areas.map((a) => [a.id, a.level]));
        return {
          ...s,
          profiles: [profile, ...s.profiles.filter((x) => x.id !== profile.id)],
          fixtures,
          groups: autoGroups(fixtures, kindOf, (f) => profileOf(f)?.model ?? f.profileId, moves),
          areas: autoAreas(fixtures, kindOf, moves).map((a) => ({ ...a, level: levels.get(a.id) ?? a.level })),
        };
      });
    },
    setPlan: (positions) =>
      setShow((s) => ({
        ...s,
        fixtures: s.fixtures.map((f) => {
          if (!(f.id in positions)) return f;
          const p = positions[f.id];
          if (p) return { ...f, plan: p };
          const { plan: _off, ...rest } = f;
          return rest;
        }),
      })),
    setTurn: (ids, turn) => {
      const t = wrapDeg(Math.round(turn));
      setShow((s) => ({
        ...s,
        fixtures: s.fixtures.map((f) => (ids.includes(f.id) ? { ...f, mount: { ...(f.mount ?? {}), turn: t, facing: Math.abs(t) > 90 ? "back" : "audience" } } : f)),
      }));
    },
    updateRoom: (fn) => setShow((s) => ({ ...s, room: fn(s.room) })),
    importLightkey: (file) => {
      const layout = readLightkeyLayout(file);
      const r = applyLightkey(showRef.current.fixtures, layout, moves);
      remember(tr("bringing in the Lightkey room plan"), ["fixtures", "room", "beams"]);
      // Beam shapes come across for types the church hasn't set itself.
      setShow((s) => ({ ...s, fixtures: r.fixtures, room: layout.room, beams: { ...r.beams, ...s.beams } }));
      return { placed: r.placed, parked: r.parked, missing: r.missing };
    },
    readLightkeyLooks: (file) => readLightkeyLooks(file, showRef.current.fixtures, modeOf),
    addLightkeyLooks: (found) => {
      if (!found.length) return 0;
      const taken = Object.values(showRef.current.midi).filter((k): k is MidiKey => !!k);
      const looks = lightkeyToLooks(found, showRef.current.looks, taken);
      void saveCopy(tr("Before bringing in Lightkey looks"));
      remember(found.length === 1 ? tr`bringing in ${found[0].name}` : tr`bringing in ${found.length} Lightkey looks`);
      setShow((s) => ({ ...s, looks: [...s.looks, ...looks] }));
      return found.length;
    },

    undo: () => {
      const last = undoStack[undoStack.length - 1];
      if (!last) return;
      setUndoStack((st) => st.slice(0, -1));
      setShow((s) => ({ ...s, ...last.before }));
      const back = last.before.looks?.find((l) => l.id === editingId);
      if (editingId && last.before.looks) {
        if (back) {
          setProgrammer(JSON.parse(JSON.stringify(back.values)));
          setEditEffects(back.effects.map((e) => ({ ...e })));
        } else {
          setEditingId(null);
          setProgrammer({});
          setEditEffects([]);
        }
      }
    },
    undoLabel: undoStack.length ? undoStack[undoStack.length - 1].label : null,
    saveCopy,
    recolour: (ids, theme) => {
      const sh = showRef.current;
      const front = new Set(frontLights(sh));
      let n = 0;
      const looks = sh.looks.map((l) => {
        if (!ids.includes(l.id)) return l;
        const r = recolourLook(l, theme, (id) => front.has(id));
        if (r.changed) n++;
        return r.look;
      });
      if (!n) return 0;
      void saveCopy(tr`Before the ${theme.name} colours`);
      remember(tr`the ${theme.name} colours`);
      setShow((s) => ({ ...s, looks }));
      const open = editingId ? looks.find((l) => l.id === editingId) : null;
      if (open && ids.includes(open.id)) setProgrammer(JSON.parse(JSON.stringify(open.values)));
      return n;
    },
    testLight: (id, level = 1) => {
      if (!id) {
        setTesting(false);
        setProgrammer({});
        return;
      }
      const f = byId.get(id);
      const v: FixtureValues = { intensity: level, color: { r: 255, g: 255, b: 255 } };
      if (f && moves(f)) Object.assign(v, aimToDmx(f.mount, { yaw: 0, tilt: 0 }));
      setTesting(true);
      setProgrammer({ [id]: v });
    },
    screen: { on: screenOn, colours: screenActive ? screenCols : [], ...screenStatus },
    setScreenOn: (b) => {
      setScreenOnState(b);
      try {
        localStorage.setItem("lx-screen", b ? "on" : "off");
      } catch {
        /* private window */
      }
    },
    addStarterLooks: (colours) => {
      const cur = showRef.current;
      const looks = starterLooks(
        {
          fixtures: cur.fixtures,
          areas: cur.areas,
          moves,
          coloured: (f) => !!modeOf(f)?.channels.some((c) => ["red", "green", "blue", "white", "amber"].includes(c.attr)),
          isHaze: (f) => kindOf(f) === "haze" || kindOf(f) === "fog",
        },
        colours,
        cur.looks.map((l) => l.name),
      );
      if (!looks.length) return 0;
      remember(tr`adding ${looks.length} starter looks`);
      setShow((s) => ({ ...s, looks: [...s.looks, ...looks] }));
      return looks.length;
    },
    usage,
    tankLeft: tankLeft(usage, show.haze.tankHours ?? 0),
    markHazerFilled: () => {
      const next = { ...usageRef.current, hazeSinceFill: 0, filledAt: Date.now() };
      setUsage(next);
      try {
        localStorage.setItem("lx-usage", JSON.stringify(next));
      } catch {
        /* private window */
      }
    },
    beamFor: (f) => beamOf(showRef.current.beams[f.profileId], kindOf(f), modeOf(f)),
    setBeam: (profileId, shape) => {
      remember(tr("changing a beam"), ["beams"]);
      setShow((s) => {
        const beams = { ...s.beams };
        if (shape) beams[profileId] = { ...(beams[profileId] ?? {}), ...shape };
        else delete beams[profileId];
        return { ...s, beams };
      });
    },
    frameOf: (values) => {
      const f = patchInfo(show.fixtures, modeOf).defaults.slice();
      for (const [ch, v] of toChannels(values)) if (ch >= 1 && ch <= f.length) f[ch - 1] = v;
      return f;
    },
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useLighting(): LightingStore {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLighting outside LightingProvider");
  return c;
}
