// Smaller Lighting pieces: the stage following the screens, the band's
// tempo from the kick drum, MIDI faders, the hazer's tank, starter looks,
// and the lighting part of a service's report.

import { useEffect, useState } from "react";
import { kindOf, useLighting } from "../../lightingStore";
import { getSettings, IS_WEB, ndiDiscover, startAudioCapture, updateSettings, type NdiSource } from "../../lib/tauri";
import { IS_DEMO } from "../../lib/demo";
import { describeCc } from "../../lib/lighting/faders";
import { screenFollowers } from "../../lib/lighting/screen";
import { frontLights } from "../../lib/lighting/show";
import { hoursText } from "../../lib/lighting/usage";
import { readLog, reportFor } from "../../lib/lighting/servicelog";
import { SEASONS, hexOf } from "../../lib/lighting/themes";
import { DEFAULT_COLOURS } from "../../lib/lighting/starter";
import { locale, tr } from "../../lib/i18n";

const clock = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });

/* ------------------------------------------------------------ Screens */

/** Run: the stage's colours following ProPresenter's screens. */
export function ScreenRunCard() {
  const L = useLighting();
  if (!L.show.screen.source) return null;
  const { on, colours, status, error } = L.screen;
  const caption = !on
    ? tr("Off. Looks play in their own colours")
    : status === "error"
      ? error || tr("Can't see the screens")
      : status === "waiting"
        ? tr("Looking for the screens")
        : colours.length
          ? tr("Stage colours follow the screens")
          : tr("Words or white on screen: looks keep their colours");
  return (
    <div className="lx-panel lx-haze-row">
      <div>
        <div className="lx-strong">{tr("Colours from the screens")}</div>
        <div className="lx-muted">{caption}</div>
        {on && colours.length > 0 && (
          <div className="lx-screen-sw" aria-label={tr("Colours on screen now")}>
            {colours.map((c, i) => (
              <span key={i} style={{ background: hexOf(c) }} />
            ))}
          </div>
        )}
      </div>
      <button role="switch" aria-checked={on} aria-label={tr("Colours from the screens")} className={`lx-switch${on ? " on" : ""}`} onClick={() => L.setScreenOn(!on)}>
        <span />
      </button>
    </div>
  );
}

/** Setup, Connections: which video is the screens and which lights follow. */
export function ScreensPanel() {
  const L = useLighting();
  const sc = L.show.screen;
  const [sources, setSources] = useState<NdiSource[] | null>(null);
  const [looking, setLooking] = useState(false);
  const look = async () => {
    setLooking(true);
    setSources(await ndiDiscover().catch(() => []));
    setLooking(false);
  };
  const set = (patch: Partial<typeof sc>) => L.updateShow((s) => ({ ...s, screen: { ...s.screen, ...patch } }), tr("changing the screens setting"), ["screen"]);
  // Every light that can take a colour; areas and groups tick theirs.
  const lights = L.show.fixtures.filter((f) => !["haze", "fog"].includes(kindOf(f)));
  const lightIds = new Set(lights.map((f) => f.id));
  const following = new Set(screenFollowers(sc, L.show.fixtures, L.show.areas, frontLights(L.show)));
  const setLights = (ids: Set<string>) => set({ lights: lights.filter((f) => ids.has(f.id)).map((f) => f.id) });
  const sets = [...L.show.areas, ...L.show.groups]
    .map((g) => ({ id: g.id, name: tr(g.name), ids: g.fixtureIds.filter((id) => lightIds.has(id)) }))
    .filter((g, i, all) => g.ids.length && all.findIndex((o) => o.name.toLowerCase() === g.name.toLowerCase()) === i);
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Colours from the screens")}</span>
      <span className="lx-muted">
        {tr("The lights you pick take the main colours of what's on the screens, so a blue and gold background makes a blue and gold stage. Words and white slides leave the look as it is, and a look can keep its own colours (Build). Turn ProPresenter's NDI output on, then pick it here.")}
      </span>
      <div className="lx-row">
        <span>{tr("Screens")}</span>
        <span className="lx-spacer" />
        {sources && sources.length > 0 ? (
          <select className="lx-select" aria-label={tr("The screens' video")} value={sc.source} onChange={(e) => set({ source: e.target.value })}>
            <option value="">{tr("Not set")}</option>
            {sources.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
            {sc.source && !sources.some((s) => s.name === sc.source) && <option value={sc.source}>{sc.source}</option>}
          </select>
        ) : (
          <span className={sc.source ? "" : "lx-muted"}>{sc.source || (sources ? tr("No NDI video found") : tr("Not set"))}</span>
        )}
        {!IS_WEB && (
          <button className="lx-chip" disabled={looking} onClick={() => void look()}>
            {looking ? tr("Looking...") : tr("Find")}
          </button>
        )}
        {sc.source && (
          <button className="lx-link danger" onClick={() => set({ source: "" })}>
            {tr("Clear", "lighting")}
          </button>
        )}
      </div>
      {sc.source && (
        <>
          <div className="lx-row">
            <span>
              {tr("Lights that follow ")}<span className="lx-muted">· {following.size === 1 ? tr("1 light") : tr`${following.size} lights`}</span>
            </span>
            <span className="lx-spacer" />
            {sc.lights && (
              <button className="lx-link" onClick={() => L.updateShow((s) => ({ ...s, screen: (({ lights: _l, ...rest }) => rest)(s.screen) }), tr("changing the screens setting"), ["screen"])}>
                {tr("Back to the usual")}
              </button>
            )}
          </div>
          <div className="lx-screen-sets" role="group" aria-label={tr("Follow whole areas and groups")}>
            {sets.map((g) => {
              const n = g.ids.filter((id) => following.has(id)).length;
              const all = n === g.ids.length;
              return (
                <button
                  key={g.id}
                  className={`lx-chip${all ? " on" : n ? " part" : ""}`}
                  aria-pressed={all ? true : n ? "mixed" : false}
                  title={all ? tr`Stop ${g.name} following` : tr`${g.name} follow the screens`}
                  onClick={() => {
                    const next = new Set(following);
                    for (const id of g.ids) all ? next.delete(id) : next.add(id);
                    setLights(next);
                  }}
                >
                  {g.name}
                  {n > 0 && !all && <span className="lx-count">{n}/{g.ids.length}</span>}
                </button>
              );
            })}
          </div>
          <details className="lx-screen-each">
            <summary>{tr("Each light")}</summary>
            <div className="lx-screen-list">
              {lights.map((f) => (
                <label key={f.id} className="lx-check">
                  <input
                    type="checkbox"
                    checked={following.has(f.id)}
                    onChange={(e) => {
                      const next = new Set(following);
                      e.target.checked ? next.add(f.id) : next.delete(f.id);
                      setLights(next);
                    }}
                  />
                  <span>{f.name}</span>
                </label>
              ))}
            </div>
          </details>
          <span className="lx-muted">{tr("These take the screen's colours over the look's own. A light the look has off stays off, so a scene with the washes off keeps them off.")}</span>
          <div className="lx-row">
            <label htmlFor="lx-screen-fade">{tr("Fade to a new colour")}</label>
            <span className="lx-spacer" />
            <input id="lx-screen-fade" className="lx-input lx-num-in" type="number" min={0} max={10} step={0.5} value={sc.fade} onChange={(e) => set({ fade: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })} />
            <span className="lx-muted">s</span>
          </div>
          <span className="lx-muted">{tr("Turn it on and off on Run. A new colour has to stay on screen for about a second before the stage changes, so transitions and flashes don't. The stage then glides to it round the colour wheel, so it stays vivid on the way.")}</span>
        </>
      )}
    </section>
  );
}

/* --------------------------------------------------------- Set colours */

const SET_WHITES: [string, { r: number; g: number; b: number }][] = [
  [tr("Warm white"), { r: 255, g: 200, b: 140 }],
  [tr("Soft white"), { r: 255, g: 228, b: 196 }],
  [tr("Cool white"), { r: 255, g: 255, b: 255 }],
];
const hexToRgb = (h: string) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const rgbHex = (c: { r: number; g: number; b: number }) => `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;

/** Setup: lights that keep one colour in every look, like the front light. */
export function SetColoursPanel() {
  const L = useLighting();
  const set = L.show.setColours;
  const lights = L.show.fixtures.filter((f) => !["haze", "fog"].includes(kindOf(f)));
  const lightIds = new Set(lights.map((f) => f.id));
  const sets = [...L.show.areas, ...L.show.groups]
    .map((g) => ({ id: g.id, name: tr(g.name), ids: g.fixtureIds.filter((id) => lightIds.has(id)) }))
    .filter((g, i, all) => g.ids.length && all.findIndex((o) => o.name.toLowerCase() === g.name.toLowerCase()) === i);
  // The lights the next colour goes to: the front light to start with.
  const [pick, setPick] = useState<Set<string>>(() => new Set(Object.keys(set).length ? [] : frontLights(L.show).filter((id) => lightIds.has(id))));
  const save = (next: Record<string, { r: number; g: number; b: number }>) => L.updateShow((s) => ({ ...s, setColours: next }), tr("changing set colours"), ["setColours"]);
  const give = (c: { r: number; g: number; b: number } | null) => {
    const next = { ...set };
    for (const id of pick) c ? (next[id] = c) : delete next[id];
    save(next);
  };
  // What's set now, one row per colour, named by the area or group it fills.
  const rows = Object.values(
    Object.entries(set).reduce<Record<string, { c: { r: number; g: number; b: number }; ids: string[] }>>((acc, [id, c]) => {
      if (!lightIds.has(id)) return acc;
      const k = rgbHex(c);
      (acc[k] ??= { c, ids: [] }).ids.push(id);
      return acc;
    }, {}),
  );
  const nameOf = (ids: string[]) => sets.find((g) => g.ids.length === ids.length && g.ids.every((id) => ids.includes(id)))?.name ?? (ids.length === 1 ? lights.find((f) => f.id === ids[0])?.name ?? tr("1 light") : tr`${ids.length} lights`);
  const pickedColour = [...pick].map((id) => set[id]).find(Boolean);
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Set colours")}</span>
      <span className="lx-muted">
        {tr("Lights with a set colour use it in every look, so the front light is always the same white. Each look still sets how bright they are, and a light a look has off stays off. A set colour wins over the screens; changes made live on Run still win.")}
      </span>
      {rows.map((r) => (
        <div key={rgbHex(r.c)} className="lx-row">
          <span className="lx-set-dot" style={{ background: rgbHex(r.c) }} aria-hidden />
          <span>
            {nameOf(r.ids)} <span className="lx-muted">· {SET_WHITES.find(([, w]) => rgbHex(w) === rgbHex(r.c))?.[0] ?? rgbHex(r.c)}</span>
          </span>
          <span className="lx-spacer" />
          <button className="lx-link" onClick={() => setPick(new Set(r.ids))}>
            {tr("Change")}
          </button>
          <button className="lx-link danger" onClick={() => save(Object.fromEntries(Object.entries(set).filter(([id]) => !r.ids.includes(id))))}>
            {tr("Clear", "lighting")}
          </button>
        </div>
      ))}
      <span className="lx-strong">{tr("Lights")}</span>
      <div className="lx-screen-sets" role="group" aria-label={tr("Pick whole areas and groups")}>
        {sets.map((g) => {
          const n = g.ids.filter((id) => pick.has(id)).length;
          const all = n === g.ids.length;
          return (
            <button
              key={g.id}
              className={`lx-chip${all ? " on" : n ? " part" : ""}`}
              aria-pressed={all ? true : n ? "mixed" : false}
              onClick={() => {
                const next = new Set(pick);
                for (const id of g.ids) all ? next.delete(id) : next.add(id);
                setPick(next);
              }}
            >
              {g.name}
              {n > 0 && !all && <span className="lx-count">{n}/{g.ids.length}</span>}
            </button>
          );
        })}
      </div>
      <details className="lx-screen-each">
        <summary>{tr("Each light")}</summary>
        <div className="lx-screen-list">
          {lights.map((f) => (
            <label key={f.id} className="lx-check">
              <input
                type="checkbox"
                checked={pick.has(f.id)}
                onChange={(e) => {
                  const next = new Set(pick);
                  e.target.checked ? next.add(f.id) : next.delete(f.id);
                  setPick(next);
                }}
              />
              <span>{f.name}</span>
              {set[f.id] && <span className="lx-set-dot" style={{ background: rgbHex(set[f.id]) }} aria-hidden />}
            </label>
          ))}
        </div>
      </details>
      <div className="lx-row lx-set-pick">
        {SET_WHITES.map(([n, c]) => (
          <button key={n} className={`lx-chip${pickedColour && rgbHex(pickedColour) === rgbHex(c) ? " on" : ""}`} disabled={!pick.size} onClick={() => give(c)}>
            <span className="lx-set-dot" style={{ background: rgbHex(c) }} aria-hidden />
            {n}
          </button>
        ))}
        <label className="lx-chip lx-set-other">
          {tr("Other")}
          <input type="color" aria-label={tr("Another colour for the picked lights")} disabled={!pick.size} value={pickedColour ? rgbHex(pickedColour) : "#ffc88c"} onChange={(e) => give(hexToRgb(e.target.value))} />
        </label>
        {[...pick].some((id) => set[id]) && (
          <button className="lx-link danger" onClick={() => give(null)}>
            {tr("Back to each look's own")}
          </button>
        )}
      </div>
      {!pick.size && <span className="lx-muted">{tr("Pick lights above, then a colour.")}</span>}
    </section>
  );
}

/* -------------------------------------------------------------- Tempo */

/** Setup, Connections: the kick drum's channel, for the band's tempo. */
export function TempoPanel() {
  const [kick, setKick] = useState<number | null>(null);
  const [click, setClick] = useState(0);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (IS_WEB) return;
    getSettings()
      .then((s) => {
        setKick(s.lighting_kick_channel ?? 0);
        setClick(s.follow_click_channel ?? 0);
      })
      .catch(() => setKick(0));
  }, []);
  const save = async (n: number) => {
    setKick(n);
    try {
      const s = await getSettings();
      await updateSettings({ ...s, lighting_kick_channel: n });
      // The audio input reads its channels when it starts.
      if (!IS_DEMO) await startAudioCapture(s.audio_input ?? null).catch(() => {});
      setMsg(n ? tr`Listening for the kick drum on channel ${n}.` : tr("Not listening for a kick drum."));
    } catch (e) {
      setMsg(String(e));
    }
  };
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Effects follow the band")}</span>
      <span className="lx-muted">
        {tr("Effects run at the band's tempo without anyone tapping. ProDeck uses, in order: a tap, the tracks rig's MIDI clock, its click")}{click ? tr` (channel ${click}, from Follow)` : tr(" (set in Settings, Follow)")}{tr(", then the kick drum below, then the song's tempo in the plan.")}
      </span>
      <div className="lx-row">
        <label htmlFor="lx-kick">{tr("Kick drum channel")}</label>
        <span className="lx-spacer" />
        <input id="lx-kick" className="lx-input lx-num-in" type="number" min={0} max={128} value={kick ?? 0} disabled={kick === null || IS_WEB} onChange={(e) => setKick(Math.max(0, Math.min(128, parseInt(e.target.value) || 0)))} onBlur={(e) => void save(Math.max(0, Math.min(128, parseInt(e.target.value) || 0)))} />
      </div>
      <span className="lx-muted">{tr("The channel on the audio input (Settings, Audio) that carries the kick drum's mic, a direct out from the desk. 0 turns it off.")}</span>
      {msg && <span className="lx-muted" role="status">{msg}</span>}
    </section>
  );
}

/* ------------------------------------------------------------- Faders */

/** Setup, Connections: MIDI faders for All lights, the areas and the hazer. */
export function FadersPanel() {
  const L = useLighting();
  const rows = [{ id: "all", name: tr("All lights") }, ...L.show.areas.map((a) => ({ id: `area:${a.id}`, name: tr(a.name) })), ...(L.haze.present ? [{ id: "haze", name: tr("Hazer output") }] : [])];
  return (
    <section className="lx-panel">
      <span className="lx-cap">Faders</span>
      <span className="lx-muted">{tr("A USB fader box (or spare faders on a MIDI controller) can run the sliders. Press Learn, then move the fader.")}</span>
      {rows.map((r) => {
        const cur = L.show.faders[r.id];
        const learning = L.midiLearn === `fader:${r.id}`;
        return (
          <div key={r.id} className="lx-row">
            <span>{r.name}</span>
            <span className="lx-midi">
              <span className={cur ? "" : "lx-muted"}>{learning ? tr("Move a fader now") : cur ? describeCc(cur) : tr("None")}</span>
              {learning ? (
                <button className="lx-link" onClick={() => L.setMidiLearn(null)}>
                  {tr("Cancel")}
                </button>
              ) : (
                <button className="lx-chip" onClick={() => L.setMidiLearn(`fader:${r.id}`)}>
                  {tr("Learn")}
                </button>
              )}
              {cur && !learning && (
                <button className="lx-link danger" onClick={() => L.updateShow((s) => ({ ...s, faders: (({ [r.id]: _x, ...rest }) => rest)(s.faders) }), tr("clearing a fader"), ["faders"])}>
                  {tr("Clear", "lighting")}
                </button>
              )}
            </span>
          </div>
        );
      })}
    </section>
  );
}

/* -------------------------------------------------------------- Hazer */

/** Setup, Schedule: how long a tank lasts and how much is left. */
export function HazerTankPanel() {
  const L = useLighting();
  if (!L.haze.present) return null;
  const tank = L.show.haze.tankHours ?? 0;
  const left = L.tankLeft;
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("The hazer's fluid")}</span>
      <div className="lx-row">
        <span>
          {tr("Run ", "lighting")}{hoursText(L.usage.hazeSinceFill)}{tr(" since ")}{L.usage.filledAt ? tr`it was filled, ${new Date(L.usage.filledAt).toLocaleDateString(locale(), { month: "short", day: "numeric" })}` : tr("counting started")}
          {left !== null && <span className="lx-muted">{tr(" · about ")}{Math.round(left * 100)}{tr("% left")}</span>}
        </span>
        <span className="lx-spacer" />
        <button className="lx-chip" onClick={L.markHazerFilled}>
          {tr("I filled it")}
        </button>
      </div>
      <div className="lx-row">
        <label htmlFor="lx-tank">{tr("A full tank lasts")}</label>
        <span className="lx-spacer" />
        <input id="lx-tank" className="lx-input lx-num-in" type="number" min={0} max={500} step={0.5} value={tank || ""} placeholder="?" onChange={(e) => L.updateShow((s) => ({ ...s, haze: { ...s.haze, tankHours: Math.max(0, Number(e.target.value) || 0) } }), tr("changing the hazer's tank"), ["haze"])} />
        <span className="lx-muted">{tr("hours")}</span>
      </div>
      <span className="lx-muted">{tr("Run warns when it's under a fifth full. The maker's manual gives the hours at full output; at a lower output it lasts longer, so start with the manual's number and adjust.")}</span>
    </section>
  );
}

/** Run: a word when the hazer is nearly dry. */
export function TankWarning() {
  const L = useLighting();
  if (L.tankLeft === null || L.tankLeft > 0.2) return null;
  return <div className="lx-muted lx-warn-line">{L.tankLeft <= 0.02 ? tr("The hazer is probably out of fluid.") : tr("The hazer's fluid is probably low. Fill it before the next service.")}</div>;
}

/* ------------------------------------------------------------- Starter */

/** Build: the usual moments of a service, made from this rig. */
export function StarterLooks({ big }: { big?: boolean }) {
  const L = useLighting();
  const [colour, setColour] = useState("default");
  const [msg, setMsg] = useState("");
  if (!L.show.fixtures.length) return null;
  const pick = () => {
    const t = [...SEASONS, ...L.show.themes].find((x) => x.id === colour);
    return t ? { main: t.colours[0], second: t.colours[1] ?? t.colours[0] } : DEFAULT_COLOURS;
  };
  const add = () => {
    const n = L.addStarterLooks(pick());
    setMsg(n ? tr`Added ${n} looks. Try them on Run, and change any in Build.` : tr("You already have looks with these names."));
  };
  return (
    <div className={big ? "lx-panel lx-starter big" : "lx-starter"}>
      {big && (
        <>
          <div className="lx-h2">{tr("Start with the usual moments")}</div>
          <span className="lx-muted">{tr("Walk in, Welcome, Worship, Sermon, Prayer, Response, Announcements and Walk out, made for your lights: faces lit warm, one colour for worship, the house down while people are on stage.")}</span>
        </>
      )}
      <div className="lx-row">
        <select className="lx-select" aria-label={tr("Worship colours")} value={colour} onChange={(e) => setColour(e.target.value)}>
          <option value="default">{tr("Blue and purple")}</option>
          {[...SEASONS, ...L.show.themes].map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className={big ? "lx-btn primary" : "lx-chip"} onClick={add}>
          {big ? tr("Make starter looks") : tr("Add starter looks")}
        </button>
      </div>
      {msg && <span className="lx-muted" role="status">{msg}</span>}
    </div>
  );
}

/* ------------------------------------------------------------- Report */

/** Analytics: what the lights did during a service (this computer only). */
export function LightingReportCard({ from, to }: { from: number; to: number }) {
  const [log] = useState(() => {
    try {
      return readLog(localStorage.getItem("lx-log"));
    } catch {
      return [];
    }
  });
  const r = reportFor(log, from, to);
  if (!r.looks.length && !r.changes.length && !r.hazeMinutes) return null;
  const by = (b?: string) => (b === "hand" ? tr("by hand") : b === "sequence" ? "sequence" : tr("by itself"));
  return (
    <section className="card">
      <div className="card-head">
        <h3>{tr("Lighting")}</h3>
        <span className="muted small">
          {r.looks.length}{tr(" looks · ")}{r.byHand}{tr(" by hand, ")}{r.auto}{tr(" by themselves")}{r.hazeMinutes ? tr` · hazer ${r.hazeMinutes} min` : ""}
        </span>
      </div>
      {r.warnings.length > 0 && (
        <div className="an-warn">
          {r.warnings.map((w, i) => (
            <div key={i} className="small">
              {clock(w.at)} · {w.text}
            </div>
          ))}
        </div>
      )}
      <div className="rep-scroll">
        <table className="track an-table">
          <thead>
            <tr>
              <th>{tr("Time")}</th>
              <th>{tr("What")}</th>
              <th>{tr("How")}</th>
            </tr>
          </thead>
          <tbody>
            {[...r.looks.map((l) => ({ at: l.at, text: l.text, how: by(l.by) })), ...r.changes.map((c) => ({ at: c.at, text: c.text, how: tr("by hand") }))]
              .sort((a, b) => a.at - b.at)
              .map((row, i) => (
                <tr key={i}>
                  <td className="an-num">{clock(row.at)}</td>
                  <td>{row.text}</td>
                  <td className="muted">{row.how}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
