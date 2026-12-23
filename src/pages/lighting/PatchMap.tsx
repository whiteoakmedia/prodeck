// Setup, Patch: every universe's 512 channels as a map. Each light is a
// coloured run you can drag to a new address; empty channels take a new
// light from the library; overlaps show red. The light types panel opens
// any type's channels to change for this church (the show's copy wins over
// the built-in one), or makes a new one from a manual.

import { useEffect, useMemo, useRef, useState } from "react";
import { kindOf, modeOf, moves, profileOf, useLighting } from "../../lightingStore";
import { profileById } from "../../lib/lighting/library";
import { addressSheet, blocks, clashes, dipSwitches, freeRun, overruns, placeProblem, tidyAddresses, universesOf, usedIn } from "../../lib/lighting/patchMap";
import type { FixtureProfile, PatchedFixture } from "../../lib/lighting/types";
import { askConfirm } from "../../lib/dialogs";
import { AddLights } from "./AddLights";
import { MakeLight } from "./MakeLight";
import { tr } from "../../lib/i18n";

const COLS = 32;
const ROWS = 512 / COLS;
const sizeOf = (f: PatchedFixture) => Math.max(1, modeOf(f)?.channels.length ?? 1);

/** Colour per kind of light, the same family the rest of Lighting uses. */
const KIND_COLOUR: Record<string, string> = {
  dimmer: "#ffd28a",
  par: "#4d8dff",
  wash: "#8a6cff",
  spot: "#ffe2bf",
  beam: "#9fe8ff",
  mover: "#ffffff",
  strip: "#ff5fb2",
  batten: "#ff5fb2",
  haze: "#c9d6e6",
  fog: "#c9d6e6",
  other: "#7f8fa3",
};
const colourOf = (f: PatchedFixture) => KIND_COLOUR[moves(f) ? "mover" : kindOf(f)] ?? KIND_COLOUR.other;

type Pick = { kind: "light"; id: string } | { kind: "empty"; universe: number; address: number } | null;

/** `compact`: inside the setup walk, without the light types panel. */
export function PatchMap({ compact }: { compact?: boolean }) {
  const L = useLighting();
  const fixtures = L.show.fixtures;
  const [extra, setExtra] = useState<number[]>([]);
  const universes = useMemo(() => [...new Set([...universesOf(fixtures), ...extra])].sort((a, b) => a - b), [fixtures, extra]);
  const [universe, setUniverse] = useState(1);
  const [pick, setPick] = useState<Pick>(null);
  const [note, setNote] = useState("");
  const [drag, setDrag] = useState<{ id: string; grab: number; at: number } | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  const all = useMemo(() => blocks(fixtures, sizeOf), [fixtures]);
  const here = all.filter((b) => b.universe === universe);
  const clash = useMemo(() => clashes(fixtures, sizeOf), [fixtures]);
  const over = useMemo(() => overruns(fixtures, sizeOf), [fixtures]);
  const clashIds = new Set(clash.flatMap((c) => c.ids));
  const byId = new Map(fixtures.map((f) => [f.id, f]));
  const sel = pick?.kind === "light" ? byId.get(pick.id) : undefined;

  // A light picked on another universe brings its universe up.
  useEffect(() => {
    if (sel && (sel.universe || 1) !== universe) setUniverse(sel.universe || 1);
  }, [sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The channel under a pointer, 1 to 512. */
  const channelAt = (x: number, y: number): number => {
    const r = grid.current?.getBoundingClientRect();
    if (!r) return 1;
    const col = Math.max(0, Math.min(COLS - 1, Math.floor(((x - r.left) / r.width) * COLS)));
    const row = Math.max(0, Math.min(ROWS - 1, Math.floor(((y - r.top) / r.height) * ROWS)));
    return row * COLS + col + 1;
  };

  const startDrag = (e: React.PointerEvent, f: PatchedFixture) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const ch = channelAt(e.clientX, e.clientY);
    setDrag({ id: f.id, grab: ch - f.address, at: f.address });
    setPick({ kind: "light", id: f.id });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const f = byId.get(drag.id);
    if (!f) return;
    const at = Math.max(1, Math.min(513 - sizeOf(f), channelAt(e.clientX, e.clientY) - drag.grab));
    if (at !== drag.at) setDrag({ ...drag, at });
  };
  const endDrag = () => {
    if (!drag) return;
    const f = byId.get(drag.id);
    setDrag(null);
    if (!f || (drag.at === f.address && (f.universe || 1) === universe)) return;
    const why = placeProblem(fixtures, sizeOf, f.id, universe, drag.at);
    if (why) {
      setNote(why);
      return;
    }
    L.repatch([{ id: f.id, universe, address: drag.at }], tr`moving ${f.name}`);
    setNote(tr`${f.name} now starts at ${universe > 1 ? tr`universe ${universe}, ` : ""}${drag.at}. Set the light to match.`);
  };
  const dragProblem = drag ? placeProblem(fixtures, sizeOf, drag.id, universe, drag.at) : null;

  // Runs of channels, cut into one piece per grid row so a light can wrap.
  const pieces = (start: number, end: number) => {
    const out: { row: number; col: number; len: number; first: boolean }[] = [];
    for (let c = start; c <= Math.min(end, 512); ) {
      const row = Math.floor((c - 1) / COLS);
      const col = (c - 1) % COLS;
      const len = Math.min(COLS - col, end - c + 1);
      out.push({ row, col, len, first: c === start });
      c += len;
    }
    return out;
  };

  const tidy = async () => {
    const moves = tidyAddresses(fixtures, sizeOf, (f) => `${f.profileId}|${f.mode}`);
    if (!moves.length) {
      setNote(tr("The addresses are already tidy: no gaps and no overlaps."));
      return;
    }
    if (!(await askConfirm(tr`Give ${moves.length === 1 ? tr("1 light") : tr`${moves.length} lights`} a new address? Each universe is packed from channel 1 in the order the lights already sit. Every light that moves has to be set to its new address by hand, so print the address sheet after.`, tr("Change addresses")))) return;
    L.repatch(moves, tr("tidying the addresses"));
    setNote(tr`${moves.length === 1 ? tr("1 light has") : tr`${moves.length} lights have`} a new address. Save the address sheet and set each light to match.`);
  };

  const saveSheet = () => {
    const text = addressSheet(fixtures, sizeOf, (f) => {
      const p = profileOf(f);
      return { maker: p?.maker ?? "", model: p?.model ?? f.profileId, mode: f.mode };
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = "ProDeck-address-sheet.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <div className={`lx-pm${compact ? " compact" : ""}`}>
      <section className="lx-panel lx-pm-main">
        <div className="lx-setup-head">
          <div>
            <div className="lx-h1">Patch</div>
            <div className="lx-muted">
              {usedIn(fixtures, sizeOf, universe)}{tr(" of 512 channels used in universe ")}{universe}
              {clash.length > 0 ? ` · ${clash.length === 1 ? tr("1 overlap") : tr`${clash.length} overlaps`}` : ""}
            </div>
          </div>
          <div className="lx-actions">
            <button className="lx-btn" disabled={!fixtures.length} onClick={() => void tidy()}>
              {tr("Tidy addresses")}
            </button>
            <button className="lx-btn" disabled={!fixtures.length} onClick={saveSheet}>
              {tr("Save address sheet")}
            </button>
          </div>
        </div>
        <nav className="lx-seg lx-pm-unis" aria-label={tr("Universe")}>
          {universes.map((u) => (
            <button key={u} className={u === universe ? "on" : ""} aria-pressed={u === universe} onClick={() => setUniverse(u)}>
              {tr("Universe ")}{u}
              {clash.some((c) => c.universe === u) && <span className="lx-pm-bad" aria-label={tr("has overlaps")} />}
            </button>
          ))}
          {universes.length < 8 && (
            <button
              onClick={() => {
                const u = Math.max(...universes) + 1;
                setExtra([...extra, u]);
                setUniverse(u);
              }}
            >
              {tr("Add a universe")}
            </button>
          )}
        </nav>
        <div
          ref={grid}
          className={`lx-pm-grid${drag ? " dragging" : ""}`}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={() => setDrag(null)}
          role="grid"
          aria-label={tr`Universe ${universe}, 512 channels`}
        >
          {Array.from({ length: 512 }, (_, i) => {
            const ch = i + 1;
            const taken = here.some((b) => b.start <= ch && b.end >= ch);
            return (
              <button
                key={ch}
                className={`lx-pm-cell${taken ? " taken" : ""}${pick?.kind === "empty" && pick.universe === universe && pick.address === ch ? " on" : ""}`}
                style={{ gridRow: Math.floor(i / COLS) + 1, gridColumn: (i % COLS) + 1 }}
                tabIndex={taken ? -1 : 0}
                aria-label={taken ? tr`Channel ${ch}, in use` : tr`Channel ${ch}, free. Add a light here`}
                onClick={() => !taken && setPick({ kind: "empty", universe, address: ch })}
              >
                {ch % 8 === 1 || ch === 512 ? <span className="lx-pm-n">{ch}</span> : null}
              </button>
            );
          })}
          {here.map((b) => {
            const f = byId.get(b.id)!;
            const isDrag = drag?.id === b.id;
            const bad = clashIds.has(b.id) || over.some((o) => o.id === b.id);
            return pieces(b.start, b.end).map((p) => (
              <div
                key={`${b.id}-${p.row}`}
                className={`lx-pm-block${sel?.id === b.id ? " on" : ""}${bad ? " bad" : ""}${isDrag ? " ghosted" : ""}`}
                style={{ gridRow: p.row + 1, gridColumn: `${p.col + 1} / span ${p.len}`, ["--c" as string]: colourOf(f) }}
                title={tr`${f.name} · ${b.start} to ${b.end}`}
                onPointerDown={(e) => startDrag(e, f)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setPick({ kind: "light", id: f.id });
                }}
                role="button"
                tabIndex={p.first ? 0 : -1}
                aria-label={tr`${f.name}, channels ${b.start} to ${b.end}${bad ? tr(", overlaps another light") : ""}`}
              >
                {p.first && <span className="lx-pm-label">{f.name}</span>}
              </div>
            ));
          })}
          {drag &&
            (() => {
              const f = byId.get(drag.id)!;
              return pieces(drag.at, drag.at + sizeOf(f) - 1).map((p) => (
                <div key={`ghost-${p.row}`} className={`lx-pm-ghost${dragProblem ? " bad" : ""}`} style={{ gridRow: p.row + 1, gridColumn: `${p.col + 1} / span ${p.len}` }}>
                  {p.first && <span className="lx-pm-label">{drag.at}</span>}
                </div>
              ));
            })()}
        </div>
        {drag ? (
          <span className={dragProblem ? "lx-err" : "lx-muted"}>{dragProblem ?? tr`Let go to start ${byId.get(drag.id)?.name} at ${drag.at}.`}</span>
        ) : note ? (
          <div className="lx-notice">
            <span>{note}</span>
            <button className="lx-link" onClick={() => setNote("")}>
              {tr("Done")}
            </button>
          </div>
        ) : (
          <span className="lx-muted">{tr("Drag a light to move it. Tap an empty channel to add a light there.")}</span>
        )}
        {clash.length > 0 && (
          <ul className="lx-problems">
            {clash.slice(0, 6).map((c) => (
              <li key={`${c.universe}-${c.channel}`}>
                {c.ids.map((id) => byId.get(id)?.name ?? id).join(" and ")}{tr(" share channel ")}{c.channel}
                {c.universe > 1 ? tr` in universe ${c.universe}` : ""}{tr(". Drag one of them, or use Tidy addresses.")}
              </li>
            ))}
            {clash.length > 6 && <li>{tr("And ")}{clash.length - 6}{tr(" more.")}</li>}
          </ul>
        )}
      </section>
      <aside className="lx-pm-side">
        {pick?.kind === "empty" && (
          <section className="lx-panel">
            <span className="lx-cap">
              {tr("Add at ")}{pick.universe > 1 ? tr`universe ${pick.universe}, ` : ""}{tr("channel ")}{pick.address}
            </span>
            <span className="lx-muted">{freeRun(fixtures, sizeOf, pick.universe, pick.address)}{tr(" free channels from here.")}</span>
            <AddLights
              key={`${pick.universe}.${pick.address}`}
              at={{ universe: pick.universe, address: pick.address }}
              onCancel={() => setPick(null)}
              onDone={(m) => {
                setNote(m);
                setPick(null);
              }}
            />
          </section>
        )}
        {sel && <LightPanel key={sel.id} f={sel} onClose={() => setPick(null)} onNote={setNote} />}
        {!pick && !compact && <TypesPanel />}
        {!pick && compact && <p className="lx-muted lx-pm-hint">{tr("Tap a light to rename it, move it, change its mode or flash it to find it.")}</p>}
      </aside>
    </div>
  );
}

/** One light: its name, address, mode, and a flash to find it on the rig. */
function LightPanel({ f, onClose, onNote }: { f: PatchedFixture; onClose: () => void; onNote: (s: string) => void }) {
  const L = useLighting();
  const p = profileOf(f);
  const [name, setName] = useState(f.name);
  const [uni, setUni] = useState(f.universe || 1);
  const [addr, setAddr] = useState(f.address);
  const [flashing, setFlashing] = useState(false);
  const [retype, setRetype] = useState(false);
  const why = uni === (f.universe || 1) && addr === f.address ? null : placeProblem(L.show.fixtures, sizeOf, f.id, uni, addr);
  const size = sizeOf(f);
  // A drag on the map moves it under this panel.
  useEffect(() => {
    setUni(f.universe || 1);
    setAddr(f.address);
  }, [f.universe, f.address]);
  // Leaving the panel turns off a light it turned on, and nothing else.
  const lit = useRef(false);
  lit.current = flashing;
  useEffect(() => () => {
    if (lit.current) L.testLight(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setMode = (mode: string) => {
    if (!p) return;
    const m = p.modes.find((x) => x.name === mode);
    if (!m) return;
    const end = f.address + m.channels.length - 1;
    const hit = L.show.fixtures.find((o) => o.id !== f.id && (o.universe || 1) === (f.universe || 1) && o.address <= end && o.address + sizeOf(o) - 1 >= f.address);
    L.adoptProfile([f.id], p, mode);
    onNote(hit || end > 512 ? tr`${f.name} now takes ${m.channels.length} channels and ${end > 512 ? tr("runs past 512") : tr`overlaps ${hit!.name}`}. Move one of them.` : tr`${f.name} is in ${mode} now. Set the light's menu to match.`);
  };

  if (retype) return (
    <section className="lx-panel">
      <AddLights
        replace={{ ids: [f.id], name: f.name }}
        onCancel={() => setRetype(false)}
        onDone={(m) => {
          onNote(m);
          setRetype(false);
        }}
      />
    </section>
  );

  return (
    <section className="lx-panel lx-pm-light">
      <div className="lx-row">
        <span className="lx-cap">{tr("Light", "lighting")}</span>
        <button className="lx-x small" aria-label={tr("Close")} onClick={onClose}>
          ×
        </button>
      </div>
      <label className="lx-add-field">
        <span className="lx-cap">{tr("Name")}</span>
        <input className="lx-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== f.name && L.renameLight(f.id, name)} />
      </label>
      <span className="lx-muted">
        {p ? `${p.maker} ${p.model}` : f.profileId} · {size} {size === 1 ? tr("channel") : tr("channels")}
      </span>
      {p && p.modes.length > 1 && (
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Mode, as set on the light")}</span>
          <select className="lx-select" value={f.mode} onChange={(e) => setMode(e.target.value)}>
            {p.modes.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name} · {m.channels.length} {m.channels.length === 1 ? tr("channel") : tr("channels")}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="lx-add-grid">
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Universe")}</span>
          <input className="lx-input" type="number" min={1} max={8} value={uni} onChange={(e) => setUni(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
        </label>
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Address")}</span>
          <input className="lx-input" type="number" min={1} max={512} value={addr} onChange={(e) => setAddr(Math.max(1, Math.min(512, Number(e.target.value) || 1)))} />
        </label>
      </div>
      {(uni !== (f.universe || 1) || addr !== f.address) && (
        <>
          {why && <span className="lx-err">{why}</span>}
          <button
            className="lx-btn primary"
            disabled={!!why}
            onClick={() => {
              L.repatch([{ id: f.id, universe: uni, address: addr }], tr`moving ${f.name}`);
              onNote(tr`${f.name} now starts at ${uni > 1 ? tr`universe ${uni}, ` : ""}${addr}. Set the light to match.`);
            }}
          >
            {tr("Move to ")}{addr}
          </button>
        </>
      )}
      <span className="lx-muted">
        {tr("DIP switches for ")}{f.address}: {dipSwitches(f.address).map((on, i) => (on ? i + 1 : null)).filter(Boolean).join(", ") || tr("none")}{tr(" on.")}
      </span>
      <div className="lx-row lx-wrap">
        <button
          className={`lx-btn${flashing ? " primary" : ""}`}
          aria-pressed={flashing}
          onClick={() => {
            L.testLight(flashing ? null : f.id, 1);
            setFlashing(!flashing);
          }}
        >
          {flashing ? tr("Stop") : tr("Turn it on to find it")}
        </button>
        <button className="lx-btn" onClick={() => setRetype(true)}>
          {tr("Different light type")}
        </button>
        <button
          className="lx-link danger"
          onClick={async () => {
            if (!(await askConfirm(tr`Remove ${f.name} from the rig? Undo brings it back.`, tr("Remove")))) return;
            L.removeLights([f.id]);
            onClose();
          }}
        >
          {tr("Remove")}
        </button>
      </div>
    </section>
  );
}

/** The light types in this rig: open one's channels to change them, or make a new one. */
function TypesPanel() {
  const L = useLighting();
  const [editing, setEditing] = useState<{ profile: FixtureProfile; mode: string; ids: string[] } | null>(null);
  const [making, setMaking] = useState(false);
  const [done, setDone] = useState("");
  const types = useMemo(() => {
    const m = new Map<string, { profile: FixtureProfile | undefined; profileId: string; mode: string; ids: string[]; channels: number }>();
    for (const f of L.show.fixtures) {
      const k = `${f.profileId}|${f.mode}`;
      const t = m.get(k) ?? { profile: profileOf(f), profileId: f.profileId, mode: f.mode, ids: [], channels: sizeOf(f) };
      t.ids.push(f.id);
      m.set(k, t);
    }
    return [...m.values()].sort((a, b) => b.ids.length - a.ids.length);
  }, [L.show.fixtures]);

  if (editing)
    return (
      <section className="lx-panel">
        <MakeLight
          edit={{ profile: editing.profile, mode: editing.mode }}
          onCancel={() => setEditing(null)}
          onMade={(p) => {
            const mode = p.modes.find((m) => !editing.profile.modes.some((o) => o.name === m.name))?.name ?? editing.mode;
            L.adoptProfile(editing.ids, p, mode);
            setDone(tr`${p.model} saved. ${editing.ids.length === 1 ? tr("Its light follows") : tr`All ${editing.ids.length} of its lights follow`} the change.`);
            setEditing(null);
          }}
        />
      </section>
    );
  if (making)
    return (
      <section className="lx-panel">
        <MakeLight
          onCancel={() => setMaking(false)}
          onMade={(p) => {
            L.addProfile(p);
            setDone(tr`${p.model} is ready. Tap an empty channel on the map to add one.`);
            setMaking(false);
          }}
        />
      </section>
    );
  return (
    <section className="lx-panel lx-pm-types">
      <span className="lx-cap">{tr("Light types")}</span>
      <span className="lx-muted">{tr("Open a type to match its channels to the manual. Your changes stay with this church and every light of that type follows.")}</span>
      {done && <span className="lx-muted lx-strong">{done}</span>}
      <ul className="lx-pm-typelist">
        {types.map((t) => {
          const builtIn = !!t.profile && !!profileById(t.profileId) && !L.show.profiles.some((p) => p.id === t.profileId);
          const changed = L.show.profiles.find((p) => p.id === t.profileId)?.source;
          return (
            <li key={`${t.profileId}|${t.mode}`}>
              <span className="lx-type-text">
                <span className="lx-strong">{t.profile?.model ?? t.profileId}</span>
                <span className="lx-muted">
                  {t.mode} · {t.channels}{tr(" ch · ")}{t.ids.length} {t.ids.length === 1 ? tr("light") : tr("lights")}
                  {!t.profile ? tr(" · not known yet") : builtIn ? "" : changed === "Changed in ProDeck" ? tr(" · changed here") : changed === "Made in ProDeck" ? tr(" · made here") : ""}
                </span>
              </span>
              {t.profile && (
                <button className="lx-link" onClick={() => setEditing({ profile: t.profile!, mode: t.mode, ids: t.ids })}>
                  {tr("Channels")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <button className="lx-btn" onClick={() => setMaking(true)}>
        {tr("Make a new light type")}
      </button>
    </section>
  );
}
