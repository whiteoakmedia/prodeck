// The stage, drawn from what's actually going out to the lights: moving
// heads throw beams the way they're panned and tilted, pars wash down, the
// haze and the floor pick up the colour. Tap to pick lights (Build), drag to
// place them (Setup), or just watch (Run).

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { kindOf, modeOf, moves, useLighting } from "../../lightingStore";
import { lookFromFrame } from "../../lib/lighting/dmx";
import { ROW_Y } from "../../lib/lighting/show";
import { dmxToAim, mountOf } from "../../lib/lighting/aim";

export function StageView({ mode, height = 500, children }: { mode: "run" | "pick" | "arrange"; height?: number; children?: React.ReactNode }) {
  const { show, snapshot, selected, setSelected, moveFixture, watchOutput } = useLighting();
  useEffect(() => watchOutput(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const frame = snapshot?.frame ?? [];

  const looks = show.fixtures.map((f) => ({ f, look: lookFromFrame(f, modeOf(f), frame), kind: kindOf(f), mover: moves(f) }));
  // The room's haze: the average colour of what's lit, weighted by level.
  let r = 0, g = 0, b = 0, w = 0;
  for (const { look } of looks) {
    const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(look.color);
    if (!m || look.level < 0.02) continue;
    r += +m[1] * look.level; g += +m[2] * look.level; b += +m[3] * look.level; w += look.level;
  }
  const ambient = w > 0 ? `rgba(${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)}, ${Math.min(0.5, 0.08 + w / 60)})` : "transparent";
  const floor = w > 0 ? `rgba(${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)}, ${Math.min(0.45, 0.05 + w / 80)})` : "transparent";

  const pointAt = (e: ReactPointerEvent) => {
    const rc = box.current!.getBoundingClientRect();
    return { x: Math.max(0.02, Math.min(0.98, (e.clientX - rc.left) / rc.width)), y: Math.max(0.04, Math.min(0.96, (e.clientY - rc.top) / rc.height)) };
  };

  return (
    <div
      ref={box}
      className={`lx-stage lx-stage-${mode}`}
      style={{ height }}
      onPointerMove={(e) => drag && setDrag({ id: drag.id, ...pointAt(e) })}
      onPointerUp={() => {
        if (drag) moveFixture(drag.id, drag.x, drag.y);
        setDrag(null);
      }}
      onPointerLeave={() => setDrag(null)}
      role="group"
      aria-label="Stage"
    >
      <div className="lx-haze" style={{ background: `radial-gradient(60% 55% at 50% 40%, ${ambient}, transparent 72%)` }} aria-hidden />
      <div className="lx-floor" aria-hidden />
      <div className="lx-floor-glow" style={{ background: `radial-gradient(55% 80% at 50% 0%, ${floor}, transparent 75%)` }} aria-hidden />
      {ROW_Y.slice(0, 2).map((y) => (
        <div key={y} className="lx-truss" style={{ top: `calc(${y * 100}% - 10px)` }} aria-hidden />
      ))}
      {show.fixtures.length === 0 && <p className="lx-stage-empty">Import your patch list in Setup to see your stage here.</p>}

      {looks.map(({ f, look, kind, mover }) => {
        const pos = drag?.id === f.id ? drag : f;
        const on = look.level > 0.02;
        if (!on || !(mover || kind === "par" || kind === "wash" || kind === "spot")) return null;
        // A mover's beam as the audience sees it: turned left or right by its
        // yaw, and shorter the further it points out into the room.
        const aim = mover ? dmxToAim(f.mount, { pan: look.pan ?? 0.5, tilt: look.tilt ?? 0.5 }) : null;
        const up = mover && mountOf(f.mount).hang === "floor";
        const yaw = aim ? Math.max(-70, Math.min(70, aim.yaw * 0.75)) : 0;
        const tiltRad = aim ? (Math.min(Math.abs(aim.tilt), 120) * Math.PI) / 180 : 0;
        const angle = mover ? (up ? 180 - yaw : yaw) : 0;
        const len = mover ? Math.max(60, 140 + 260 * Math.max(0, Math.cos(tiltRad))) : kind === "spot" ? 90 : 200;
        return (
          <span
            key={`b${f.id}`}
            className={mover ? "lx-beam" : "lx-wash"}
            aria-hidden
            style={{
              left: `${pos.x * 100}%`,
              top: `${pos.y * 100}%`,
              height: len,
              background: `linear-gradient(to bottom, ${look.color}, transparent 92%)`,
              opacity: (mover ? 0.18 : 0.1) + look.level * (mover ? 0.45 : 0.32),
              transform: `translateX(-50%) rotate(${kind === "spot" && !mover ? 180 : angle}deg)`,
            }}
          />
        );
      })}

      {looks.map(({ f, look, kind, mover }) => {
        const pos = drag?.id === f.id ? drag : f;
        const on = look.level > 0.02;
        const sel = selected.includes(f.id);
        return (
          <div key={f.id} className="lx-fx-wrap" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}>
            <button
              className={`lx-fx lx-k-${mover ? "mover" : kind}${sel ? " sel" : ""}`}
              aria-pressed={mode === "pick" ? sel : undefined}
              aria-label={`${f.name}${on ? `, ${Math.round(look.level * 100)}%` : ", off"}`}
              title={`${f.name} · channel ${f.address}`}
              tabIndex={mode === "run" ? -1 : 0}
              onPointerDown={(e) => {
                if (mode === "arrange") {
                  e.preventDefault();
                  setDrag({ id: f.id, ...pointAt(e) });
                }
              }}
              onClick={() => mode === "pick" && setSelected(sel ? selected.filter((s) => s !== f.id) : [...selected, f.id])}
              style={{ ["--glow" as string]: on ? look.color : "transparent", ["--lvl" as string]: String(look.level) }}
            >
              <span className="lx-lens" />
            </button>
            {mode !== "run" && <span className="lx-fx-name">{f.name}</span>}
          </div>
        );
      })}
      {children}
    </div>
  );
}
