// Setup's room plan: lay the lights out where they really hang, draw the
// stage and risers, put the band and the pulpit where they stand. Lightkey
// projects bring their layout across in one go. Everything undoes.

import { useEffect, useRef, useState } from "react";
import { kindOf, modeOf, moves, profileOf, useLighting } from "../../lightingStore";
import { PlanView, onFloor } from "./PlanView";
import { AddLights } from "./AddLights";
import { lineUp, mirrorPositions, newThing, spaceEvenly, stageFront, type Pos } from "../../lib/lighting/plan";
import { PEOPLE, type PersonKind, type Room } from "../../lib/lighting/show";
import { aimToDmx, mountOf, turnOf } from "../../lib/lighting/aim";
import { BEAM_LAYOUTS, type BeamLayout } from "../../lib/lighting/beams";
import type { PatchedFixture } from "../../lib/lighting/types";
import { askConfirm } from "../../lib/dialogs";
import { IS_WEB } from "../../lib/tauri";
import { IS_DEMO } from "../../lib/demo";
import { lightingLightkeyProjects, lightingReadLightkey, type LightkeyFile } from "../../lib/tauri";
import { locale, tr } from "../../lib/i18n";

type Snapshot = { room: Room; fixtures: Map<string, Pick<PatchedFixture, "plan" | "mount">> };

export function RoomEditor() {
  const L = useLighting();
  const { show, selected, setSelected } = L;
  const [thingId, setThingId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [projects, setProjects] = useState<LightkeyFile[] | null>(null);
  const [retype, setRetype] = useState<string | null>(null);
  const history = useRef<Snapshot[]>([]);
  const [, bump] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLDivElement>(null);

  // Picking lights here shouldn't leave the last Build session's lights on.
  useEffect(() => () => setSelected([]), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Light up what's picked, here or in the tray, so it can be found in the
  // room. Off for working during a service; remembered on this computer.
  const [lightUp, setLightUp] = useState(() => {
    try {
      return localStorage.getItem("lx-light-up") !== "off";
    } catch {
      return true;
    }
  });
  const lit = lightUp ? [...new Set([...placing, ...selected])] : [];
  const litKey = lit.join(",");
  useEffect(() => {
    L.setHighlight(lit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [litKey]);
  useEffect(() => () => L.setHighlight([]), []); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    history.current = [...history.current.slice(-49), { room: show.room, fixtures: new Map(show.fixtures.map((f) => [f.id, { plan: f.plan, mount: f.mount }])) }];
    bump((n) => n + 1);
  };
  const undo = () => {
    const last = history.current.pop();
    bump((n) => n + 1);
    if (!last) return;
    L.updateShow((s) => ({
      ...s,
      room: last.room,
      fixtures: s.fixtures.map((f) => {
        const o = last.fixtures.get(f.id);
        if (!o) return f;
        const { plan: _p, mount: _m, ...rest } = f;
        return { ...rest, ...(o.plan ? { plan: o.plan } : {}), ...(o.mount ? { mount: o.mount } : {}) };
      }),
    }));
  };

  const selFx = show.fixtures.filter((f) => selected.includes(f.id) && f.plan);
  const unplaced = show.fixtures.filter((f) => !f.plan).sort((a, b) => a.address - b.address);
  const thing = show.room.things.find((t) => t.id === thingId) ?? null;
  const apply = (positions: Record<string, Pos | null>) => {
    if (!Object.keys(positions).length) return;
    commit();
    L.setPlan(positions);
  };
  const addThing = (t: ReturnType<typeof newThing>) => {
    commit();
    L.updateRoom((r) => ({ ...r, things: t.kind === "platform" ? [t, ...r.things] : [...r.things, t] }));
    setThingId(t.id);
    setSelected([]);
  };
  const updateThing = (patch: Record<string, unknown>) => {
    if (!thing) return;
    L.updateRoom((r) => ({ ...r, things: r.things.map((t) => (t.id === thing.id ? ({ ...t, ...patch } as typeof t) : t)) }));
  };

  const place = (at: Pos) => {
    const fs = show.fixtures.filter((f) => placing.includes(f.id)).sort((a, b) => a.address - b.address);
    const gap = 0.032;
    const positions: Record<string, Pos> = {};
    fs.forEach((f, i) => {
      const per = Math.max(1, Math.floor((0.98 - at.x) / gap));
      positions[f.id] = { x: Math.min(0.99, at.x + (i % per) * gap), y: Math.min(0.99, at.y + Math.floor(i / per) * 0.05) };
    });
    apply(positions);
    setPlacing([]);
  };
  const placeAll = () => {
    const y = Math.min(0.92, stageFront(show.room) + 0.08);
    const positions: Record<string, Pos> = {};
    const per = 24;
    unplaced.forEach((f, i) => {
      const row = Math.floor(i / per), inRow = Math.min(per, unplaced.length - row * per);
      positions[f.id] = { x: 0.5 + ((i % per) - (inRow - 1) / 2) * 0.036, y: Math.min(0.98, y + row * 0.06) };
    });
    apply(positions);
  };

  const turn = (by: number) => {
    if (!selFx.length) return;
    commit();
    for (const f of selFx) L.setTurn([f.id], turnOf(f.mount) + by);
  };

  const importLightkey = async (read: () => Promise<ArrayBuffer>) => {
    const anyPlaced = show.fixtures.some((x) => x.plan) || show.room.things.length > 1;
    if (anyPlaced && !(await askConfirm(tr("Replace this room plan with the layout from Lightkey? Undo brings this one back."), tr("Replace the plan")))) return;
    setProjects(null);
    try {
      const buf = await read();
      if (!buf || buf.byteLength === 0) throw new Error(tr("That file came through empty."));
      commit();
      const r = L.importLightkey(buf);
      const parts = [tr`Placed ${r.placed} lights where they are in Lightkey.`];
      if (r.parked) parts.push(tr`${r.parked} weren't placed there yet, so they're waiting below.`);
      if (r.missing.length) parts.push(tr`Not in that project: ${r.missing.slice(0, 8).join(", ")}${r.missing.length > 8 ? tr` and ${r.missing.length - 8} more` : ""}.`);
      setMsg(parts.join(" "));
      setThingId(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e) || tr("That file couldn't be read."));
    }
  };
  // On the booth, ProDeck finds and reads Lightkey projects itself; the
  // page's file picker can hand over an empty file.
  const startImport = async () => {
    if (IS_WEB || IS_DEMO) return file.current?.click();
    try {
      const found = await lightingLightkeyProjects();
      if (found?.length) return setProjects(found);
    } catch {
      /* fall back to the picker */
    }
    file.current?.click();
  };

  const one = selFx.length === 1 ? selFx[0] : null;

  return (
    <div
      className="lx-room"
      ref={editor}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          undo();
        } else if ((e.key === "Delete" || e.key === "Backspace") && (e.target as HTMLElement).tagName !== "INPUT") {
          if (thing) {
            commit();
            L.updateRoom((r) => ({ ...r, things: r.things.filter((t) => t.id !== thing.id) }));
            setThingId(null);
          } else if (selFx.length) apply(Object.fromEntries(selFx.map((f) => [f.id, null])));
        }
      }}
    >
      <div className="lx-room-bar">
        <div className="lx-room-group" role="group" aria-label={tr("Add to the room")}>
          <span className="lx-cap">{tr("Add")}</span>
          <button className="lx-chip" onClick={() => addThing(newThing("platform", show.room))}>
            {tr("Platform")}
          </button>
          <select
            className="lx-chip lx-chip-select"
            aria-label={tr("Add a person")}
            value=""
            onChange={(e) => {
              const p = PEOPLE.find((x) => x.kind === e.target.value);
              if (p) addThing(newThing("person", show.room, { who: p.kind }));
            }}
          >
            <option value="" disabled>
              {tr("Person")}
            </option>
            {PEOPLE.map((p) => (
              <option key={p.kind} value={p.kind}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="lx-chip" onClick={() => addThing(newThing("label", show.room))}>
            {tr("Label")}
          </button>
        </div>

        <div className="lx-room-group" role="group" aria-label={tr("Arrange the picked lights")}>
          <span className="lx-cap">{selFx.length ? tr`${selFx.length} picked` : tr("Pick lights to arrange")}</span>
          <button className="lx-chip" disabled={selFx.length < 2} onClick={() => apply(lineUp(selFx, true))}>
            {tr("Line up across")}
          </button>
          <button className="lx-chip" disabled={selFx.length < 2} onClick={() => apply(lineUp(selFx, false))}>
            {tr("Line up down")}
          </button>
          <button className="lx-chip" disabled={selFx.length < 3} onClick={() => apply(spaceEvenly(selFx))}>
            {tr("Space evenly")}
          </button>
          <button className="lx-chip" disabled={!selFx.length} onClick={() => apply(mirrorPositions(selFx))}>
            {tr("Mirror")}
          </button>
          <button className="lx-chip" disabled={!selFx.length} aria-label={tr("Turn the picked lights anticlockwise")} onClick={() => turn(45)}>
            {tr("Turn ⟲")}
          </button>
          <button className="lx-chip" disabled={!selFx.length} aria-label={tr("Turn the picked lights clockwise")} onClick={() => turn(-45)}>
            {tr("Turn ⟳")}
          </button>
        </div>

        <span className="lx-spacer" />
        <label className="lx-check lx-lightup" title={tr("Light up the lights you pick, so you can find them in the room")}>
          <input
            type="checkbox"
            checked={lightUp}
            onChange={(e) => {
              setLightUp(e.target.checked);
              try {
                localStorage.setItem("lx-light-up", e.target.checked ? "on" : "off");
              } catch {
                /* private window */
              }
            }}
          />{" "}
          {tr("Light up what I pick")}
        </label>
        <button className="lx-chip" disabled={!history.current.length} onClick={undo}>
          {tr("Undo")}
        </button>
        <button className="lx-chip" onClick={() => void startImport()}>
          {tr("Import from Lightkey")}
        </button>
        <input
          ref={file}
          type="file"
          accept=".lightkeyproj"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importLightkey(() => f.arrayBuffer());
          }}
        />
      </div>

      {projects && (
        <div className="lx-projects" role="group" aria-label={tr("Lightkey projects on this computer")}>
          <span className="lx-cap">{tr("Lightkey projects on this computer")}</span>
          {projects.map((p) => (
            <button key={p.path} className="lx-project" onClick={() => void importLightkey(() => lightingReadLightkey(p.path))}>
              <span className="lx-strong">{p.name}</span>
              <span className="lx-muted">
                {where(p.path)}{tr(" · saved ")}{new Date(p.modified * 1000).toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric" })}
              </span>
            </button>
          ))}
          <div className="lx-row">
            <button className="lx-link" onClick={() => file.current?.click()}>
              {tr("Choose another file")}
            </button>
            <button className="lx-link" onClick={() => setProjects(null)}>
              {tr("Cancel")}
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="lx-notice">
          <span>{msg}</span>
          <button className="lx-link" onClick={() => setMsg("")}>
            {tr("Done")}
          </button>
        </div>
      )}

      <div className="lx-stage-card lx-room-card">
        <PlanView mode="edit" maxHeight={640} thingId={thingId} onThing={setThingId} placing={placing} onPlace={place} onCommit={commit} />
      </div>

      <div className="lx-room-foot">
        {thing ? (
          <div className="lx-room-inspect">
            <span className="lx-cap">{thing.kind === "platform" ? tr("Platform") : thing.kind === "person" ? tr("Person") : tr("Label")}</span>
            {thing.kind === "person" && (
              <select className="lx-select" aria-label={tr("Who stands here")} value={thing.who} onChange={(e) => updateThing({ who: e.target.value as PersonKind })}>
                {PEOPLE.map((p) => (
                  <option key={p.kind} value={p.kind}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <input
              className="lx-input"
              aria-label={thing.kind === "label" ? tr("Label text") : tr("Name")}
              placeholder={thing.kind === "person" ? tr("Name, if you like") : tr("Name")}
              value={thing.kind === "label" ? thing.text : thing.name}
              onFocus={commit}
              onChange={(e) => updateThing(thing.kind === "label" ? { text: e.target.value } : { name: e.target.value })}
            />
            <span className="lx-muted">{thing.kind === "platform" ? tr("Drag to move it, the corner to size it.") : tr("Drag to move it.")}</span>
            <span className="lx-spacer" />
            <button
              className="lx-link danger"
              onClick={() => {
                commit();
                L.updateRoom((r) => ({ ...r, things: r.things.filter((t) => t.id !== thing.id) }));
                setThingId(null);
              }}
            >
              {tr("Remove")}
            </button>
          </div>
        ) : one ? (
          <div className="lx-room-inspect">
            <span className="lx-strong">{one.name}</span>
            <span className="lx-muted">
              {profileOf(one)?.model ?? one.profileId}{tr(" · channel ")}{one.address}
            </span>
            <select
              className="lx-select"
              aria-label={tr`How ${one.name} is hung`}
              value={onFloor(one) ? "floor" : "truss"}
              onChange={(e) => {
                commit();
                L.setMount([one.id], { hang: e.target.value as "truss" | "floor" });
              }}
            >
              <option value="truss">{tr("Hanging")}</option>
              <option value="floor">{tr("On the floor")}</option>
            </select>
            <span className="lx-muted">{tr("Faces ")}{facingWords(turnOf(one.mount))}</span>
            <span className="lx-spacer" />
            <button className="lx-link" onClick={() => apply({ [one.id]: null })}>
              {tr("Take it off the plan")}
            </button>
            <button className="lx-link" onClick={() => setRetype(retype === one.id ? null : one.id)}>
              {tr("Change what it is")}
            </button>
            <button
              className="lx-link danger"
              onClick={async () => {
                if (await askConfirm(tr`Remove ${one.name} from the rig? Looks that use it forget it.`, tr("Remove"))) L.removeLights([one.id]);
              }}
            >
              {tr("Remove from the rig")}
            </button>
            <Orientation f={one} onCommit={commit} />
          </div>
        ) : selFx.length > 1 ? (
          <div className="lx-room-inspect">
            <span className="lx-strong">{selFx.length}{tr(" lights picked")}</span>
            <span className="lx-muted">{selFx.map((f) => f.name).slice(0, 12).join(", ")}{selFx.length > 12 ? "…" : ""}</span>
          </div>
        ) : (
          <p className="lx-muted">
            {tr("Drag lights where they hang. Drag across empty floor to pick several, then line them up or space them out. Arrow keys nudge, Shift nudges further, Option drags freely, Command Z undoes.")}
          </p>
        )}
      </div>

      {retype && one && retype === one.id && (
        <AddLights
          key={retype}
          replace={{ ids: [one.id], name: one.name }}
          onDone={(m) => {
            setMsg(m);
            setRetype(null);
          }}
        />
      )}
      {!thing && <DimmingRow ids={selFx.filter((f) => modeOf(f)?.channels.some((c) => c.attr === "intensity")).map((f) => f.id)} onCommit={commit} />}

      {unplaced.length > 0 && (
        <section className="lx-tray" aria-label={tr("Lights not on the plan yet")}>
          <div className="lx-row">
            <span className="lx-cap">
              {tr("Not on the plan yet · ")}{unplaced.length}
            </span>
            <span className="lx-muted">
              {placing.length
                ? tr`${lightUp ? (placing.length === 1 ? tr("It's lit so you can find it. ") : tr("They're lit so you can find them. ")) : ""}Now click the plan where ${placing.length === 1 ? tr("it goes") : tr("they go")}.`
                : lightUp
                  ? tr("Press one and it lights up in the room. Then click the plan where it goes.")
                  : tr("Pick some, then click the plan where they go.")}
            </span>
            <span className="lx-spacer" />
            {placing.length > 0 && (
              <button className="lx-link" onClick={() => setPlacing([])}>
                {tr("Cancel")}
              </button>
            )}
            <button className="lx-chip" onClick={placeAll}>
              {tr("Put them all in front of the stage")}
            </button>
          </div>
          <div className="lx-tray-chips">
            {unplaced.map((f) => {
              const on = placing.includes(f.id);
              return (
                <button key={f.id} className={`lx-tray-chip${on ? " on" : ""}`} aria-pressed={on} title={tr`${profileOf(f)?.model ?? f.profileId} · channel ${f.address}`} onClick={() => setPlacing(on ? placing.filter((x) => x !== f.id) : [...placing, f.id])}>
                  <span className={`lx-tray-k k-${moves(f) ? "mover" : kindOf(f)}`} />
                  {f.name}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

/** For lamps that don't dim evenly: where they first glow, where they're
 *  full, or a circuit that only switches; and a quick way to test levels. */
function DimmingRow({ ids, onCommit }: { ids: string[]; onCommit: () => void }) {
  const L = useLighting();
  const [testing, setTesting] = useState<number | null>(null);
  useEffect(() => () => L.cancelEdit(), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ids.length) return null;
  const fs = L.show.fixtures.filter((f) => ids.includes(f.id));
  const d = fs[0].dimming ?? { from: 0, to: 1, switchOnly: false };
  const set = (patch: Partial<NonNullable<PatchedFixture["dimming"]>>) => {
    onCommit();
    const next = { ...d, ...patch };
    const plain = next.from <= 0 && next.to >= 1 && !next.switchOnly;
    L.updateShow((s) => ({
      ...s,
      fixtures: s.fixtures.map((f) => {
        if (!ids.includes(f.id)) return f;
        const { dimming: _d, ...rest } = f;
        return plain ? rest : { ...rest, dimming: next };
      }),
    }));
  };
  const pct = (v: number) => Math.round(v * 100);
  const test = (v: number | null) => {
    setTesting(v);
    if (v === null) L.cancelEdit();
    else L.setFor(ids, { intensity: v });
  };
  return (
    <section className="lx-dimming" aria-label={tr("Dimming")}>
      <div className="lx-row">
        <span className="lx-cap">{tr("Dimming · ")}{ids.length === 1 ? fs[0].name : tr`${ids.length} lights`}</span>
        <span className="lx-muted">{tr("For lamps that stay dark at low levels, jump on, or only switch.")}</span>
      </div>
      <div className="lx-dimming-row">
        <label className="lx-muted">
          {tr("Glows from")}
          <input className="lx-input tiny" type="number" min={0} max={90} disabled={d.switchOnly} value={pct(d.from)} onChange={(e) => set({ from: Math.max(0, Math.min(0.9, Number(e.target.value) / 100)) })} />%
        </label>
        <label className="lx-muted">
          {tr("Full at")}
          <input className="lx-input tiny" type="number" min={10} max={100} disabled={d.switchOnly} value={pct(d.to)} onChange={(e) => set({ to: Math.max(0.1, Math.min(1, Number(e.target.value) / 100)) })} />%
        </label>
        <label className="lx-check">
          <input type="checkbox" checked={d.switchOnly} onChange={(e) => set({ switchOnly: e.target.checked })} />{tr(" Only switches on and off")}
        </label>
        <span className="lx-spacer" />
        <span className="lx-muted">{tr("Test")}</span>
        {[0, 0.1, 0.25, 0.5, 1].map((v) => (
          <button key={v} className={`lx-chip${testing === v ? " on" : ""}`} onClick={() => test(v)}>
            {v === 0 ? tr("Off") : v === 1 ? tr("Full") : `${pct(v)}%`}
          </button>
        ))}
        {testing !== null && (
          <button className="lx-link" onClick={() => test(null)}>
            {tr("Done testing")}
          </button>
        )}
      </div>
    </section>
  );
}

/** The folder a project is in, the way Finder names it. */
export function where(path: string): string {
  if (path.includes("/Mobile Documents/com~apple~CloudDocs")) return "iCloud Drive";
  const m = /\/Users\/[^/]+\/([^/]+)/.exec(path);
  return m ? m[1] : path;
}

function facingWords(t: number): string {
  const a = Math.abs(t);
  if (a <= 22) return tr("the room");
  if (a >= 158) return tr("the back wall");
  const side = t > 0 ? "right" : "left";
  if (a >= 68 && a <= 112) return tr`the ${side} side`;
  return a < 90 ? tr`the room and ${side}` : tr`the back and ${side}`;
}

/** One light's orientation, the way it's really hung, and its type's beam:
 *  which way it faces (drag the dot on the plan, or type degrees), whether
 *  its pan and tilt run backwards, and a button that points it at the room
 *  so anyone can check. */
function Orientation({ f, onCommit }: { f: PatchedFixture; onCommit: () => void }) {
  const L = useLighting();
  const m = mountOf(f.mount);
  const mover = moves(f);
  const beam = L.beamFor(f);
  const model = profileOf(f)?.model ?? "light";
  const sameType = L.show.fixtures.filter((x) => x.profileId === f.profileId).length;
  const [turnText, setTurnText] = useState(String(turnOf(f.mount)));
  useEffect(() => setTurnText(String(turnOf(f.mount))), [f.id, f.mount?.turn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Point it the way "into the room, halfway up" means for how it's hung,
  // so a wrong pan or tilt shows straight away.
  const pointWith = (mount: typeof m) => L.setFor([f.id], { intensity: 1, color: { r: 255, g: 255, b: 255 }, ...aimToDmx(mount, { yaw: 0, tilt: 45 }) });
  const flip = (k: "flipPan" | "flipTilt") => {
    onCommit();
    const next = { ...m, [k]: !m[k] };
    L.setMount([f.id], { [k]: next[k] });
    pointWith(next);
  };
  const setTurnFromText = () => {
    const n = Number(turnText);
    if (!Number.isFinite(n) || n === turnOf(f.mount)) return setTurnText(String(turnOf(f.mount)));
    onCommit();
    L.setTurn([f.id], n);
  };
  const cellsLabel = beam.layout === "strip" ? "cells" : "beams";
  return (
    <div className="lx-orient">
      <div className="lx-row lx-wrap">
        <label htmlFor="lx-turn-deg">{tr("Turned")}</label>
        <input id="lx-turn-deg" className="lx-input lx-num-in" type="number" min={-180} max={180} step={15} value={turnText} onChange={(e) => setTurnText(e.target.value)} onBlur={setTurnFromText} onKeyDown={(e) => e.key === "Enter" && setTurnFromText()} />
        <span className="lx-muted">{tr("degrees. 0 faces the room, 90 the right side, 180 the back. Or drag the dot by it on the plan.")}</span>
      </div>
      {mover && (
        <div className="lx-row lx-wrap">
          <button className="lx-chip" onClick={() => pointWith(m)}>
            {tr("Point it at the room")}
          </button>
          <label className="lx-check">
            <input type="checkbox" checked={m.flipPan} onChange={() => flip("flipPan")} />
            <span>{tr("Pan reversed")}</span>
          </label>
          <label className="lx-check">
            <input type="checkbox" checked={m.flipTilt} onChange={() => flip("flipTilt")} />
            <span>{tr("Tilt reversed")}</span>
          </label>
          <span className="lx-muted">{tr("It should point out at the seats, halfway up. If it swings the other way, tick Pan reversed; if it points at the floor or ceiling instead, tick Tilt reversed.")}</span>
        </div>
      )}
      <div className="lx-row lx-wrap">
        <label htmlFor="lx-beam">{tr("Beam")}</label>
        <select
          id="lx-beam"
          className="lx-select"
          value={beam.layout}
          onChange={(e) => {
            const layout = e.target.value as BeamLayout;
            L.setBeam(f.profileId, { layout, cells: layout === "single" ? 1 : layout === "none" ? 0 : Math.max(2, beam.cells || 4) });
          }}
        >
          {BEAM_LAYOUTS.map((b) => (
            <option key={b.layout} value={b.layout}>
              {b.name}
            </option>
          ))}
        </select>
        {(beam.layout === "strip" || beam.layout === "ring" || beam.layout === "rings") && (
          <>
            <input className="lx-input lx-num-in" type="number" min={2} max={64} aria-label={tr`How many ${cellsLabel}`} value={beam.cells} onChange={(e) => L.setBeam(f.profileId, { cells: Math.max(2, Math.min(64, parseInt(e.target.value) || 2)) })} />
            <span className="lx-muted">{cellsLabel}</span>
          </>
        )}
        {beam.layout !== "none" && (
          <>
            <input className="lx-input lx-num-in" type="number" min={1} max={90} aria-label={tr("How wide the beam spreads, in degrees")} value={beam.spread} onChange={(e) => L.setBeam(f.profileId, { spread: Math.max(1, Math.min(90, Number(e.target.value) || 1)) })} />
            <span className="lx-muted">{tr("degrees wide")}</span>
          </>
        )}
        <span className="lx-muted">
          {tr("For ")}{sameType > 1 ? tr`all ${sameType} ${model} lights` : tr`every ${model}`}.
        </span>
        {L.show.beams[f.profileId] && (
          <button className="lx-link" onClick={() => L.setBeam(f.profileId, null)}>
            {tr("Back to the usual")}
          </button>
        )}
      </div>
    </div>
  );
}
