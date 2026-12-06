import { describe, expect, it } from "vitest";
import type { Look } from "../lib/lighting/show";
import { announcementLeads, cueOnSlide, itemLookToPlay, slideCueLook, type SlideCue } from "../lib/lighting/show";
import { parseSlides } from "../lib/slideOrder";
import { activeAnnouncementDeck, announcementSlideIndex } from "../lib/status";
import type { PpStatus } from "../store";

// The cases behind these come from a Sunday where cues were missed: a sermon
// file in the playlist twice (its Beginning and its Ending), the Sermon item's
// look replacing Sermon Lights mid sermon, and walk-out loops on the
// announcements layer.

const mk = (id: string, trigger: Look["trigger"], extra: Partial<Look> = {}): Look => ({ id, name: id, category: "song" as Look["category"], fade: 2, trigger, values: {}, effects: [], ...extra });

// A sermon file like the booth's: two arrangements built from different groups.
const sermonFile = {
  presentation: {
    id: { uuid: "SERMON", name: "SERMON TEMPLATE" },
    groups: [
      { uuid: "G-BEGIN", name: "", slides: [{ text: "" }, { text: "" }, { text: "" }] },
      { uuid: "G-END", name: "", slides: [{ text: "" }, { text: "" }] },
    ],
    arrangements: [
      { id: { uuid: "A-BEGIN", name: "Beginning" }, groups: ["G-BEGIN"] },
      { id: { uuid: "A-END", name: "Ending 2026" }, groups: ["G-END"] },
    ],
  },
};
const beginning = parseSlides(sermonFile, "A-BEGIN");
const ending = parseSlides(sermonFile, "A-END");

describe("slides know their group", () => {
  it("gives each slide its group's id and its place in the group", () => {
    expect(beginning.map((s) => [s.groupId, s.inGroup])).toEqual([
      ["G-BEGIN", 0],
      ["G-BEGIN", 1],
      ["G-BEGIN", 2],
    ]);
    expect(ending[1]).toMatchObject({ index: 1, groupId: "G-END", inGroup: 1 });
  });
});

describe("a look dropped on a slide", () => {
  const stamped: SlideCue = { id: "c1", presentation: "SERMON TEMPLATE", presUuid: "SERMON", slide: 1, groupId: "G-BEGIN", inGroup: 1, lookId: "sermonLights" };
  const old: SlideCue = { id: "c0", presentation: "SERMON TEMPLATE", presUuid: "SERMON", slide: 1, lookId: "oldLook" };

  it("plays on its own arrangement's slide and not on the other one's", () => {
    expect(cueOnSlide([stamped], "SERMON TEMPLATE", "SERMON", 1, beginning)?.lookId).toBe("sermonLights");
    expect(cueOnSlide([stamped], "SERMON TEMPLATE", "SERMON", 1, ending)).toBeNull();
  });

  it("still finds its slide when the playlist uses another arrangement with the same group", () => {
    const master = parseSlides(sermonFile); // every group, in stored order
    expect(cueOnSlide([stamped], "SERMON TEMPLATE", "SERMON", 1, master)?.lookId).toBe("sermonLights");
    expect(cueOnSlide([stamped], "SERMON TEMPLATE", "SERMON", 4, master)).toBeNull();
  });

  it("keeps working for looks dropped before slides knew their group", () => {
    expect(cueOnSlide([old], "SERMON TEMPLATE", "SERMON", 1, ending)?.lookId).toBe("oldLook");
    expect(cueOnSlide([old], "SERMON TEMPLATE", "SERMON", 1, [])?.lookId).toBe("oldLook");
  });

  it("prefers the one made for this exact slide over an older one on the same number", () => {
    expect(cueOnSlide([old, stamped], "SERMON TEMPLATE", "SERMON", 1, beginning)?.lookId).toBe("sermonLights");
    expect(cueOnSlide([old, stamped], "SERMON TEMPLATE", "SERMON", 1, ending)?.lookId).toBe("oldLook");
  });

  it("counts notes, drops and links, but not a section's look", () => {
    const looks = [mk("verse", { kind: "group", name: "Verse" }), mk("dropped", { kind: "tap" })];
    const slides = [{ group: "Verse", text: "" }];
    expect(slideCueLook(looks, [], "Deck", "D", 0, slides)).toBeNull();
    expect(slideCueLook(looks, [{ id: "x", presentation: "Deck", slide: 0, lookId: "dropped" }], "Deck", "D", 0, slides)?.id).toBe("dropped");
    expect(slideCueLook(looks, [], "Deck", "D", 0, [{ text: "", notes: "lights: verse" }])?.id).toBe("verse");
  });
});

describe("a Planning Center item's look", () => {
  const looks = [mk("sermon", { kind: "pco", title: "Sermon" }), mk("sermonLights", { kind: "tap" }), mk("blackout", { kind: "tap" }), mk("noOne", { kind: "pco", title: "No One" }, { song: "No One" })];
  const idle = { proName: null, proUuid: null, proSlide: null, slides: [] };

  it("plays when its item comes live", () => {
    expect(itemLookToPlay(looks, [], "Sermon", "blackout", null, idle)?.id).toBe("sermon");
    expect(itemLookToPlay(looks, [], "Welcome", "blackout", null, idle)).toBeNull();
    expect(itemLookToPlay(looks, [], null, "blackout", null, idle)).toBeNull();
  });

  it("leaves a look from the sermon's slide alone, even once ProPresenter is on the notes file", () => {
    const hold = { file: "SERMON TEMPLATE", lookId: "sermonLights" };
    const onNotes = { proName: "PETemplate", proUuid: "PE", proSlide: 3, slides: [] };
    expect(itemLookToPlay(looks, [], "Sermon", "sermonLights", hold, onNotes)).toBeNull();
  });

  it("plays again once something else took over from the slide's look", () => {
    const hold = { file: "SERMON TEMPLATE", lookId: "sermonLights" };
    expect(itemLookToPlay(looks, [], "Sermon", "blackout", hold, idle)?.id).toBe("sermon");
  });

  it("isn't held by a slide look from another item's file", () => {
    // Announcements blacked the stage out; the Sermon item still brings its light.
    const hold = { file: "Announcements", lookId: "blackout" };
    expect(itemLookToPlay(looks, [], "Sermon", "blackout", hold, idle)?.id).toBe("sermon");
  });
});

describe("the announcements layer", () => {
  it("reads the deck and its slide from ProPresenter", () => {
    const status = {
      activeAnnouncement: { announcement: { id: { uuid: "PRE", name: "Pre-Service Slides" } } },
      announcementIndex: { announcement_index: { index: 4, presentation_id: { uuid: "PRE", name: "Pre-Service Slides" } } },
    } as unknown as PpStatus;
    expect(activeAnnouncementDeck(status)).toMatchObject({ uuid: "PRE", name: "Pre-Service Slides" });
    expect(announcementSlideIndex(status)).toBe(4);
    expect(announcementSlideIndex({ announcementIndex: { announcement_index: null } } as unknown as PpStatus)).toBeNull();
  });

  it("leads only when the slides layer is empty or the deck went up after it moved", () => {
    expect(announcementLeads(null, 0, 100)).toBe(true);
    expect(announcementLeads(3, 200, 100)).toBe(true);
    // A loop left running under the service.
    expect(announcementLeads(3, 50, 100)).toBe(false);
  });
});
