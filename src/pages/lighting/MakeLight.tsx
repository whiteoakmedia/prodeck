// Setup: make a light ProDeck doesn't know, from its manual's DMX chart.
// Each channel says what it does in plain words; the result is a profile
// kept in the show, used like any other.

import { useState } from "react";
import type { Attr, Capability, ChannelDef, FixtureKind, FixtureMode, FixtureProfile } from "../../lib/lighting/types";
import { profileIdFor } from "../../lib/lighting/fixtureSources";
import { tr } from "../../lib/i18n";

export const CHANNEL_JOBS: { attr: Attr; name: string; rest?: number }[] = [
  { attr: "intensity", name: tr("Dimmer (brightness)") },
  { attr: "red", name: tr("Red") },
  { attr: "green", name: tr("Green") },
  { attr: "blue", name: tr("Blue") },
  { attr: "white", name: tr("White") },
  { attr: "amber", name: tr("Amber") },
  { attr: "uv", name: "UV" },
  { attr: "lime", name: tr("Lime") },
  { attr: "cto", name: tr("Colour temperature") },
  { attr: "colorWheel", name: tr("Colour wheel") },
  { attr: "colorMacro", name: tr("Colour presets") },
  { attr: "shutter", name: tr("Shutter or strobe") },
  { attr: "pan", name: "Pan", rest: 128 },
  { attr: "panFine", name: tr("Pan fine") },
  { attr: "tilt", name: "Tilt", rest: 128 },
  { attr: "tiltFine", name: tr("Tilt fine") },
  { attr: "ptSpeed", name: tr("Movement speed") },
  { attr: "zoom", name: "Zoom" },
  { attr: "focus", name: tr("Focus") },
  { attr: "iris", name: "Iris" },
  { attr: "frost", name: "Frost" },
  { attr: "gobo", name: "Gobo" },
  { attr: "goboRotate", name: tr("Gobo spin") },
  { attr: "prism", name: tr("Prism") },
  { attr: "prismRotate", name: tr("Prism spin") },
  { attr: "haze", name: tr("Haze output") },
  { attr: "fog", name: tr("Fog output") },
  { attr: "fan", name: tr("Fan") },
  { attr: "effect", name: tr("Built-in effects") },
  { attr: "effectSpeed", name: tr("Effect speed") },
  { attr: "control", name: tr("Settings or reset") },
  { attr: "other", name: tr("Something else", "lighting") },
];

const KINDS: { kind: FixtureKind; name: string }[] = [
  { kind: "par", name: tr("Par or wash light") },
  { kind: "spot", name: tr("Spot or profile") },
  { kind: "wash", name: tr("Moving wash") },
  { kind: "beam", name: tr("Moving beam") },
  { kind: "strip", name: tr("Strip or bar") },
  { kind: "batten", name: tr("Batten") },
  { kind: "dimmer", name: tr("Dimmer or house light") },
  { kind: "haze", name: tr("Hazer") },
  { kind: "fog", name: tr("Fog machine") },
  { kind: "other", name: tr("Something else", "lighting") },
];

const STARTS: { name: string; kind: FixtureKind; ch: Attr[] }[] = [
  { name: tr("RGB par"), kind: "par", ch: ["red", "green", "blue"] },
  { name: tr("RGBW par"), kind: "par", ch: ["red", "green", "blue", "white"] },
  { name: tr("Dimmer and RGB"), kind: "par", ch: ["intensity", "red", "green", "blue"] },
  { name: tr("Dimmer only"), kind: "dimmer", ch: ["intensity"] },
];

type Row = { name: string; attr: Attr; rest: number; capabilities?: Capability[] };
const jobName = (a: Attr) => CHANNEL_JOBS.find((j) => j.attr === a)?.name ?? a;
const rowFor = (a: Attr): Row => ({ name: jobName(a), attr: a, rest: CHANNEL_JOBS.find((j) => j.attr === a)?.rest ?? 0 });

/** The profile a filled-in form makes. Pure, so it's tested. */
export function makeProfile(maker: string, model: string, kind: FixtureKind, mode: string, rows: Row[]): FixtureProfile {
  return {
    id: `custom/${profileIdFor(maker || "custom", model)}`,
    maker: maker.trim() || tr("Custom"),
    model: model.trim(),
    kind,
    modes: [{ name: mode.trim() || tr`${rows.length} channel`, channels: rows.map(channelOf) }],
    source: "Made in ProDeck",
  };
}

function channelOf(r: Row): ChannelDef {
  return {
    name: r.name.trim() || jobName(r.attr),
    attr: r.attr,
    ...(r.rest ? { default: Math.max(0, Math.min(255, Math.round(r.rest))) } : {}),
    ...(r.capabilities?.length ? { capabilities: r.capabilities } : {}),
  };
}

/** The form's rows for one of a light's modes, keeping each channel's ranges (gobo slots, strobe). */
export function rowsOf(p: FixtureProfile, mode: string): Row[] {
  const m = p.modes.find((x) => x.name === mode) ?? p.modes[0];
  return (m?.channels ?? []).map((c) => ({ name: c.name, attr: c.attr, rest: c.default ?? 0, ...(c.capabilities ? { capabilities: c.capabilities } : {}) }));
}

/**
 * A changed copy of a light type, for one church: same id, so this show's
 * copy wins over the built-in one and every light of that type follows.
 * Other modes stay as they were; a renamed mode replaces the old one.
 */
export function changeProfile(p: FixtureProfile, oldMode: string, kind: FixtureKind, mode: string, rows: Row[]): FixtureProfile {
  const name = mode.trim() || oldMode;
  const changed: FixtureMode = { name, channels: rows.map(channelOf) };
  const modes = p.modes.some((m) => m.name === oldMode) ? p.modes.map((m) => (m.name === oldMode ? changed : m)) : [...p.modes, changed];
  return { ...p, kind, modes, source: p.source === "Made in ProDeck" ? p.source : "Changed in ProDeck" };
}

/** With `edit`, the form opens on that light type's mode and saves a changed copy of it. */
export function MakeLight({ onMade, onCancel, startName, edit }: { onMade: (p: FixtureProfile) => void; onCancel: () => void; startName?: string; edit?: { profile: FixtureProfile; mode: string } }) {
  const [maker, setMaker] = useState(edit?.profile.maker ?? "");
  const [model, setModel] = useState(edit?.profile.model ?? startName ?? "");
  const [kind, setKind] = useState<FixtureKind>(edit?.profile.kind ?? "par");
  const [mode, setMode] = useState(edit?.mode ?? "");
  const [rows, setRows] = useState<Row[]>(() => (edit ? rowsOf(edit.profile, edit.mode) : STARTS[2].ch.map(rowFor)));
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const problem = !model.trim() ? tr("Give it a model name.") : !rows.length ? tr("Add at least one channel.") : "";
  return (
    <div className="lx-make">
      <span className="lx-strong">{edit ? tr`Change ${edit.profile.model}` : tr("Make a light from its manual")}</span>
      <span className="lx-muted">
        {edit
          ? tr("Match the DMX chart in the light's manual, one row per channel. Every light of this type in your rig follows the change. Only this church's copy changes.")
          : tr("Find the DMX chart in the light's manual: one row per channel, in order. Set the light's menu to the same mode.")}
      </span>
      <div className="lx-add-grid lx-make-grid">
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Maker")}</span>
          <input className="lx-input" value={maker} disabled={!!edit} onChange={(e) => setMaker(e.target.value)} placeholder="Chauvet" />
        </label>
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Model")}</span>
          <input className="lx-input" value={model} disabled={!!edit} onChange={(e) => setModel(e.target.value)} placeholder="SlimPAR 56" />
        </label>
        <label className="lx-add-field">
          <span className="lx-cap">{tr("Mode name")}</span>
          <input className="lx-input" value={mode} onChange={(e) => setMode(e.target.value)} placeholder={tr`${rows.length} channel`} />
        </label>
      </div>
      <label className="lx-add-field">
        <span className="lx-cap">{tr("What it is")}</span>
        <select className="lx-select" value={kind} onChange={(e) => setKind(e.target.value as FixtureKind)}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <div className="lx-row lx-make-starts">
        <span className="lx-muted">{tr("Start from")}</span>
        {STARTS.map((s) => (
          <button
            key={s.name}
            className="lx-chip"
            onClick={() => {
              setKind(s.kind);
              setRows(s.ch.map(rowFor));
            }}
          >
            {s.name}
          </button>
        ))}
      </div>
      <ol className="lx-make-rows">
        {rows.map((r, i) => (
          <li key={i}>
            <span className="lx-num lx-make-n">{i + 1}</span>
            <select className="lx-select" aria-label={tr`What channel ${i + 1} does`} value={r.attr} onChange={(e) => set(i, { attr: e.target.value as Attr, name: r.name === jobName(r.attr) ? jobName(e.target.value as Attr) : r.name, rest: r.rest || (CHANNEL_JOBS.find((j) => j.attr === e.target.value)?.rest ?? 0) })}>
              {CHANNEL_JOBS.map((j) => (
                <option key={j.attr} value={j.attr}>
                  {j.name}
                </option>
              ))}
            </select>
            <input className="lx-input" aria-label={tr`Channel ${i + 1} name`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
            <label className="lx-muted lx-make-rest">
              {tr("at rest")}
              <input className="lx-input tiny" type="number" min={0} max={255} aria-label={tr`Channel ${i + 1} value at rest`} value={r.rest} onChange={(e) => set(i, { rest: Number(e.target.value) || 0 })} />
            </label>
            <button className="lx-x small" aria-label={tr`Remove channel ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
              ×
            </button>
          </li>
        ))}
      </ol>
      <button className="lx-link" onClick={() => setRows([...rows, rowFor("other")])}>
        {tr("Add a channel")}
      </button>
      <span className="lx-muted">{tr("At rest is what the channel sits at when nothing uses it: 128 centres pan and tilt; a shutter needs its \"open\" value from the manual.")}</span>
      {problem && <span className="lx-err">{problem}</span>}
      <div className="lx-row">
        <button className="lx-btn" onClick={onCancel}>
          {tr("Cancel")}
        </button>
        <button className="lx-btn primary" disabled={!!problem} onClick={() => onMade(edit ? changeProfile(edit.profile, edit.mode, kind, mode, rows) : makeProfile(maker, model, kind, mode, rows))}>
          {edit ? tr("Save changes") : tr("Use this light")}
        </button>
      </div>
    </div>
  );
}
