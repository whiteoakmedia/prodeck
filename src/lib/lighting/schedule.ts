// The lighting schedule: the hazer, a group of lights at a level, a look,
// or all lights off, on a weekly time, around each service (from Planning
// Center's service times), or on one date. Hazer and level entries are
// stretches of time; looks and all off happen at a moment. Pure, so it's
// tested without a clock.

import type { HazeTime } from "./show";
import { language, locale, tr, trn } from "../i18n";

export type ScheduleWhat =
  | { kind: "haze" }
  /** Holds these lights at least this bright while it runs. Target is
   *  "area:<id>" or "group:<id>". */
  | { kind: "level"; target: string; level: number }
  | { kind: "look"; lookId: string }
  | { kind: "off" };

export type ScheduleWhen =
  /** Days 0 (Sunday) to 6; times "HH:MM". `to` makes it a stretch. */
  | { kind: "weekly"; days: number[]; from: string; to?: string }
  /** Starts `before` minutes before each service; with `after`, runs until
   *  that many minutes after it ends. `which`: only these services of the
   *  day (1 the first, 2 the second); missing, every service. */
  | { kind: "service"; before: number; after?: number; which?: number[] }
  | { kind: "once"; date: string; from: string; to?: string };

export interface ScheduleItem {
  id: string;
  on: boolean;
  what: ScheduleWhat;
  when: ScheduleWhen;
  /** Looks and all off: skip it when someone has run the lights by hand in
   *  the last 15 minutes. */
  skipIfBusy?: boolean;
}

export type Service = { start: number; end: number };

/** A service time the church sets itself, every week: for weeks Planning
 *  Center has no plan yet, or a church that doesn't use it. */
export interface WeeklyService {
  id: string;
  /** Days 0 (Sunday) to 6. */
  days: number[];
  /** "HH:MM". */
  at: string;
  /** How long it runs. */
  minutes: number;
}

/** Every service a week either side of `now`: Planning Center's, then the
 *  church's own weekly times on days and hours Planning Center doesn't
 *  cover (within 45 minutes counts as the same service). */
export function allServices(fromPlan: Service[], weekly: WeeklyService[], now: number): Service[] {
  const out = [...fromPlan];
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  for (const w of weekly) {
    for (let d = -8; d <= 8; d++) {
      const day = new Date(base);
      day.setDate(base.getDate() + d);
      if (!w.days.includes(day.getDay())) continue;
      const start = day.getTime() + mins(w.at) * 60_000;
      if (out.some((s) => Math.abs(s.start - start) < 45 * 60_000)) continue;
      out.push({ start, end: start + Math.max(10, w.minutes) * 60_000 });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Which service of its day this is: 1 the first, 2 the second. */
export function serviceOfDay(services: Service[], s: Service): number {
  const day = new Date(s.start).toDateString();
  return services.filter((x) => new Date(x.start).toDateString() === day && x.start < s.start).length + 1;
}

/** Stretch entries (hazer, levels) run for a while; the rest happen once. */
export const isStretch = (w: ScheduleWhat) => w.kind === "haze" || w.kind === "level";

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
};

/** The times this entry starts and ends, around `now` (a week either side). */
export function spans(item: ScheduleItem, services: Service[], now: number): { start: number; end: number }[] {
  const w = item.when;
  const out: { start: number; end: number }[] = [];
  const stretch = isStretch(item.what);
  if (w.kind === "weekly") {
    const base = new Date(now);
    base.setHours(0, 0, 0, 0);
    for (let d = -8; d <= 8; d++) {
      const day = new Date(base);
      day.setDate(base.getDate() + d);
      if (!w.days.includes(day.getDay())) continue;
      const start = day.getTime() + mins(w.from) * 60_000;
      let end = start;
      if (stretch && w.to) {
        end = day.getTime() + mins(w.to) * 60_000;
        if (end <= start) end += 24 * 60 * 60_000; // past midnight
      }
      out.push({ start, end });
    }
  } else if (w.kind === "service") {
    for (const s of services) {
      if (w.which?.length && !w.which.includes(serviceOfDay(services, s))) continue;
      const start = s.start - w.before * 60_000;
      out.push({ start, end: stretch && w.after !== undefined ? Math.max(start, s.end + w.after * 60_000) : start });
    }
  } else {
    const [y, m, d] = w.date.split("-").map((n) => parseInt(n, 10));
    if (y && m && d) {
      const day = new Date(y, m - 1, d).getTime();
      const start = day + mins(w.from) * 60_000;
      let end = start;
      if (stretch && w.to) {
        end = day + mins(w.to) * 60_000;
        if (end <= start) end += 24 * 60 * 60_000;
      }
      out.push({ start, end });
    }
  }
  return out;
}

/** A stretch entry running right now. */
export function runningNow(item: ScheduleItem, services: Service[], now: number): { start: number; end: number } | null {
  if (!item.on || !isStretch(item.what)) return null;
  return spans(item, services, now).find((s) => now >= s.start && now < s.end) ?? null;
}

/** A moment entry whose time came in (from, to]. */
export function firedBetween(item: ScheduleItem, services: Service[], from: number, to: number): boolean {
  if (!item.on || isStretch(item.what)) return false;
  return spans(item, services, to).some((s) => s.start > from && s.start <= to);
}

/** When it next starts, for Setup and Run. */
export function nextStart(item: ScheduleItem, services: Service[], now: number): number | null {
  if (!item.on) return null;
  const s = spans(item, services, now)
    .filter((x) => x.start > now)
    .sort((a, b) => a.start - b.start)[0];
  return s ? s.start : null;
}

/** The old hazer schedule, as schedule entries. */
export function fromHazeTimes(times: HazeTime[]): ScheduleItem[] {
  return times.map((h) => ({
    id: `haze-${h.id}`,
    on: h.on,
    what: { kind: "haze" as const },
    when: h.kind === "weekly" ? { kind: "weekly" as const, days: [h.day], from: h.from, to: h.to } : { kind: "service" as const, before: h.before, after: h.after },
  }));
}

const DAY_PLURALS = [tr("Sundays"), tr("Mondays"), tr("Tuesdays"), tr("Wednesdays"), tr("Thursdays"), tr("Fridays"), tr("Saturdays")];
export const DAY_SHORT = tr("S M T W T F S").split(" ");

export function clock(hhmm: string): string {
  const m = mins(hhmm);
  const h = Math.floor(m / 60) % 24;
  if (language() === "es") return `${h}:${String(m % 60).padStart(2, "0")}`;
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const ORD = [tr("first"), tr("second"), tr("third"), tr("fourth"), tr("fifth")];
function ordinals(n: number[]): string {
  const w = [...n].sort().map((x) => ORD[x - 1] ?? tr`${x}th`);
  return w.length > 1 ? tr`${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}` : w[0];
}

/** "Sundays 9:00 AM and 11:00 AM, 75 minutes". */
export function describeService(w: WeeklyService): string {
  return tr`${days(w.days)}, ${clock(w.at)}, ${w.minutes} minutes`;
}

function days(d: number[]): string {
  const s = [...d].sort();
  if (s.length === 7) return tr("Every day");
  if (s.join() === "1,2,3,4,5") return tr("Weekdays");
  if (s.join() === "0,6") return tr("Weekends");
  return s.map((x) => DAY_PLURALS[x]).join(", ");
}

/** "Sundays, 9:00 AM to 12:30 PM" / "20 minutes before each service, until 15 after it ends". */
export function describeWhen(item: ScheduleItem): string {
  const w = item.when;
  const stretch = isStretch(item.what);
  if (w.kind === "weekly") return `${days(w.days)}, ${clock(w.from)}${stretch && w.to ? tr` to ${clock(w.to)}` : ""}`;
  if (w.kind === "service") {
    const each = w.which?.length ? trn(w.which.length, "the {1} service each day", "the {1} services each day", ordinals(w.which)) : tr("each service");
    const start = w.before > 0 ? tr`${w.before} minutes before ${each}` : w.before < 0 ? tr`${-w.before} minutes into ${each}` : tr`As ${each} starts`;
    return stretch && w.after !== undefined ? tr`${start}, until ${w.after} after it ends` : start;
  }
  const [y, m, d] = w.date.split("-").map((n) => parseInt(n, 10));
  const date = y ? new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }) : w.date;
  return `${date}, ${clock(w.from)}${stretch && w.to ? tr` to ${clock(w.to)}` : ""}`;
}
