// OpenLP from the front end: the live snapshot, kept current from the
// booth's events (openlp.rs), and the small rules the tile and Follow share.

import { useEffect, useState } from "react";
import { on, openlpState, type OpenLpSnapshot } from "./tauri";
import { tr } from "./i18n";

/** The live OpenLP picture, or null until the first answer. */
export function useOpenLp(enabled = true): OpenLpSnapshot | null {
  const [snap, setSnap] = useState<OpenLpSnapshot | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    openlpState()
      .then((s) => alive && setSnap(s))
      .catch(() => {});
    const un = on<OpenLpSnapshot>("openlp:state", (s) => alive && setSnap(s));
    return () => {
      alive = false;
      un.then((f) => f());
    };
  }, [enabled]);
  return snap;
}

/** The slide on screen and the one after it, for the tile. */
export function currentAndNext(s: Pick<OpenLpSnapshot, "slide" | "slides"> | null): {
  now: { tag: string; text: string } | null;
  next: { tag: string; text: string } | null;
} {
  if (!s || !s.slides.length) return { now: null, next: null };
  const i = Math.min(Math.max(0, s.slide), s.slides.length - 1);
  return { now: s.slides[i] ?? null, next: s.slides[i + 1] ?? null };
}

/** What the screens show right now, in a word. */
export function screenState(s: Pick<OpenLpSnapshot, "blank" | "theme" | "desktop"> | null): "live" | "blank" | "theme" | "desktop" {
  if (!s) return "live";
  if (s.blank) return "blank";
  if (s.theme) return "theme";
  if (s.desktop) return "desktop";
  return "live";
}

/**
 * Follow's source: ProPresenter while it's connected, otherwise OpenLP's live
 * item. Returns the key Follow watches and the title it matches plan items by.
 */
export function followSource(
  pro: { connected: boolean; uuid: string | null; name: string | null },
  openlp: Pick<OpenLpSnapshot, "connected" | "item"> | null,
): { from: "pro" | "openlp" | null; uuid: string | null; name: string | null } {
  if (pro.connected && (pro.uuid || pro.name)) return { from: "pro", uuid: pro.uuid, name: pro.name };
  if (openlp?.connected && openlp.item) return { from: "openlp", uuid: `openlp:${openlp.item.id}`, name: openlp.item.title };
  return { from: null, uuid: null, name: null };
}

/** The Follow switch's name: OpenLP for a church that runs OpenLP and not Pro. */
export function followLabel(settings: { openlp_enabled?: boolean } | null | undefined, proConnected: boolean): string {
  return settings?.openlp_enabled && !proConnected ? tr("Follow OpenLP") : tr("Follow ProPresenter");
}
