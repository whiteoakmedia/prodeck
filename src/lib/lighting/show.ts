// A lighting show: the rig, its groups and areas, the looks people build and
// what plays them, and the hazer's schedule. Saved at the booth as
// lighting.json (settings.rs). Pure helpers here; the store
// (lightingStore.tsx) holds the live copy.

import type { FixtureKind, FixtureProfile, PatchedFixture } from "./types";
import type { NetOutput } from "../tauri";
import { fromHazeTimes, type ScheduleItem, type WeeklyService } from "./schedule";
import type { FixtureValues } from "./dmx";
import type { LookEffect } from "./effects";
import type { Theme } from "./themes";
import { emptyScreenMatch, type ScreenMatch } from "./screen";
import type { CcKey } from "./faders";
import type { BeamShape } from "./beams";
import { tr } from "../i18n";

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
  /** One exact slide. `text` is the slide's words when linked, so the
   *  link follows the slide if slides are added before it. */
  | { kind: "pro"; presentation: string; slide: number; text?: string }
  /** Whenever ProPresenter reaches a slide group with this name ("Chorus"
   *  also matches "Chorus 2"): in one song when `song` is set, else in any. */
  | { kind: "group"; name: string; song?: string };

/** A ProPresenter presentation is this song: names compared loosely, so
 *  "Way Maker (Key of E)" is Way Maker. */
export function sameSong(presentation: string, song: string): boolean {
  const n = (x: string) => x.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
  const a = n(presentation), b = n(song);
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
}

/** Slide group names compared without case or numbers: "Chorus 2" is a Chorus. */
export const groupKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[0-9]+/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();

/** A section with no look of its own borrows one: a pre chorus the verse's,
 *  a refrain or tag the chorus's. Anything else (intro, interlude, outro)
 *  goes back to the song's own look. Keys as groupKey gives them. */
const BORROWS: [RegExp, string][] = [
  [/^(pre ?chorus|build|lift|channel)$/, "verse"],
  [/^(refrain|tag|post ?chorus|vamp|hook)$/, "chorus"],
];
export function borrowsFrom(group: string): string | null {
  const k = groupKey(group);
  return BORROWS.find(([re]) => re.test(k))?.[1] ?? null;
}

/** The look a ProPresenter slide group plays in a song: that song's look for
 *  the group, then an every-song one, then the section it borrows from, then
 *  the song's own look. The last only for real songs (looks made for a
 *  song), so sermon slides never pull the lights back. */
export function lookForGroup(looks: Look[], song: string, group: string): Look | null {
  const forKey = (k: string) =>
    looks.find((l) => l.trigger.kind === "group" && !!l.trigger.song && sameSong(song, l.trigger.song) && groupKey(l.trigger.name) === k) ??
    looks.find((l) => l.trigger.kind === "group" && !l.trigger.song && groupKey(l.trigger.name) === k) ??
    null;
  const borrow = borrowsFrom(group);
  return forKey(groupKey(group)) ?? (borrow ? forKey(borrow) : null) ?? (song ? looks.find((l) => l.song && !l.section && sameSong(song, l.song)) ?? null : null);
}

/** The look a slide's notes ask for: a line "lights: Sermon" (or
 *  "light: Sermon") in the notes in ProPresenter. */
export function lightsCue(notes: string | undefined): string | null {
  const m = /^\s*lights?\s*:\s*(.+?)\s*$/im.exec(notes ?? "");
  return m ? m[1] : null;
}
export const lookNamed = (looks: Look[], name: string): Look | null => looks.find((l) => l.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;

/** Whether a slide saved by number (and maybe its words) is this one. The
 *  number counts, unless the words were saved and have moved: then the
 *  slide with those words counts instead. */
export function sameSlide(saved: number, text: string | undefined, slide: number, slides: { text: string }[]): boolean {
  if (!text) return saved === slide;
  if ((slides[saved]?.text ?? "") === text) return saved === slide;
  // The saved slide no longer has those words: find where they went.
  return (slides[slide]?.text ?? "") === text && slides.findIndex((x) => x.text === text) === slide;
}

/** Whether a look linked to one exact slide is on now. */
export function onLinkedSlide(t: Extract<Trigger, { kind: "pro" }>, presentation: string, slide: number, slides: { text: string }[]): boolean {
  return t.presentation.trim() === presentation.trim() && sameSlide(t.slide, t.text, slide, slides);
}

/** A look dropped on one slide in the Show tab. The file is matched by
 *  ProPresenter's id or its name, so a renamed file or a fresh copy of a
 *  template both still work. */
export interface SlideCue {
  id: string;
  presentation: string;
  presUuid?: string;
  slide: number;
  text?: string;
  /** The slide's group in ProPresenter and its place in that group. A file
   *  can be in the playlist twice in different arrangements (a sermon's
   *  Beginning and Ending): slide 2 of each is a different slide, but the
   *  group says which one this is. Cues from before this have none. */
  groupId?: string;
  inGroup?: number;
  lookId: string;
}
type CueSlide = { text: string; groupId?: string; inGroup?: number };
/** Whether a cue is on this slide: by its group when both sides know it,
 *  otherwise by number (and words). */
export function cueIsOn(c: SlideCue, slide: number, slides: CueSlide[]): boolean {
  const here = slides[slide];
  if (c.groupId && here?.groupId) return here.groupId === c.groupId && here.inGroup === c.inGroup;
  return sameSlide(c.slide, c.text, slide, slides);
}
const sameFile = (c: SlideCue, name: string, uuid: string | null | undefined) => (!!uuid && c.presUuid === uuid) || c.presentation.trim() === name.trim();
export function cueOnSlide(cues: SlideCue[], name: string, uuid: string | null | undefined, slide: number, slides: CueSlide[]): SlideCue | null {
  const mine = cues.filter((c) => sameFile(c, name, uuid) && cueIsOn(c, slide, slides));
  // A cue made for this exact slide beats an older one that only knows its number.
  return mine.find((c) => c.groupId) ?? mine[0] ?? null;
}
/** Where each cue in a file sits now, by slide number. */
export function cuesInFile(cues: SlideCue[], name: string, uuid: string | null | undefined, slides: CueSlide[]): Map<number, SlideCue> {
  const out = new Map<number, SlideCue>();
  slides.forEach((_, i) => {
    const c = cueOnSlide(cues, name, uuid, i, slides);
    if (c) out.set(i, c);
  });
  return out;
}

/** The look linked to a Planning Center item (Build, Plays on: an item in
 *  the plan), found for a ProPresenter file: its exact title first, then a
 *  song name match ("Sermon" for SERMON TEMPLATE). */
export function itemLook(looks: Look[], name: string): Look | null {
  const pco = looks.filter((l) => l.trigger.kind === "pco");
  const title = (l: Look) => (l.trigger.kind === "pco" ? l.trigger.title : "");
  return pco.find((l) => title(l).trim().toLowerCase() === name.trim().toLowerCase()) ?? pco.find((l) => sameSong(name, title(l))) ?? null;
}

/** A look someone put on this exact slide: its notes ("lights: Sermon"), a
 *  look dropped on it in the Show tab, or a slide link. Not a section's. */
export function slideCueLook(looks: Look[], cues: SlideCue[], name: string, uuid: string | null | undefined, slide: number, slides: { text: string; notes?: string; groupId?: string; inGroup?: number }[]): Look | null {
  const asked = lightsCue(slides[slide]?.notes);
  const byNotes = asked ? lookNamed(looks, asked) : null;
  if (byNotes) return byNotes;
  const cue = cueOnSlide(cues, name, uuid, slide, slides);
  const byCue = cue ? looks.find((l) => l.id === cue.lookId) ?? null : null;
  if (byCue) return byCue;
  return looks.find((l) => l.trigger.kind === "pro" && onLinkedSlide(l.trigger, name, slide, slides)) ?? null;
}

/** The look to play when Planning Center's live item becomes `title`, or
 *  null to leave the stage as it is. Its linked look plays, unless the look
 *  on stage came from a slide in a file of this same item (`hold`: Sermon
 *  Lights put on the sermon's title slide keeps going when the Sermon item
 *  comes live), or ProPresenter is on this item already, on a slide with a
 *  look of its own. */
export function itemLookToPlay(
  looks: Look[],
  cues: SlideCue[],
  title: string | null,
  currentId: string | null,
  hold: { file: string; lookId: string } | null,
  pro: { proName: string | null; proUuid: string | null; proSlide: number | null; slides: { group: string; text: string; notes?: string; groupId?: string; inGroup?: number }[] },
): Look | null {
  if (!title) return null;
  const l = looks.find((x) => x.trigger.kind === "pco" && x.trigger.title.toLowerCase() === title.toLowerCase());
  if (!l) return null;
  if (hold && hold.lookId === currentId && sameSong(hold.file, title)) return null;
  if (pro.proName && pro.proSlide !== null && sameSong(pro.proName, title) && slideOwnLook(looks, cues, pro.proName, pro.proUuid, pro.proSlide, pro.slides)) return null;
  return l;
}

/** Whether a look put on a slide of the announcements layer may play: when
 *  the slides layer is empty, or the announcements deck went up after the
 *  slides layer last moved. A loop left running under the service never
 *  pulls the lights away from it. */
export const announcementLeads = (proSlide: number | null, deckUpAt: number, slidesMovedAt: number) => proSlide === null || deckUpAt >= slidesMovedAt;

/** A look that belongs to this exact slide: its notes, a look dropped on it,
 *  a slide link, or a look made for its section. Not the song's own look,
 *  which is a fallback. When Planning Center moves on to an item that
 *  ProPresenter is already showing, a slide with one of these keeps it. */
export function slideOwnLook(looks: Look[], cues: SlideCue[], name: string, uuid: string | null | undefined, slide: number, slides: { group: string; text: string; notes?: string; groupId?: string; inGroup?: number }[]): Look | null {
  const sl = slides[slide];
  if (!sl) return null;
  const put = slideCueLook(looks, cues, name, uuid, slide, slides);
  if (put) return put;
  const g = lookForGroup(looks, name, sl.group);
  return g && g.trigger.kind === "group" ? g : null;
}

export type SlideWhy = "notes" | "cue" | "link" | "section" | "song" | "held";
/** What each slide of a presentation plays, walked from its first slide the
 *  way the live follow does: notes, then a dropped cue, then a slide link,
 *  then a new section's look. `look` is what's on stage at that slide
 *  (null: whatever was on before the file), `changes` when it starts here. */
export function slidePlan(
  looks: Look[],
  cues: SlideCue[],
  name: string,
  uuid: string | null | undefined,
  slides: { group: string; text: string; notes?: string }[],
  /** The look the item's Planning Center link plays as it starts. */
  start: Look | null = null,
): { look: Look | null; why: SlideWhy; changes: boolean; cue: SlideCue | null; missing?: string }[] {
  let on: Look | null = null;
  let lastKey: string | null = null;
  return slides.map((sl, i) => {
    const key = groupKey(sl.group);
    const before = on;
    let why: SlideWhy = "held";
    let missing: string | undefined;
    const asked = lightsCue(sl.notes);
    const byNotes = asked ? lookNamed(looks, asked) : null;
    if (asked && !byNotes) missing = asked;
    const cue = cueOnSlide(cues, name, uuid, i, slides);
    const byCue = cue ? looks.find((l) => l.id === cue.lookId) ?? null : null;
    const byLink = looks.find((l) => l.trigger.kind === "pro" && onLinkedSlide(l.trigger, name, i, slides)) ?? null;
    if (byNotes || byCue || byLink) {
      on = (byNotes ?? byCue ?? byLink)!;
      why = byNotes ? "notes" : byCue ? "cue" : "link";
      lastKey = key;
    } else if (key !== lastKey) {
      lastKey = key;
      const l = lookForGroup(looks, name, sl.group);
      if (l) {
        on = l;
        why = "section";
      }
    }
    if (i === 0 && why === "held" && start) {
      on = start;
      why = "song";
    }
    return { look: on, why, changes: !!on && on.id !== before?.id, cue, ...(missing ? { missing } : {}) };
  });
}

/** Group names worth offering for "Plays on". */
export const COMMON_GROUPS = ["Intro", "Verse", "Pre-Chorus", "Chorus", "Bridge", "Tag", "Instrumental", "Turnaround", "Interlude", "Outro", "Ending"];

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
  /** Play another look by itself after this many seconds: the next one in
   *  the list (lookId null) or a chosen one. For walk-in and countdowns. */
  then?: { after: number; lookId: string | null };
  /** A sequence: once this look starts, play other looks at set times.
   *  Times count from when this look starts, or follow the video or audio
   *  playing in ProPresenter (`cueClock` "media"), so scrubbing it works. */
  cues?: Cue[];
  cueClock?: CueClock;
  /** A MIDI note that plays this look (learned in Build). */
  midi?: MidiKey;
  /** The song this look belongs to (its title in the plan). A song's looks
   *  live together and come back whenever the song does. */
  song?: string;
  /** With `song`: the part of the song it's for (Verse, Chorus...). These
   *  play by themselves on the song's slides and stay out of the GO order.
   *  Without: the song's own look. */
  section?: string;
  /** Keeps its own colours when the stage follows the screens. */
  ownColours?: boolean;
}

/** One step of a sequence: at `at` seconds, play this look (with its own
 *  fade unless `fade` is set). */
export interface Cue {
  at: number;
  lookId: string;
  fade?: number;
}
/** What a sequence's times count: from the look starting, ProPresenter's
 *  video or audio, or MIDI timecode from a backing-track rig. */
export type CueClock = "look" | "media" | "audio" | "timecode";

/** Which cue should be playing at `t` seconds: the last one whose time has
 *  come, or -1 before the first. Cues needn't be in order. */
export function cueAt(cues: Cue[], t: number): number {
  let best = -1;
  cues.forEach((c, i) => {
    if (c.at <= t + 0.05 && (best < 0 || c.at >= cues[best].at)) best = i;
  });
  return best;
}

/** A sequence on ProPresenter's media clock follows one piece of media:
 *  the one playing when it starts (or that starts in its first 4 seconds).
 *  It ends when other media takes over, or nothing has played for 30 s. */
export function followMedia(
  was: { media: string | null; stoppedSince: number | null },
  cur: { uuid?: string; is_playing?: boolean } | null,
  now: number,
  startedAt: number,
): { media: string | null; stoppedSince: number | null; end: boolean } {
  const uuid = cur?.uuid || null;
  const playing = !!cur?.is_playing && !!uuid;
  const young = now - startedAt < 4000;
  let media = was.media;
  if (playing && (media === null || (young && uuid !== media))) media = uuid;
  else if (media !== null && uuid !== media && !young) return { media, stoppedSince: was.stoppedSince, end: true };
  const stoppedSince = playing ? null : (was.stoppedSince ?? now);
  return { media, stoppedSince, end: stoppedSince !== null && now - stoppedSince > 30_000 };
}

/** "1:05", "65", "1:05.5" or "1:02:05" (timecode hours) to seconds; null
 *  when it isn't a time. */
export function readTime(s: string): number | null {
  const m = /^\s*(?:(\d+):)?(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const [h, mm] = m[2] !== undefined ? [Number(m[1]), Number(m[2])] : [0, m[1] ? Number(m[1]) : 0];
  return h * 3600 + mm * 60 + Number(m[3]);
}
export const showTime = (t: number) => {
  const sec = (t % 60 < 10 ? "0" : "") + Math.round((t % 60) * 10) / 10;
  if (t < 3600) return `${Math.floor(t / 60)}:${sec}`;
  const mins = Math.floor(t / 60) % 60;
  return `${Math.floor(t / 3600)}:${mins < 10 ? "0" : ""}${mins}:${sec}`;
};

/** A timecode sequence's span: from its first cue to a little after its
 *  last, when a running timecode starts it by itself. */
export function timecodeLook(looks: Look[], t: number): Look | null {
  for (const l of looks) {
    if (l.cueClock !== "timecode" || !l.cues?.length) continue;
    const ats = l.cues.map((c) => c.at);
    if (t >= Math.min(...ats) - 2 && t <= Math.max(...ats) + 10) return l;
  }
  return null;
}

/** The front light's lights (the area or group named that), which keep
 *  faces lit. */
export const frontLights = (show: Pick<Show, "areas" | "groups">) => [...show.areas, ...show.groups].find((g) => g.id === "front" || g.name.trim().toLowerCase() === "front light")?.fixtureIds ?? [];

/** A section of a song: plays on its slides, not in the GO order. */
export const isSection = (l: Look) => !!l.song && !!l.section;

/** A song's looks: its own look first, then its parts. */
export function songLooks(looks: Look[], song: string): Look[] {
  const mine = looks.filter((l) => l.song && sameSongTitle(l.song, song));
  return [...mine.filter((l) => !l.section), ...mine.filter((l) => l.section)];
}
const sameSongTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The looks list as people see it: each song's own look with its parts
 *  under it. A part whose song has no look of its own stands alone. */
export function lookOutline(looks: Look[]): { look: Look; parts: Look[] }[] {
  const mains = new Set(looks.filter((l) => l.song && !l.section).map((l) => l.song!.trim().toLowerCase()));
  const nested = (l: Look) => isSection(l) && mains.has(l.song!.trim().toLowerCase());
  const claimed = new Set<string>();
  const out: { look: Look; parts: Look[] }[] = [];
  for (const l of looks) {
    if (nested(l)) continue;
    const parts = l.song && !l.section ? looks.filter((p) => nested(p) && !claimed.has(p.id) && sameSongTitle(p.song!, l.song!)) : [];
    parts.forEach((p) => claimed.add(p.id));
    out.push({ look: l, parts });
  }
  return out;
}

/** The looks left after deleting some. A look that was set to play one of
 *  the deleted ones next now just stays. */
export function removeLooks(looks: Look[], ids: string[]): Look[] {
  const gone = new Set(ids);
  return looks
    .filter((l) => !gone.has(l.id))
    .map((l) => (l.then?.lookId && gone.has(l.then.lookId) ? (({ then: _t, ...rest }) => rest)(l) : l))
    .map((l) => (l.cues?.some((c) => gone.has(c.lookId)) ? { ...l, cues: l.cues.filter((c) => !gone.has(c.lookId)) } : l));
}

/** Move a look one place earlier or later in the list as people see it: a
 *  song moves with its parts, a part moves within its song. */
export function moveInOutline(looks: Look[], id: string, by: -1 | 1): Look[] {
  const outline = lookOutline(looks);
  const top = outline.findIndex((o) => o.look.id === id);
  if (top >= 0) {
    const j = top + by;
    if (j < 0 || j >= outline.length) return looks;
    [outline[top], outline[j]] = [outline[j], outline[top]];
  } else {
    const o = outline.find((x) => x.parts.some((p) => p.id === id));
    if (!o) return looks;
    const i = o.parts.findIndex((p) => p.id === id);
    const j = i + by;
    if (j < 0 || j >= o.parts.length) return looks;
    [o.parts[i], o.parts[j]] = [o.parts[j], o.parts[i]];
  }
  return outline.flatMap((o) => [o.look, ...o.parts]);
}

/** A MIDI note, as learned: its channel (1 to 16) and note number. */
export interface MidiKey {
  channel: number;
  note: number;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** "C3 on channel 1" (middle C is C3, as most lighting and DAW apps show it). */
export const describeMidi = (k: MidiKey) => tr`${NOTE_NAMES[k.note % 12]}${Math.floor(k.note / 12) - 2} on channel ${k.channel}`;
export const sameMidi = (a: MidiKey | undefined, b: MidiKey) => !!a && a.channel === b.channel && a.note === b.note;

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

/** Who stands on the stage, for the room plan. */
export type PersonKind = "drums" | "keys" | "guitar" | "bass" | "singer" | "speaker";
export const PEOPLE: { kind: PersonKind; name: string }[] = [
  { kind: "singer", name: tr("Singer") },
  { kind: "guitar", name: tr("Guitar") },
  { kind: "bass", name: tr("Bass") },
  { kind: "keys", name: tr("Keys") },
  { kind: "drums", name: tr("Drums") },
  { kind: "speaker", name: tr("Pulpit") },
];

/** Something drawn on the room plan that isn't a light. Positions are in
 *  the plan's 0 to 1 space; `w` and `h` likewise. */
export type RoomThing =
  | { id: string; kind: "platform"; x: number; y: number; w: number; h: number; name: string }
  | { id: string; kind: "person"; x: number; y: number; who: PersonKind; name: string }
  | { id: string; kind: "label"; x: number; y: number; text: string };

/** The room seen from above, the stage at the top and the seats below. */
export interface Room {
  /** Width over depth. */
  aspect: number;
  things: RoomThing[];
}

export function emptyRoom(): Room {
  return {
    aspect: 1.7,
    things: [{ id: "stage", kind: "platform", x: 0.18, y: 0.12, w: 0.64, h: 0.34, name: tr("Stage") }],
  };
}

export interface Show {
  version: 2;
  fixtures: PatchedFixture[];
  groups: Group[];
  areas: Area[];
  /** In service order: GO goes down this list. */
  looks: Look[];
  /** `tankHours`: how long a full tank lasts, for the fluid warning (0 = not set). */
  haze: { level: number; times: HazeTime[]; tankHours?: number };
  /** Build and Setup ask for this PIN when set. */
  lockPin: string;
  /** Fixtures the last import moved, until someone dismisses the notice. */
  moved: { name: string; from: string; to: string }[];
  /** Positions taught once and used by name in looks. */
  aims: Aim[];
  /** The room plan Setup lays the lights out on. */
  room: Room;
  /** Quitting ProDeck takes the lights dark (true) or leaves them as they are. */
  quitDark: boolean;
  /** Fixture profiles this show brought in from the fixture libraries. */
  profiles: FixtureProfile[];
  /** MIDI notes for GO, Back, Blackout and House up (learned in Setup). */
  midi: { go?: MidiKey; back?: MidiKey; blackout?: MidiKey; house?: MidiKey };
  /** Where the universe goes: the USB box, network outputs, or both. */
  output: { usb: boolean; net: NetOutput[] };
  /** The hazer, levels, looks and all off on a timetable (schedule.ts).
   *  Replaces haze.times, which older shows are read from. */
  schedule: ScheduleItem[];
  /** Colour themes this church made (themes.ts has the seasons). */
  themes: Theme[];
  /** The church's own weekly service times, besides Planning Center's. */
  serviceTimes: WeeklyService[];
  /** The stage's colours following ProPresenter's screens (screen.ts). */
  screen: ScreenMatch;
  /** Lights with one colour in every look (the front light's warm white),
   *  by light id. Looks still set how bright; off stays off. */
  setColours: Record<string, { r: number; g: number; b: number }>;
  /** Looks dropped on exact ProPresenter slides (the Show tab). */
  slideCues: SlideCue[];
  /** MIDI faders: "all", "haze" or "area:<id>" to the fader that runs it. */
  faders: Record<string, CcKey>;
  /** How each light type's beams look, by profile id (beams.ts). */
  beams: Record<string, Partial<BeamShape>>;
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
    room: emptyRoom(),
    quitDark: true,
    profiles: [],
    midi: {},
    output: { usb: true, net: [] },
    schedule: [],
    themes: [],
    serviceTimes: [],
    screen: emptyScreenMatch(),
    setColours: {},
    slideCues: [],
    faders: {},
    beams: {},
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
        ...(l.then && typeof l.then.after === "number" ? { then: { after: Math.max(1, l.then.after), lookId: l.then.lookId ?? null } } : {}),
        ...(Array.isArray(l.cues) && l.cues.length
          ? { cues: l.cues.filter((c) => c && typeof c.at === "number" && typeof c.lookId === "string").map((c) => ({ at: Math.max(0, c.at), lookId: c.lookId, ...(typeof c.fade === "number" ? { fade: Math.max(0, Math.min(30, c.fade)) } : {}) })) }
          : {}),
        ...(l.cueClock === "media" || l.cueClock === "audio" || l.cueClock === "timecode" ? { cueClock: l.cueClock } : {}),
        ...(l.midi && typeof l.midi.note === "number" ? { midi: l.midi } : {}),
        ...(typeof l.song === "string" && l.song ? { song: l.song } : {}),
        ...(typeof l.section === "string" && l.section ? { section: l.section } : {}),
        ...(l.ownColours ? { ownColours: true } : {}),
      }));
    // Looks drafted before songs held their looks: a look that fires on one
    // song's slide group is that song's part, and the look that fires on the
    // song's plan item is the song's own.
    const songs = new Set<string>();
    for (const l of s.looks)
      if (!l.song && l.trigger.kind === "group" && l.trigger.song) {
        l.song = l.trigger.song;
        l.section = l.trigger.name;
        songs.add(l.trigger.song.toLowerCase());
      }
    for (const l of s.looks) if (!l.song && l.trigger.kind === "pco" && songs.has(l.trigger.title.toLowerCase())) l.song = l.trigger.title;
  if (r.haze && typeof r.haze === "object")
    s.haze = {
      level: typeof r.haze.level === "number" ? r.haze.level : s.haze.level,
      times: Array.isArray(r.haze.times) ? r.haze.times : s.haze.times,
      ...(typeof r.haze.tankHours === "number" && r.haze.tankHours > 0 ? { tankHours: r.haze.tankHours } : {}),
    };
  if (r.screen && typeof r.screen === "object")
    s.screen = {
      source: typeof r.screen.source === "string" ? r.screen.source : "",
      ...(Array.isArray(r.screen.lights)
        ? { lights: r.screen.lights.filter((x: unknown) => typeof x === "string") }
        : // Picked by area before lights could be picked one by one.
          ((old: unknown) =>
            Array.isArray(old) && old.length ? { lights: s.areas.filter((a) => old.includes(a.id) && a.id !== "front" && a.id !== "house").flatMap((a) => a.fixtureIds) } : {})(
            (r.screen as { areaIds?: unknown }).areaIds,
          )),
      fade: typeof r.screen.fade === "number" ? Math.max(0, Math.min(10, r.screen.fade)) : 3,
    };
  if (Array.isArray(r.slideCues))
    s.slideCues = r.slideCues.filter(
      (c: Partial<SlideCue>) => c && typeof c.id === "string" && typeof c.presentation === "string" && typeof c.slide === "number" && c.slide >= 0 && typeof c.lookId === "string",
    );
  if (r.setColours && typeof r.setColours === "object") {
    const byte = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 255 ? Math.round(x) : null);
    s.setColours = Object.fromEntries(
      Object.entries(r.setColours as Record<string, { r?: unknown; g?: unknown; b?: unknown }>).flatMap(([id, c]) => {
        const [rr, gg, bb] = [byte(c?.r), byte(c?.g), byte(c?.b)];
        return rr === null || gg === null || bb === null ? [] : [[id, { r: rr, g: gg, b: bb }]];
      }),
    );
  }
  if (r.faders && typeof r.faders === "object")
    s.faders = Object.fromEntries(Object.entries(r.faders).filter(([, k]) => k && typeof k.channel === "number" && typeof k.cc === "number"));
  if (r.beams && typeof r.beams === "object") s.beams = Object.fromEntries(Object.entries(r.beams).filter(([, b]) => b && typeof b === "object"));
  s.schedule = Array.isArray(r.schedule) ? r.schedule.filter((x) => x && x.id && x.what && x.when) : fromHazeTimes(s.haze.times);
  if (typeof r.lockPin === "string") s.lockPin = r.lockPin;
  if (Array.isArray(r.moved)) s.moved = r.moved;
  if (Array.isArray(r.aims)) s.aims = r.aims.filter((a) => a && a.id && a.positions);
  if (typeof r.quitDark === "boolean") s.quitDark = r.quitDark;
  if (r.midi && typeof r.midi === "object") s.midi = r.midi;
  if (r.output && typeof r.output === "object")
    s.output = {
      usb: r.output.usb !== false,
      net: Array.isArray(r.output.net) ? r.output.net.filter((o) => o && o.id && (o.kind === "artnet" || o.kind === "sacn")) : [],
    };
  if (Array.isArray(r.serviceTimes)) s.serviceTimes = r.serviceTimes.filter((w) => w && w.id && Array.isArray(w.days) && typeof w.at === "string" && typeof w.minutes === "number");
  if (Array.isArray(r.themes)) s.themes = r.themes.filter((t) => t && t.id && t.name && Array.isArray(t.colours) && t.colours.length);
  if (Array.isArray(r.profiles)) s.profiles = r.profiles.filter((p) => p && p.id && Array.isArray(p.modes));
  if (r.room && typeof r.room.aspect === "number" && Array.isArray(r.room.things))
    s.room = { aspect: Math.max(0.5, Math.min(4, r.room.aspect)), things: r.room.things.filter((t) => t && t.id && typeof t.x === "number") };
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

/** The stage's edges on the plan: the platforms' extent, or a guess. */
export function stageBounds(room: Room): { left: number; right: number; back: number; front: number } {
  const ps = room.things.filter((t): t is Extract<RoomThing, { kind: "platform" }> => t.kind === "platform");
  if (!ps.length) return { left: 0.15, right: 0.85, back: 0.1, front: 0.5 };
  return {
    left: Math.min(...ps.map((p) => p.x)),
    right: Math.max(...ps.map((p) => p.x + p.w)),
    back: Math.min(...ps.map((p) => p.y)),
    front: Math.max(...ps.map((p) => p.y + p.h)),
  };
}

/** Where a light placed on the room plan shows on the front stage view:
 *  the same across; on the back or front truss when it hangs, the back or
 *  front of the floor when it stands, and along the bottom when it's out
 *  in the room. Unplaced lights keep their own spot. */
export function frontOf(f: PatchedFixture, room: Room, onFloor: boolean): { x: number; y: number } {
  if (!f.plan) return { x: f.x, y: f.y };
  const b = stageBounds(room);
  const span = Math.max(0.2, b.right - b.left);
  const x = Math.max(0.03, Math.min(0.97, 0.06 + (0.88 * (f.plan.x - (b.left - 0.04))) / (span + 0.08)));
  // Out in the room: along the bottom, nearest the viewer.
  if (f.plan.y > b.front + 0.03) return { x, y: 0.88 };
  // On stage: the back or front truss, or the back or front of the floor.
  const back = (f.plan.y - b.back) / Math.max(0.05, b.front - b.back) < 0.5;
  return { x, y: onFloor ? ROW_Y[back ? 2 : 3] : ROW_Y[back ? 0 : 1] };
}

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
    { id: "house", name: "House lights", level: 1, fixtureIds: pick((_, k) => k === "dimmer") },
  ];
  return areas.filter((a) => a.fixtureIds.length > 0);
}

/** The look after `id` in service order, wrapping to nothing at the end. */
export function nextLook(looks: Look[], id: string | null): Look | null {
  // Song sections play on the song's slides; GO steps over them.
  const list = looks.filter((l) => !isSection(l) || l.id === id);
  if (!list.length) return null;
  const i = list.findIndex((l) => l.id === id);
  const after = list.slice(i + 1).find((l) => !isSection(l));
  return after ?? null;
}

/** The look before this one in the GO order (song parts stepped over). */
export function prevLook(looks: Look[], id: string | null): Look | null {
  const list = looks.filter((l) => !isSection(l) || l.id === id);
  const i = list.findIndex((l) => l.id === id);
  if (i <= 0) return null;
  return [...list.slice(0, i)].reverse().find((l) => !isSection(l)) ?? null;
}

/** The first address in a universe (1 by default) where `size` channels are all free, or 0. */
export function freeAddress(fixtures: PatchedFixture[], footprint: (f: PatchedFixture) => number, size: number, universe = 1): number {
  const used: boolean[] = new Array(513).fill(false);
  for (const f of fixtures) if ((f.universe || 1) === universe) for (let c = f.address; c < f.address + footprint(f) && c <= 512; c++) used[c] = true;
  for (let a = 1; a + size - 1 <= 512; a++) {
    let ok = true;
    for (let c = a; c < a + size; c++) if (used[c]) { ok = false; a = c; break; }
    if (ok) return a;
  }
  return 0;
}

/** Looks from another lighting file, added to this show. Each light is
 *  matched by its id, then its name, then its address and type; values for
 *  lights that aren't here are dropped, and a look left with nothing is
 *  skipped. Aim points the file uses become plain positions. */
export function mergeLooks(show: Show, raw: unknown): { show: Show; added: string[]; skipped: string[]; unmatched: string[] } {
  const inc = readShow(raw);
  const byId = new Map(show.fixtures.map((f) => [f.id, f.id]));
  const byName = new Map(show.fixtures.map((f) => [f.name.trim().toLowerCase(), f.id]));
  const byAddr = new Map(show.fixtures.map((f) => [`${f.universe}.${f.address}.${f.profileId}`, f.id]));
  const map = new Map<string, string>();
  const unmatched: string[] = [];
  for (const f of inc.fixtures) {
    const to = byId.get(f.id) ?? byName.get(f.name.trim().toLowerCase()) ?? byAddr.get(`${f.universe}.${f.address}.${f.profileId}`);
    if (to) map.set(f.id, to);
    else unmatched.push(f.name);
  }
  // A file with looks but no rig (written by hand) uses this show's ids.
  const id = (x: string) => map.get(x) ?? (inc.fixtures.length ? undefined : byId.get(x));
  const names = new Set(show.looks.map((l) => l.name.toLowerCase()));
  const added: string[] = [], skipped: string[] = [];
  const looks: Look[] = [];
  for (const l of inc.looks) {
    const values: Record<string, FixtureValues> = {};
    for (const [fid, v0] of Object.entries(l.values)) {
      const to = id(fid);
      if (!to) continue;
      const v = v0.aim ? (({ aim: _a, ...rest }) => rest)(resolveAim(v0, fid, inc.aims)) : v0;
      values[to] = v;
    }
    const effects = l.effects.map((e) => ({ ...e, fixtureIds: e.fixtureIds.map(id).filter((x): x is string => !!x) })).filter((e) => e.fixtureIds.length);
    if (!Object.keys(values).length && !effects.length) {
      skipped.push(l.name);
      continue;
    }
    let name = l.name;
    while (names.has(name.toLowerCase())) name = tr`${name} (imported)`;
    names.add(name.toLowerCase());
    const then = l.then?.lookId ? undefined : l.then;
    looks.push({ ...l, id: `look${Date.now().toString(36)}${looks.length}`, name, values, effects, ...(then ? { then } : {}) });
    added.push(name);
  }
  return { show: { ...show, looks: [...show.looks, ...looks] }, added, skipped, unmatched };
}
