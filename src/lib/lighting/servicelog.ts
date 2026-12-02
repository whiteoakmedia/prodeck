// The lighting log: what the lights did, kept on the booth computer, so
// Analytics can show after a service what played and when, what someone
// changed by hand, what needed a second look, and how long the hazer ran.
// Pure helpers; the store writes the entries.

export type LogKind = "look" | "hand" | "blackout" | "house" | "haze" | "warning" | "over";

export interface LogEntry {
  /** Milliseconds. */
  at: number;
  kind: LogKind;
  text: string;
  /** For looks: what played it ("Planning Center", "a slide", "the tracks"). */
  by?: string;
}

const KEEP_MS = 45 * 24 * 3600_000;

/** Add one, dropping entries older than about six weeks (and the same
 *  thing said twice in a row within a few seconds). */
export function addEntry(log: LogEntry[], e: LogEntry): LogEntry[] {
  const last = log[log.length - 1];
  if (last && last.kind === e.kind && last.text === e.text && e.at - last.at < 5000) return log;
  const from = e.at - KEEP_MS;
  const kept = log.length && log[0].at < from ? log.filter((x) => x.at >= from) : log;
  return [...kept.slice(-4000), e];
}

export interface LightingReport {
  looks: { at: number; text: string; by?: string }[];
  /** Looks played by someone, against the service's own plan. */
  byHand: number;
  auto: number;
  changes: LogEntry[];
  warnings: LogEntry[];
  /** Minutes the hazer ran inside the window. */
  hazeMinutes: number;
}

/** What happened between `from` and `to` (milliseconds). */
export function reportFor(log: LogEntry[], from: number, to: number): LightingReport {
  const inside = log.filter((e) => e.at >= from && e.at <= to);
  const looks = inside.filter((e) => e.kind === "look").map((e) => ({ at: e.at, text: e.text, by: e.by }));
  const byHand = looks.filter((l) => l.by === "hand").length;
  // The hazer's minutes: on/off pairs, counting from an "on" before the window.
  let hazeMs = 0;
  let onAt: number | null = null;
  for (const e of log) {
    if (e.kind !== "haze") continue;
    if (e.at > to) break;
    const on = e.text === "on";
    if (on && onAt === null) onAt = Math.max(e.at, from);
    if (!on && onAt !== null) {
      if (e.at >= from) hazeMs += e.at - Math.max(onAt, from);
      onAt = null;
    }
  }
  if (onAt !== null) hazeMs += to - Math.max(onAt, from);
  return {
    looks,
    byHand,
    auto: looks.length - byHand,
    changes: inside.filter((e) => e.kind === "hand" || e.kind === "blackout" || e.kind === "house" || e.kind === "over"),
    warnings: inside.filter((e) => e.kind === "warning"),
    hazeMinutes: Math.round(Math.max(0, hazeMs) / 60_000),
  };
}

export function readLog(raw: string | null): LogEntry[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((e) => e && typeof e.at === "number" && typeof e.text === "string" && typeof e.kind === "string") : [];
  } catch {
    return [];
  }
}
