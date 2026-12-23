import { tr } from "../i18n";

// Faders on a MIDI controller: a cheap fader box (or a mixer's spare
// faders) runs All lights, each area slider and the hazer's output, learned
// by moving the fader once. Pure helpers; the store listens.

export interface CcKey {
  channel: number;
  cc: number;
}

/** What a fader runs: "all", "haze" or "area:<id>". */
export type FaderTarget = string;

export const sameCc = (a: CcKey | undefined, b: CcKey) => !!a && a.channel === b.channel && a.cc === b.cc;
export const describeCc = (k: CcKey) => tr`Fader ${k.cc} on channel ${k.channel}`;

/** The target a control change belongs to, if any. */
export function faderFor(faders: Record<FaderTarget, CcKey>, k: CcKey): FaderTarget | null {
  for (const [t, key] of Object.entries(faders)) if (sameCc(key, k)) return t;
  return null;
}

/** A fader's 0 to 127 as a level, with the ends made easy to reach (a worn
 *  fader rarely sends a clean 0 or 127). */
export const faderLevel = (v: number) => (v <= 2 ? 0 : v >= 125 ? 1 : Math.round((v / 127) * 100) / 100);

/** Learning a fader: one fader keeps one job, so it leaves any other. */
export function learnFader(faders: Record<FaderTarget, CcKey>, target: FaderTarget, k: CcKey): Record<FaderTarget, CcKey> {
  const out: Record<FaderTarget, CcKey> = {};
  for (const [t, key] of Object.entries(faders)) if (!sameCc(key, k)) out[t] = key;
  out[target] = k;
  return out;
}
