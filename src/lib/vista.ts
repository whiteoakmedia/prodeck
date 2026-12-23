// Chroma-Q Vista 3 buttons: what each kind does, what it needs, and how the
// tile and Settings describe it. The booth sends them (vista.rs).

import type { Settings, VistaButton, VistaKind } from "./tauri";
import { tr } from "./i18n";

export type VistaField = "cue" | "list" | "panel" | "bank" | "row" | "col" | "grid" | "spb" | "level";

export interface VistaKindInfo {
  kind: VistaKind;
  label: string;
  /** How the booth reaches Vista for this kind. */
  via: "osc" | "midi";
  fields: VistaField[];
}

export const VISTA_KINDS: VistaKindInfo[] = [
  { kind: "go", label: tr("Go to a cue"), via: "midi", fields: ["cue", "list"] },
  { kind: "release", label: tr("Release a cuelist"), via: "midi", fields: ["list"] },
  { kind: "playback", label: tr("Press a playback button"), via: "osc", fields: ["panel", "bank", "row", "col"] },
  { kind: "grid", label: tr("Press an Action Grid cell"), via: "osc", fields: ["grid", "row", "col"] },
  { kind: "spb", label: "Super playback", via: "osc", fields: ["spb"] },
  { kind: "fire", label: tr("Fire a snapshot"), via: "midi", fields: ["cue"] },
  { kind: "gm", label: tr("Set the grand master"), via: "osc", fields: ["level"] },
  { kind: "blackout", label: "Blackout", via: "midi", fields: [] },
  { kind: "restore", label: tr("Restore from blackout"), via: "midi", fields: [] },
  { kind: "release_all", label: tr("Release everything"), via: "midi", fields: [] },
];

export const VISTA_SPB: { id: string; label: string }[] = [
  { id: "spbPlay", label: tr("Play") },
  { id: "spbPauseBack", label: tr("Pause / back") },
  { id: "spbSkipForward", label: tr("Skip forward") },
  { id: "spbSkipBack", label: tr("Skip back") },
  { id: "spbNext", label: tr("Next") },
  { id: "spbPrev", label: tr("Previous") },
];

export const VISTA_COLORS = ["", "red", "amber", "green", "blue", "purple", "white"] as const;

export const kindInfo = (k: VistaKind): VistaKindInfo => VISTA_KINDS.find((x) => x.kind === k) ?? VISTA_KINDS[0];

export function newVistaButton(kind: VistaKind = "go"): VistaButton {
  return { label: "", color: "", kind, cue: "", list: "", panel: 0, bank: 0, row: 0, col: 0, grid: 1, spb: "spbPlay", level: 100 };
}

/** One plain line saying what the button does. */
export function vistaSummary(b: VistaButton): string {
  switch (b.kind) {
    case "go":
      return b.list.trim() ? tr`Go to cue ${b.cue.trim() || "?"} in cuelist ${b.list.trim()}` : tr`Go to cue ${b.cue.trim() || "?"}`;
    case "release":
      return tr`Release cuelist ${b.list.trim() || "?"}`;
    case "fire":
      return tr`Fire snapshot ${b.cue.trim() || "?"}`;
    case "playback":
      // Vista's own numbers, as Help, External I/O Reference shows them.
      return tr`Playback button, panel ${b.panel}, bank ${b.bank}, row ${b.row}, column ${b.col}`;
    case "grid":
      return tr`Action Grid ${b.grid}, row ${b.row}, column ${b.col}`;
    case "spb":
      return `Super playback ${(VISTA_SPB.find((s) => s.id === b.spb)?.label ?? tr("Play")).toLowerCase()}`;
    case "gm":
      return tr`Grand master to ${b.level}%`;
    default:
      return kindInfo(b.kind).label;
  }
}

/** What the tile shows on the button: its own label, or what it does. */
export const vistaLabel = (b: VistaButton): string => b.label.trim() || vistaSummary(b);

const NUM = /^\d{1,8}(\.\d{1,8})?$/;

/** Why this button can't be pressed yet, or null when it's ready. */
export function vistaProblem(b: VistaButton, s: Partial<Settings> | null | undefined): string | null {
  const info = kindInfo(b.kind);
  if (info.via === "osc" && !s?.vista_host?.trim()) return tr("Needs the Vista computer's address");
  if (info.via === "midi" && !s?.vista_midi_out?.trim()) return tr("Needs a MIDI output to Vista");
  if (b.kind === "go" && !NUM.test(b.cue.trim())) return tr("Needs a cue number");
  if ((b.kind === "go" || b.kind === "release") && b.list.trim() && !NUM.test(b.list.trim())) return tr("Cuelist should be a number");
  if (b.kind === "release" && !b.list.trim()) return tr("Needs a cuelist number");
  if (b.kind === "fire") {
    const n = Number(b.cue.trim());
    if (!b.cue.trim() || !Number.isInteger(n) || n < 0 || n > 127) return tr("Needs a snapshot number, 0 to 127");
  }
  return null;
}

/**
 * Read an address copied from Vista (Help, External I/O Reference) into a
 * button: an EX playback button, an Action Grid cell or a super playback
 * button. Anything else is null.
 */
export function parseVistaAddress(text: string): { ex?: number; button: Partial<VistaButton> } | null {
  const t = text.trim().split(/\s+/)[0] ?? "";
  let m = t.match(/^\/V3\/console\/EX\/(\d+)\/playbackButton\/panel\/(\d+)\/bank\/(\d+)\/row\/(\d+)\/col\/(\d+)$/i);
  if (m) {
    return { ex: +m[1], button: { kind: "playback", panel: +m[2], bank: +m[3], row: +m[4], col: +m[5] } };
  }
  m = t.match(/^\/V3\/actionGrid\/(\d+)\/button\/row\/(\d+)\/col\/(\d+)$/i);
  if (m) return { button: { kind: "grid", grid: +m[1], row: +m[2], col: +m[3] } };
  m = t.match(/^\/V3\/console\/EX\/(\d+)\/(spb\w+)$/i);
  if (m) {
    const id = VISTA_SPB.find((s) => s.id.toLowerCase() === m![2].toLowerCase())?.id;
    if (id) return { ex: +m[1], button: { kind: "spb", spb: id } };
  }
  return null;
}
