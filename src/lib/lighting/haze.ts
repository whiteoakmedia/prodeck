// When the hazer runs: its schedule (weekly times, and "before each service
// until after it" from Planning Center's service times), or on by hand for
// at most 45 minutes. Pure, so it's tested without a hazer.

import type { HazeTime } from "./show";
import type { ChannelDef } from "./types";
import { language, tr } from "../i18n";

/** A haze or fog channel that only switches (its capabilities name an "On"
 *  range): it gets that, not a level. Some DMX interfaces, like Pea Soup's,
 *  treat anything short of full as off. */
export const switchesOnly = (c: ChannelDef) => !!c.capabilities?.some((x) => /^on\b/i.test(x.label));

/** What a hazer's haze or fog channel gets: off, its "On" value, or the level. */
export function hazeValue(c: ChannelDef, on: boolean, level: number): number {
  if (!on) return 0;
  const onCap = c.capabilities?.find((x) => /^on\b/i.test(x.label));
  return onCap ? onCap.to : Math.round(Math.max(0, Math.min(1, level)) * 255);
}

/** Turned on by hand, it goes off by itself after this long. */
export const HAZE_MANUAL_MS = 45 * 60_000;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  return (h || 0) * 60 + (m || 0);
};

/** Is `now` inside one of the switched on schedule times? */
export function hazeScheduled(now: Date, times: HazeTime[], services: { start: number; end: number }[]): HazeTime | null {
  const t = now.getTime();
  const mins = now.getHours() * 60 + now.getMinutes();
  for (const h of times) {
    if (!h.on) continue;
    if (h.kind === "weekly") {
      if (now.getDay() === h.day && mins >= minutes(h.from) && mins < minutes(h.to)) return h;
    } else {
      for (const s of services) {
        if (t >= s.start - h.before * 60_000 && t < s.end + h.after * 60_000) return h;
      }
    }
  }
  return null;
}

/** On or off right now, and why, for the switch's caption. */
export function hazeState(
  now: Date,
  times: HazeTime[],
  services: { start: number; end: number }[],
  manual: { on: boolean; since: number } | null,
): { on: boolean; why: "manual" | "schedule" | "off"; until: number | null } {
  if (manual) {
    if (!manual.on) return { on: false, why: "off", until: null };
    const until = manual.since + HAZE_MANUAL_MS;
    if (now.getTime() < until) return { on: true, why: "manual", until };
  }
  const h = hazeScheduled(now, times, services);
  return h ? { on: true, why: "schedule", until: null } : { on: false, why: "off", until: null };
}

const DAYS = [tr("Sundays"), tr("Mondays"), tr("Tuesdays"), tr("Wednesdays"), tr("Thursdays"), tr("Fridays"), tr("Saturdays")];
const clock = (hhmm: string) => {
  const m = minutes(hhmm);
  const h = Math.floor(m / 60);
  if (language() === "es") return `${h}:${String(m % 60).padStart(2, "0")}`;
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** "Sundays, 9:10 AM to 12:40 PM" / "20 minutes before each service until 15 after". */
export function describeHaze(h: HazeTime): string {
  if (h.kind === "weekly") return tr`${DAYS[h.day]}, ${clock(h.from)} to ${clock(h.to)}`;
  return tr`${h.before} minutes before each service until ${h.after} after`;
}

/** On or off right now from the schedule (worked out by schedule.ts) and
 *  the switch, for the hazer channel and the switch's caption. Switched off
 *  by hand (or by Service over), it stays off until the next scheduled time
 *  starts: off during the 8:00 service never cancels the 9:30's haze. */
export function hazeNow(now: number, scheduled: { start?: number; end: number } | null, manual: { on: boolean; since: number } | null): { on: boolean; why: "manual" | "schedule" | "off"; until: number | null } {
  if (manual) {
    const scheduleStartedSince = !!scheduled && scheduled.start !== undefined && scheduled.start > manual.since;
    if (!manual.on && !scheduleStartedSince) return { on: false, why: "off", until: null };
    const until = manual.since + HAZE_MANUAL_MS;
    if (manual.on && now < until) return { on: true, why: "manual", until };
  }
  return scheduled ? { on: true, why: "schedule", until: scheduled.end } : { on: false, why: "off", until: null };
}
