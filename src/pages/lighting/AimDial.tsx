// The round Point pad for moving lights. It reads like the room plan: the
// middle is straight down, the beam goes the way you drag (down toward the
// room, up toward the back wall, left and right as the room sees them),
// and further out is further tilted. Rings mark 30, 60 and level; the edge
// is as far as the lights can tilt. Every picked light shows as a dot.

import { useRef, type PointerEvent as RPE } from "react";
import { aimToDial, dialToAim, mountOf } from "../../lib/lighting/aim";
import type { PatchedFixture } from "../../lib/lighting/types";
import { tr } from "../../lib/i18n";

type Aim = { yaw: number; tilt: number };
type P = { x: number; y: number };

const clampDial = (p: P): P => {
  const r = Math.hypot(p.x, p.y);
  return r > 1 ? { x: p.x / r, y: p.y / r } : p;
};

export function AimDial({
  movers,
  aimOf,
  onAim,
  spread,
}: {
  movers: PatchedFixture[];
  aimOf: (f: PatchedFixture) => Aim;
  onAim: (f: PatchedFixture, a: Aim) => void;
  /** Move every light by the same amount instead of to one spot. */
  spread: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const start = useRef<{ p: P; at: Map<string, P> } | null>(null);
  const reach = Math.max(30, Math.min(...movers.map((f) => mountOf(f.mount).tiltRange / 2)));
  const floor = movers.length > 0 && movers.every((f) => mountOf(f.mount).hang === "floor");

  const at = (e: RPE): P => {
    const r = svg.current!.getBoundingClientRect();
    // The face is radius 100 in a 250 wide picture.
    return clampDial({ x: (((e.clientX - r.left) / r.width) * 250 - 125) / 100, y: (((e.clientY - r.top) / r.height) * 250 - 125) / 100 });
  };
  const apply = (p: P) => {
    const s = start.current;
    for (const f of movers) {
      const from = s?.at.get(f.id);
      const q = spread && s && from ? clampDial({ x: from.x + p.x - s.p.x, y: from.y + p.y - s.p.y }) : p;
      onAim(f, dialToAim(q, reach));
    }
  };

  const rings = [30, 60].filter((d) => d < reach);
  const level = 90 < reach ? (90 / reach) * 100 : null;
  const first = movers[0];
  const a0 = first ? aimOf(first) : { yaw: 0, tilt: 0 };

  return (
    <div className="lx-dial">
      <svg
        ref={svg}
        viewBox="-125 -125 250 250"
        role="slider"
        aria-label={tr("Point the picked moving lights. Drag from the middle the way the beam should go.")}
        aria-valuetext={describe(a0)}
        tabIndex={0}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const p = at(e);
          start.current = { p, at: new Map(movers.map((f) => [f.id, aimToDial(aimOf(f), reach)])) };
          apply(p);
        }}
        onPointerMove={(e) => e.buttons === 1 && apply(at(e))}
        onPointerUp={() => (start.current = null)}
      >
        <circle r={100} className="lx-dial-past" />
        <circle r={level ?? 100} className="lx-dial-face" />
        {rings.map((d) => (
          <g key={d}>
            <circle r={(d / reach) * 100} className="lx-dial-ring" />
            <text x={3} y={-(d / reach) * 100 + 9} className="lx-dial-deg">
              {d}°
            </text>
          </g>
        ))}
        {level && (
          <g>
            <circle r={level} className="lx-dial-ring level" />
            <text x={3} y={-level + 9} className="lx-dial-deg">
              {tr("Level")}
            </text>
          </g>
        )}
        <line x1={-100} y1={0} x2={100} y2={0} className="lx-dial-cross" />
        <line x1={0} y1={-100} x2={0} y2={100} className="lx-dial-cross" />
        <text y={-110} className="lx-dial-side">
          {tr("Back wall")}
        </text>
        <text y={118} className="lx-dial-side">
          {tr("Room")}
        </text>
        <text x={-113} y={3} className="lx-dial-side">
          {tr("Left")}
        </text>
        <text x={113} y={3} className="lx-dial-side">
          {tr("Right")}
        </text>
        <text y={16} className="lx-dial-deg mid">
          {floor ? tr("Up") : tr("Down")}
        </text>
        {movers.slice(1).map((f) => {
          const p = aimToDial(aimOf(f), reach);
          return <circle key={f.id} cx={p.x * 100} cy={p.y * 100} r={4} className="lx-dial-dot" />;
        })}
        {first &&
          (() => {
            const p = aimToDial(a0, reach);
            return (
              <g>
                <line x1={0} y1={0} x2={p.x * 100} y2={p.y * 100} className="lx-dial-beam" />
                <circle cx={p.x * 100} cy={p.y * 100} r={8} className="lx-dial-dot first" />
              </g>
            );
          })()}
      </svg>
      {first && (
        <span className="lx-muted">
          {movers.length > 1 ? tr`${first.name} and ${movers.length - 1} more` : first.name}: {describe(a0)}{tr(". Edge of the circle is ")}{Math.round(reach)}{tr("°, as far as ")}{movers.length > 1 ? tr("they tilt") : tr("it tilts")}.
        </span>
      )}
    </div>
  );
}

function describe(a: Aim): string {
  const t = Math.abs(a.tilt);
  if (t < 0.5) return tr("straight down");
  const y = Math.round(Math.abs(a.yaw));
  const way = y < 3 ? tr("into the room") : y > 177 ? tr("toward the back wall") : tr`${y}° ${a.yaw < 0 ? "left" : "right"} of the room`;
  return tr`${Math.round(t)}° out, ${way}`;
}
