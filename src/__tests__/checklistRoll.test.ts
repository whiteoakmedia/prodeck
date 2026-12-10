import { describe, expect, it } from "vitest";
import { checklistDay, rollUnscheduled, type Checklist } from "../checklistStore";

const at = (s: string) => new Date(s).getTime();
const list = (over: Partial<Checklist> = {}): Checklist => ({
  id: "c1",
  name: "Sunday",
  items: [
    { id: "a", text: "Mics on", done: true },
    { id: "b", text: "Batteries", done: false },
  ],
  due: null,
  schedule: [],
  activeDue: null,
  ...over,
});

describe("checklists with no weekly repeat", () => {
  it("count a late night as the same day until 3 AM", () => {
    expect(checklistDay(at("2026-12-12T23:30:00"))).toBe("2026-12-12");
    expect(checklistDay(at("2026-12-13T02:59:00"))).toBe("2026-12-12");
    expect(checklistDay(at("2026-12-13T03:01:00"))).toBe("2026-12-13");
  });

  it("note the day a step was checked, then uncheck everything the next day", () => {
    const sunday = rollUnscheduled(list(), at("2026-12-13T09:00:00"));
    expect(sunday.usedOn).toBe("2026-12-13");
    expect(rollUnscheduled(sunday, at("2026-12-13T22:00:00"))).toBe(sunday);
    const monday = rollUnscheduled(sunday, at("2026-12-14T08:00:00"));
    expect(monday.items.every((i) => !i.done)).toBe(true);
    expect(monday.usedOn).toBeUndefined();
  });

  it("leave lists that repeat weekly or have a due date to their own timing", () => {
    const weekly = list({ schedule: [{ day: 0, time: "08:00" }] });
    expect(rollUnscheduled(weekly, at("2026-12-20T09:00:00"))).toBe(weekly);
    const due = list({ due: "2026-12-24T18:00", usedOn: "2026-12-01" });
    const r = rollUnscheduled(due, at("2026-12-20T09:00:00"));
    expect(r.items[0].done).toBe(true);
    expect(r.usedOn).toBeUndefined();
  });

  it("do nothing to an unused list", () => {
    const fresh = list({ items: [{ id: "a", text: "Mics on", done: false }] });
    expect(rollUnscheduled(fresh, at("2026-12-13T09:00:00"))).toBe(fresh);
  });
});
