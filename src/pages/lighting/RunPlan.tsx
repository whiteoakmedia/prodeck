// Lighting, Run: the room as a stage plot, drawn from what's going out to
// the lights. Each light is a small exact mark; what it puts out is drawn as
// light, added together the way real light adds. Tap a light to pick it for
// live changes, shift or command tap to add, drag a box round several.
// Setup's PlanView is where the room is laid out; this one only shows it.

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { kindOf, modeOf, moves, useLighting } from "../../lightingStore";
import { lookFromFrame } from "../../lib/lighting/dmx";
import { dmxToAim, turnOf } from "../../lib/lighting/aim";
import { inBox, poolOf, stageFront } from "../../lib/lighting/plan";
import { WHO_LABEL, fitPlan, fromPx, glyphOf, hitLight, pipes, planSpan, rgbOf, toPx, type Glyph, type PlanBox } from "../../lib/lighting/runPlan";
import { onFloor } from "./PlanView";
import type { RoomThing } from "../../lib/lighting/show";
import type { PatchedFixture } from "../../lib/lighting/types";
import { tr } from "../../lib/i18n";

type RGB = [number, number, number];
const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const lift = (c: RGB, k: number): RGB => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k];
const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';
const PAD = { x: 40, top: 46, bottom: 22 };

interface Lit {
  f: PatchedFixture;
  glyph: Glyph;
  mover: boolean;
  floor: boolean;
  col: RGB;
  level: number;
  pan?: number;
  tilt?: number;
  spread: number;
}

/** `watch`: look only, no picking (the Dashboard). `pad`: room round the plan. */
export function RunPlan({ watch = false, pad = PAD }: { watch?: boolean; pad?: { x: number; top: number; bottom: number } }) {
  const L = useLighting();
  const { show, snapshot, selected, setSelected, watchOutput, programmer } = L;
  const room = show.room;
  useEffect(() => watchOutput(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = snapshot?.frame ?? [];
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const [lasso, setLasso] = useState<{ a: { x: number; y: number }; b: { x: number; y: number }; add: boolean } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const placed = useMemo(() => show.fixtures.filter((f) => f.plan), [show.fixtures]);
  const span = useMemo(() => planSpan(room, placed.map((f) => f.plan!)), [room, placed]);
  const box: PlanBox = useMemo(() => fitPlan(size.w, size.h, room.aspect, span, pad), [size, room.aspect, span, pad]);
  const lit: Lit[] = useMemo(
    () =>
      placed.map((f) => {
        const look = lookFromFrame(f, modeOf(f), frame);
        const mover = moves(f);
        return { f, glyph: glyphOf(kindOf(f), mover), mover, floor: onFloor(f), col: rgbOf(look.color), level: look.level, pan: look.pan, tilt: look.tilt, spread: L.beamFor(f).spread };
      }),
    // beamFor reads the show, which `placed` already follows.
    [placed, frame], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    const c = cv.current;
    if (!c || !size.w || !size.h) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(ctx, { box, room, lit, selected: watch ? [] : selected, programmer: watch ? {} : programmer, hover, size });
  }, [box, room, lit, selected, programmer, hover, size, watch]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pts = lit.map((l) => ({ id: l.f.id, ...toPx(box, l.f.plan!) }));

  const down = (e: RPE<HTMLDivElement>) => {
    if (e.button !== 0 || watch) return;
    wrap.current?.focus();
    const p = at(e);
    const add = e.shiftKey || e.metaKey;
    const hit = hitLight(pts, p.x, p.y, 12);
    if (hit) {
      const on = selected.includes(hit.id);
      setSelected(add ? (on ? selected.filter((s) => s !== hit.id) : [...selected, hit.id]) : on && selected.length === 1 ? [] : [hit.id]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setLasso({ a: p, b: p, add });
  };
  const move = (e: RPE<HTMLDivElement>) => {
    const p = at(e);
    if (lasso) return setLasso({ ...lasso, b: p });
    const hit = hitLight(pts, p.x, p.y, 12);
    if ((hit?.id ?? null) !== hover) setHover(hit?.id ?? null);
  };
  const up = () => {
    const d = lasso;
    setLasso(null);
    if (!d) return;
    if (Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) < 6) {
      if (!d.add) setSelected([]);
      return;
    }
    const ids = inBox(show.fixtures, fromPx(box, d.a.x, d.a.y), fromPx(box, d.b.x, d.b.y));
    setSelected(d.add ? [...new Set([...selected, ...ids])] : ids);
  };

  const hov = hover ? lit.find((l) => l.f.id === hover) : null;
  const hp = hov ? toPx(box, hov.f.plan!) : null;
  return (
    <div
      ref={wrap}
      className="lx-rplan"
      tabIndex={watch ? -1 : 0}
      role="group"
      aria-label={watch ? tr("The room, live") : tr("The room, live. Tap lights to pick them; drag a box round several.")}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setLasso(null)}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setSelected([]);
      }}
    >
      <canvas ref={cv} aria-hidden />
      {lasso && (
        <div
          className="lx-lasso"
          style={{ left: Math.min(lasso.a.x, lasso.b.x), top: Math.min(lasso.a.y, lasso.b.y), width: Math.abs(lasso.b.x - lasso.a.x), height: Math.abs(lasso.b.y - lasso.a.y) }}
        />
      )}
      {hov && hp && !lasso && (
        <div className="lx-rplan-tip" style={{ left: hp.x + 12, top: hp.y - 30 }}>
          <b>{hov.f.name}</b>
          {hov.level > 0.02 ? `${Math.round(hov.level * 100)}%` : tr("Off")}
        </div>
      )}
      {placed.length === 0 && <p className="lx-stage-empty">{tr("Lay your lights out on the room plan in Setup to see them here.")}</p>}
    </div>
  );
}

function draw(
  ctx: CanvasRenderingContext2D,
  { box, room, lit, selected, programmer, hover, size }: { box: PlanBox; room: { aspect: number; things: RoomThing[] }; lit: Lit[]; selected: string[]; programmer: Record<string, unknown>; hover: string | null; size: { w: number; h: number } },
) {
  const u = box.w / 1000; // a thousandth of the room's width
  const P = (p: { x: number; y: number }) => toPx(box, p);
  ctx.clearRect(0, 0, size.w, size.h);

  // A faint survey grid, a mark every 2.5% of the room.
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  const step = 0.025;
  for (let gx = 0; gx <= 1.0001; gx += step)
    for (let gy = Math.ceil(box.y0 / (step * room.aspect)) * step * room.aspect; gy <= box.y1; gy += step * room.aspect) {
      const p = P({ x: gx, y: gy });
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }

  // Stage and risers.
  const plats = room.things.filter((t): t is Extract<RoomThing, { kind: "platform" }> => t.kind === "platform");
  for (const s of plats) {
    const a = P(s), b = P({ x: s.x + s.w, y: s.y + s.h });
    ctx.beginPath();
    ctx.roundRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y), 5);
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The lines lights out in the room hang on.
  const front = stageFront(room as never);
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.setLineDash([2, 3]);
  for (const p of pipes(lit.filter((l) => !l.floor).map((l) => l.f.plan!), front + 0.03)) {
    const a = P({ x: p.x0, y: p.y }), b = P({ x: p.x1, y: p.y });
    ctx.beginPath();
    ctx.moveTo(a.x, Math.round(a.y) + 0.5);
    ctx.lineTo(b.x, Math.round(a.y) + 0.5);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Light, added together like real light.
  ctx.globalCompositeOperation = "lighter";
  for (const l of lit) {
    if (l.level < 0.02 || l.glyph === "haze") continue;
    const i = l.level;
    const at = P(l.f.plan!);
    const r = (18 + Math.min(90, l.spread) * 1.4) * u;
    if (l.mover) {
      const aim = dmxToAim(l.f.mount, { pan: l.pan ?? 0.5, tilt: l.tilt ?? 0.5 });
      const pool = poolOf(l.f.plan!, room.aspect, aim, l.floor);
      const to = P(pool);
      if (pool.reach > 0.01) shaft(ctx, at, to, (l.glyph === "head" && l.spread > 20 ? 30 : 7) * u, lift(l.col, 0.15), 0.42 * i);
      glow(ctx, to.x, to.y, r * 0.7, r * 0.5, l.col, 0.4 * i);
    } else if (l.glyph === "bar") {
      const t = (turnOf(l.f.mount) * Math.PI) / 180;
      glow(ctx, at.x, at.y, 60 * u, 22 * u, l.col, 0.55 * i, -t);
    } else if (l.glyph === "bulb") {
      glow(ctx, at.x, at.y, 34 * u, 34 * u, l.col, 0.3 * i);
    } else {
      // Fixed lights out in the room throw back onto the stage; a light
      // turned on the plan throws the way it faces; the rest wash down.
      const turned = l.f.mount?.turn !== undefined && Math.abs(turnOf(l.f.mount)) > 5;
      const t = (turnOf(l.f.mount) * Math.PI) / 180;
      const to = turned ? P({ x: l.f.plan!.x + (Math.sin(t) * 0.06) / room.aspect, y: l.f.plan!.y + Math.cos(t) * 0.06 }) : l.f.plan!.y > front + 0.03 ? P({ x: l.f.plan!.x, y: front - 0.06 }) : at;
      if (to !== at) {
        shaft(ctx, at, to, 24 * u, l.col, 0.05 * i);
        glow(ctx, to.x, to.y, 40 * u, 26 * u, l.col, 0.22 * i);
      } else {
        glow(ctx, at.x, at.y, r * 1.15, r, l.col, 0.5 * i);
        glow(ctx, at.x, at.y, r * 0.4, r * 0.4, lift(l.col, 0.15), 0.45 * i);
      }
    }
    glow(ctx, at.x, at.y, 10 * u, 10 * u, lift(l.col, 0.3), 0.5 * i);
  }
  ctx.globalCompositeOperation = "source-over";

  // The room's own notes, quiet and under the lights.
  ctx.font = `500 8.5px ${MONO}`;
  ctx.letterSpacing = "1.6px";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  for (const t of room.things) {
    if (t.kind !== "label" || t.y < box.y0 || t.y > box.y1) continue;
    const p = P(t);
    ctx.fillText(t.text.toUpperCase(), p.x, p.y + 4);
  }
  ctx.letterSpacing = "0px";

  // Who stands where, as a stage plot marks it.
  ctx.font = `500 8.5px ${MONO}`;
  ctx.textAlign = "center";
  for (const t of room.things) {
    if (t.kind !== "person") continue;
    const p = P(t);
    ctx.strokeStyle = "rgba(255,255,255,0.32)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.fillText((t.name || WHO_LABEL[t.who] || t.who).toUpperCase(), p.x, p.y + 14);
  }

  // The lights themselves, small and exact.
  for (const l of lit) {
    const p = P(l.f.plan!);
    const x = Math.round(p.x) + 0.5, y = Math.round(p.y) + 0.5;
    const on = l.level > 0.02;
    const core = on ? rgba(lift(l.col, 0.35), Math.min(1, 0.45 + l.level)) : "#0c0e13";
    const sel = selected.includes(l.f.id);
    ctx.lineWidth = 1;
    ctx.strokeStyle = sel ? "#ffffff" : l.f.id === hover ? "rgba(255,255,255,0.8)" : on ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.22)";
    ctx.fillStyle = core;
    ctx.beginPath();
    if (l.glyph === "dot") {
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (l.glyph === "lamp") {
      ctx.roundRect(x - 3, y - 4, 6, 8, 1.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = on ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.16)";
      ctx.fillRect(x - 2, y - 4, 4, 1);
    } else if (l.glyph === "head") {
      ctx.arc(x, y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = "#0c0e13";
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = on ? core : "rgba(255,255,255,0.18)";
      ctx.fill();
    } else if (l.glyph === "bar") {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((-turnOf(l.f.mount) * Math.PI) / 180);
      ctx.roundRect(-11, -2, 22, 4, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (l.glyph === "bulb") {
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.setLineDash([1.5, 2]);
      ctx.arc(x, y, 4.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (sel) {
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.stroke();
      ctx.font = `500 9px ${MONO}`;
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillText(l.f.name, x, y + 21);
    }
    if (programmer[l.f.id]) {
      // Changed live, on top of the look.
      ctx.beginPath();
      ctx.arc(x + 6, y - 6, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = "#f5c46a";
      ctx.fill();
    }
  }

  // Names: platforms in their corner, the room's own notes where they sit.
  ctx.font = `500 9px ${MONO}`;
  ctx.letterSpacing = "1.6px";
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,0.3)";
  for (const s of plats) {
    const b = P({ x: s.x, y: s.y + s.h });
    ctx.fillText(s.name.toUpperCase(), b.x + 10, b.y - 9);
  }
  ctx.letterSpacing = "0px";
}

/** A soft pool of light, optionally turned. */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, c: RGB, a: number, turn = 0) {
  if (rx <= 0 || ry <= 0 || a <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  if (turn) ctx.rotate(turn);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, rgba(c, a));
  g.addColorStop(0.45, rgba(c, a * 0.45));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A beam from a light to where it lands, narrow at the light. */
function shaft(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, width: number, c: RGB, alpha: number) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 2 || alpha <= 0) return;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  const g = ctx.createLinearGradient(0, 0, len, 0);
  g.addColorStop(0, rgba(c, alpha));
  g.addColorStop(0.7, rgba(c, alpha * 0.4));
  g.addColorStop(1, rgba(c, alpha * 0.15));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(len, -width / 2);
  ctx.lineTo(len, width / 2);
  ctx.lineTo(0, 1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
