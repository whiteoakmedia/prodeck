// Lighting: the whole service as a strip, for Run's timeline. ProPresenter's
// playlist item by item, each with the looks its slides play (slidePlan, the
// same walk the live follow does), and a sequence's cues on a ruler.

import type { Cue, Look } from "./show";
import { tr } from "../i18n";

export interface PlNode {
  uuid: string;
  name: string;
}
export interface PlItem {
  itemUuid: string;
  presUuid: string;
  plIndex: number;
  arrangementUuid: string;
  name: string;
  type: string;
}

/** Leaf playlists, through any playlist folders. */
export function flattenPlaylists(j: unknown): PlNode[] {
  const top = Array.isArray(j) ? j : Array.isArray((j as { playlists?: unknown })?.playlists) ? (j as { playlists: unknown[] }).playlists : [];
  const out: PlNode[] = [];
  const walk = (nodes: unknown[]) => {
    for (const n of nodes as { id?: { uuid?: string; name?: string }; field_type?: string; type?: string; children?: unknown[] }[]) {
      const kids = n?.children;
      const group = `${n?.field_type ?? n?.type ?? ""}`.toLowerCase().includes("group") || (Array.isArray(kids) && kids.length > 0);
      if (group) {
        if (Array.isArray(kids)) walk(kids);
      } else if (n?.id?.uuid) out.push({ uuid: n.id.uuid, name: n.id.name ?? "Playlist" });
    }
  };
  walk(top);
  return out;
}

/** A playlist's items, from GET playlist/{id}. */
export function playlistItems(j: unknown): PlItem[] {
  const raw = (j as { items?: unknown[]; playlist?: { items?: unknown[] } })?.items ?? (j as { playlist?: { items?: unknown[] } })?.playlist?.items ?? [];
  return (raw as { id?: { uuid?: string; name?: string }; type?: string; presentation_info?: { presentation_uuid?: string; arrangement_uuid?: string } }[])
    .map((it, n) => ({
      itemUuid: it?.id?.uuid ?? "",
      presUuid: it?.presentation_info?.presentation_uuid ?? "",
      plIndex: n,
      arrangementUuid: it?.presentation_info?.arrangement_uuid ?? "",
      name: it?.id?.name ?? tr("Item"),
      type: `${it?.type ?? "presentation"}`.toLowerCase(),
    }))
    .filter((it) => it.itemUuid);
}

/** Slides in a row that play the same look, as one stretch. `look` null:
 *  whatever was on before the item. */
export interface Run {
  from: number;
  to: number;
  look: Look | null;
  /** The look starts here (not carried over from before). */
  starts: boolean;
}
export function lookRuns(plan: { look: Look | null; changes: boolean }[]): Run[] {
  const out: Run[] = [];
  plan.forEach((p, i) => {
    const last = out[out.length - 1];
    if (last && (last.look?.id ?? null) === (p.look?.id ?? null)) last.to = i + 1;
    else out.push({ from: i, to: i + 1, look: p.look, starts: p.changes });
  });
  return out;
}

/** Where the playhead sits in an item, 0 to 1: the middle of the slide on
 *  screen, or the start when the slide isn't known. */
export function slidePos(slide: number | null, slides: number): number {
  if (slides <= 0 || slide === null || slide < 0) return 0;
  return Math.min(1, (Math.min(slide, slides - 1) + 0.5) / slides);
}

/** A sequence's ruler: how long it shows (a little past the last cue, so
 *  the last one isn't on the edge), each cue's place along it, and the
 *  playhead's. Cues needn't be in order. */
export function cueRuler(cues: Cue[], t: number): { span: number; marks: { at: number; pos: number; lookId: string }[]; pos: number } {
  const sorted = [...cues].sort((a, b) => a.at - b.at);
  const last = sorted.length ? sorted[sorted.length - 1].at : 0;
  const span = Math.max(10, last + Math.max(5, last * 0.08), t);
  return { span, marks: sorted.map((c) => ({ at: c.at, pos: c.at / span, lookId: c.lookId })), pos: Math.min(1, Math.max(0, t / span)) };
}

/** A look's colours as a CSS background. */
export function lookSwatch(l: Look | null, max = 3): string {
  if (!l) return "#1a2330";
  const cols = Object.values(l.values)
    .filter((v) => v.color && (v.intensity ?? 1) > 0.05)
    .map((v) => `rgb(${v.color!.r}, ${v.color!.g}, ${v.color!.b})`);
  const uniq = [...new Set(cols)].slice(0, max);
  if (!uniq.length) return "linear-gradient(100deg, #2a3646, #fff1d6)";
  return uniq.length === 1 ? uniq[0] : `linear-gradient(100deg, ${uniq.join(", ")})`;
}
