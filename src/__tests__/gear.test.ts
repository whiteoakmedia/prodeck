import { describe, expect, it } from "vitest";
import {
  ALL_GEAR,
  CARD_GEAR,
  PAGE_GEAR,
  WIDGET_GEAR,
  configuredGear,
  hiddenGearNames,
  inferGear,
  shownGear,
  shows,
  topicGear,
  templateShows,
  pickedGear,
} from "../lib/gear";
import { WIDGETS } from "../widgets/registry";
import { SECTIONS } from "../lib/settingsSections";
import { HELP_BY_ID } from "../help/topics";

describe("what a church has", () => {
  it("shows everything until the list is picked, and with Show everything", () => {
    expect(shownGear(null)).toBeNull();
    expect(shownGear({ gear: ["openlp"], gear_set: false })).toBeNull();
    expect(shownGear({ gear: ["openlp"], gear_set: true, gear_all: true })).toBeNull();
    const g = shownGear({ gear: ["openlp", "nonsense"], gear_set: true });
    expect([...g!]).toEqual(["openlp"]);
  });

  it("never hides anything that's set up", () => {
    const g = shownGear({ gear: ["openlp"], gear_set: true, obs_enabled: true, pp_host: "10.0.0.5" }, ["lighting"]);
    expect(shows(["obs"], g)).toBe(true);
    expect(shows(["propresenter"], g)).toBe(true);
    expect(shows(["lighting"], g)).toBe(true);
    expect(shows(["atem"], g)).toBe(false);
    expect(shows([], g)).toBe(true);
    expect(shows(undefined, g)).toBe(true);
    expect(shows(["atem", "openlp"], g)).toBe(true);
  });

  it("reads what's set up from settings", () => {
    expect(configuredGear({ pp_host: " ", avantis_enabled: true, music_app: "spotify", multitrack_device: "Dante Virtual Soundcard" })).toEqual([
      "desk",
      "recording",
      "music",
    ]);
    expect(configuredGear(null)).toEqual([]);
    expect(configuredGear({ multitrack_device: null, multitrack_names: { "1": "Room L" } })).toEqual(["recording"]);
    expect(configuredGear({ multitrack_device: null, multitrack_names: {}, multitrack_sources: {} })).toEqual([]);
  });

  it("fills the list in from settings, dashboards, lights, TVs and a Planning Center sign-in", () => {
    expect(inferGear({ obs_enabled: true }, { widgetTypes: ["video_input", "clock", "lx_go"], tvs: 2, pcoSignedIn: true })).toEqual([
      "pco",
      "obs",
      "ndi",
      "tv",
      "lighting",
    ]);
    expect(inferGear({}, {})).toEqual([]);
    expect(inferGear({}, { lights: 12 })).toEqual(["lighting"]);
  });

  it("names what a Settings section has tucked away", () => {
    const g = shownGear({ gear: ["openlp"], gear_set: true });
    expect(hiddenGearNames(["set-pp", "set-openlp", "set-obs", "set-gemini", "set-web"], g)).toEqual(["ProPresenter", "OBS Studio"]);
    expect(hiddenGearNames(["set-pp"], null)).toEqual([]);
  });

  it("knows what every tile needs, so a new tile can't slip through", () => {
    const missing = WIDGETS.map((w) => w.type).filter((t) => !(t in WIDGET_GEAR));
    expect(missing).toEqual([]);
    for (const needs of Object.values(WIDGET_GEAR)) for (const g of needs) expect(ALL_GEAR).toContain(g);
  });

  it("only names Settings cards and gear that exist", () => {
    const cards = new Set(SECTIONS.flatMap((s) => s.cards));
    expect(Object.keys(CARD_GEAR).filter((c) => !cards.has(c))).toEqual([]);
    for (const needs of [...Object.values(CARD_GEAR), ...Object.values(PAGE_GEAR)]) for (const g of needs) expect(ALL_GEAR).toContain(g);
  });

  it("files help topics under the gear they're about", () => {
    expect(topicGear(HELP_BY_ID["openlp"])).toEqual(["openlp"]);
    expect(topicGear(HELP_BY_ID["vista"])).toEqual(["vista"]);
    expect(topicGear(HELP_BY_ID["pp-connect"])).toEqual(["propresenter"]);
    expect(topicGear(HELP_BY_ID["lighting-start"])).toEqual(["lighting"]);
    expect(topicGear(HELP_BY_ID["gear"])).toEqual([]);
  });

  it("leaves out dashboard templates for gear the church doesn't have", () => {
    const g = shownGear({ gear: ["pco"], gear_set: true });
    expect(templateShows(["lx_go", "lx_looks", "clock"], g)).toBe(false);
    expect(templateShows(["lx_go", "plan_item"], g)).toBe(true);
    expect(templateShows(["clock"], g)).toBe(true);
    expect(templateShows(["lx_go"], null)).toBe(true);
    expect(pickedGear([], {})).toBeNull();
    expect([...pickedGear(["pco"], { obs_enabled: true })!]).toEqual(["pco", "obs"]);
  });
});
