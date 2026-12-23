// The room from above: the stage and risers, who stands where, every light
// where it really hangs, and where each one's light lands right now. Setup
// lays the room out here ("edit"); Build picks lights on it ("pick").

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { kindOf, modeOf, moves, profileOf, useLighting } from "../../lightingStore";
import { lookFromFrame } from "../../lib/lighting/dmx";
import { beamYaw, dmxToAim, turnOf } from "../../lib/lighting/aim";
import { inBox, poolOf, snap, stageFront, type Pos } from "../../lib/lighting/plan";
import { cellOffsets } from "../../lib/lighting/beams";
import type { PersonKind, RoomThing } from "../../lib/lighting/show";
import type { PatchedFixture } from "../../lib/lighting/types";
import { tr } from "../../lib/i18n";

type Drag =
  | { kind: "lights"; from: Pos; starts: Record<string, Pos>; moved: boolean }
  | { kind: "thing"; id: string; from: Pos; start: Pos; moved: boolean }
  | { kind: "size"; id: string; from: Pos; start: { w: number; h: number } }
  | { kind: "box"; from: Pos; to: Pos; add: boolean }
  | { kind: "turn"; id: string; angle: number };

/** Lights that stand on the floor rather than hang. */
export function onFloor(f: PatchedFixture): boolean {
  if (f.mount?.hang) return f.mount.hang === "floor";
  return ["strip", "batten", "haze", "fog"].includes(kindOf(f));
}

export function PlanView({
  mode,
  maxHeight = 620,
  thingId = null,
  onThing,
  placing,
  onPlace,
  onCommit,
  names = true,
  fitHeight = false,
  frame: frameIn,
}: {
  /** Draw this instead of what's going out (Build's Preview only). */
  frame?: number[] | null;
  /** Size to the height of the box it's in (Run), not the width. */
  fitHeight?: boolean;
  mode: "edit" | "pick" | "watch";
  /** Each light's name under it; off on Run, where only picked ones show. */
  names?: boolean;
  maxHeight?: number;
  /** The platform, person or label picked in "edit". */
  thingId?: string | null;
  onThing?: (id: string | null) => void;
  /** Lights waiting to be put on the plan: the next click puts them there. */
  placing?: string[];
  onPlace?: (at: Pos) => void;
  /** Called before every change in "edit", so it can be undone. */
  onCommit?: () => void;
}) {
  const L = useLighting();
  const { show, snapshot, selected, setSelected, watchOutput, programmer } = L;
  const room = show.room;
  useEffect(() => watchOutput(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Lights snap to a fine grid; hold Option to place freely.
  const snapOn = true;
  const frame = frameIn ?? snapshot?.frame ?? [];
  const edit = mode === "edit";

  const at = (e: { clientX: number; clientY: number }): Pos => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };

  // Where things are while a drag is under way.
  const livePos = (f: PatchedFixture): Pos | null => {
    if (!f.plan) return null;
    if (drag?.kind === "lights" && drag.starts[f.id] && drag.moved) return drag.starts[f.id];
    return f.plan;
  };
  const liveThing = (t: RoomThing): RoomThing => {
    if (drag?.kind === "thing" && drag.id === t.id && drag.moved) return { ...t, ...drag.start };
    if (drag?.kind === "size" && drag.id === t.id && t.kind === "platform") return { ...t, ...drag.start };
    return t;
  };

  const lights = useMemo(
    () =>
      show.fixtures.map((f) => {
        const look = lookFromFrame(f, modeOf(f), frame);
        return { f, look, kind: kindOf(f), mover: moves(f), floor: onFloor(f) };
      }),
    [show.fixtures, frame],
  );
  const front = stageFront(room);

  const down = (e: RPE<HTMLDivElement>) => {
    if (e.button !== 0 || mode === "watch") return;
    const p = at(e);
    if (placing?.length && onPlace) {
      onPlace(p);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    box.current?.focus();
    setDrag({ kind: "box", from: p, to: p, add: e.shiftKey || e.metaKey });
  };

  const downLight = (e: RPE, f: PatchedFixture) => {
    if (e.button !== 0 || placing?.length || mode === "watch") return;
    e.stopPropagation();
    box.current?.focus();
    const add = e.shiftKey || e.metaKey;
    const isSel = selected.includes(f.id);
    let sel = selected;
    if (add) sel = isSel ? selected.filter((s) => s !== f.id) : [...selected, f.id];
    else if (!isSel) sel = [f.id];
    setSelected(sel);
    onThing?.(null);
    if (!edit) return;
    box.current!.setPointerCapture(e.pointerId);
    const starts: Record<string, Pos> = {};
    for (const x of show.fixtures) if (sel.includes(x.id) && x.plan) starts[x.id] = x.plan;
    setDrag({ kind: "lights", from: at(e), starts, moved: false });
  };

  const downThing = (e: RPE, t: RoomThing, sizing = false) => {
    if (!edit || e.button !== 0 || placing?.length) return;
    e.stopPropagation();
    box.current?.focus();
    box.current!.setPointerCapture(e.pointerId);
    onThing?.(t.id);
    setSelected([]);
    if (sizing && t.kind === "platform") setDrag({ kind: "size", id: t.id, from: at(e), start: { w: t.w, h: t.h } });
    else setDrag({ kind: "thing", id: t.id, from: at(e), start: { x: t.x, y: t.y }, moved: false });
  };

  // Turning one light: drag the dot in front of it round to where it faces.
  const angleTo = (f: PatchedFixture, p: Pos, free: boolean) => {
    const a = (Math.atan2((p.x - f.plan!.x) * room.aspect, p.y - f.plan!.y) * 180) / Math.PI;
    return free ? Math.round(a) : Math.round(a / 15) * 15;
  };
  const downTurn = (e: RPE, f: PatchedFixture) => {
    if (!edit || e.button !== 0) return;
    e.stopPropagation();
    box.current?.focus();
    box.current!.setPointerCapture(e.pointerId);
    setDrag({ kind: "turn", id: f.id, angle: turnOf(f.mount) });
  };
  const turnNow = (f: PatchedFixture) => (drag?.kind === "turn" && drag.id === f.id ? drag.angle : turnOf(f.mount));
  // A mover's arrow points where its beam goes, so the two always agree.
  // Setting how a light hangs (edit) shows the way its base faces instead,
  // and so does a beam pointing nearly straight down.
  const facing = (f: PatchedFixture, look: { pan?: number; tilt?: number }, mover: boolean) => {
    if (!mover || edit) return turnNow(f);
    const aim = dmxToAim(f.mount, { pan: look.pan ?? 0.5, tilt: look.tilt ?? 0.5 });
    return Math.abs(aim.tilt) < 8 ? turnNow(f) : beamYaw(aim);
  };

  const move = (e: RPE) => {
    if (!drag) return;
    const p = at(e);
    if (drag.kind === "box") return setDrag({ ...drag, to: p });
    if (drag.kind === "turn") {
      const f = show.fixtures.find((x) => x.id === drag.id);
      if (f?.plan) setDrag({ ...drag, angle: angleTo(f, p, e.altKey) });
      return;
    }
    const dx = p.x - drag.from.x, dy = p.y - drag.from.y;
    if (drag.kind === "lights") {
      const starts: Record<string, Pos> = {};
      const orig = Object.fromEntries(show.fixtures.filter((f) => drag.starts[f.id]).map((f) => [f.id, f.plan!]));
      for (const [id, s] of Object.entries(orig)) {
        const n = { x: Math.max(0.005, Math.min(0.995, s.x + dx)), y: Math.max(0.005, Math.min(0.995, s.y + dy)) };
        starts[id] = snapOn && !e.altKey ? snap(n, 100, room.aspect) : n;
      }
      setDrag({ ...drag, starts, moved: drag.moved || Math.hypot(dx, dy) > 0.004 });
    } else if (drag.kind === "thing") {
      const t = room.things.find((x) => x.id === drag.id);
      if (!t) return;
      setDrag({ ...drag, start: { x: t.x + dx, y: t.y + dy }, moved: drag.moved || Math.hypot(dx, dy) > 0.004 });
    } else if (drag.kind === "size") {
      const t = room.things.find((x) => x.id === drag.id);
      if (!t || t.kind !== "platform") return;
      setDrag({ ...drag, start: { w: Math.max(0.03, t.w + dx), h: Math.max(0.03, t.h + dy) } });
    }
  };

  const up = () => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === "box") {
      const moved = Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) > 0.01;
      if (!moved) {
        if (!d.add) setSelected([]);
        onThing?.(null);
        return;
      }
      const ids = inBox(show.fixtures, d.from, d.to);
      setSelected(d.add ? [...new Set([...selected, ...ids])] : ids);
      onThing?.(null);
      return;
    }
    if (d.kind === "turn") {
      const f = show.fixtures.find((x) => x.id === d.id);
      if (f && d.angle !== turnOf(f.mount)) {
        onCommit?.();
        L.setTurn([d.id], d.angle);
      }
      return;
    }
    if (d.kind === "lights" && d.moved) {
      onCommit?.();
      L.setPlan(d.starts);
    } else if (d.kind === "thing" && d.moved) {
      onCommit?.();
      L.updateRoom((r) => ({ ...r, things: r.things.map((t) => (t.id === d.id ? { ...t, ...d.start } : t)) }));
    } else if (d.kind === "size") {
      onCommit?.();
      L.updateRoom((r) => ({ ...r, things: r.things.map((t) => (t.id === d.id && t.kind === "platform" ? { ...t, ...d.start } : t)) }));
    }
  };

  const keys = (e: React.KeyboardEvent) => {
    if (!edit) return;
    const step = e.shiftKey ? 0.02 : 0.004;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const a = arrows[e.key];
    if (a) {
      e.preventDefault();
      if (thingId) {
        onCommit?.();
        L.updateRoom((r) => ({ ...r, things: r.things.map((t) => (t.id === thingId ? { ...t, x: t.x + a[0], y: t.y + a[1] } : t)) }));
      } else if (selected.length) {
        onCommit?.();
        L.setPlan(Object.fromEntries(show.fixtures.filter((f) => selected.includes(f.id) && f.plan).map((f) => [f.id, { x: Math.max(0.005, Math.min(0.995, f.plan!.x + a[0])), y: Math.max(0.005, Math.min(0.995, f.plan!.y + a[1])) }])));
      }
    } else if (e.key === "Escape") {
      setSelected([]);
      onThing?.(null);
    } else if ((e.key === "a" || e.key === "A") && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setSelected(show.fixtures.filter((f) => f.plan).map((f) => f.id));
    }
  };

  const boxRect = drag?.kind === "box" ? { x: Math.min(drag.from.x, drag.to.x), y: Math.min(drag.from.y, drag.to.y), w: Math.abs(drag.to.x - drag.from.x), h: Math.abs(drag.to.y - drag.from.y) } : null;
  const W = 1000, H = 1000 / room.aspect;
  const placed = lights.filter((l) => l.f.plan);

  return (
    <div className="lx-plan-wrap" style={fitHeight ? { height: "100%", aspectRatio: String(room.aspect), maxWidth: "100%", width: "auto" } : { maxWidth: maxHeight * room.aspect }}>
      <div
        ref={box}
        className={`lx-plan lx-plan-${mode}${placing?.length ? " placing" : ""}`}
        style={{ aspectRatio: String(room.aspect), backgroundSize: `2.5% ${2.5 * room.aspect}%` }}
        tabIndex={mode === "watch" ? -1 : 0}
        role="group"
        aria-label={edit ? tr("Room plan. Drag lights and platforms; arrow keys nudge what's picked.") : mode === "pick" ? tr("Room plan. Tap lights to pick them.") : tr("Room plan")}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={keys}
      >
        {room.things
          .filter((t) => t.kind === "platform")
          .map((t0) => {
            const t = liveThing(t0) as Extract<RoomThing, { kind: "platform" }>;
            return (
              <div
                key={t.id}
                className={`lx-plat${thingId === t.id ? " sel" : ""}`}
                style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%`, width: `${t.w * 100}%`, height: `${t.h * 100}%` }}
                onPointerDown={(e) => downThing(e, t0)}
              >
                <span className="lx-plat-name">{t.name}</span>
                {edit && thingId === t.id && <span className="lx-plat-size" aria-label={tr`Resize ${t.name}`} onPointerDown={(e) => downThing(e, t0, true)} />}
              </div>
            );
          })}

        {/* Where the light lands, under everything else. */}
        <svg className="lx-plan-light" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            {placed.map(({ f, look }) => (
              <radialGradient key={f.id} id={`lxp-${f.id}`}>
                <stop offset="0" stopColor={look.color} stopOpacity={0.85} />
                <stop offset="1" stopColor={look.color} stopOpacity={0} />
              </radialGradient>
            ))}
          </defs>
          {placed.map(({ f, look, kind, mover, floor }) => {
            if (look.level < 0.02) return null;
            const p = livePos(f)!;
            const x = p.x * W, y = p.y * H;
            if (mover) {
              const aim = dmxToAim(f.mount, { pan: look.pan ?? 0.5, tilt: look.tilt ?? 0.5 });
              const pool = poolOf(p, room.aspect, aim, false);
              const px = pool.x * W, py = pool.y * H;
              return (
                <g key={f.id} opacity={0.25 + look.level * 0.75}>
                  {pool.reach > 0.01 && <line x1={x} y1={y} x2={px} y2={py} stroke={look.color} strokeOpacity={0.45} strokeWidth={floor ? 5 : 3} strokeLinecap="round" />}
                  {!floor && <circle cx={px} cy={py} r={(10 + Math.min(60, L.beamFor(f).spread) * 1.1) * (0.6 + pool.reach * 1.4)} fill={`url(#lxp-${f.id})`} />}
                </g>
              );
            }
            if (kind === "dimmer") return <circle key={f.id} cx={x} cy={y} r={40} fill={`url(#lxp-${f.id})`} opacity={look.level * 0.7} />;
            const beam = L.beamFor(f);
            if (beam.layout === "none" || kind === "haze" || kind === "fog") return null;
            // Fixed lights out in the room point back at the stage; one
            // turned on the plan throws its light the way it faces.
            const t = (turnNow(f) * Math.PI) / 180;
            const turned = f.mount?.turn !== undefined && Math.abs(turnNow(f)) > 5;
            const [tx, ty] = turned ? [x + Math.sin(t) * 60, y + Math.cos(t) * 60] : p.y > front + 0.03 ? [x, (front - 0.06) * H] : [x, y];
            const r = 18 + Math.min(90, beam.spread) * 1.4;
            const cells = beam.layout === "strip" || beam.layout === "ring" ? cellOffsets(beam) : [];
            // A strip's cells run across the way it faces; a ring's beams fan out.
            const ax = Math.cos(t), ay = -Math.sin(t);
            return (
              <g key={f.id} opacity={0.2 + look.level * 0.8}>
                {(tx !== x || ty !== y) && <line x1={x} y1={y} x2={tx} y2={ty} stroke={look.color} strokeOpacity={0.18} strokeWidth={2} />}
                {beam.layout === "strip"
                  ? cells.map((c, i) => <circle key={i} cx={tx + ax * c.x * 34} cy={ty + ay * c.x * 34} r={Math.max(10, r * 0.55)} fill={`url(#lxp-${f.id})`} />)
                  : beam.layout === "ring"
                    ? [<circle key="c" cx={tx} cy={ty} r={r * 0.6} fill={`url(#lxp-${f.id})`} />, ...cells.map((c, i) => <circle key={i} cx={tx + c.x * r * 0.9} cy={ty + c.y * r * 0.9} r={Math.max(6, r * 0.25)} fill={`url(#lxp-${f.id})`} />)]
                    : <circle cx={tx} cy={ty} r={r} fill={`url(#lxp-${f.id})`} />}
              </g>
            );
          })}
        </svg>

        {room.things
          .filter((t) => t.kind !== "platform")
          .map((t0) => {
            const t = liveThing(t0);
            return (
              <div key={t.id} className={`lx-thing lx-thing-${t.kind}${thingId === t.id ? " sel" : ""}`} style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }} onPointerDown={(e) => downThing(e, t0)}>
                {t.kind === "person" ? (
                  <>
                    <Person who={t.who} />
                    {t.name && <span className="lx-thing-name">{t.name}</span>}
                  </>
                ) : t.kind === "label" ? (
                  <span className="lx-thing-label">{t.text}</span>
                ) : null}
              </div>
            );
          })}

        {placed.map(({ f, look, kind, mover }) => {
          const p = livePos(f)!;
          const sel = selected.includes(f.id);
          const on = look.level > 0.02;
          const k = mover ? "mover" : kind;
          return (
            <div key={f.id} className="lx-pfx-wrap" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
              <button
                className={`lx-pfx lx-pk-${k}${sel ? " sel" : ""}${mode !== "edit" && programmer[f.id] ? " inlook" : ""}`}
                style={{ ["--glow" as string]: on ? look.color : "transparent", ["--lvl" as string]: String(look.level), ["--turn" as string]: `${-facing(f, look, mover)}deg` }}
                aria-pressed={sel}
                aria-label={`${f.name}${on ? `, ${Math.round(look.level * 100)}%` : ""}`}
                title={tr`${f.name} · ${profileOf(f)?.model ?? f.profileId} · channel ${f.address}`}
                tabIndex={-1}
                onPointerDown={(e) => downLight(e, f)}
              >
                <span className="lx-lens" />
                {mover && <span className="lx-pfx-front" />}
              </button>
              {edit && sel && selected.length === 1 && kind !== "dimmer" && kind !== "haze" && kind !== "fog" && (
                <span
                  className="lx-turn-handle"
                  role="slider"
                  aria-label={tr`Which way ${f.name} faces`}
                  aria-valuenow={turnNow(f)}
                  title={tr("Drag round to turn it. Hold Option to turn freely.")}
                  style={{ ["--turn" as string]: `${-turnNow(f)}deg` }}
                  onPointerDown={(e) => downTurn(e, f)}
                />
              )}
              {(names || sel) && <span className="lx-pfx-name">{f.name}</span>}
            </div>
          );
        })}

        {boxRect && <div className="lx-lasso" style={{ left: `${boxRect.x * 100}%`, top: `${boxRect.y * 100}%`, width: `${boxRect.w * 100}%`, height: `${boxRect.h * 100}%` }} />}
        {show.fixtures.length === 0 && <p className="lx-stage-empty">{tr("Import your patch list to lay out your lights.")}</p>}
        <span className="lx-plan-room" aria-hidden>
          {tr("Seats")}
        </span>
      </div>
    </div>
  );
}

/** Plain pictures of who stands where. */
function Person({ who }: { who: PersonKind }) {
  const head = <circle cx="16" cy="7" r="4.2" />;
  const body = <path d="M10 26c0-6 2.4-11 6-11s6 5 6 11z" />;
  return (
    <svg viewBox="0 0 32 32" className="lx-person" aria-label={who}>
      {who === "drums" ? (
        <>
          <circle cx="16" cy="18" r="7" />
          <circle cx="6" cy="12" r="4" />
          <circle cx="26" cy="12" r="4" />
          <circle cx="8" cy="25" r="3.2" />
          <circle cx="24" cy="25" r="3.2" />
          <circle cx="16" cy="5" r="3.4" />
        </>
      ) : who === "keys" ? (
        <>
          {head}
          <rect x="3" y="17" width="26" height="7" rx="1.5" />
          <path d="M8 17v7M13 17v7M19 17v7M24 17v7" className="lx-person-cut" />
        </>
      ) : who === "speaker" ? (
        <>
          {head}
          <path d="M9 15h14l-2.5 13h-9z" />
        </>
      ) : (
        <>
          {head}
          {body}
          {(who === "guitar" || who === "bass") && <path d={who === "bass" ? "M7 25l19-12" : "M8 23l16-10"} className="lx-person-neck" />}
          {who === "singer" && <circle cx="22" cy="13" r="1.8" />}
        </>
      )}
    </svg>
  );
}
