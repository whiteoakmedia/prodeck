// OBS on the System Health strip. What a booth wants from it: is OBS up,
// are we live, and did it just fall over? A drop after OBS was connected
// this session is the loud case (OBS crashed or the streaming computer went
// away), so the light flashes and a red alert goes up.

import type { HealthState } from "../alertsStore";
import { tr } from "./i18n";

export interface ObsSeen {
  /** obs_enabled in Settings. */
  enabled: boolean;
  /** Connected right now. */
  up: boolean;
  /** Connected at some point since ProDeck opened. */
  ever: boolean;
  /** Streaming or recording when OBS was last seen. */
  wasLive: boolean;
  streaming: boolean;
  recording: boolean;
  streamMs: number;
  droppedPct: number;
  /** 0 to 1, null when OBS can't reach the streaming service. */
  congestion: number | null;
}

export interface ObsHealth {
  state: HealthState;
  detail: string;
  /** Flash the light: OBS dropped after being connected. */
  flash: boolean;
  alert: { severity: "warn" | "crit"; message: string } | null;
}

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Null when OBS isn't set up: a feature that's off is not a light that's down. */
export function obsHealth(o: ObsSeen): ObsHealth | null {
  if (!o.enabled) return null;
  if (!o.up) {
    if (!o.ever) return { state: "bad", detail: tr("not reachable"), flash: false, alert: null };
    return {
      state: "bad",
      detail: o.wasLive ? tr("dropped while live") : tr("disconnected"),
      flash: true,
      alert: {
        severity: "crit",
        message: o.wasLive
          ? tr("OBS dropped while live. If it crashed, reopen OBS on the streaming computer and start the stream again. ProDeck reconnects on its own.")
          : tr("OBS disconnected. If it crashed, reopen OBS on the streaming computer. ProDeck reconnects on its own."),
      },
    };
  }
  if (o.streaming) {
    const struggling = o.congestion === null || o.congestion > 0.5 || o.droppedPct >= 5;
    return {
      state: struggling ? "warn" : "ok",
      detail: struggling
        ? o.congestion === null
          ? tr("can't reach the stream service")
          : tr`live ${clock(o.streamMs)}, dropping frames`
        : tr`live ${clock(o.streamMs)}`,
      flash: false,
      alert: null,
    };
  }
  return { state: "ok", detail: o.recording ? tr("recording") : tr("ready"), flash: false, alert: null };
}
