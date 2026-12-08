import { describe, expect, it } from "vitest";
import { currentAndNext, followLabel, followSource, screenState } from "../lib/openlp";

const slides = [
  { tag: "V1", text: "Amazing grace" },
  { tag: "C", text: "My chains are gone" },
];

describe("OpenLP", () => {
  it("reads the slide on screen and the next one", () => {
    expect(currentAndNext({ slide: 0, slides })).toEqual({ now: slides[0], next: slides[1] });
    expect(currentAndNext({ slide: 1, slides })).toEqual({ now: slides[1], next: null });
    // OpenLP can briefly report a slide past the end while an item changes.
    expect(currentAndNext({ slide: 9, slides }).now).toEqual(slides[1]);
    expect(currentAndNext({ slide: 0, slides: [] })).toEqual({ now: null, next: null });
    expect(currentAndNext(null)).toEqual({ now: null, next: null });
  });

  it("says what the screens show", () => {
    expect(screenState({ blank: false, theme: false, desktop: false })).toBe("live");
    expect(screenState({ blank: true, theme: false, desktop: false })).toBe("blank");
    expect(screenState({ blank: false, theme: true, desktop: false })).toBe("theme");
    expect(screenState({ blank: false, theme: false, desktop: true })).toBe("desktop");
  });

  it("lets Follow use OpenLP only while ProPresenter isn't connected", () => {
    const olp = { connected: true, item: { id: "u1", title: "Amazing Grace", plugin: "songs" } };
    expect(followSource({ connected: true, uuid: "p1", name: "Welcome" }, olp)).toEqual({ from: "pro", uuid: "p1", name: "Welcome" });
    expect(followSource({ connected: false, uuid: null, name: null }, olp)).toEqual({ from: "openlp", uuid: "openlp:u1", name: "Amazing Grace" });
    expect(followSource({ connected: false, uuid: null, name: null }, { connected: true, item: null }).from).toBeNull();
    expect(followSource({ connected: false, uuid: null, name: null }, { ...olp, connected: false }).from).toBeNull();
  });

  it("names the Follow switch for the church's slides app", () => {
    expect(followLabel({ openlp_enabled: true }, false)).toBe("Follow OpenLP");
    expect(followLabel({ openlp_enabled: true }, true)).toBe("Follow ProPresenter");
    expect(followLabel({}, false)).toBe("Follow ProPresenter");
  });
});
