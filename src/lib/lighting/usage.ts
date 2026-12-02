// Hours: how long the hazer has run since its tank was filled (so it can
// warn before it runs dry mid-service) and how long each light has been
// on (lamps in older lights wear out; LEDs just like knowing). Counted on
// the booth computer once a minute. Pure helpers; the store keeps the counts.

export interface Usage {
  /** Seconds the hazer ran since the tank was last filled. */
  hazeSinceFill: number;
  /** When it was last marked filled (milliseconds), or 0. */
  filledAt: number;
  /** Seconds each light has been on, by light id. */
  lights: Record<string, number>;
}

export const emptyUsage = (): Usage => ({ hazeSinceFill: 0, filledAt: 0, lights: {} });

export function readUsage(raw: string | null): Usage {
  try {
    const v = JSON.parse(raw ?? "null");
    if (!v || typeof v !== "object") return emptyUsage();
    return {
      hazeSinceFill: typeof v.hazeSinceFill === "number" ? v.hazeSinceFill : 0,
      filledAt: typeof v.filledAt === "number" ? v.filledAt : 0,
      lights: v.lights && typeof v.lights === "object" ? v.lights : {},
    };
  } catch {
    return emptyUsage();
  }
}

/** One step of counting: `secs` seconds passed with the hazer on or off and
 *  these lights on. */
export function countUsage(u: Usage, secs: number, hazeOn: boolean, litIds: string[]): Usage {
  const lights = { ...u.lights };
  for (const id of litIds) lights[id] = (lights[id] ?? 0) + secs;
  return { ...u, hazeSinceFill: u.hazeSinceFill + (hazeOn ? secs : 0), lights };
}

/** How full the hazer's tank probably is, 0 to 1, when the church has said
 *  how many hours a tank lasts; null when it hasn't. */
export function tankLeft(u: Usage, tankHours: number): number | null {
  if (!(tankHours > 0)) return null;
  return Math.max(0, 1 - u.hazeSinceFill / (tankHours * 3600));
}

/** "2 h 10 min", "45 min". */
export function hoursText(secs: number): string {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
