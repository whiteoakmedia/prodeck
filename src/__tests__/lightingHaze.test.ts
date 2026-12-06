import { describe, expect, it } from "vitest";
import { HAZE_MANUAL_MS, describeHaze, hazeScheduled, hazeState } from "../lib/lighting/haze";
import type { HazeTime } from "../lib/lighting/show";

// Sunday 29 Nov 2026 at local times.
const at = (h: number, m: number) => new Date(2026, 10, 29, h, m);
const weekly: HazeTime = { id: "w", on: true, kind: "weekly", day: 0, from: "09:10", to: "12:40" };
const service: HazeTime = { id: "s", on: true, kind: "service", before: 20, after: 15 };
const services = [{ start: at(11, 0).getTime(), end: at(12, 5).getTime() }];

describe("hazer schedule", () => {
  it("runs inside a weekly time, not outside it or on another day", () => {
    expect(hazeScheduled(at(9, 10), [weekly], [])).toBe(weekly);
    expect(hazeScheduled(at(12, 40), [weekly], [])).toBeNull();
    expect(hazeScheduled(new Date(2026, 10, 30, 10, 0), [weekly], [])).toBeNull();
  });

  it("runs from before each service until after it, and a switched off time never runs", () => {
    expect(hazeScheduled(at(10, 40), [service], services)).toBe(service);
    expect(hazeScheduled(at(10, 39), [service], services)).toBeNull();
    expect(hazeScheduled(at(12, 19), [service], services)).toBe(service);
    expect(hazeScheduled(at(10, 50), [{ ...service, on: false }], services)).toBeNull();
  });

  it("by hand: on for 45 minutes at most, off overrides the schedule", () => {
    const since = at(8, 0).getTime();
    expect(hazeState(at(8, 30), [], [], { on: true, since })).toEqual({ on: true, why: "manual", until: since + HAZE_MANUAL_MS });
    expect(hazeState(at(8, 46), [], [], { on: true, since }).on).toBe(false);
    expect(hazeState(at(10, 0), [weekly], [], { on: false, since })).toEqual({ on: false, why: "off", until: null });
    expect(hazeState(at(10, 0), [weekly], [], null)).toEqual({ on: true, why: "schedule", until: null });
  });

  it("says when in plain words", () => {
    expect(describeHaze(weekly)).toBe("Sundays, 9:10 AM to 12:40 PM");
    expect(describeHaze(service)).toBe("20 minutes before each service until 15 after");
  });
});

import { hazeValue, switchesOnly } from "../lib/lighting/haze";
import { LIBRARY } from "../lib/lighting/library";

describe("hazers that only switch", () => {
  const pea = LIBRARY.find((p) => p.id === "pea-soup/phantom-hazer-dmx")!.modes[0].channels[0];
  const jem = LIBRARY.find((p) => p.id === "martin/jem-compact-hazer-pro")!.modes[0].channels[0];

  it("sends a Pea Soup full on whatever the level, and nothing when off", () => {
    expect(switchesOnly(pea)).toBe(true);
    expect(hazeValue(pea, true, 0.25)).toBe(255);
    expect(hazeValue(pea, false, 1)).toBe(0);
  });

  it("sends a hazer with an output level that level", () => {
    expect(switchesOnly(jem)).toBe(false);
    expect(hazeValue(jem, true, 0.25)).toBe(64);
  });
});

import { hazeNow } from "../lib/lighting/haze";

describe("the hazer switch against the schedule", () => {
  // Sunday Dec 6 2026: scheduled 7:50 to 7:53 and 9:20 to 9:23.
  const t = (h: number, m: number) => new Date(2026, 11, 6, h, m).getTime();
  const run750 = { start: t(7, 50), end: t(7, 53) };
  const run920 = { start: t(9, 20), end: t(9, 23) };

  it("an off by hand doesn't cancel a later scheduled time", () => {
    // Switched off at 7:25 after the rehearsal; the 7:50 haze still runs.
    const off = { on: false, since: t(7, 25) };
    expect(hazeNow(t(7, 40), null, off)).toEqual({ on: false, why: "off", until: null });
    expect(hazeNow(t(7, 51), run750, off)).toEqual({ on: true, why: "schedule", until: run750.end });
    // Service over at 9:05 never cancels the 9:30's haze.
    expect(hazeNow(t(9, 21), run920, { on: false, since: t(9, 5) }).on).toBe(true);
  });

  it("an off by hand during a scheduled time keeps it off for the rest of that time", () => {
    expect(hazeNow(t(9, 22), run920, { on: false, since: t(9, 21) })).toEqual({ on: false, why: "off", until: null });
  });

  it("on by hand runs 45 minutes, then the schedule decides again", () => {
    const on = { on: true, since: t(9, 0) };
    expect(hazeNow(t(9, 30), null, on)).toEqual({ on: true, why: "manual", until: t(9, 0) + HAZE_MANUAL_MS });
    expect(hazeNow(t(9, 46), null, on).on).toBe(false);
    expect(hazeNow(t(9, 21), run920, on).why).toBe("manual");
  });
});
