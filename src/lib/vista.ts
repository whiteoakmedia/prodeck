// Chroma-Q Vista 3 buttons: what each kind does, what it needs, and how the
// tile and Settings describe it. The booth sends them (vista.rs).

import type { Settings, VistaButton, VistaKind } from "./tauri";

export type VistaField = "cue" | "list" | "panel" | "bank" | "row" | "col" | "grid" | "spb" | "level";

export interface VistaKindInfo {
  kind: VistaKind;
  label: string;
  /** How the booth reaches Vista for this kind. */
  via: "osc" | "midi";
  fields: VistaField[];
}

export const VISTA_KINDS: VistaKindInfo[] = [
  { kind: "go", label: "Go to a cue", via: "midi", fields: ["cue", "list"] },
  { kind: "release", label: "Release a cuelist", via: "midi", fields: ["list"] },
  { kind: "playback", label: "Press a playback button", via: "osc", fields: ["panel", "bank", "row", "col"] },
  { kind: "grid", label: "Press an Action Grid cell", via: "osc", fields: ["grid", "row", "col"] },
  { kind: "spb", label: "Super playback", via: "osc", fields: ["spb"] },
  { kind: "fire", label: "Fire a snapshot", via: "midi", fields: ["cue"] },
  { kind: "gm", label: "Set the grand master", via: "osc", fields: ["level"] },
  { kind: "blackout", label: "Blackout", via: "midi", fields: [] },
  { kind: "restore", label: "Restore from blackout", via: "midi", fields: [] },
  { kind: "release_all", label: "Release everything", via: "midi", fields: [] },
];

export const VISTA_SPB: { id: string; label: string }[] = [
  { id: "spbPlay", label: "Play" },
  { id: "spbPauseBack", label: "Pause / back" },
  { id: "spbSkipForward", label: "Skip forward" },
  { id: "spbSkipBack", label: "Skip back" },
  { id: "spbNext", label: "Next" },
  { id: "spbPrev", label: "Previous" },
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
      return b.list.trim() ? `Go to cue ${b.cue.trim() || "?"} in cuelist ${b.list.trim()}` : `Go to cue ${b.cue.trim() || "?"}`;
    case "release":
      return `Release cuelist ${b.list.trim() || "?"}`;
    case "fire":
      return `Fire snapshot ${b.cue.trim() || "?"}`;
    case "playback":
      // Vista's own numbers, as Help, External I/O Reference shows them.
      return `Playback button, panel ${b.panel}, bank ${b.bank}, row ${b.row}, column ${b.col}`;
    case "grid":
      return `Action Grid ${b.grid}, row ${b.row}, column ${b.col}`;
    case "spb":
      return `Super playback ${(VISTA_SPB.find((s) => s.id === b.spb)?.label ?? "Play").toLowerCase()}`;
    case "gm":
      return `Grand master to ${b.level}%`;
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
  if (info.via === "osc" && !s?.vista_host?.trim()) return "Needs the Vista computer's address";
  if (info.via === "midi" && !s?.vista_midi_out?.trim()) return "Needs a MIDI output to Vista";
  if (b.kind === "go" && !NUM.test(b.cue.trim())) return "Needs a cue number";
  if ((b.kind === "go" || b.kind === "release") && b.list.trim() && !NUM.test(b.list.trim())) return "Cuelist should be a number";
  if (b.kind === "release" && !b.list.trim()) return "Needs a cuelist number";
  if (b.kind === "fire") {
    const n = Number(b.cue.trim());
    if (!b.cue.trim() || !Number.isInteger(n) || n < 0 || n > 127) return "Needs a snapshot number, 0 to 127";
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
