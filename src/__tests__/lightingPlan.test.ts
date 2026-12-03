import { describe, expect, it } from "vitest";
import { inBox, lineUp, mirrorPositions, poolOf, snap, spaceEvenly, stageFront } from "../lib/lighting/plan";
import { emptyRoom, frontOf, readShow, stageBounds, type Room } from "../lib/lighting/show";
import type { PatchedFixture } from "../lib/lighting/types";

const fx = (id: string, plan?: { x: number; y: number }): PatchedFixture => ({ id, name: id, profileId: "p", mode: "m", universe: 1, address: 1, x: 0.5, y: 0.5, ...(plan ? { plan } : {}) });
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe("arranging lights on the room plan", () => {
  const row = [fx("a", { x: 0.1, y: 0.3 }), fx("b", { x: 0.5, y: 0.34 }), fx("c", { x: 0.2, y: 0.32 }), fx("off")];

  it("lines lights up across at their average, leaving unplaced ones alone", () => {
    const out = lineUp(row, true);
    expect(Object.keys(out).sort()).toEqual(["a", "b", "c"]);
    for (const p of Object.values(out)) near(p.y, 0.32);
    expect(out.a.x).toBe(0.1);
  });

  it("spaces lights evenly between the outside two, in order", () => {
    const out = spaceEvenly(row);
    near(out.a.x, 0.1);
    near(out.c.x, 0.3);
    near(out.b.x, 0.5);
  });

  it("mirrors left to right about the middle", () => {
    near(mirrorPositions(row).a.x, 0.9);
  });

  it("picks lights inside a dragged box, whichever way it was dragged", () => {
    expect(inBox(row, { x: 0.25, y: 0.4 }, { x: 0.05, y: 0.2 }).sort()).toEqual(["a", "c"]);
  });

  it("snaps to a square grid", () => {
    const p = snap({ x: 0.123, y: 0.5 }, 100, 2);
    near(p.x, 0.12);
    near(p.y, 0.5);
  });
});

describe("where light lands and where lights show", () => {
  it("a hanging light pointing straight down lands under itself, tilted lands out toward the room", () => {
    expect(poolOf({ x: 0.5, y: 0.2 }, 1.6, { yaw: 0, tilt: 0 }, false).reach).toBe(0);
    const out = poolOf({ x: 0.5, y: 0.2 }, 1.6, { yaw: 0, tilt: 45 }, false);
    near(out.x, 0.5);
    expect(out.y).toBeGreaterThan(0.2);
    const right = poolOf({ x: 0.5, y: 0.2 }, 1.6, { yaw: 90, tilt: 45 }, false);
    expect(right.x).toBeGreaterThan(0.5);
    near(right.y, 0.2);
  });

  it("puts placed lights on the stage view: hanging up high, standing low, out front along the bottom", () => {
    const room: Room = { aspect: 1.6, things: [{ id: "s", kind: "platform", x: 0.2, y: 0.1, w: 0.6, h: 0.4, name: "Stage" }] };
    expect(stageBounds(room)).toEqual({ left: 0.2, right: 0.8, back: 0.1, front: 0.5 });
    expect(stageFront(room)).toBe(0.5);
    const hung = frontOf(fx("h", { x: 0.5, y: 0.1 }), room, false);
    const floor = frontOf(fx("f", { x: 0.5, y: 0.1 }), room, true);
    const house = frontOf(fx("o", { x: 0.5, y: 0.8 }), room, false);
    near(hung.x, 0.5);
    expect(hung.y).toBeLessThan(floor.y);
    expect(house.y).toBeGreaterThan(0.8);
    expect(frontOf(fx("u"), room, false)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("an older show without a room gets one, and lights go dark on quit unless told otherwise", () => {
    const s = readShow({ fixtures: [] });
    expect(s.room).toEqual(emptyRoom());
    expect(s.quitDark).toBe(true);
    expect(readShow({ quitDark: false }).quitDark).toBe(false);
  });
});

import { patchInfo } from "../lib/lighting/dmx";

describe("lamps that don't dim evenly", () => {
  it("sends the booth a trim for the lamp's dimmer only", () => {
    const bulb = { name: "m", channels: [{ name: "Intensity", attr: "intensity" as const }] };
    const rgb = { name: "m", channels: [{ name: "R", attr: "red" as const }, { name: "G", attr: "green" as const }, { name: "B", attr: "blue" as const }] };
    const lamp = { ...fx("b5"), address: 5, dimming: { from: 0.3, to: 0.9, switchOnly: false } };
    const wash = { ...fx("w"), address: 10, dimming: { from: 0.3, to: 1, switchOnly: true } };
    const info = patchInfo([lamp, wash, { ...fx("plain"), address: 20 }], (f) => (f.id === "w" ? rgb : bulb));
    expect(info.trims).toEqual([[5, 77, 230, false]]);
    expect(info.intensity).toEqual([5, 10, 11, 12, 20]);
  });
});

import { borrowsFrom, cueOnSlide, groupKey, itemLook, slideOwnLook, lightsCue, lookForGroup, lookNamed, onLinkedSlide, sameSlide, slidePlan, type SlideCue } from "../lib/lighting/show";
import { parseSlides } from "../lib/slideOrder";

describe("looks that follow the song", () => {
  it("matches slide groups without case or numbers", () => {
    expect(groupKey("Chorus 2")).toBe(groupKey("chorus"));
    expect(groupKey("Pre-Chorus")).toBe("pre chorus");
    expect(groupKey("Pre-Chorus")).not.toBe(groupKey("Chorus"));
    expect(groupKey("Verse 1")).toBe("verse");
  });

  const mk = (id: string, trigger: Look["trigger"], song?: string, section?: string): Look => ({ id, name: id, category: "song" as Look["category"], fade: 2, trigger, values: {}, effects: [], song, section });
  const looks: Look[] = [
    mk("main", { kind: "pco", title: "No One" }, "No One"),
    mk("verse", { kind: "group", name: "Verse", song: "No One" }, "No One", "Verse"),
    mk("chorus", { kind: "group", name: "Chorus", song: "No One" }, "No One", "Chorus"),
    mk("bridge", { kind: "group", name: "Bridge", song: "No One" }, "No One", "Bridge"),
    mk("sermon", { kind: "pco", title: "Sermon" }),
    mk("anyTag", { kind: "group", name: "Tag" }),
  ];
  const pick = (song: string, group: string, from = looks) => lookForGroup(from, song, group)?.id ?? null;

  it("plays the song's own section look, numbers and all", () => {
    expect(pick("No One (feat. ", "Bridge 2")).toBe("bridge");
    expect(pick("No One (feat. ", "Chorus")).toBe("chorus");
  });

  it("lends a look to sections that have none", () => {
    expect(pick("No One (feat. ", "Pre Chorus")).toBe("verse");
    expect(pick("No One (feat. ", "Pre-Chorus")).toBe("verse");
    expect(pick("No One (feat. ", "Refrain")).toBe("chorus");
    expect(pick("No One (feat. ", "Intro")).toBe("main");
    expect(pick("No One (feat. ", "Interlude")).toBe("main");
    expect(pick("No One (feat. ", "Ending")).toBe("main");
  });

  it("an every-song look for the section still wins over borrowing", () => {
    expect(pick("No One (feat. ", "Tag")).toBe("anyTag");
    expect(pick("No One (feat. ", "Tag", looks.filter((l) => l.id !== "anyTag"))).toBe("chorus");
  });

  it("never pulls the lights back on slides that aren't a song", () => {
    expect(pick("Sermon Notes", "Point 1")).toBe(null);
    expect(pick("Announcements", "Intro")).toBe(null);
  });

  it("knows what borrows what", () => {
    expect(borrowsFrom("Pre Chorus 2")).toBe("verse");
    expect(borrowsFrom("Tag")).toBe("chorus");
    expect(borrowsFrom("Outro")).toBe(null);
  });
});

import { mergeLooks } from "../lib/lighting/show";

describe("adding looks from a file", () => {
  const here = { ...readShow({}), fixtures: [fx("a1", { x: 0.2, y: 0.2 }), { ...fx("b1"), name: "Front 2", address: 20 }] };
  here.looks = [{ id: "l0", name: "Walk in", category: "Other", fade: 3, trigger: { kind: "tap" }, effects: [], values: {} }];

  it("matches lights by id or name, drops the rest, and never clobbers a look's name", () => {
    const file = {
      fixtures: [{ ...fx("zz"), name: "front 2", address: 99 }, fx("a1"), { ...fx("gone"), name: "Gone", address: 300 }],
      looks: [
        { id: "x", name: "Walk in", category: "Other", fade: 2, trigger: { kind: "tap" }, effects: [], values: { zz: { intensity: 0.5 }, a1: { intensity: 1 }, gone: { intensity: 1 } } },
        { id: "y", name: "Nothing here", category: "Other", fade: 2, trigger: { kind: "tap" }, effects: [], values: { gone: { intensity: 1 } } },
      ],
    };
    const r = mergeLooks(here, file);
    expect(r.added).toEqual(["Walk in (imported)"]);
    expect(r.skipped).toEqual(["Nothing here"]);
    expect(r.unmatched).toEqual(["Gone"]);
    const look = r.show.looks[1];
    expect(look.values).toEqual({ b1: { intensity: 0.5 }, a1: { intensity: 1 } });
  });

  it("takes a hand-written file of looks that uses this show's light ids", () => {
    const r = mergeLooks(here, { looks: [{ id: "q", name: "Sermon", category: "Speaking", fade: 4, trigger: { kind: "tap" }, effects: [], values: { a1: { intensity: 0.8, color: { r: 255, g: 200, b: 150 } } } }] });
    expect(r.added).toEqual(["Sermon"]);
    expect(r.show.looks[1].values.a1.intensity).toBe(0.8);
  });
});

import { sameSong } from "../lib/lighting/show";

describe("section looks for one song", () => {
  it("knows a ProPresenter presentation is the plan's song", () => {
    expect(sameSong("Way Maker (Key of E)", "Way Maker")).toBe(true);
    expect(sameSong("WAY MAKER", "Way Maker")).toBe(true);
    expect(sameSong("Goodness of God", "Way Maker")).toBe(false);
    expect(sameSong("", "Way Maker")).toBe(false);
  });
});

import { lookOutline, moveInOutline, nextLook, prevLook, songLooks, type Look } from "../lib/lighting/show";

describe("songs hold their looks", () => {
  const lk = (id: string, extra: Partial<Look> = {}): Look => ({ id, name: id, category: "Worship", fade: 2, trigger: { kind: "tap" }, values: {}, effects: [], ...extra });
  const looks = [
    lk("walk"),
    lk("wm", { song: "Way Maker", trigger: { kind: "pco", title: "Way Maker" } }),
    lk("wmV", { song: "Way Maker", section: "Verse" }),
    lk("wmC", { song: "way maker", section: "Chorus" }),
    lk("talk"),
    lk("lost", { song: "Gone Song", section: "Bridge" }),
  ];

  it("nests a song's parts under its own look", () => {
    const o = lookOutline(looks);
    expect(o.map((x) => [x.look.id, x.parts.map((p) => p.id)])).toEqual([
      ["walk", []],
      ["wm", ["wmV", "wmC"]],
      ["talk", []],
      ["lost", []],
    ]);
    expect(songLooks(looks, "WAY MAKER").map((l) => l.id)).toEqual(["wm", "wmV", "wmC"]);
  });

  it("GO and Back step over song parts", () => {
    expect(nextLook(looks, "wm")?.id).toBe("talk");
    expect(nextLook(looks, "wmC")?.id).toBe("talk");
    expect(nextLook(looks, null)?.id).toBe("walk");
    expect(prevLook(looks, "talk")?.id).toBe("wm");
    expect(prevLook(looks, "wmV")?.id).toBe("wm");
    expect(prevLook(looks, "walk")).toBeNull();
  });

  it("moves a song with its parts, and a part within its song", () => {
    expect(moveInOutline(looks, "wm", 1).map((l) => l.id)).toEqual(["walk", "talk", "wm", "wmV", "wmC", "lost"]);
    expect(moveInOutline(looks, "talk", -1).map((l) => l.id)).toEqual(["walk", "talk", "wm", "wmV", "wmC", "lost"]);
    expect(moveInOutline(looks, "wmC", -1).map((l) => l.id)).toEqual(["walk", "wm", "wmC", "wmV", "talk", "lost"]);
    expect(moveInOutline(looks, "wmV", -1)).toBe(looks);
  });

  it("finds the songs in looks saved before songs held them", () => {
    const s = readShow({
      looks: [
        { id: "a", name: "Way Maker", category: "Worship", fade: 2, trigger: { kind: "pco", title: "Way Maker" }, values: {}, effects: [] },
        { id: "b", name: "Way Maker, Chorus", category: "Worship", fade: 2, trigger: { kind: "group", name: "Chorus", song: "Way Maker" }, values: {}, effects: [] },
        { id: "c", name: "Every chorus", category: "Worship", fade: 2, trigger: { kind: "group", name: "Chorus" }, values: {}, effects: [] },
      ],
    });
    expect(s.looks.map((l) => [l.song ?? null, l.section ?? null])).toEqual([
      ["Way Maker", null],
      ["Way Maker", "Chorus"],
      [null, null],
    ]);
  });
});

import { removeLooks } from "../lib/lighting/show";

describe("deleting looks", () => {
  const lk = (id: string, extra: Partial<Look> = {}): Look => ({ id, name: id, category: "Worship", fade: 2, trigger: { kind: "tap" }, values: {}, effects: [], ...extra });
  it("removes several at once and forgets a follow-on to a deleted look", () => {
    const looks = [lk("a", { then: { after: 10, lookId: "c" } }), lk("b", { then: { after: 5, lookId: null } }), lk("c"), lk("d")];
    const left = removeLooks(looks, ["c", "d"]);
    expect(left.map((l) => l.id)).toEqual(["a", "b"]);
    expect(left[0].then).toBeUndefined();
    expect(left[1].then).toEqual({ after: 5, lookId: null });
  });
});

import { cueAt, readTime, showTime } from "../lib/lighting/show";

describe("sequences", () => {
  const cues = [
    { at: 32, lookId: "drop" },
    { at: 5, lookId: "build" },
    { at: 65, lookId: "calm", fade: 4 },
  ];
  it("plays the cue whose time has come, wherever the clock jumps", () => {
    expect(cueAt(cues, 0)).toBe(-1);
    expect(cueAt(cues, 5)).toBe(1);
    expect(cueAt(cues, 40)).toBe(0);
    expect(cueAt(cues, 600)).toBe(2);
    expect(cueAt(cues, 10)).toBe(1); // scrubbed back
  });
  it("reads and shows times as minutes and seconds", () => {
    expect(readTime("1:05")).toBe(65);
    expect(readTime("32")).toBe(32);
    expect(readTime("0:07.5")).toBe(7.5);
    expect(readTime("soon")).toBeNull();
    expect(showTime(65)).toBe("1:05");
    expect(showTime(7.5)).toBe("0:07.5");
  });
  it("keeps cues through a save and drops cues to deleted looks", () => {
    const s = readShow({ looks: [{ id: "a", name: "Intro", category: "Worship", fade: 2, trigger: { kind: "tap" }, values: {}, effects: [], cues, cueClock: "media" }] });
    expect(s.looks[0].cues).toHaveLength(3);
    expect(s.looks[0].cueClock).toBe("media");
    expect(removeLooks(s.looks, ["drop"])[0].cues?.map((c) => c.lookId)).toEqual(["build", "calm"]);
  });
});

import { followMedia } from "../lib/lighting/show";

describe("a sequence on ProPresenter's media clock", () => {
  const s0 = { media: null, stoppedSince: null };
  it("follows the media playing as it starts, and ends when other media takes over", () => {
    let st = followMedia(s0, { uuid: "intro", is_playing: true }, 1_000, 0);
    expect(st).toEqual({ media: "intro", stoppedSince: null, end: false });
    st = followMedia(st, { uuid: "intro", is_playing: true }, 60_000, 0);
    expect(st.end).toBe(false);
    expect(followMedia(st, { uuid: "loop", is_playing: true }, 70_000, 0).end).toBe(true);
  });
  it("takes the video that starts just after its look, over the background before it", () => {
    let st = followMedia(s0, { uuid: "background", is_playing: true }, 500, 0);
    st = followMedia(st, { uuid: "intro", is_playing: true }, 2_000, 0);
    expect(st.media).toBe("intro");
  });
  it("ends after half a minute with nothing playing, not on a short pause", () => {
    let st = followMedia({ media: "intro", stoppedSince: null }, { uuid: "intro", is_playing: false }, 10_000, 0);
    expect(st.end).toBe(false);
    st = followMedia(st, { uuid: "intro", is_playing: true }, 20_000, 0);
    expect(st.stoppedSince).toBeNull();
    st = followMedia(st, { uuid: "intro", is_playing: false }, 30_000, 0);
    expect(followMedia(st, { uuid: "intro", is_playing: false }, 61_000, 0).end).toBe(true);
  });
});

describe("looks on one exact slide", () => {
  it("reads lights: from a slide's notes", () => {
    expect(lightsCue("lights: Sermon")).toBe("Sermon");
    expect(lightsCue("Pastor walks up\nLight:  Altar Call  \nmore")).toBe("Altar Call");
    expect(lightsCue("tap:go")).toBe(null);
    expect(lightsCue(undefined)).toBe(null);
    expect(lightsCue("Turn the lights: down later")).toBe(null);
  });

  it("finds the look by name, any case", () => {
    const looks = [{ id: "a", name: "Sermon " }, { id: "b", name: "Altar call" }] as Parameters<typeof lookNamed>[0];
    expect(lookNamed(looks, "sermon")?.id).toBe("a");
    expect(lookNamed(looks, "Altar Call")?.id).toBe("b");
    expect(lookNamed(looks, "Prayer")).toBe(null);
  });

  it("keeps each slide's notes", () => {
    const slides = parseSlides({ presentation: { groups: [{ name: "Sermon Look", slides: [{ text: "", notes: "lights: Sermon" }, { text: "Point 1" }] }] } });
    expect(slides.map((x) => x.notes ?? null)).toEqual(["lights: Sermon", null]);
  });

  it("a slide link follows its words when slides are added before it", () => {
    const t = { kind: "pro" as const, presentation: "SERMON TEMPLATE", slide: 2, text: "Let's pray" };
    const before = [{ text: "Welcome" }, { text: "Point 1" }, { text: "Let's pray" }];
    expect(onLinkedSlide(t, "SERMON TEMPLATE", 2, before)).toBe(true);
    expect(onLinkedSlide(t, "SERMON TEMPLATE", 1, before)).toBe(false);
    expect(onLinkedSlide(t, "Other file", 2, before)).toBe(false);
    const after = [{ text: "Welcome" }, { text: "New slide" }, { text: "Point 1" }, { text: "Let's pray" }];
    expect(onLinkedSlide(t, "SERMON TEMPLATE", 3, after)).toBe(true);
    expect(onLinkedSlide(t, "SERMON TEMPLATE", 2, after)).toBe(false);
    // An old link with no words saved goes by number.
    expect(onLinkedSlide({ kind: "pro", presentation: "X", slide: 1 }, "X", 1, after)).toBe(true);
  });
});

describe("looks dropped on slides", () => {
  const mk = (id: string, trigger: Look["trigger"], song?: string, section?: string): Look => ({ id, name: id, category: "song" as Look["category"], fade: 2, trigger, values: {}, effects: [], song, section });
  const looks: Look[] = [
    mk("main", { kind: "pco", title: "No One" }, "No One"),
    mk("verse", { kind: "group", name: "Verse", song: "No One" }, "No One", "Verse"),
    mk("chorus", { kind: "group", name: "Chorus", song: "No One" }, "No One", "Chorus"),
    mk("Hit", { kind: "tap" }),
    mk("Sermon", { kind: "tap" }),
  ];
  const slides = [
    { group: "Intro", text: "" },
    { group: "Verse 1", text: "line a" },
    { group: "Verse 1", text: "line b" },
    { group: "Pre Chorus", text: "build" },
    { group: "Chorus", text: "big line" },
    { group: "Chorus", text: "big line 2" },
  ];
  const cue = (slide: number, lookId: string, extra: Partial<SlideCue> = {}): SlideCue => ({ id: `c${slide}`, presentation: "No One (feat. ", presUuid: "U1", slide, text: slides[slide].text || undefined, lookId, ...extra });

  it("starts an item with its Planning Center look, and a slide's own look wins", () => {
    const sermon = [...looks, mk("SermonItem", { kind: "pco", title: "Sermon" })];
    expect(itemLook(sermon, "SERMON TEMPLATE")?.id).toBe("SermonItem");
    expect(itemLook(sermon, "Announcements")).toBeNull();
    const two = [{ group: "", text: "Title" }, { group: "", text: "Point one" }];
    const plan = slidePlan(sermon, [], "SERMON TEMPLATE", "S1", two, itemLook(sermon, "SERMON TEMPLATE"));
    expect(plan.map((p) => [p.look?.id, p.why, p.changes])).toEqual([
      ["SermonItem", "song", true],
      ["SermonItem", "held", false],
    ]);
    // A look dropped on the first slide beats the item's look.
    const dropped = slidePlan(sermon, [{ id: "x", presentation: "SERMON TEMPLATE", slide: 0, lookId: "Hit" }], "SERMON TEMPLATE", "S1", two, itemLook(sermon, "SERMON TEMPLATE"));
    expect(dropped[0].look?.id).toBe("Hit");
  });

  it("knows which slides keep their own look when Planning Center moves on", () => {
    // A dropped look and a section look count; the song's own look doesn't.
    expect(slideOwnLook(looks, [cue(0, "Hit")], "No One (feat. ", "U1", 0, slides)?.id).toBe("Hit");
    expect(slideOwnLook(looks, [], "No One (feat. ", "U1", 1, slides)?.id).toBe("verse");
    expect(slideOwnLook(looks, [], "No One (feat. ", "U1", 0, slides)).toBeNull();
    expect(slideOwnLook(looks, [], "No One (feat. ", "U1", 9, slides)).toBeNull();
  });

  it("knows a slide by number, or by its words when it moved", () => {
    expect(sameSlide(2, "line b", 2, slides)).toBe(true);
    const moved = [{ text: "new" }, ...slides];
    expect(sameSlide(2, "line b", 3, moved)).toBe(true);
    expect(sameSlide(2, "line b", 2, moved)).toBe(false);
    expect(sameSlide(2, undefined, 2, moved)).toBe(true);
  });

  it("finds a cue by the file's id, or by its name when the id changed", () => {
    const c = [cue(4, "Hit")];
    expect(cueOnSlide(c, "Renamed", "U1", 4, slides)?.lookId).toBe("Hit");
    expect(cueOnSlide(c, "No One (feat. ", "U2", 4, slides)?.lookId).toBe("Hit");
    expect(cueOnSlide(c, "Other", "U2", 4, slides)).toBe(null);
    expect(cueOnSlide(c, "No One (feat. ", "U1", 5, slides)).toBe(null);
  });

  it("walks the song like the live follow does", () => {
    const plan = slidePlan(looks, [], "No One (feat. ", "U1", slides);
    expect(plan.map((p) => [p.look?.id ?? null, p.why, p.changes])).toEqual([
      ["main", "section", true], // the intro borrows the song's own look
      ["verse", "section", true],
      ["verse", "held", false],
      ["verse", "section", false], // pre chorus borrows the verse look: no change
      ["chorus", "section", true],
      ["chorus", "held", false],
    ]);
  });

  it("a dropped look wins on its slide, and the next section takes over", () => {
    const plan = slidePlan(looks, [cue(2, "Hit")], "No One (feat. ", "U1", slides);
    expect(plan.map((p) => [p.look?.id, p.why])).toEqual([
      ["main", "section"],
      ["verse", "section"],
      ["Hit", "cue"],
      ["verse", "section"],
      ["chorus", "section"],
      ["chorus", "held"],
    ]);
  });

  it("a dropped look on a section's first slide holds through that section", () => {
    const plan = slidePlan(looks, [cue(4, "Hit")], "No One (feat. ", "U1", slides);
    expect(plan.slice(4).map((p) => [p.look?.id, p.why])).toEqual([
      ["Hit", "cue"],
      ["Hit", "held"],
    ]);
  });

  it("notes win over a dropped look, and a missing name is flagged", () => {
    const withNotes = slides.map((x, i) => (i === 4 ? { ...x, notes: "lights: Sermon" } : i === 5 ? { ...x, notes: "lights: Nope" } : x));
    const plan = slidePlan(looks, [cue(4, "Hit")], "No One (feat. ", "U1", withNotes);
    expect([plan[4].look?.id, plan[4].why]).toEqual(["Sermon", "notes"]);
    expect(plan[5].missing).toBe("Nope");
  });

  it("ignores a cue whose look is gone", () => {
    const plan = slidePlan(looks, [cue(2, "deleted")], "No One (feat. ", "U1", slides);
    expect([plan[2].look?.id, plan[2].why]).toEqual(["verse", "held"]);
  });

  it("reads saved cues, dropping broken ones", () => {
    const s = readShow({ slideCues: [cue(1, "Hit"), { id: "x", presentation: "A", slide: -1, lookId: "Hit" }, { id: "y", slide: 2, lookId: "Hit" }, null] });
    expect(s.slideCues.map((c) => c.id)).toEqual(["c1"]);
  });
});
