// How a light type's beams look on the room plan and the stage view: one
// beam, a strip of cells (battens, pixel bars), a ring of beams (a corona
// or "flower" effect), rings (quad and hex pars, washes with a ring of LEDs),
// or none (hazers), and how wide the beam spreads. Set per light type, the
// way Lightkey does, and brought across from a Lightkey project. Pure.

import type { FixtureKind, FixtureMode } from "./types";
import { tr } from "../i18n";

export type BeamLayout = "single" | "strip" | "ring" | "rings" | "none";

export interface BeamShape {
  layout: BeamLayout;
  /** Cells in a strip, beams in a ring or rings; 1 for a single beam. */
  cells: number;
  /** Degrees the beam spreads. */
  spread: number;
}

export const BEAM_LAYOUTS: { layout: BeamLayout; name: string }[] = [
  { layout: "single", name: tr("One beam") },
  { layout: "strip", name: tr("A strip of cells") },
  { layout: "rings", name: tr("Rings of LEDs") },
  { layout: "ring", name: tr("A ring of beams") },
  { layout: "none", name: tr("No beam") },
];

const SPREAD: Record<FixtureKind, number> = { spot: 15, beam: 4, wash: 25, par: 25, strip: 40, batten: 30, dimmer: 60, haze: 0, fog: 0, other: 25 };

/** What a light type looks like when nobody has said: a strip or batten
 *  with several colour cells is a strip of them; haze has no beam. */
export function defaultBeam(kind: FixtureKind, mode: FixtureMode | undefined): BeamShape {
  if (kind === "haze" || kind === "fog") return { layout: "none", cells: 0, spread: 0 };
  const reds = mode?.channels.filter((c) => c.attr === "red").length ?? 0;
  if ((kind === "strip" || kind === "batten") && reds > 1) return { layout: "strip", cells: reds, spread: SPREAD[kind] };
  return { layout: "single", cells: 1, spread: SPREAD[kind] };
}

/** The shape to draw: the church's own setting for the type, else the default. */
export function beamOf(own: Partial<BeamShape> | undefined, kind: FixtureKind, mode: FixtureMode | undefined): BeamShape {
  const d = defaultBeam(kind, mode);
  if (!own?.layout) return own?.spread ? { ...d, spread: own.spread } : d;
  const cells = own.layout === "single" ? 1 : own.layout === "none" ? 0 : Math.max(2, Math.min(64, Math.round(own.cells ?? d.cells ?? 2)));
  return { layout: own.layout, cells, spread: own.spread && own.spread > 0 ? Math.min(90, own.spread) : d.spread };
}

/** Lightkey's beam layout classes, as ProDeck shapes. */
export function fromLightkeyBeam(cls: string | undefined, o: { length?: number; numberOfCoronaBeams?: number; rings?: number[]; spread?: number }): Partial<BeamShape> | null {
  const spread = o.spread && o.spread > 0 ? o.spread : undefined;
  const sp = spread ? { spread } : {};
  switch (cls) {
    case "LXSingleBeamLayout":
      return { layout: "single", cells: 1, ...sp };
    case "LXStripBeamLayout":
      return { layout: "strip", cells: Math.max(2, o.length ?? 2), ...sp };
    case "LXCoronaBeamLayout":
      return { layout: "ring", cells: Math.max(2, o.numberOfCoronaBeams ?? 8), ...sp };
    case "LXRingsBeamLayout": {
      const n = (o.rings ?? []).filter((x) => x > 0).reduce((a, b) => a + b, 0);
      return { layout: "rings", cells: Math.max(2, n || 4), ...sp };
    }
    case "LXNoBeamLayout":
      return { layout: "none", cells: 0 };
    default:
      return null;
  }
}

/** Where a strip's or ring's cells sit around the light, in its own frame
 *  (x along it, y across), for drawing. Radius 1. */
export function cellOffsets(shape: BeamShape): { x: number; y: number }[] {
  const n = shape.cells;
  if (shape.layout === "strip") return Array.from({ length: n }, (_, i) => ({ x: n > 1 ? (i / (n - 1)) * 2 - 1 : 0, y: 0 }));
  if (shape.layout === "ring" || shape.layout === "rings")
    return Array.from({ length: n }, (_, i) => ({ x: Math.cos((i / n) * Math.PI * 2), y: Math.sin((i / n) * Math.PI * 2) }));
  return [{ x: 0, y: 0 }];
}
