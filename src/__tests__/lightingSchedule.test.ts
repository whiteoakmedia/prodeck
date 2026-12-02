import { describe, expect, it } from "vitest";
import { allServices, describeWhen, firedBetween, fromHazeTimes, nextStart, runningNow, serviceOfDay, type ScheduleItem } from "../lib/lighting/schedule";

// Sunday 1 December 2030, local time.
const at = (h: number, m = 0, day = 1) => new Date(2030, 11, day, h, m).getTime();
const service = { start: at(10, 30), end: at(11, 45) };

const house: ScheduleItem = { id: "h", on: true, what: { kind: "level", target: "area:house", level: 0.6 }, when: { kind: "weekly", days: [0], from: "09:00", to: "12:30" } };
const walkIn: ScheduleItem = { id: "w", on: true, what: { kind: "look", lookId: "walk" }, when: { kind: "service", before: 15 } };

describe("the lighting schedule", () => {
  it("runs a weekly stretch only inside its times on its days", () => {
    expect(runningNow(house, [], at(9, 30))).not.toBeNull();
    expect(runningNow(house, [], at(12, 30))).toBeNull();
    expect(runningNow(house, [], at(9, 30, 2))).toBeNull(); // Monday
    expect(runningNow({ ...house, on: false }, [], at(9, 30))).toBeNull();
  });

  it("runs past midnight when the end is earlier than the start", () => {
    const late: ScheduleItem = { ...house, when: { kind: "weekly", days: [0], from: "22:00", to: "01:00" } };
    expect(runningNow(late, [], at(0, 30, 2))).not.toBeNull();
  });

  it("fires a moment once, when its time passes", () => {
    expect(firedBetween(walkIn, [service], at(10, 14), at(10, 15))).toBe(true);
    expect(firedBetween(walkIn, [service], at(10, 15), at(10, 16))).toBe(false);
    expect(firedBetween(house, [], at(8), at(10))).toBe(false); // stretches don't fire
  });

  it("stretches around each service, from before it starts until after it ends", () => {
    const haze: ScheduleItem = { id: "z", on: true, what: { kind: "haze" }, when: { kind: "service", before: 20, after: 15 } };
    expect(runningNow(haze, [service], at(10, 15))).not.toBeNull();
    expect(runningNow(haze, [service], at(11, 55))).not.toBeNull();
    expect(runningNow(haze, [service], at(12, 5))).toBeNull();
  });

  it("knows when it next starts", () => {
    expect(nextStart(walkIn, [service], at(9))).toBe(at(10, 15));
    expect(nextStart(house, [], at(13))).toBe(at(9, 0, 8));
  });

  it("brings the old hazer times across and says them plainly", () => {
    const [weekly, around] = fromHazeTimes([
      { id: "h1", on: true, kind: "weekly", day: 0, from: "09:10", to: "12:40" },
      { id: "h2", on: false, kind: "service", before: 20, after: 15 },
    ]);
    expect(weekly.when).toEqual({ kind: "weekly", days: [0], from: "09:10", to: "12:40" });
    expect(around.on).toBe(false);
    expect(describeWhen(weekly)).toBe("Sundays, 9:10 AM to 12:40 PM");
    expect(describeWhen(around)).toBe("20 minutes before each service, until 15 after it ends");
    expect(describeWhen({ ...house, when: { kind: "weekly", days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00" } })).toBe("Weekdays, 6:00 PM to 9:00 PM");
    expect(describeWhen(walkIn)).toBe("15 minutes before each service");
  });
});

describe("several services a day", () => {
  const sunday = new Date(2026, 11, 6, 0, 0, 0).getTime(); // a Sunday
  const at = (h: number, m = 0) => sunday + (h * 60 + m) * 60_000;
  const weekly = [{ id: "a", days: [0], at: "09:00", minutes: 75 }, { id: "b", days: [0], at: "11:00", minutes: 75 }];

  it("adds the church's own times where Planning Center has none", () => {
    const fromPlan = [{ start: at(9, 15), end: at(10, 30) }];
    const s = allServices(fromPlan, weekly, at(8));
    const today = s.filter((x) => x.start >= sunday && x.start < sunday + 86_400_000);
    // Planning Center's 9:15 stands in for the 9:00; 11:00 is added.
    expect(today.map((x) => x.start)).toEqual([at(9, 15), at(11)]);
    expect(today[1].end).toBe(at(12, 15));
    // Next Sunday comes from the weekly times alone.
    expect(s.some((x) => x.start === at(9) + 7 * 86_400_000)).toBe(true);
  });

  it("runs an entry around only the services picked", () => {
    const services = allServices([], weekly, at(8));
    const haze: ScheduleItem = { id: "h", on: true, what: { kind: "haze" }, when: { kind: "service", before: 20, after: 10, which: [2] } };
    expect(serviceOfDay(services, services.find((x) => x.start === at(11))!)).toBe(2);
    expect(runningNow(haze, services, at(8, 50))).toBeNull();
    expect(runningNow(haze, services, at(10, 45))).toEqual({ start: at(10, 40), end: at(12, 25) });
    expect(describeWhen(haze)).toBe("20 minutes before the second service each day, until 10 after it ends");
    const every: ScheduleItem = { ...haze, when: { kind: "service", before: 20, after: 10 } };
    expect(runningNow(every, services, at(8, 50))).not.toBeNull();
  });
});
