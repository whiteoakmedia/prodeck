// Lighting controls shared by Run and the Dashboard's lighting widgets:
// a look's colours as a strip, what plays a look, press and hold for the
// big moves, and the thin console fader.

import { useEffect, useRef, useState } from "react";
import type { Look, Trigger } from "../../lib/lighting/show";
import { tr } from "../../lib/i18n";

/** The look's colours as a strip, for its tile. */
export function lookPreview(l: Look): string {
  const cols = Object.values(l.values)
    .filter((v) => v.color && (v.intensity ?? 1) > 0.05)
    .map((v) => `rgb(${v.color!.r}, ${v.color!.g}, ${v.color!.b})`);
  const uniq = [...new Set(cols)].slice(0, 4);
  if (uniq.length === 0) return "linear-gradient(100deg, #2a3646, #fff1d6)";
  if (uniq.length === 1) return uniq[0];
  return `linear-gradient(100deg, ${uniq.join(", ")})`;
}

export function triggerText(t: Trigger, fade: number) {
  if (t.kind === "pco") return tr`Plan: ${t.title}`;
  if (t.kind === "pro") return tr`Pro: ${t.presentation}, slide ${t.slide + 1}`;
  if (t.kind === "group") return t.song ? tr`${t.song}: every ${t.name}` : tr`Every ${t.name}`;
  return tr`Fade ${fade}s`;
}

export function HoldButton({ label, active, activeLabel, onDone }: { label: string; active: boolean; activeLabel: string; onDone: () => void }) {
  const [p, setP] = useState(0);
  const t = useRef<number | null>(null);
  const stop = () => {
    if (t.current) clearInterval(t.current);
    t.current = null;
    setP(0);
  };
  useEffect(() => () => stop(), []);
  return (
    <button
      className={`lx-hold${active ? " on" : ""}`}
      onPointerDown={() => {
        stop();
        t.current = window.setInterval(() => {
          setP((v) => {
            if (v + 6 >= 100) {
              stop();
              onDone();
              return 0;
            }
            return v + 6;
          });
        }, 40);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="lx-hold-fill" style={{ width: `${p}%` }} />
      <span className="lx-hold-label">{active ? activeLabel : p > 0 ? tr("Keep holding") : label}</span>
    </button>
  );
}

/** A console fader: drag, tap the track, or arrow keys. Tall and thin. */
export function Fader({ label, value, onChange, main }: { label: string; value: number; onChange: (v: number) => void; main?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const pct = Math.round(value * 100);
  const from = (y: number) => {
    const r = track.current!.getBoundingClientRect();
    onChange(Math.max(0, Math.min(1, 1 - (y - r.top) / r.height)));
  };
  const nudge = (by: number) => onChange(Math.max(0, Math.min(1, Math.round((value + by) * 100) / 100)));
  return (
    <div className={`lx-fader${main ? " main" : ""}`}>
      <span className="lx-fader-val lx-num">{pct}</span>
      <div
        ref={track}
        className="lx-fader-track"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        style={{ "--v": value } as React.CSSProperties}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          from(e.clientY);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && from(e.clientY)}
        onKeyDown={(e) => {
          const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.1, PageDown: -0.1 }[e.key];
          if (by !== undefined) {
            e.preventDefault();
            nudge(by);
          } else if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            onChange(e.key === "End" ? 1 : 0);
          }
        }}
      >
        <span className="lx-fader-fill" />
        <span className="lx-fader-cap" />
      </div>
      <span className="lx-fader-label">{label}</span>
    </div>
  );
}
