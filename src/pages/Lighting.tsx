// ProDeck Lighting, made for volunteers (design: the Lighting canvas,
// "Premium redesign", December 2026).
//   Run    the Sunday screen: the stage, looks as big tiles, GO, all lights
//          and area sliders, haze, hold for blackout, service over.
//   Build  make and change looks: pick lights, colour, brightness, move,
//          then what plays the look and its fade.
//   Setup  the rig: import the patch list, the room plan, the DMX box,
//          the hazer's schedule, the lock.
// Build and Setup ask for the lighting PIN when one is set.

import { useEffect, useMemo, useRef, useState } from "react";
import { kindOf, modeOf, moves, profileOf, useLighting } from "../lightingStore";
import { StageView } from "./lighting/StageView";
import { AimDial } from "./lighting/AimDial";
import { PlanView } from "./lighting/PlanView";
import { RoomEditor } from "./lighting/RoomEditor";
import { Rehearse } from "./lighting/Rehearse";
import { TestLights } from "./lighting/TestLights";
import { LightkeyLooks } from "./lighting/LightkeyLooks";
import { ThemePick } from "./lighting/ThemePick";
import { AddLights } from "./lighting/AddLights";
import { PatchMap } from "./lighting/PatchMap";
import { LockPanel, SetupFlow } from "./lighting/SetupFlow";
import { ImportRig, UnknownNotice } from "./lighting/BringIn";
import { OutputsPanel, outputLive } from "./lighting/OutputsPanel";
import { SchedulePanel, describeWhat, whenNext } from "./lighting/SchedulePanel";
import { ShowTab } from "./lighting/ShowTab";
import { ServiceTimeline } from "./lighting/ServiceTimeline";
import { RunPlan } from "./lighting/RunPlan";
import { Fader, HoldButton, lookPreview, triggerText } from "./lighting/controls";
import { FadersPanel, HazerTankPanel, ScreenRunCard, ScreensPanel, SetColoursPanel, StarterLooks, TankWarning, TempoPanel } from "./lighting/Extras";
import type { UnknownType } from "../lightingStore";
import { CATEGORIES, COMMON_GROUPS, describeMidi, lookOutline, mergeLooks, nextLook, prevLook, readShow, readTime, resolveAim, showTime, songLooks, type Cue, type CueClock, type Look, type LookCategory, type MidiKey, type Trigger } from "../lib/lighting/show";
import { IS_WEB as IS_WEB_CLIENT, assistComplete, assistStatus, lightingCopies, lightingCopyRead, lightingExport, ppGet, type Json, type LightingCopy } from "../lib/tauri";
import { ASKS_FOR_DARK, DEFAULT_SECTIONS, SONG_SECTIONS, applyDesign, designLook, designPlan, type RigHelpers } from "../lib/lighting/designer";
import { EFFECTS, newEffect, paceBeats, withoutLights, type LookEffect } from "../lib/lighting/effects";
import { SEASONS, describeTheme } from "../lib/lighting/themes";
import { MOVE_PRESETS, aimToDmx, dmxToAim, mountOf as mountOfFx0, turnOf } from "../lib/lighting/aim";
import type { PatchedFixture } from "../lib/lighting/types";
import { locale, tr } from "../lib/i18n";

const mountOfFx = (f: PatchedFixture) => mountOfFx0(f.mount);
import { usePco } from "../pcoStore";
import { useProDeck } from "../store";
import { activePresentation, currentSlideIndex, currentTotalCues } from "../lib/status";
import { slidesForActivePresentation } from "../lib/slideOrder";
import { askConfirm } from "../lib/dialogs";
import { openHelp } from "../help/nav";
import { LIGHTING_OPEN_KEY } from "../lib/whatsNew";
import "./lighting/lighting.css";

type Mode = "run" | "show" | "build" | "setup";

export function LightingPage() {
  const [mode, setMode] = useState<Mode>("run");
  const { snapshot, unlocked, show } = useLighting();
  const [asking, setAsking] = useState<Mode | null>(null);
  const st = snapshot?.status;
  const pick = (m: Mode) => (m !== "run" && !unlocked ? setAsking(m) : setMode(m));
  // What's new can ask for Setup on a given part (lib/whatsNew LIGHTING_OPEN_KEY).
  useEffect(() => {
    try {
      if (!localStorage.getItem(LIGHTING_OPEN_KEY)) return;
      localStorage.removeItem(LIGHTING_OPEN_KEY);
    } catch {
      return;
    }
    pick("setup");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={`page lx${mode === "run" ? " lx-on-run" : ""}`}>
      <header className="lx-head">
        <h1>{tr("Lighting")}</h1>
        <nav className="lx-seg" aria-label={tr("Lighting mode")}>
          {(["run", "show", "build", "setup"] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? "on" : ""} aria-current={mode === m ? "page" : undefined} onClick={() => pick(m)}>
              {{ run: tr("Run", "lighting"), show: tr("Show", "lighting"), build: tr("Build"), setup: tr("Setup", "lighting") }[m]}
              {m !== "run" && !unlocked && <LockIcon />}
            </button>
          ))}
        </nav>
        <div className="lx-spacer" />
        <button className="lx-link" onClick={() => openHelp(mode === "run" ? "lighting-run" : mode === "show" ? "lighting-show" : mode === "build" ? "lighting-build" : "lighting-start")}>
          {tr("Help")}
        </button>
        <span className={`lx-status ${outputLive(st) ? "good" : "warn"}`}>
          <span className="lx-dot" />
          {outputLive(st) ? tr`${show.fixtures.length} lights connected` : st?.error?.startsWith("Another app") ? tr("Another app has the DMX box") : show.output.net.length ? tr("Not reaching the lights") : tr("No DMX box")}
        </span>
      </header>
      {mode === "run" && !show.fixtures.length && (
        <LightingWelcome
          go={(part) => {
            try {
              localStorage.setItem("lx-setup-part", part);
            } catch {
              /* private window */
            }
            pick("setup");
          }}
        />
      )}
      {mode === "run" && show.fixtures.length > 0 && <Run />}
      {mode === "show" && <ShowTab />}
      {mode === "build" && <Build />}
      {mode === "setup" && <Setup />}
      {asking && <PinAsk onDone={(ok) => { if (ok) setMode(asking); setAsking(null); }} />}
    </div>
  );
}

function LockIcon() {
  return (
    <svg className="lx-lock" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-label={tr("Locked")} role="img">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function PinAsk({ onDone }: { onDone: (ok: boolean) => void }) {
  const { unlock } = useLighting();
  const [pin, setPin] = useState("");
  const [err, setErr] = useState(false);
  return (
    <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="lx-pin-title" onClick={() => onDone(false)}>
      <form
        className="lx-modal-card"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (unlock(pin)) onDone(true);
          else {
            setErr(true);
            setPin("");
          }
        }}
      >
        <h2 id="lx-pin-title">{tr("Lighting PIN")}</h2>
        <p className="lx-muted">{tr("Build and Setup change the looks for everyone. Ask whoever runs lighting for the PIN.")}</p>
        <input className="lx-pin" autoFocus inputMode="numeric" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
        {err && <p className="lx-err">{tr("That PIN didn't match.")}</p>}
        <div className="lx-modal-btns">
          <button type="button" className="lx-btn" onClick={() => onDone(false)}>
            {tr("Cancel")}
          </button>
          <button className="lx-btn primary" disabled={pin.length < 4}>
            {tr("Open")}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------- Run */

function Run() {
  const L = useLighting();
  const { show, currentId } = L;
  const [cat, setCat] = useState<LookCategory | "All">("All");
  const [rehearsing, setRehearsing] = useState(false);
  const cur = show.looks.find((l) => l.id === currentId);
  const next = nextLook(show.looks, currentId);
  const outline = lookOutline(show.looks);
  const cats = ["All", ...CATEGORIES.filter((c) => outline.some((o) => o.look.category === c))] as (LookCategory | "All")[];
  const shown = outline.filter((o) => cat === "All" || o.look.category === cat);
  // A follow-on counting down: redraw each second.
  const [, setSec] = useState(0);
  useEffect(() => {
    if (!L.followOn) return;
    const iv = setInterval(() => setSec((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [L.followOn]);
  const followSecs = L.followOn ? Math.max(0, Math.ceil((L.followOn.at - Date.now()) / 1000)) : null;

  // Space bar is GO, unless typing.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.code === "Space" && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)) {
        e.preventDefault();
        L.goNext();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const placed = show.fixtures.some((f) => f.plan);
  const runOn = placed ? L.view : "stage";
  const nextUp = followSecs !== null ? show.looks.find((l) => l.id === L.followOn!.lookId) : next;
  const nowName = L.blackout ? "Blackout" : cur?.name ?? (L.houseUp ? tr("House lights up") : show.looks.length ? tr("Nothing yet") : tr("No looks yet"));
  const tempoFrom =
    L.tempo.from === "tap" ? tr("Tapped") : L.tempo.from === "clock" ? tr("From the tracks' MIDI clock") : L.tempo.from === "click" ? tr("From the tracks' click") : L.tempo.from === "band" ? tr("From the kick drum") : L.tempo.from === "song" ? tr("From the song in the plan") : tr("No song tempo yet");
  // Numbered in list order, so a look keeps its number whichever tab is open.
  const numberOf = new Map(outline.map((o, i) => [o.look.id, i + 1]));

  return (
    <div className="lx-run">
      <div className="lx-run-main">
        <section className="lx-run-stage" aria-label={tr("Stage")}>
          <div className="lx-run-bar">
            <span className="lx-onair">{tr("Live output")}</span>
            <span className="lx-spacer" />
            {placed && (
              <div className="lx-mini-seg" role="group" aria-label={tr("Show the stage as")}>
                <button className={runOn === "room" ? "on" : ""} aria-pressed={runOn === "room"} onClick={() => L.setView("room")}>
                  {tr("Room")}
                </button>
                <button className={runOn === "stage" ? "on" : ""} aria-pressed={runOn === "stage"} onClick={() => L.setView("stage")}>
                  {tr("Stage")}
                </button>
              </div>
            )}
          </div>
          {runOn === "room" ? <RunPlan /> : <StageView mode="pick" height={480} />}
        </section>
        <ServiceTimeline />
        <section className="lx-looks" aria-label="Looks">
          <div className="lx-looks-head">
            <span className="lx-looks-title">Looks</span>
            {cats.length > 2 && (
              <div className="lx-tabs" role="group" aria-label={tr("Show looks for")}>
                {cats.map((c) => (
                  <button key={c} className={cat === c ? "on" : ""} aria-pressed={cat === c} onClick={() => setCat(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <span className="lx-spacer" />
            <span className="lx-hint">{tr("Tap to fade")}</span>
            <button className="lx-link" onClick={() => setRehearsing(true)}>
              {tr("Rehearse the service")}
            </button>
          </div>
          {show.looks.length === 0 ? (
            <p className="lx-empty">{tr("No looks yet. Make your first one in Build, or start with the usual moments there.")}</p>
          ) : (
            <div className="lx-lrows">
              {shown.map(({ look: l, parts }) => {
                const livePart = parts.find((p) => p.id === currentId);
                const live = (l.id === currentId || !!livePart) && !L.blackout;
                return (
                  <div key={l.id} className={`lx-lrow${live ? " live" : ""}`}>
                    <button className="lx-lrow-main" aria-pressed={l.id === currentId} onClick={() => L.go(l.id)} title={triggerText(l.trigger, l.fade)}>
                      <span className="lx-lrow-no lx-num">{live ? <span className="lx-lrow-dot" aria-label={tr("Live")} /> : String(numberOf.get(l.id) ?? 0).padStart(2, "0")}</span>
                      <span className="lx-lrow-sw" style={{ background: lookPreview(l) }} aria-hidden />
                      <span className="lx-lrow-name">{l.name}</span>
                    </button>
                    {parts.length > 0 && (
                      <span className="lx-lrow-parts" role="group" aria-label={tr`${l.name} parts, they play on the song's slides`}>
                        {parts.map((p) => (
                          <button key={p.id} className={p.id === currentId && !L.blackout ? "on" : ""} aria-pressed={p.id === currentId} title={tr`Play ${p.name} now`} onClick={() => L.go(p.id)}>
                            {p.section}
                          </button>
                        ))}
                      </span>
                    )}
                    <span className="lx-lrow-fade lx-num">{l.fade}s</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <aside className="lx-insp" aria-label={tr("Running the lights")}>
        <section className="lx-insp-now">
          <span className="lx-cap">{L.blackout ? tr("Stage") : tr("Now", "heading")}</span>
          <span className="lx-now-name">{nowName}</span>
          <span className="lx-now-line" style={{ background: cur && !L.blackout ? lookPreview(cur) : "rgba(255,255,255,0.08)" }} aria-hidden />
          {cur && !L.blackout && <span className="lx-now-meta">{triggerText(cur.trigger, cur.fade)}</span>}
        </section>

        <section className="lx-insp-go">
          <span className="lx-cap">{followSecs !== null ? tr`Next in ${followSecs}s` : tr("Up next")}</span>
          <div className="lx-next-row">
            <span className="lx-next-sw" style={{ background: nextUp ? lookPreview(nextUp) : "transparent" }} aria-hidden />
            <span className="lx-next-name">{nextUp?.name ?? tr("End of the list")}</span>
            {nextUp && <span className="lx-next-why">{triggerText(nextUp.trigger, nextUp.fade)}</span>}
          </div>
          <div className="lx-go-row">
            <button className="lx-back" aria-label={tr("Back one look")} onClick={L.goBack} disabled={!prevLook(show.looks, currentId)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button className="lx-go" onClick={L.goNext} disabled={!next}>
              <b>GO</b>
              <span className="lx-go-name">{next?.name ?? ""}</span>
              <kbd>{tr("Space")}</kbd>
            </button>
          </div>
          <button className="lx-follow-row" role="switch" aria-checked={L.follow} onClick={() => L.setFollow(!L.follow)}>
            <span className={`lx-switch small${L.follow ? " on" : ""}`} aria-hidden>
              <span />
            </span>
            {L.follow ? tr("Following ProPresenter and the plan") : tr("Paused, looks change when you tap")}
          </button>
        </section>

        <LivePanel />

        <section className="lx-insp-levels" aria-label={tr("Levels")}>
          <span className="lx-cap">{tr("Levels")}</span>
          <div className="lx-faders">
            <Fader label={tr("All")} value={L.allLights} onChange={L.setAllLights} main />
            {show.areas.map((a) => (
              <Fader key={a.id} label={tr(a.name)} value={a.level} onChange={(v) => L.setAreaLevel(a.id, v)} />
            ))}
          </div>
        </section>

        <section className="lx-insp-rows">
          <div className="lx-panel lx-tempo">
            <div>
              <div className="lx-strong">
                Tempo <span className="lx-num">{L.tempo.bpm}</span>
              </div>
              <div className="lx-muted">{tempoFrom}</div>
            </div>
            <div className="lx-tempo-btns">
              {L.tempo.from === "tap" && (
                <button className="lx-link" onClick={L.clearTap}>
                  {tr("Stop")}
                </button>
              )}
              <button className="lx-btn" onClick={L.tap}>
                Tap
              </button>
            </div>
          </div>
          <ScreenRunCard />
          {L.haze.present && (
            <div className="lx-panel lx-haze-row">
              <div>
                <div className="lx-strong">{tr("Haze")}</div>
                <div className="lx-muted">{hazeCaption(L.haze)}</div>
                <TankWarning />
              </div>
              <button role="switch" aria-checked={L.haze.on} aria-label={tr("Haze")} className={`lx-switch${L.haze.on ? " on" : ""}`} onClick={() => L.setHazeManual(!L.haze.on)}>
                <span />
              </button>
            </div>
          )}
          {L.effectsRunning.length > 0 && (
            <div className="lx-panel lx-tempo">
              <div>
                <div className="lx-strong">{tr("Effects")}</div>
                <div className="lx-muted">{L.effectsRunning.join(", ")}</div>
              </div>
              <button className="lx-btn" onClick={L.stopEffects}>
                {tr("Stop")}
              </button>
            </div>
          )}
          {(L.scheduleNow.running.length > 0 || L.scheduleNow.next || L.scheduleNow.skipped) && (
            <div className="lx-panel lx-schednow">
              <span className="lx-strong">{tr("Schedule")}</span>
              {L.scheduleNow.running
                .filter((r) => r.item.what.kind !== "haze")
                .map((r) => (
                  <div key={r.item.id} className="lx-muted">
                    <span className="lx-sched-now">{tr("On now")}</span> {describeWhat(r.item.what, show)}{tr(" until ")}{new Date(r.end).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}
                  </div>
                ))}
              {L.scheduleNow.next && (
                <div className="lx-muted">
                  {tr("Next: ")}{describeWhat(L.scheduleNow.next.item.what, show)}, {whenNext(L.scheduleNow.next.at)}
                </div>
              )}
              {L.scheduleNow.skipped && Date.now() - L.scheduleNow.skipped.at < 30 * 60_000 && (() => {
                const it = show.schedule.find((x) => x.id === L.scheduleNow.skipped!.id);
                return it ? <div className="lx-muted">{tr("Skipped ")}{describeWhat(it.what, show)}{tr(" because someone was running the lights.")}</div> : null;
              })()}
            </div>
          )}
        </section>

        <section className="lx-insp-foot">
          <HoldButton label={tr("Hold for blackout")} active={L.blackout} activeLabel="Blackout. Tap a look to come back" onDone={() => L.setBlackout(true)} />
          <button className="lx-quiet-btn" onClick={L.serviceOver}>
            {tr("Service over: house up, stage off")}
          </button>
        </section>
      </aside>
      {rehearsing && <Rehearse onClose={() => setRehearsing(false)} />}
    </div>
  );
}

function hazeCaption(h: { on: boolean; why: string; until: number | null }) {
  if (h.why === "manual" && h.until) return tr`On by hand until ${new Date(h.until).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}`;
  if (h.why === "schedule") return h.until ? tr`On by the schedule until ${new Date(h.until).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}` : tr("On by the schedule");
  return tr("Off");
}

/* ------------------------------------------------------------ live changes */

/** Run: tap lights on the stage to change them on top of whatever look is
 *  playing. They stay changed through GO and new looks until cleared. */
function LivePanel() {
  const L = useLighting();
  const { selected, programmer } = L;
  const changed = Object.keys(programmer).length;
  if (!selected.length && !changed) return null;
  const selFx = L.show.fixtures.filter((f) => selected.includes(f.id));
  const first = selected.length ? programmer[selected[0]] : undefined;
  const level = first?.intensity ?? 1;
  const movers = selFx.filter((f) => moves(f)).sort((a, b) => a.x - b.x);
  const with1 = (v: import("../lib/lighting/dmx").FixtureValues) => L.setForSelected({ intensity: first?.intensity ?? 1, ...v });
  const inEffects = selected.filter((id) => L.effectLights.includes(id));
  return (
    <div className="lx-panel lx-live">
      <div className="lx-row">
        <span className="lx-strong">{selected.length ? (selected.length === 1 ? selFx[0]?.name ?? tr("1 light") : tr`${selected.length} lights`) : tr("Changed live")}</span>
        <span className="lx-muted">{changed ? tr`${changed} changed` : tr("Tap a colour or move the slider")}</span>
      </div>
      {selected.length > 0 && (
        <>
          <div className="lx-swatches compact">
            {SWATCHES.map(([n, [r, g, b]]) => {
              const on = first?.color && first.color.r === r && first.color.g === g && first.color.b === b;
              return <button key={n} aria-label={n} title={n} className={on ? "on" : ""} style={{ background: `rgb(${r},${g},${b})` }} onClick={() => with1({ color: { r, g, b } })} />;
            })}
          </div>
          <div className="lx-row">
            <input type="range" min={0} max={100} value={Math.round(level * 100)} aria-label={tr("Brightness of the picked lights")} onChange={(e) => L.setForSelected({ intensity: Number(e.target.value) / 100 })} />
            <span className="lx-num">{Math.round(level * 100)}%</span>
          </div>
          {movers.length > 0 && (
            <div className="lx-moves small">
              {MOVE_PRESETS.map((p) => (
                <button key={p.name} onClick={() => movers.forEach((f, i) => L.setFor([f.id], { ...aimToDmx(f.mount, p.at(i, movers.length)), aim: undefined, intensity: L.programmer[f.id]?.intensity ?? 1 }))}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="lx-row">
        {selected.length > 0 ? (
          <button className="lx-link" onClick={() => L.setSelected([])}>
            {tr("Done")}
          </button>
        ) : (
          <span className="lx-muted">{tr("On top of the look until cleared.")}</span>
        )}
        {inEffects.length > 0 && (
          <button className="lx-link" onClick={() => L.stopEffectsFor(inEffects)}>
            {inEffects.length === 1 ? tr("Stop effects on this light") : tr`Stop effects on these ${inEffects.length}`}
          </button>
        )}
        {changed > 0 && (
          <button className="lx-link danger" onClick={() => L.cancelEdit()}>
            {tr("Clear live changes")}
          </button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- MIDI and decks */

/** Learn a MIDI note: press Learn, then a key or pad. */
function MidiLearnRow({ target, current, onClear }: { target: string | null; current: MidiKey | undefined; onClear: () => void }) {
  const L = useLighting();
  if (!target) return <span className="lx-muted">{tr("Save the look first")}</span>;
  const learning = L.midiLearn === target;
  return (
    <span className="lx-midi">
      <span className={current ? "" : "lx-muted"}>{learning ? tr("Press a key or pad now") : current ? describeMidi(current) : tr("None")}</span>
      {learning ? (
        <button className="lx-link" onClick={() => L.setMidiLearn(null)}>
          {tr("Cancel")}
        </button>
      ) : (
        <button className="lx-chip" onClick={() => L.setMidiLearn(target)}>
          {tr("Learn")}
        </button>
      )}
      {current && !learning && (
        <button className="lx-link danger" onClick={onClear}>
          {tr("Clear", "lighting")}
        </button>
      )}
      {current && [48, 50, 52].includes(current.note) && <span className="lx-muted">{tr("This note also moves ProPresenter.")}</span>}
    </span>
  );
}

/** Setup, Connections: MIDI keys for GO and friends, and the Stream Deck URLs. */
function ControlsPanel() {
  const L = useLighting();
  const rows: { id: "go" | "back" | "blackout" | "house"; name: string }[] = [
    { id: "go", name: "GO" },
    { id: "back", name: tr("Back one look") },
    { id: "blackout", name: tr("Blackout on and off") },
    { id: "house", name: tr("Service over (house up)") },
  ];
  const deck = ["lighting-go", "lighting-back", "lighting-look?n=3", "lighting-look?text=Sermon", "lighting-blackout", "lighting-house", "lighting-haze-on", "lighting-haze-off", "lighting-stop-effects"];
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("MIDI and Stream Deck")}</span>
      <span className="lx-muted">{tr("Pick the MIDI input in Settings, Control Inputs. Then learn a note for each button. Looks learn their own note in Build.")}</span>
      {rows.map((r) => (
        <div key={r.id} className="lx-row">
          <span>{r.name}</span>
          <MidiLearnRow target={r.id} current={L.show.midi[r.id]} onClear={() => L.updateShow((s) => ({ ...s, midi: (({ [r.id]: _x, ...rest }) => rest)(s.midi) }))} />
        </div>
      ))}
      <span className="lx-strong">{tr("Stream Deck, through Companion")}</span>
      <span className="lx-muted">{tr("Point a button at these on the booth (admin password), like the other deck keys. deck-state includes what's on stage for button feedback.")}</span>
      <code className="lx-deck">{deck.map((d) => `/api/deck/${d}`).join("\n")}</code>
    </section>
  );
}

/* --------------------------------------------------------------- Welcome */

/** A church with no lights yet: three steps instead of an empty stage. */
function LightingWelcome({ go }: { go: (part: "walk" | "lights" | "connect" | "room") => void }) {
  const steps: { part: "lights" | "connect" | "room"; title: string; what: string; button: string }[] = [
    { part: "lights", title: tr("Add your lights"), what: tr("Search about 2,400 lights by maker and model, or import the patch list your lighting app exports."), button: tr("Add lights") },
    { part: "connect", title: tr("Connect them"), what: tr("Plug a USB DMX box (like an Enttec DMX USB Pro) into this computer, or send Art-Net or sACN to lights on the network."), button: tr("Connections") },
    { part: "room", title: tr("Lay out the room"), what: tr("Put each light where it hangs, so the stage on screen looks like your room. Lightkey layouts come straight across."), button: tr("Room plan") },
  ];
  return (
    <section className="lx-welcome">
      <div>
        <div className="lx-h1">{tr("Lighting, for volunteers")}</div>
        <p className="lx-muted">{tr("Looks anyone can run, a schedule for the house lights and hazer, and a stage that follows ProPresenter and the plan. The setup walk takes you from an empty rig to your first looks, one step at a time. It can bring in a Vista 3 show or a patch list, so nobody retypes the rig.")}</p>
      </div>
      <div className="lx-row">
        <button className="lx-btn primary" onClick={() => go("walk")}>
          {tr("Start setup")}
        </button>
      </div>
      <p className="lx-muted">{tr("Or go straight to one part:")}</p>
      <ol className="lx-welcome-steps">
        {steps.map((st, i) => (
          <li key={st.part} className="lx-panel">
            <span className="lx-welcome-n">{i + 1}</span>
            <span className="lx-strong">{st.title}</span>
            <span className="lx-muted">{st.what}</span>
            <button className="lx-btn" onClick={() => go(st.part)}>
              {st.button}
            </button>
          </li>
        ))}
      </ol>
      <button className="lx-link" onClick={() => openHelp("lighting-start")}>
        {tr("How lighting works in ProDeck")}
      </button>
    </section>
  );
}

/* -------------------------------------------------------------- Designer */

const RIG_HELPERS: RigHelpers = { kindOf, modeOf, moves, modelOf: (f) => profileOf(f)?.model ?? f.profileId };

/** Whether the designer can run: it uses Ask ProDeck's key on the booth. */
function useDesigner() {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    assistStatus()
      .then((s) => setReady(!!s?.configured))
      .catch(() => setReady(false));
  }, []);
  return ready;
}

/** Build: say the look in words and the designer drafts it into Build. */
function DescribeLook({ onDraft }: { onDraft: (r: ReturnType<typeof applyDesign>) => void }) {
  const L = useLighting();
  const ready = useDesigner();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  if (!open)
    return (
      <button className="lx-link lx-describe-open" onClick={() => setOpen(true)}>
        {tr("Describe it instead")}
      </button>
    );
  return (
    <div className="lx-describe">
      <textarea
        className="lx-input"
        rows={3}
        autoFocus
        placeholder={tr("Warm front light on the pastor, deep blue on the band, movers fanned slowly over the room")}
        aria-label={tr("Describe the look")}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="lx-row">
        <button className="lx-link" onClick={() => setOpen(false)}>
          {tr("Close")}
        </button>
        <button
          className="lx-btn primary"
          disabled={!text.trim() || busy || ready === false}
          onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              const d = await designLook(text, L.show, RIG_HELPERS, (body) => assistComplete(body as Json));
              // Faces stay lit unless they asked for dark.
              const r = applyDesign(d, L.show, RIG_HELPERS, { faces: !ASKS_FOR_DARK.test(text) });
              onDraft(r);
              setMsg(tr`${d.why ? `${d.why} ` : ""}Drafted on the stage${L.buildMode === "preview" ? " picture" : ""}. Change anything, then Save look.${r.unknown.length ? tr` It mentioned ${r.unknown.join(", ")}, which aren't in this rig.` : ""}`);
            } catch (e) {
              setMsg(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? tr("Drafting...") : tr("Draft it")}
        </button>
      </div>
      {ready === false && <span className="lx-muted">{tr("This uses Ask ProDeck. Set it up in Settings, then come back.")}</span>}
      {msg && <span className="lx-muted">{msg}</span>}
    </div>
  );
}

const CLOCKS: { id: CueClock; name: string }[] = [
  { id: "look", name: tr("From when this look starts") },
  { id: "media", name: tr("ProPresenter video time") },
  { id: "audio", name: tr("ProPresenter audio time") },
  { id: "timecode", name: tr("Timecode from the tracks (MIDI)") },
];

/** Build: a sequence of timed cues inside a look. Each cue plays another
 *  look at its time; the clock is this look's start or ProPresenter's media. */
function CuesEditor({ lookId, cues, setCues, clock, setClock }: { lookId: string | null; cues: Cue[]; setCues: (c: Cue[]) => void; clock: CueClock; setClock: (c: CueClock) => void }) {
  const L = useLighting();
  const [msg, setMsg] = useState("");
  const others = L.show.looks.filter((l) => l.id !== lookId);
  const set = (i: number, patch: Partial<Cue>) => setCues(cues.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const add = (at: number) => {
    const after = [...cues].sort((a, b) => b.at - a.at)[0];
    const pick = others.find((l) => !cues.some((c) => c.lookId === l.id)) ?? others[0];
    if (!pick) return setMsg(tr("Make another look first: a cue plays a different look."));
    setMsg("");
    setCues([...cues, { at: Math.round(at * 10) / 10, lookId: after && after.at >= at ? after.lookId : pick.id }]);
  };
  const addNow = async () => {
    if (clock === "timecode") {
      if (L.timecode === null) return setMsg(tr("No timecode is coming in. Start the tracks, and check the MIDI input in Settings."));
      return add(L.timecode);
    }
    try {
      const t = await ppGet(`transport/${clock === "audio" ? "audio" : "presentation"}/time`);
      if (typeof t !== "number") throw new Error();
      add(t);
    } catch {
      setMsg(tr("ProPresenter didn't give a time. Is it connected, with the media playing?"));
    }
  };
  if (!cues.length)
    return (
      <div className="lx-row">
        <span>{tr("Timed cues")}</span>
        <span className="lx-then">
          <button className="lx-link" onClick={() => add(10)} disabled={!others.length}>
            {tr("Make this a sequence")}
          </button>
          <span className="lx-muted">{others.length ? tr("Play other looks at set times") : tr("Needs another look first")}</span>
        </span>
      </div>
    );
  return (
    <div className="lx-cues">
      <div className="lx-row">
        <span>{tr("Timed cues")}</span>
        <select className="lx-select" aria-label={tr("What the cue times count from")} value={clock} onChange={(e) => setClock(e.target.value as CueClock)}>
          {CLOCKS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <ol className="lx-cue-rows">
        <li className="lx-muted">
          <span className="lx-num">0:00</span>{tr(" This look")}
        </li>
        {cues.map((c, i) => (
          <li key={`${i}-${c.at}`}>
            <input
              className="lx-input tiny lx-num"
              aria-label={tr`Cue ${i + 1} time, minutes and seconds`}
              defaultValue={showTime(c.at)}
              onBlur={(e) => {
                const t = readTime(e.target.value);
                if (t === null) e.target.value = showTime(c.at);
                else set(i, { at: t });
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            <select className="lx-select" aria-label={tr`Cue ${i + 1} look`} value={c.lookId} onChange={(e) => set(i, { lookId: e.target.value })}>
              {others.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <label className="lx-muted lx-cue-fade">
              {tr("fade")}
              <input
                className="lx-input tiny"
                type="number"
                min={0}
                max={30}
                step={0.5}
                aria-label={tr`Cue ${i + 1} fade, in seconds`}
                placeholder={String(L.show.looks.find((l) => l.id === c.lookId)?.fade ?? 3)}
                value={c.fade ?? ""}
                onChange={(e) => set(i, e.target.value === "" ? { fade: undefined } : { fade: Math.max(0, Math.min(30, Number(e.target.value))) })}
              />
              s
            </label>
            <button className="lx-x small" aria-label={tr`Remove cue ${i + 1}`} onClick={() => setCues(cues.filter((_, k) => k !== i))}>
              ×
            </button>
          </li>
        ))}
      </ol>
      <div className="lx-row lx-cue-add">
        <button className="lx-chip" onClick={() => add((cues.length ? Math.max(...cues.map((c) => c.at)) : 0) + 10)}>
          {tr("Add a cue")}
        </button>
        {clock !== "look" && (
          <button className="lx-chip" onClick={() => void addNow()}>
            {clock === "timecode" ? tr("Add one at the timecode now") : tr("Add one at ProPresenter's time now")}
          </button>
        )}
        {clock === "timecode" && <span className="lx-muted lx-num">{L.timecode !== null ? `Timecode ${showTime(L.timecode)}` : tr("No timecode coming in")}</span>}
      </div>
      <span className="lx-muted">
        {clock === "look"
          ? tr("Times count from when this look starts, however it's started: a tap, the plan, or a slide. Then, if set, counts from the end of the sequence. Save look to keep the cues.")
          : clock === "timecode"
            ? tr("Times are the tracks' timecode (hours:minutes:seconds). With Follow on, the sequence starts by itself when the timecode reaches its first cue, and stays on the timecode when the tracks jump. It ends when the timecode has stopped for half a minute. Save look to keep the cues.")
            : tr("Times follow the media that's playing when this look starts, so jumping it back or forward lands on the right cue. The sequence ends when that media is replaced or stops for half a minute; Then, if set, counts from there. Play the media and use Add one at ProPresenter's time now to catch a moment. Save look to keep the cues.")}
      </span>
      {msg && <span className="lx-err">{msg}</span>}
    </div>
  );
}

const FADES = [0, 1, 2, 3, 5, 8];
/** Pick a fade time for drafted looks, or let the drafter choose. */
function FadePick({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="lx-fadepick-row" role="group" aria-label={label}>
      <span className="lx-muted">{label}</span>
      <div className="lx-row">
        {FADES.map((f) => (
          <button key={f} className={`lx-chip${value === f ? " on" : ""}`} aria-pressed={value === f} onClick={() => onChange(f)}>
            {f === 0 ? tr("Snap") : `${f}s`}
          </button>
        ))}
        <button className={`lx-chip${value === null ? " on" : ""}`} aria-pressed={value === null} onClick={() => onChange(null)}>
          {tr("Let it choose")}
        </button>
      </div>
    </div>
  );
}

/** Build: delete the look being edited. A song's own look asks about its
 *  parts, so deleting a song doesn't leave them behind. */
function DeleteLook({ look }: { look: Look }) {
  const L = useLighting();
  const [asking, setAsking] = useState(false);
  const parts = look.song && !look.section ? songLooks(L.show.looks, look.song).filter((p) => p.section) : [];
  useEffect(() => setAsking(false), [look.id]);
  if (!asking)
    return (
      <button
        className="lx-link danger"
        onClick={async () => {
          if (parts.length) setAsking(true);
          else if (await askConfirm(tr`Delete the look ${look.name}?${scheduleNote(L.show, [look.id])}`, tr("Delete"))) L.deleteLook(look.id);
        }}
      >
        {tr("Delete this look")}
      </button>
    );
  return (
    <div className="lx-delete-song" role="group" aria-label={tr`Delete ${look.name}`}>
      <span className="lx-strong">{tr("Delete ")}{look.name}?</span>
      <span className="lx-muted">
        {tr("It has ")}{parts.length === 1 ? tr("1 part") : tr`${parts.length} parts`}: {parts.map((p) => p.section).join(", ")}{tr(". Undo brings it back.")}{scheduleNote(L.show, [look.id, ...parts.map((p) => p.id)])}
      </span>
      <button className="lx-btn danger" onClick={() => L.deleteLooks([look.id, ...parts.map((p) => p.id)])}>
        {tr("Delete the song and its parts")}
      </button>
      <button className="lx-btn" onClick={() => L.deleteLook(look.id)}>
        {tr("Only the song's own look")}
      </button>
      <button className="lx-link" onClick={() => setAsking(false)}>
        {tr("Cancel")}
      </button>
    </div>
  );
}

/** A line for a delete confirmation when the schedule plays any of these. */
function scheduleNote(show: { schedule: { what: { kind: string; lookId?: string } }[] }, ids: string[]): string {
  const n = show.schedule.filter((x) => x.what.kind === "look" && ids.includes(x.what.lookId ?? "")).length;
  return n ? tr` The schedule plays ${ids.length === 1 ? tr("it", "look") : tr("some of them")}: ${n === 1 ? tr("that entry") : tr`those ${n} entries`} will need another look.` : "";
}

/** Build: draft looks for the Planning Center plan. Pick how many looks a
 *  song gets, see what will be made and what fires each one, keep the ones
 *  you want. */
function PlanDraft({ onClose }: { onClose: () => void }) {
  const L = useLighting();
  const pco = usePco();
  const ready = useDesigner();
  const items = pco.items.filter((i) => i.type !== "header");
  const [direction, setDirection] = useState("");
  // Which sections get their own looks; remembered for next time.
  const [sections, setSectionsState] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem("lx-plan-sections") ?? "null");
      return Array.isArray(v) ? v.filter((x): x is string => SONG_SECTIONS.includes(x)) : DEFAULT_SECTIONS;
    } catch {
      return DEFAULT_SECTIONS;
    }
  });
  const setSections = (next: string[]) => {
    const ordered = SONG_SECTIONS.filter((x) => next.includes(x));
    setSectionsState(ordered);
    try {
      localStorage.setItem("lx-plan-sections", JSON.stringify(ordered));
    } catch {
      /* private window */
    }
  };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [drafts, setDrafts] = useState<{ look: Look; why: string; keep: boolean }[] | null>(null);
  const [step, setStep] = useState<{ done: number; total: number } | null>(null);
  const [redo, setRedo] = useState(false);
  // A note for any song or moment, kept per plan item so reopening keeps it.
  const [asks, setAsks] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("lx-plan-asks") ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });
  const setAsk = (id: string, text: string) => {
    const next = { ...asks, [id]: text };
    if (!text) delete next[id];
    setAsks(next);
    try {
      localStorage.setItem("lx-plan-asks", JSON.stringify(next));
    } catch {
      /* fine: the note just isn't kept */
    }
  };
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const [themeId, setThemeId] = useState("");
  const themes = [...SEASONS, ...L.show.themes];
  const theme = themes.find((t) => t.id === themeId);
  const [fadeItems, setFadeItems] = useState<number | null>(3);
  const [fadeParts, setFadeParts] = useState<number | null>(1);
  // Songs that already have looks keep them: their looks come back on their own.
  const haveLooks = items.filter((i) => /song/i.test(i.type) && songLooks(L.show.looks, i.title).length > 0).map((i) => i.title);
  const toDraft = redo ? items : items.filter((i) => !haveLooks.includes(i.title));
  const draft = async () => {
    setBusy(true);
    setMsg("");
    try {
      const designed = await designPlan(
        items.map((i) => ({ title: i.title, type: i.type, description: i.description, bpm: i.bpm, sections: i.sections, ask: asks[i.id] })),
        theme ? tr`${direction.trim()}${direction.trim() ? ". " : ""}Colours for this service: ${describeTheme(theme)}. Use them for the songs' main colours.` : direction,
        L.show,
        RIG_HELPERS,
        (body) => assistComplete(body as Json),
        sections,
        (done, total) => setStep({ done, total }),
        redo ? [] : haveLooks,
      );
      const unknown = new Set<string>();
      setDrafts(
        designed.map((d, n) => {
          const r = applyDesign(d, L.show, RIG_HELPERS);
          r.unknown.forEach((u) => unknown.add(u));
          const fade = r.section ? (fadeParts ?? r.fade) : (fadeItems ?? r.fade);
          const look: Look = { id: `look${Date.now().toString(36)}${n}`, name: r.name, category: r.category, fade, trigger: r.trigger, values: r.values, effects: r.effects, ...(r.song ? { song: r.song } : {}), ...(r.section ? { section: r.section } : {}) };
          return { look, why: d.why ?? "", keep: true };
        }),
      );
      if (unknown.size) setMsg(tr`Not in this rig, so left out: ${[...unknown].join(", ")}.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const kept = drafts?.filter((d) => d.keep) ?? [];
  const firesOn = (t: Trigger) => (t.kind === "pco" ? tr`When the plan reaches ${t.title}` : t.kind === "group" ? (t.song ? tr`${t.song}'s ${t.name} slides` : tr`Every ${t.name}`) : tr("When someone taps it"));
  return (
    <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="lx-plandraft-title" onClick={onClose}>
      <div className="lx-modal-card lx-plandraft" onClick={(e) => e.stopPropagation()}>
        <div className="lx-h1" id="lx-plandraft-title">
          {tr("Draft looks from the plan")}
        </div>
        {!items.length && <span className="lx-muted">{tr("No plan is loaded from Planning Center yet.")}</span>}
        {items.length > 0 && !drafts && (
          <>
            <span className="lx-muted">
              {(() => {
                const t = pco.plans.find((p) => p.id === pco.selectedPlanId)?.title;
                return t ? `${t}: ` : "";
              })()}
              {items.length}{tr(" items. It reads each item's title, type, notes, tempo and song sections, and your rig. It doesn't see lyrics or slides. Each song keeps one colour, and the front light stays on the people on stage.")}
            </span>
            {haveLooks.length > 0 && (
              <div className="lx-reuse">
                <span className="lx-muted">
                  {redo ? tr("Drafting new looks for every song, including ") : tr("Already have looks, so they're used again: ")}
                  {haveLooks.join(", ")}.
                </span>
                <label className="lx-check">
                  <input type="checkbox" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
                  <span>{tr("Redo songs that already have looks (their old looks are replaced)")}</span>
                </label>
              </div>
            )}
            <span className="lx-cap">{tr("Looks for each song")}</span>
            <div className="lx-chips" role="group" aria-label={tr("Sections that get their own look")}>
              <button className={`lx-chip${sections.length ? "" : " on"}`} aria-pressed={!sections.length} onClick={() => setSections([])}>
                {tr("One look only")}
              </button>
              {SONG_SECTIONS.map((name) => {
                const on = sections.includes(name);
                return (
                  <button key={name} className={`lx-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => setSections(on ? sections.filter((x) => x !== name) : [...sections, name])}>
                    {name}
                  </button>
                );
              })}
            </div>
            <span className="lx-muted">
              {sections.length
                ? tr("A main look for each song, plus these sections. Any other section borrows one: a pre chorus uses the verse look, a refrain or tag the chorus look, and the rest the song's main look.")
                : tr("One look per song, playing when the plan reaches it.")}
            </span>
            <span className="lx-cap">{tr("The whole service")}</span>
            <textarea className="lx-input" rows={2} placeholder={tr("Anything to go for? Christmas: reds and golds, calm and warm for communion")} aria-label={tr("Direction for the whole service")} value={direction} onChange={(e) => setDirection(e.target.value)} />
            <label className="lx-row lx-plan-theme">
              <span className="lx-muted">{tr("Colours")}</span>
              <select className="lx-select" value={themeId} onChange={(e) => setThemeId(e.target.value)}>
                <option value="">{tr("Let it choose")}</option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}: {describeTheme(t).replace(/ \(#[0-9a-f]{6}\)/g, "")}
                  </option>
                ))}
              </select>
            </label>
            <span className="lx-cap">{tr("Each song or moment")}</span>
            <ul className="lx-plan-items">
              {toDraft.map((i) => {
                const ask = asks[i.id] ?? "";
                const open = noteOpen === i.id;
                return (
                  <li key={i.id}>
                    <div className="lx-row">
                      <span className="lx-plan-item-name">
                        <span className="lx-strong">{i.title}</span>
                        <span className="lx-muted">{/song/i.test(i.type) ? tr("Song") : i.type === "media" ? tr("Media") : tr("Item")}</span>
                      </span>
                      <button className="lx-link" aria-expanded={open} onClick={() => setNoteOpen(open ? null : i.id)}>
                        {ask ? tr("Edit note") : tr("Add a note")}
                      </button>
                    </div>
                    {open ? (
                      <textarea
                        className="lx-input"
                        rows={2}
                        autoFocus
                        aria-label={tr`What you want for ${i.title}`}
                        placeholder={/song/i.test(i.type) ? tr("Deep red, haze on, keep it still until the bridge") : tr("House at half, warm on the speaker only")}
                        value={ask}
                        onChange={(e) => setAsk(i.id, e.target.value)}
                      />
                    ) : (
                      ask && <span className="lx-muted lx-plan-ask">{ask}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <span className="lx-cap">{tr("Fade times")}</span>
            <div className="lx-fadepick">
              <FadePick label={tr("From one song or moment to the next")} value={fadeItems} onChange={setFadeItems} />
              <FadePick label={tr("Between parts of a song")} value={fadeParts} onChange={setFadeParts} />
            </div>
            <span className="lx-muted">{tr("Section looks fire on that song's slides in ProPresenter, so the song's name in Pro needs to match the plan. Follow has to be on in Run.")}</span>
          </>
        )}
        {drafts && (
          <>
            <span className="lx-muted">
              {drafts.length}{tr(" looks drafted. Untick any you don't want, then add them. You can change any of them in Build afterwards.")}
            </span>
            <ul className="lx-drafts">
              {drafts.map((d, n) => (
                <li key={d.look.id} className={d.look.section ? "part" : undefined}>
                  <label className="lx-check">
                    <input type="checkbox" checked={d.keep} onChange={(e) => setDrafts(drafts.map((x, k) => (k === n ? { ...x, keep: e.target.checked } : x)))} />
                    <span>
                      <span className="lx-strong">{d.look.name}</span>
                      <span className="lx-draft-fade">
                        <span className="lx-muted">{tr("Fade")}</span>
                        <input
                          className="lx-input tiny"
                          type="number"
                          min={0}
                          max={30}
                          step={0.5}
                          aria-label={tr`Fade into ${d.look.name}, in seconds`}
                          value={d.look.fade}
                          onChange={(e) => setDrafts(drafts.map((x, k) => (k === n ? { ...x, look: { ...x.look, fade: Math.max(0, Math.min(30, Number(e.target.value) || 0)) } } : x)))}
                        />
                        <span className="lx-muted">s</span>
                      </span>
                      <span className="lx-muted">
                        {firesOn(d.look.trigger)} · {Object.keys(d.look.values).length}{tr(" lights")}{d.look.effects.length ? ` · ${d.look.effects.length === 1 ? tr("1 effect") : tr`${d.look.effects.length} effects`}` : ""}
                      </span>
                      {d.why && <span className="lx-muted lx-draft-why">{d.why}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        {ready === false && <span className="lx-muted">{tr("This uses Ask ProDeck. Set it up in Settings, then come back.")}</span>}
        {msg && <span className="lx-muted">{msg}</span>}
        <div className="lx-modal-btns">
          <button className="lx-btn" onClick={drafts ? () => setDrafts(null) : onClose}>
            {drafts ? tr("Start over") : tr("Cancel")}
          </button>
          {drafts ? (
            <button
              className="lx-btn primary"
              disabled={!kept.length}
              onClick={() => {
                // Redoing a song replaces its old looks rather than doubling them.
                const redone = new Set(kept.filter((d) => d.look.song).map((d) => d.look.song!.trim().toLowerCase()));
                if (redone.size) L.deleteLooks(L.show.looks.filter((l) => l.song && redone.has(l.song.trim().toLowerCase())).map((l) => l.id));
                L.addLooks(kept.map((d) => d.look));
                setDrafts(null);
                setMsg(tr`Added ${kept.length} looks to the end of the list.`);
                onClose();
              }}
            >
              {tr("Add ")}{kept.length === 1 ? tr("this look") : tr`these ${kept.length} looks`}
            </button>
          ) : (
            <button className="lx-btn primary" disabled={!toDraft.length || busy || ready === false} onClick={() => void draft()}>
              {busy ? (step ? (step.done === 0 ? tr("Sketching the service...") : tr`Drafting ${step.done} of ${step.total}...`) : tr("Drafting...")) : tr("Draft looks")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Backup */

/** Save the whole lighting setup, add looks from another file (one a church
 *  shares, or one written for this rig), or restore everything. */
function BackupPanel() {
  const L = useLighting();
  const [msg, setMsg] = useState("");
  const [copies, setCopies] = useState<LightingCopy[] | null>(null);
  const refreshCopies = () =>
    IS_WEB_CLIENT
      ? Promise.resolve()
      : lightingCopies()
          .then(setCopies)
          .catch(() => setCopies([]));
  useEffect(() => {
    void refreshCopies();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const putBack = async (c: LightingCopy) => {
    try {
      const next = readShow(JSON.parse(await lightingCopyRead(c.name)));
      const when = new Date(c.at * 1000).toLocaleString(locale(), { weekday: "long", hour: "numeric", minute: "2-digit" });
      if (!(await askConfirm(tr`Put back the copy from ${when} (${c.label.toLowerCase()}): ${next.fixtures.length} lights and ${next.looks.length} looks? What's here now is kept as a copy first.`, tr("Put back")))) return;
      await L.saveCopy(tr("Before putting back a copy"));
      L.updateShow(() => next, tr("putting back a copy"));
      setMsg(tr`Put back: ${next.fixtures.length} lights, ${next.looks.length} looks. Undo in Build takes it back again.`);
      void refreshCopies();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const addRef = useRef<HTMLInputElement>(null);
  const allRef = useRef<HTMLInputElement>(null);
  const read = async (f: File) => {
    try {
      return JSON.parse(await f.text()) as unknown;
    } catch {
      throw new Error(tr("That file isn't a ProDeck lighting file."));
    }
  };
  const exportIt = async () => {
    const text = JSON.stringify(L.show, null, 2);
    if (IS_WEB_CLIENT) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = "ProDeck-lighting.json";
      a.click();
      setMsg(tr("Saved ProDeck-lighting.json."));
      return;
    }
    try {
      const where = await lightingExport(text);
      setMsg(tr`Saved to ${where.replace(/^.*\/Desktop\//, tr("the Desktop: "))}.`);
    } catch (e) {
      setMsg(String(e));
    }
  };
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Backup")}</span>
      <div className="lx-row">
        <span>
          <span className="lx-strong">{tr("Save the lighting setup")}</span>
          <span className="lx-muted">{tr("Every light, the room plan, looks, schedule and settings, in one file.")}</span>
        </span>
        <button className="lx-btn" onClick={() => void exportIt()}>
          {tr("Export")}
        </button>
      </div>
      <div className="lx-row">
        <span>
          <span className="lx-strong">{tr("Add looks from a file")}</span>
          <span className="lx-muted">{tr("Keeps everything here and adds the file's looks, matching lights by name or address.")}</span>
        </span>
        <button className="lx-btn" onClick={() => addRef.current?.click()}>
          {tr("Add looks")}
        </button>
      </div>
      <div className="lx-row">
        <span>
          <span className="lx-strong">{tr("Replace everything from a file")}</span>
          <span className="lx-muted">{tr("For restoring a backup. What's here now is replaced.")}</span>
        </span>
        <button className="lx-btn" onClick={() => allRef.current?.click()}>
          {tr("Replace")}
        </button>
      </div>
      <input
        ref={addRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const r = mergeLooks(L.show, await read(f));
            if (r.added.length >= 3) void L.saveCopy(tr`Before adding ${r.added.length} looks from a file`);
            L.updateShow(() => r.show, tr("adding looks from a file"), ["looks"]);
            setMsg(
              [
                r.added.length ? tr`Added ${r.added.length === 1 ? tr("1 look") : tr`${r.added.length} looks`}: ${r.added.join(", ")}.` : tr("No looks in that file use lights in this rig."),
                r.skipped.length ? tr`Skipped ${r.skipped.join(", ")} (none of its lights are here).` : "",
                r.unmatched.length ? tr`${r.unmatched.length} of the file's lights aren't in this rig.` : "",
              ]
                .filter(Boolean)
                .join(" "),
            );
          } catch (err) {
            setMsg(err instanceof Error ? err.message : String(err));
          }
        }}
      />
      <input
        ref={allRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const next = readShow(await read(f));
            if (!next.fixtures.length && !next.looks.length) throw new Error(tr("That file has no lights or looks in it."));
            if (!(await askConfirm(tr`Replace this lighting setup with the file's ${next.fixtures.length} lights and ${next.looks.length} looks? A copy of this one is kept below.`, tr("Replace")))) return;
            await L.saveCopy(tr("Before replacing everything"));
            L.updateShow(() => next, tr("replacing everything"));
            void refreshCopies();
            setMsg(tr`Replaced: ${next.fixtures.length} lights, ${next.looks.length} looks.`);
          } catch (err) {
            setMsg(err instanceof Error ? err.message : String(err));
          }
        }}
      />
      {msg && <p className="lx-muted">{msg}</p>}
      {!IS_WEB_CLIENT && (
        <>
          <span className="lx-cap">{tr("Copies kept on this computer")}</span>
          <span className="lx-muted">{tr("ProDeck keeps one at the start of each day and before big changes: deleting looks, redoing songs, bringing looks in, new colours. The newest 20 are kept.")}</span>
          {copies === null ? null : copies.length === 0 ? (
            <span className="lx-muted">{tr("None yet.")}</span>
          ) : (
            <ul className="lx-copies">
              {copies.map((c) => (
                <li key={c.name} className="lx-row">
                  <span>
                    <span className="lx-strong">{c.label}</span>
                    <span className="lx-muted">{new Date(c.at * 1000).toLocaleString(locale(), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                  </span>
                  <button className="lx-btn" onClick={() => void putBack(c)}>
                    {tr("Put back")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- Build */

const SWATCHES: [string, [number, number, number]][] = [
  [tr("Red"), [255, 30, 20]], [tr("Amber"), [255, 130, 0]], [tr("Warm"), [255, 175, 70]], [tr("Gold"), [255, 210, 90]],
  [tr("Green"), [40, 200, 80]], [tr("Teal"), [0, 200, 190]], [tr("Sky"), [80, 210, 255]], [tr("Blue"), [60, 100, 255]],
  [tr("Deep blue"), [30, 50, 200]], [tr("Purple"), [150, 100, 255]], [tr("Pink"), [255, 90, 180]], [tr("White"), [255, 255, 255]],
];

function Build() {
  const L = useLighting();
  const { show, selected, programmer, editingId } = L;
  const editing = show.looks.find((l) => l.id === editingId);
  const [tab, setTab] = useState<"Colour" | "Brightness" | "Move" | "Beam" | "Effect">("Colour");
  const [activeFx, setActiveFx] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<LookCategory>("Worship");
  const [fade, setFade] = useState(3);
  const [trigger, setTrigger] = useState<Trigger>({ kind: "tap" });
  const [then, setThen] = useState<Look["then"]>(undefined);
  const [cues, setCues] = useState<Cue[]>([]);
  const [cueClock, setCueClock] = useState<CueClock>("look");
  const [ownColours, setOwnColours] = useState(false);
  const [planDraft, setPlanDraft] = useState(false);
  const [openSongs, setOpenSongs] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState<Set<string> | null>(null);
  const [theming, setTheming] = useState<string[] | null>(null);
  const [lightkey, setLightkey] = useState(false);
  const [done, setDone] = useState("");
  const [note, setNote] = useState("");
  // Cmd or Ctrl Z, when not typing, is Undo.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        L.undo();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const pco = usePco();
  const { status } = useProDeck();
  const pro = activePresentation(status).name;
  const proSlide = currentSlideIndex(status);
  const proSlides = useMemo(() => slidesForActivePresentation(status.activePresentation, currentTotalCues(status)), [status.activePresentation, status.slideIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveGroupName = proSlide !== null ? proSlides[proSlide]?.group ?? null : null;
  const [pickSlide, setPickSlide] = useState(false);

  // A look opened for editing fills the form; a new one starts blank.
  useEffect(() => {
    setName(editing?.name ?? "");
    setCategory(editing?.category ?? "Worship");
    setFade(editing?.fade ?? 3);
    setTrigger(editing?.trigger ?? { kind: "tap" });
    setThen(editing?.then);
    setCues(editing?.cues ?? []);
    setCueClock(editing?.cueClock ?? "look");
    setOwnColours(!!editing?.ownColours);
    setNote("");
  }, [editingId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving Build takes the programmer off the stage, and the stage goes
  // back to the look that was playing. During a service Build starts in
  // Preview only, so opening it can't change the room.
  const [autoPreview, setAutoPreview] = useState(false);
  useEffect(() => {
    if (L.inService && L.buildMode === "live") {
      L.setBuildMode("preview");
      setAutoPreview(true);
    }
    L.setBuildOpen(true);
    return () => {
      L.setBuildOpen(false);
      L.cancelEdit();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const first = selected.length ? programmer[selected[0]] : undefined;
  const level = first?.intensity ?? 0;
  const selFx = show.fixtures.filter((f) => selected.includes(f.id));
  const canMove = selFx.some((f) => moves(f));
  const groupsShown = show.groups.filter((g) => g.fixtureIds.length > 0).slice(0, 9);
  const pickOn = L.view;
  const setPickOn = L.setView;

  return (
    <div className="lx-build">
      <nav className="lx-looklist" aria-label="Looks">
        <div className="lx-looklist-head">
          <span className="lx-cap">{tr("Looks, in service order")}</span>
          {L.undoLabel && !picking && (
            <button className="lx-link" title={tr`Undo ${L.undoLabel}`} onClick={L.undo}>
              {tr("Undo")}
            </button>
          )}
          {show.looks.length > 0 && (
            <button className="lx-link" onClick={() => setPicking(picking ? null : new Set())}>
              {picking ? tr("Done") : tr("Select")}
            </button>
          )}
        </div>
        {done && (
          <div className="lx-notice">
            <span>{done}</span>
            <button className="lx-link" onClick={() => setDone("")}>
              OK
            </button>
          </div>
        )}
        {(() => {
          const outline = lookOutline(show.looks);
          // Ticking a song ticks its parts with it.
          const partsOf = (id: string) => outline.find((o) => o.look.id === id)?.parts.map((p) => p.id) ?? [];
          const toggle = (id: string) =>
            setPicking((cur) => {
              const next = new Set(cur ?? []);
              const ids = [id, ...partsOf(id)];
              if (next.has(id)) ids.forEach((x) => next.delete(x));
              else ids.forEach((x) => next.add(x));
              return next;
            });
          const row = (l: Look, first: boolean, last: boolean, part: boolean) => (
            <div key={l.id} className={`lx-looklist-row${!picking && l.id === editingId ? " on" : ""}${part ? " part" : ""}${picking?.has(l.id) ? " picked" : ""}`}>
              {picking ? (
                <label className="lx-looklist-pick">
                  <input type="checkbox" className="lx-pickbox" checked={picking.has(l.id)} onChange={() => toggle(l.id)} />
                  <span className="lx-sw" style={{ background: lookPreview(l) }} />
                  {part ? l.section : l.name}
                </label>
              ) : (
                <button className="lx-looklist-pick" aria-current={l.id === editingId} onClick={() => L.editLook(l.id)}>
                  <span className="lx-sw" style={{ background: lookPreview(l) }} />
                  {part ? l.section : l.name}
                </button>
              )}
              {!picking && (
                <>
                  <button className="lx-dup" aria-label={tr`Duplicate ${l.name}`} title={tr("Duplicate")} onClick={() => L.duplicateLook(l.id)}>
                    ⧉
                  </button>
                  <span className="lx-order">
                    <button aria-label={tr`Move ${l.name} earlier`} disabled={first} onClick={() => L.moveLook(l.id, -1)}>
                      ↑
                    </button>
                    <button aria-label={tr`Move ${l.name} later`} disabled={last} onClick={() => L.moveLook(l.id, 1)}>
                      ↓
                    </button>
                  </span>
                </>
              )}
            </div>
          );
          return outline.map((o, i) => {
            if (!o.parts.length) return row(o.look, i === 0, i === outline.length - 1, false);
            const inside = !picking && (o.look.id === editingId || o.parts.some((p) => p.id === editingId));
            const open = openSongs.has(o.look.id) || inside;
            return (
              <div key={o.look.id} className={`lx-looklist-song${open ? " open" : ""}`}>
                <div className="lx-looklist-songhead">
                  <button
                    className="lx-fold"
                    aria-expanded={open}
                    aria-label={tr`${open ? tr("Hide") : tr("Show", "lighting")} ${o.look.name}'s parts`}
                    disabled={inside}
                    onClick={() => setOpenSongs((s) => (s.has(o.look.id) ? new Set([...s].filter((x) => x !== o.look.id)) : new Set([...s, o.look.id])))}
                  >
                    {open ? "▾" : "▸"}
                  </button>
                  {row(o.look, i === 0, i === outline.length - 1, false)}
                </div>
                {open ? (
                  <div className="lx-looklist-parts">{o.parts.map((p, k) => row(p, k === 0, k === o.parts.length - 1, true))}</div>
                ) : (
                  <span className="lx-looklist-partnames">{o.parts.map((p) => p.section).join(", ")}</span>
                )}
              </div>
            );
          });
        })()}
        {picking ? (
          <div className="lx-picked-bar">
            <span className="lx-muted">{picking.size === 0 ? tr("Tick looks to recolour or delete. A song brings its parts.") : picking.size === 1 ? tr("1 look ticked") : tr`${picking.size} looks ticked`}</span>
            <div className="lx-row">
              <button className="lx-link" onClick={() => setPicking(picking.size === show.looks.length ? new Set() : new Set(show.looks.map((l) => l.id)))}>
                {picking.size === show.looks.length ? tr("Untick all") : tr("Tick all")}
              </button>
              <button className="lx-btn" disabled={!picking.size} onClick={() => setTheming([...picking])}>
                {tr("Colours")}
              </button>
              <button
                className="lx-btn danger"
                disabled={!picking.size}
                onClick={async () => {
                  const n = picking.size;
                  if (!(await askConfirm(tr`Delete ${n === 1 ? tr("this look") : tr`these ${n} looks`}? Undo brings ${n === 1 ? tr("it", "look") : tr("them", "look")} back, and a copy is kept in Setup, Backup.${scheduleNote(show, [...picking])}`, n === 1 ? tr("Delete") : tr`Delete ${n}`))) return;
                  L.deleteLooks([...picking]);
                  setPicking(null);
                }}
              >
                {tr("Delete")}{picking.size ? ` ${picking.size}` : ""}
              </button>
            </div>
          </div>
        ) : (
          <>
            <button className="lx-newlook" onClick={() => L.editLook(null)}>
              {tr("New look")}
            </button>
            <button className="lx-link" onClick={() => setPlanDraft(true)}>
              {tr("Draft looks from the plan")}
            </button>
            {show.looks.length > 0 && <StarterLooks />}
            {!IS_WEB_CLIENT && (
              <button className="lx-link" onClick={() => setLightkey(true)}>
                {tr("Bring in looks from Lightkey")}
              </button>
            )}
          </>
        )}
      </nav>
      {planDraft && <PlanDraft onClose={() => setPlanDraft(false)} />}
      {lightkey && <LightkeyLooks onClose={() => setLightkey(false)} />}
      {theming && (
        <ThemePick
          ids={theming}
          onClose={(msg) => {
            setTheming(null);
            if (msg) {
              setDone(msg);
              setPicking(null);
            }
          }}
        />
      )}

      <section className="lx-build-mid">
        {show.looks.length === 0 && !editingId && <StarterLooks big />}
        <div className="lx-pickbar">
          <span className="lx-muted">{tr("Pick lights")}</span>
          {groupsShown.map((g) => {
            const on = g.fixtureIds.every((id) => selected.includes(id));
            return (
              <button key={g.id} className={`lx-chip big${on ? " on" : ""}`} aria-pressed={on} onClick={() => L.setSelected(on ? selected.filter((s) => !g.fixtureIds.includes(s)) : [...new Set([...selected, ...g.fixtureIds])])}>
                {tr(g.name)}
                <span className="lx-count">{g.fixtureIds.length}</span>
              </button>
            );
          })}
          <button className="lx-chip big" onClick={() => L.setSelected([])} disabled={!selected.length}>
            {tr("None")}
          </button>
        </div>
        <div className="lx-buildmode">
          <div className="lx-seg small" role="group" aria-label={tr("What Build does to the stage")}>
            <button className={L.buildMode === "live" ? "on" : ""} aria-pressed={L.buildMode === "live"} onClick={() => L.setBuildMode("live")}>
              {tr("Live")}
            </button>
            <button className={L.buildMode === "preview" ? "on" : ""} aria-pressed={L.buildMode === "preview"} onClick={() => L.setBuildMode("preview")}>
              {tr("Preview only")}
            </button>
          </div>
          <span className="lx-muted">
            {L.buildMode === "live" ? tr("The stage shows only this look, from black, as it will play.") : tr("The stage isn't touched. This picture shows the look; effects play once it's live.")}
            {autoPreview && tr(" A service is on, so Build started in Preview only.")}
          </span>
        </div>
        <div className={`lx-stage-card${L.buildMode === "preview" ? " preview" : ""}`}>{pickOn === "room" ? <PlanView mode="pick" maxHeight={480} frame={L.previewFrame} /> : <StageView mode="pick" height={480} frame={L.previewFrame} />}</div>
        <div className="lx-row">
          <span className="lx-muted">{selected.length ? tr`${selected.length} lights picked. Changes show on stage as you make them.` : pickOn === "room" ? tr("Tap lights on the plan, or drag across the floor to pick several.") : tr("Pick lights with the buttons above, or tap them on the stage.")}</span>
          {show.fixtures.some((f) => f.plan) && (
            <div className="lx-seg small" role="group" aria-label={tr("Pick lights on")}>
              <button className={pickOn === "stage" ? "on" : ""} aria-pressed={pickOn === "stage"} onClick={() => setPickOn("stage")}>
                {tr("Stage")}
              </button>
              <button className={pickOn === "room" ? "on" : ""} aria-pressed={pickOn === "room"} onClick={() => setPickOn("room")}>
                {tr("Room plan")}
              </button>
            </div>
          )}
        </div>
      </section>

      <aside className="lx-inspector">
        <div className="lx-panel">
          <label className="lx-cap" htmlFor="lx-name">
            {tr("Look name")}
          </label>
          <input id="lx-name" className="lx-input big" placeholder={tr("Worship, warm")} value={name} onChange={(e) => setName(e.target.value)} />
          <DescribeLook
            onDraft={(r) => {
              setName(r.name);
              setCategory(r.category);
              setFade(r.fade);
              if (r.trigger.kind !== "tap") setTrigger(r.trigger);
              L.loadDraft(r.values, r.effects);
            }}
          />
          {!selected.length && (
            <div className="lx-pickhint">
              <span className="lx-muted">{Object.keys(programmer).length ? tr`This look uses ${Object.keys(programmer).length} lights, marked on the stage. Pick some to change them.` : tr("Pick lights on the stage, or tap a group above, then choose what they do.")}</span>
              {Object.keys(programmer).length > 0 && (
                <button className="lx-chip" onClick={() => L.setSelected(Object.keys(programmer))}>
                  {tr("Pick the lights in this look")}
                </button>
              )}
            </div>
          )}
          <div className="lx-tabs4" role="tablist">
            {(["Colour", "Brightness", "Move", "Beam", "Effect"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {tr(t)}
              </button>
            ))}
          </div>
          {tab === "Colour" && (
            <div className="lx-swatches">
              {SWATCHES.map(([n, [r, g, b]]) => {
                const on = first?.color && first.color.r === r && first.color.g === g && first.color.b === b;
                return <button key={n} aria-label={n} title={n} disabled={!selected.length} className={on ? "on" : ""} style={{ background: `rgb(${r},${g},${b})` }} onClick={() => L.setForSelected({ color: { r, g, b }, intensity: first?.intensity ?? 1 })} />;
              })}
              <label className="lx-anycolour" title={tr("Any colour")}>
                <input
                  type="color"
                  disabled={!selected.length}
                  aria-label={tr("Any colour")}
                  onChange={(e) => {
                    const h = e.target.value;
                    L.setForSelected({ color: { r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) }, intensity: first?.intensity ?? 1 });
                  }}
                />
              </label>
            </div>
          )}
          {tab === "Brightness" && (
            <>
              <span className="lx-huge">{Math.round(level * 100)}%</span>
              <input type="range" min={0} max={100} value={Math.round(level * 100)} disabled={!selected.length} aria-label={tr("Brightness of the picked lights")} onChange={(e) => L.setForSelected({ intensity: Number(e.target.value) / 100 })} />
              <div className="lx-quick">
                {[[tr("Off"), 0], [tr("Half"), 0.5], ["80%", 0.8], [tr("Full"), 1]].map(([n, v]) => (
                  <button key={n} disabled={!selected.length} onClick={() => L.setForSelected({ intensity: v as number })}>
                    {n}
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === "Effect" && (
            <EffectPanel selFx={selFx} active={activeFx} setActive={setActiveFx} />
          )}
          {tab === "Move" && (canMove ? <MovePanel selFx={selFx} /> : <p className="lx-muted">{tr("Pick some moving lights to point them.")}</p>)}
          {tab === "Beam" && <BeamPanel selFx={selFx} />}
        </div>

        <div className="lx-panel">
          <span className="lx-cap">{tr("When it plays")}</span>
          <div className="lx-row">
            <span>{tr("Fade")}</span>
            <span className="lx-stepper">
              <button aria-label={tr("Shorter fade")} onClick={() => setFade(Math.max(0, +(fade - (fade > 2 ? 1 : 0.5)).toFixed(1)))}>
                −
              </button>
              <span className="lx-num">{fade} s</span>
              <button aria-label={tr("Longer fade")} onClick={() => setFade(+(fade + (fade >= 2 ? 1 : 0.5)).toFixed(1))}>
                +
              </button>
            </span>
          </div>
          <div className="lx-row">
            <label htmlFor="lx-cat">{tr("Shows under")}</label>
            <select id="lx-cat" className="lx-select" value={category} onChange={(e) => setCategory(e.target.value as LookCategory)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{tr(c)}</option>
              ))}
            </select>
          </div>
          <div className="lx-row">
            <label htmlFor="lx-trig">{tr("Plays on")}</label>
            <select
              id="lx-trig"
              className="lx-select"
              value={trigger.kind === "pco" ? `pco:${trigger.title}` : trigger.kind === "pro" ? "pro" : trigger.kind === "group" ? `group:${trigger.name}` : "tap"}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "tap") setTrigger({ kind: "tap" });
                else if (v.startsWith("group:")) setTrigger({ kind: "group", name: v.slice(6) });
                else if (v === "pro-now" && pro && proSlide !== null) setTrigger({ kind: "pro", presentation: pro, slide: proSlide, ...(proSlides[proSlide]?.text ? { text: proSlides[proSlide].text } : {}) });
                else if (v === "pro-pick") setPickSlide(true);
                else if (v.startsWith("pco:")) setTrigger({ kind: "pco", title: v.slice(4) });
              }}
            >
              <option value="tap">{tr("Only when someone taps it")}</option>
              {trigger.kind === "pro" && <option value="pro">Pro: {trigger.presentation}{tr(", slide ")}{trigger.slide + 1}</option>}
              {pro && proSlide !== null && <option value="pro-now">{tr("Pro slide showing now: ")}{pro}{tr(", slide ")}{proSlide + 1}</option>}
              {pro && proSlides.length > 0 && <option value="pro-pick">{tr("Pick a slide in ")}{pro}...</option>}
              <optgroup label={tr("Every song, when ProPresenter reaches")}>
                {[...new Set([...COMMON_GROUPS, ...(trigger.kind === "group" ? [trigger.name] : []), ...(liveGroupName ? [liveGroupName.replace(/\s*[0-9]+$/, "")] : [])])].map((g) => (
                  <option key={g} value={`group:${g}`}>
                    {g}
                  </option>
                ))}
              </optgroup>
              {pco.items
                .filter((i) => i.type !== "header")
                .map((i) => (
                  <option key={i.id} value={`pco:${i.title}`}>
                    {tr("Plan item: ")}{i.title}
                  </option>
                ))}
            </select>
          </div>
          {pickSlide && pro && (
            <div className="lx-slide-pick" role="list" aria-label={tr`Slides in ${pro}`}>
              <div className="lx-row">
                <span className="lx-cap">{tr("Slides in ")}{pro}</span>
                <button className="lx-link" onClick={() => setPickSlide(false)}>
                  {tr("Done")}
                </button>
              </div>
              {proSlides.map((sl, n) => {
                const on = trigger.kind === "pro" && trigger.presentation === pro && trigger.slide === n;
                return (
                  <button
                    key={n}
                    role="listitem"
                    className={`lx-slide-row${on ? " on" : ""}${proSlide === n ? " live" : ""}`}
                    onClick={() => {
                      setTrigger({ kind: "pro", presentation: pro, slide: n, ...(sl.text ? { text: sl.text } : {}) });
                      setPickSlide(false);
                    }}
                  >
                    <span className="lx-num">{n + 1}</span>
                    <span className="lx-slide-group" style={sl.color ? { color: sl.color } : undefined}>
                      {sl.group.trim() || tr("No group")}
                    </span>
                    <span className="lx-slide-text">{sl.text || (sl.notes ? tr`Notes: ${sl.notes.replace(/\s+/g, " ").slice(0, 60)}` : tr("No words"))}</span>
                    {proSlide === n && <span className="lx-muted">{tr("showing")}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <span className="lx-muted">
            {tr("Or type ")}<b>lights: {name.trim() || tr("the look's name")}</b>{tr(" in a slide's notes in ProPresenter. That slide plays this look, whatever the file is called and wherever the slide moves.")}
          </span>
          <div className="lx-row">
            <label htmlFor="lx-then">{tr("Then")}</label>
            <span className="lx-then">
              <select
                id="lx-then"
                className="lx-select"
                value={!then ? "stay" : then.lookId ?? "next"}
                onChange={(e) => {
                  const v = e.target.value;
                  setThen(v === "stay" ? undefined : { after: then?.after ?? 10, lookId: v === "next" ? null : v });
                }}
              >
                <option value="stay">{tr("Stay on this look")}</option>
                <option value="next">{tr("Play the next look")}</option>
                {show.looks
                  .filter((l) => l.id !== editingId)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {tr("Play ")}{l.name}
                    </option>
                  ))}
              </select>
              {then && (
                <label className="lx-muted">
                  {tr("after")}
                  <input className="lx-input tiny" type="number" min={1} max={3600} aria-label={tr("Seconds before the next look")} value={then.after} onChange={(e) => setThen({ ...then, after: Math.max(1, Math.min(3600, Number(e.target.value) || 1)) })} />s
                </label>
              )}
            </span>
          </div>
          <CuesEditor lookId={editingId} cues={cues} setCues={setCues} clock={cueClock} setClock={setCueClock} />
          <div className="lx-row">
            <span>{tr("MIDI note")}</span>
            <MidiLearnRow target={editingId ? `look:${editingId}` : null} current={editing?.midi} onClear={() => editingId && L.updateShow((sh) => ({ ...sh, looks: sh.looks.map((l) => (l.id === editingId ? (({ midi: _m, ...rest }) => rest)(l) : l)) }))} />
          </div>
          {show.screen.source && (
            <label className="lx-row lx-check">
              <input type="checkbox" checked={ownColours} onChange={(e) => setOwnColours(e.target.checked)} />
              <span>{tr("Keep this look's own colours when the stage follows the screens")}</span>
            </label>
          )}
        </div>

        {note && <p className="lx-muted">{note}</p>}
        <div className="lx-save">
          <button className="lx-btn" onClick={() => L.cancelEdit()}>
            {editing ? tr("Close") : tr("Cancel")}
          </button>
          <button
            className="lx-btn primary"
            disabled={!editingId && !Object.keys(programmer).length && !L.editEffects.length}
            onClick={() => {
              const l = L.saveLook({ name: name.trim() || tr("New look"), category, fade, trigger, then, cues: [...cues].sort((a, b) => a.at - b.at), cueClock, ownColours });
              if (l) setNote(tr`Saved ${l.name}.`);
            }}
          >
            {tr("Save look")}
          </button>
        </div>
        {editing && <DeleteLook look={editing} />}
      </aside>
    </div>
  );
}

function MovePanel({ selFx }: { selFx: PatchedFixture[] }) {
  const L = useLighting();
  const movers = selFx.filter((f) => moves(f)).sort((a, b) => a.x - b.x);
  const ids = movers.map((f) => f.id);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  // Where each light points now, in the room's angles.
  const aimOf = (f: PatchedFixture) => {
    const v = resolveAim(L.programmer[f.id] ?? {}, f.id, L.show.aims);
    return v.pan !== undefined && v.tilt !== undefined ? dmxToAim(f.mount, { pan: v.pan, tilt: v.tilt }) : { yaw: 0, tilt: 0 };
  };
  const pointTo = (f: PatchedFixture, a: { yaw: number; tilt: number }) => L.setFor([f.id], { ...visible(f), ...aimToDmx(f.mount, { yaw: a.yaw, tilt: Math.max(-130, Math.min(130, a.tilt)) }), aim: undefined });
  // "Keep their spread": the pad moves every light by the same amount
  // from where it was, instead of sending them all to one spot.
  const [spread, setSpread] = useState(false);
  const nudge = (f: PatchedFixture, e: React.MouseEvent, dYaw: number, dTilt: number) => {
    const k = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    const a = aimOf(f);
    pointTo(f, { yaw: a.yaw + dYaw * k, tilt: a.tilt + dTilt * k });
  };
  // Moving a light you can't see is no use: one with no colour yet comes up
  // open white, like Find it.
  const visible = (f: PatchedFixture) => {
    const v = L.programmer[f.id];
    return { intensity: v?.intensity ?? 1, ...(v?.color ? {} : { color: { r: 255, g: 255, b: 255 } }) };
  };
  const usedBy = (aimId: string) => ids.filter((id) => L.programmer[id]?.aim === aimId).length;
  return (
    <>
      <div className="lx-moves">
        {MOVE_PRESETS.map((p) => (
          <button key={p.name} onClick={() => movers.forEach((f, i) => L.setFor([f.id], { ...visible(f), ...aimToDmx(f.mount, p.at(i, movers.length)), aim: undefined }))}>
            {p.name}
          </button>
        ))}
      </div>
      <span className="lx-cap">{tr("Point by hand")}</span>
      <AimDial movers={movers} aimOf={aimOf} onAim={pointTo} spread={spread} />

      {movers.length > 1 && (
        <label className="lx-check">
          <input type="checkbox" checked={spread} onChange={(e) => setSpread(e.target.checked)} />{tr(" Keep their spread: dragging moves them all by the same amount")}
        </label>
      )}

      <span className="lx-cap">{tr("Each light")}</span>
      <div className="lx-fine-list">
        {movers.map((f) => {
          const a = aimOf(f);
          return (
            <div key={f.id} className="lx-fine-row">
              <span className="lx-fine-name">{f.name}</span>
              <span className="lx-fine">
                <button aria-label={tr`${f.name} left`} onClick={(e) => nudge(f, e, -1, 0)}>
                  ◀
                </button>
                <span className="lx-num" title={tr("Across, degrees")}>
                  {a.yaw.toFixed(1)}°
                </span>
                <button aria-label={tr`${f.name} right`} onClick={(e) => nudge(f, e, 1, 0)}>
                  ▶
                </button>
              </span>
              <span className="lx-fine">
                <button aria-label={tr`${f.name} back toward straight down`} onClick={(e) => nudge(f, e, 0, -1)}>
                  ▲
                </button>
                <span className="lx-num" title={tr("Out into the room, degrees")}>
                  {a.tilt.toFixed(1)}°
                </span>
                <button aria-label={tr`${f.name} further into the room`} onClick={(e) => nudge(f, e, 0, 1)}>
                  ▼
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <span className="lx-muted">{tr("One degree a click. Shift moves ten, Option a tenth of a degree.")}</span>

      <span className="lx-cap">{tr("Aim points")}</span>
      {L.show.aims.length === 0 && <p className="lx-muted">{tr("Point the lights somewhere you'll use again, like the pulpit, then save it here. Looks use it by name, so re-aiming it later moves every look at once.")}</p>}
      <div className="lx-aims">
        {L.show.aims.map((a) => {
          const n = usedBy(a.id);
          const covers = ids.filter((id) => a.positions[id]).length;
          return (
            <div key={a.id} className={`lx-aim${n ? " on" : ""}`}>
              <button className="lx-aim-use" disabled={!covers} title={covers ? "" : tr("None of the picked lights know this aim point")} onClick={() => L.setFor(ids.filter((id) => a.positions[id]), { aim: a.id })}>
                {a.name}
                <span className="lx-muted">{covers === ids.length ? tr`${covers} lights` : tr`${covers} of ${ids.length}`}</span>
              </button>
              <button
                className="lx-x small"
                title={tr("Re-aim to where the picked lights point now")}
                aria-label={tr`Re-aim ${a.name}`}
                onClick={() => {
                  L.reaim(a.id, ids);
                  setMsg(tr`${a.name} re-aimed. Every look using it follows.`);
                }}
              >
                ⟳
              </button>
              <button
                className="lx-x small"
                aria-label={tr`Delete ${a.name}`}
                onClick={async () => {
                  if (await askConfirm(tr`Delete the aim point ${a.name}? Looks using it stay pointed where it was.`, tr("Delete"))) L.deleteAim(a.id);
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div className="lx-row">
        <input className="lx-input" placeholder={tr("Pulpit, Band, Choir")} aria-label={tr("New aim point name")} value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className="lx-btn"
          onClick={() => {
            const a = L.teachAim(name || tr("Aim point"), ids);
            setMsg(a ? tr`Saved ${a.name} for ${Object.keys(a.positions).length} lights.` : tr("Point the lights first, with a button or the pad."));
            if (a) setName("");
          }}
        >
          {tr("Save aim point")}
        </button>
      </div>
      {msg && <p className="lx-muted">{msg}</p>}
    </>
  );
}

/** Beam: zoom, focus, iris, frost, gobos and prism, for whichever picked
 *  lights have them. Wheels show their slots by name when every picked
 *  light shares the same wheel. */
const BEAM: { attr: import("../lib/lighting/types").Attr; name: string }[] = [
  { attr: "zoom", name: "Zoom" },
  { attr: "focus", name: tr("Focus") },
  { attr: "iris", name: "Iris" },
  { attr: "frost", name: "Frost" },
  { attr: "gobo", name: "Gobo" },
  { attr: "goboRotate", name: tr("Gobo spin") },
  { attr: "gobo2", name: tr("Second gobo") },
  { attr: "prism", name: tr("Prism") },
  { attr: "prismRotate", name: tr("Prism spin") },
];

function BeamPanel({ selFx }: { selFx: PatchedFixture[] }) {
  const L = useLighting();
  if (!selFx.length) return <p className="lx-muted">{tr("Pick some lights first.")}</p>;
  const idxOf = (f: PatchedFixture, attr: string) => modeOf(f)?.channels.findIndex((c) => c.attr === attr) ?? -1;
  const rows = BEAM.map((b) => ({ ...b, fx: selFx.filter((f) => idxOf(f, b.attr) >= 0) })).filter((r) => r.fx.length > 0);
  if (!rows.length) return <p className="lx-muted">{tr("None of the picked lights have zoom, focus, gobos or a prism.")}</p>;
  const valueOf = (f: PatchedFixture, attr: string) => {
    const i = idxOf(f, attr);
    return L.programmer[f.id]?.raw?.[i + 1] ?? modeOf(f)?.channels[i]?.default ?? 0;
  };
  const setAttr = (fx: PatchedFixture[], attr: string, v: number) => {
    for (const f of fx) L.setFor([f.id], { intensity: L.programmer[f.id]?.intensity ?? 1, raw: { [idxOf(f, attr) + 1]: Math.round(v) } });
  };
  return (
    <div className="lx-beam-panel">
      {rows.map((r) => {
        const f0 = r.fx[0];
        const caps = modeOf(f0)?.channels[idxOf(f0, r.attr)]?.capabilities ?? [];
        const same = r.fx.every((f) => f.profileId === f0.profileId && f.mode === f0.mode);
        const v = valueOf(f0, r.attr);
        const wheel = same && caps.length > 1 && caps.length <= 40 && ["gobo", "gobo2", "prism"].includes(r.attr);
        return (
          <div key={r.attr} className="lx-beam-row">
            <div className="lx-row">
              <span className="lx-strong">{r.name}</span>
              <span className="lx-muted">{r.fx.length === selFx.length ? "" : tr`${r.fx.length} of ${selFx.length} lights`}</span>
            </div>
            {wheel ? (
              <div className="lx-slots">
                {caps.map((c) => {
                  const on = v >= c.from && v <= c.to;
                  return (
                    <button key={`${c.from}-${c.label}`} className={on ? "on" : ""} title={c.label} onClick={() => setAttr(r.fx, r.attr, (c.from + c.to) / 2)}>
                      {c.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="lx-row">
                <input type="range" min={0} max={255} value={v} aria-label={r.name} onChange={(e) => setAttr(r.fx, r.attr, Number(e.target.value))} />
                <span className="lx-num">{Math.round((v / 255) * 100)}%</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EffectPanel({ selFx, active, setActive }: { selFx: import("../lib/lighting/types").PatchedFixture[]; active: string | null; setActive: (id: string | null) => void }) {
  const L = useLighting();
  const fx = L.editEffects;
  const anyMover = selFx.some((f) => moves(f));
  const anyRgb = selFx.some((f) => modeOf(f)?.channels.some((c) => c.attr === "red"));
  const cur = fx.find((e) => e.id === active) ?? fx[fx.length - 1];
  const names = Object.fromEntries(EFFECTS.map((e) => [e.kind, e.name]));
  const update = (id: string, patch: Partial<LookEffect>) => L.setEditEffects(fx.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const pickedIn = selFx.filter((f) => fx.some((e) => e.fixtureIds.includes(f.id))).map((f) => f.id);
  return (
    <>
      <div className="lx-fx-grid">
        {EFFECTS.map((e) => {
          const ok = selFx.length > 0 && (!e.moving || anyMover) && (!e.colour || anyRgb);
          return (
            <button
              key={e.kind}
              disabled={!ok}
              title={e.what}
              onClick={() => {
                const ids = selFx.filter((f) => (!e.moving || moves(f)) && (!e.colour || modeOf(f)?.channels.some((c) => c.attr === "red"))).map((f) => f.id);
                // Same lights again: change that effect rather than stack another.
                const same = fx.find((x) => x.fixtureIds.length === ids.length && x.fixtureIds.every((id) => ids.includes(id)));
                const next = same ? { ...newEffect(e.kind, ids), id: same.id, bpm: same.bpm } : newEffect(e.kind, ids);
                L.setEditEffects(same ? fx.map((x) => (x.id === same.id ? next : x)) : [...fx, next]);
                setActive(next.id);
              }}
            >
              <span className="lx-strong">{e.name}</span>
              <span className="lx-muted">{e.what}</span>
            </button>
          );
        })}
      </div>
      {!selFx.length && <p className="lx-muted">{tr("Pick lights first, then an effect for them.")}</p>}
      {fx.length > 0 && (
        <div className="lx-fx-list">
          <div className="lx-row">
            <span className="lx-cap">{tr("Effects in this look")}</span>
            {pickedIn.length > 0 && (
              <button className="lx-link" onClick={() => L.setEditEffects(withoutLights(fx, pickedIn))}>
                {pickedIn.length === 1 ? tr("Take the picked light out") : tr`Take the ${pickedIn.length} picked lights out`}
              </button>
            )}
            {fx.length > 1 && (
              <button className="lx-link danger" onClick={() => L.setEditEffects([])}>
                {tr("Remove all")}
              </button>
            )}
          </div>
          {fx.map((e) => (
            <div key={e.id} className={`lx-fx-row${cur?.id === e.id ? " on" : ""}`}>
              <button className="lx-fx-pick" onClick={() => setActive(e.id)}>
                {names[e.kind]} <span className="lx-muted">· {e.fixtureIds.length}{tr(" lights")}</span>
              </button>
              <button className="lx-link danger lx-fx-remove" aria-label={tr`Remove ${names[e.kind]}`} onClick={() => L.setEditEffects(fx.filter((x) => x.id !== e.id))}>
                {tr("Remove")}
              </button>
            </div>
          ))}
        </div>
      )}
      {cur && (
        <div className="lx-fx-settings">
          <div className="lx-row">
            <span>{tr("Speed")}</span>
            <span className="lx-seg-sm">
              <button className={cur.bpm === null ? "on" : ""} aria-pressed={cur.bpm === null} onClick={() => update(cur.id, { bpm: null })}>
                {tr("Song tempo")}
              </button>
              <button className={cur.bpm !== null ? "on" : ""} aria-pressed={cur.bpm !== null} onClick={() => update(cur.id, { bpm: cur.bpm ?? L.tempo.bpm })}>
                {tr("Set")}
              </button>
            </span>
          </div>
          {cur.bpm !== null && (
            <div className="lx-slider">
              <label htmlFor="lx-bpm">
                {tr("Beats a minute ")}<span className="lx-num">{cur.bpm}</span>
              </label>
              <input id="lx-bpm" type="range" min={30} max={200} value={cur.bpm} onChange={(e) => update(cur.id, { bpm: Number(e.target.value) })} />
            </div>
          )}
          <div className="lx-row">
            <label htmlFor="lx-beats">{tr("One cycle takes")}</label>
            <select id="lx-beats" className="lx-select" value={cur.beats} onChange={(e) => update(cur.id, { beats: Number(e.target.value) })}>
              {[1, 2, 4, 8, 16, 32].map((b) => (
                <option key={b} value={b}>
                  {b === 1 ? tr("1 beat") : tr`${b} beats`}
                </option>
              ))}
            </select>
          </div>
          {(() => {
            const bpm = cur.bpm ?? L.tempo.bpm;
            const paced = paceBeats(cur.kind, cur.beats, bpm);
            return paced !== cur.beats ? (
              <span className="lx-muted">
                {tr("At ")}{bpm}{tr(" beats a minute that's too quick for moving lights, so it takes ")}{paced}{tr(" beats (")}{Math.round((paced * 60) / bpm)}{tr(" seconds) and stays on the beat.")}
              </span>
            ) : null;
          })()}
          <div className="lx-slider">
            <label htmlFor="lx-size">
              {tr("How strong ")}<span className="lx-num">{Math.round(cur.size * 100)}%</span>
            </label>
            <input id="lx-size" type="range" min={0} max={100} value={Math.round(cur.size * 100)} onChange={(e) => update(cur.id, { size: Number(e.target.value) / 100 })} />
          </div>
          <div className="lx-slider">
            <label htmlFor="lx-spread">
              {cur.spread < 0.05 ? tr("All together") : tr("Spread across the lights")} <span className="lx-num">{Math.round(cur.spread * 100)}%</span>
            </label>
            <input id="lx-spread" type="range" min={0} max={100} value={Math.round(cur.spread * 100)} onChange={(e) => update(cur.id, { spread: Number(e.target.value) / 100 })} />
          </div>
        </div>
      )}
    </>
  );
}

/* ----------------------------------------------------- Setup: movers */

const FACINGS = [
  { name: tr("Room"), turn: 0 },
  { name: tr("Left"), turn: -90 },
  { name: tr("Right"), turn: 90 },
  { name: tr("Back"), turn: 180 },
];

function MoversPanel() {
  const L = useLighting();
  const movers = L.show.fixtures.filter((f) => moves(f)).sort((a, b) => a.y - b.y || a.x - b.x);
  const [found, setFound] = useState<string | null>(null);
  const all = movers.map((f) => f.id);
  // Leaving Setup takes a light being found back off the stage.
  useEffect(() => () => L.cancelEdit(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const m = (f: PatchedFixture) => mountOfFx(f);
  const find = (f: PatchedFixture) => {
    // Straight down, open white, full: the one that lights is this one.
    setFound(f.id);
    L.setFor([f.id], { ...aimToDmx(f.mount, { yaw: 0, tilt: 0 }), intensity: 1, color: { r: 255, g: 255, b: 255 }, aim: undefined });
  };
  return (
    <section className="lx-panel">
      <div className="lx-setup-head">
        <div>
          <div className="lx-h1">{tr("Moving lights")}</div>
          <div className="lx-muted">{tr("How each one is hung, so pointing comes out right. Find it lights one straight down so you can check.")}</div>
        </div>
        <div className="lx-actions">
          <button className="lx-btn" onClick={() => L.setMount(all, { hang: "truss", facing: "audience" })}>
            {tr("All hanging, facing the room")}
          </button>
          {found && (
            <button
              className="lx-btn"
              onClick={() => {
                L.setFor([found], { intensity: 0 });
                setFound(null);
                L.cancelEdit();
              }}
            >
              {tr("Done checking")}
            </button>
          )}
        </div>
      </div>
      <div className="lx-movers" role="table" aria-label={tr("Moving lights")}>
        <div className="lx-mover head" role="row">
          <span>{tr("Light", "lighting")}</span>
          <span>{tr("Hung")}</span>
          <span>{tr("Front faces")}</span>
          <span>{tr("Flip")}</span>
          <span>{tr("Range")}</span>
          <span />
        </div>
        {movers.map((f) => {
          const t = turnOf(f.mount);
          return (
            <div key={f.id} className={`lx-mover${found === f.id ? " on" : ""}`} role="row">
              <span className="lx-mover-name">
                <span className="lx-strong">{f.name}</span>
                <span className="lx-muted">{profileOf(f)?.model}</span>
              </span>
              <span className="lx-seg-sm" role="group" aria-label={tr`How ${f.name} is hung`}>
                {(["truss", "floor"] as const).map((h) => (
                  <button key={h} className={m(f).hang === h ? "on" : ""} aria-pressed={m(f).hang === h} onClick={() => L.setMount([f.id], { hang: h })}>
                    {h === "truss" ? tr("Hanging") : tr("Floor")}
                  </button>
                ))}
              </span>
              <span className="lx-seg-sm" role="group" aria-label={tr`Which way ${f.name}'s front faces`}>
                {FACINGS.map((d) => (
                  <button key={d.name} className={Math.abs(((t - d.turn + 540) % 360) - 180) < 1 ? "on" : ""} aria-pressed={Math.abs(((t - d.turn + 540) % 360) - 180) < 1} onClick={() => L.setTurn([f.id], d.turn)}>
                    {d.name}
                  </button>
                ))}
              </span>
              <span className="lx-seg-sm" role="group" aria-label={tr`Flip ${f.name}`}>
                <button className={m(f).flipPan ? "on" : ""} aria-pressed={m(f).flipPan} onClick={() => L.setMount([f.id], { flipPan: !m(f).flipPan })}>
                  Pan
                </button>
                <button className={m(f).flipTilt ? "on" : ""} aria-pressed={m(f).flipTilt} onClick={() => L.setMount([f.id], { flipTilt: !m(f).flipTilt })}>
                  Tilt
                </button>
              </span>
              <span className="lx-range">
                <input className="lx-input tiny" inputMode="numeric" aria-label={tr`${f.name} pan range in degrees`} value={m(f).panRange} onChange={(e) => L.setMount([f.id], { panRange: Math.max(90, Number(e.target.value.replace(/\D/g, "")) || 540) })} />
                <span className="lx-muted">°</span>
                <input className="lx-input tiny" inputMode="numeric" aria-label={tr`${f.name} tilt range in degrees`} value={m(f).tiltRange} onChange={(e) => L.setMount([f.id], { tiltRange: Math.max(90, Number(e.target.value.replace(/\D/g, "")) || 270) })} />
                <span className="lx-muted">°</span>
              </span>
              <button className={`lx-chip${found === f.id ? " on" : ""}`} onClick={() => find(f)}>
                {tr("Find it")}
              </button>
            </div>
          );
        })}
      </div>
      <p className="lx-muted">{tr("Range is the pan and tilt travel from the light's manual, most often 540° and 270°. If a light still goes the wrong way, flip it.")}</p>
    </section>
  );
}

/* ----------------------------------------------------------------- Setup */

const SETUP_PARTS = [
  { id: "walk", name: tr("Setup walk") },
  { id: "lights", name: tr("Lights") },
  { id: "patch", name: "Patch" },
  { id: "room", name: tr("Room plan") },
  { id: "connect", name: tr("Connections") },
  { id: "schedule", name: tr("Schedule") },
  { id: "lock", name: tr("Lock", "lighting") },
  { id: "backup", name: tr("Backup") },
] as const;
type SetupPart = (typeof SETUP_PARTS)[number]["id"];

function Setup() {
  const L = useLighting();
  const { show } = L;
  const [part, setPart] = useState<SetupPart>(() => {
    try {
      const saved = localStorage.getItem("lx-setup-part") as SetupPart | null;
      if (saved && SETUP_PARTS.some((p) => p.id === saved)) return saved;
    } catch {
      /* private window */
    }
    return !show.fixtures.length ? "walk" : "lights";
  });
  const pickPart = (p: SetupPart) => {
    setPart(p);
    try {
      localStorage.setItem("lx-setup-part", p);
    } catch {
      /* private window */
    }
  };
  const [problems, setProblems] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const [unknown, setUnknown] = useState<UnknownType[]>([]);

  const types = new Map<string, { key: string; model: string; maker: string; mode: string; count: number; kind: string; ids: string[]; names: string[] }>();
  for (const f of show.fixtures) {
    const p = profileOf(f);
    const key = `${f.profileId}|${f.mode}`;
    const t = types.get(key) ?? { key, model: p?.model ?? f.profileId, maker: p?.maker ?? "", mode: f.mode, count: 0, kind: moves(f) ? "mover" : kindOf(f), ids: [], names: [] };
    t.count++;
    t.ids.push(f.id);
    t.names.push(f.name);
    types.set(key, t);
  }
  const [retype, setRetype] = useState<{ key: string; ids: string[]; name: string } | null>(null);
  const used = show.fixtures.reduce((n, f) => n + (modeOf(f)?.channels.length ?? 0), 0);

  return (
    <div className="lx-setup-wrap">
      <div className="lx-setup-top">
        <nav className="lx-seg lx-setup-tabs" aria-label={tr("Setup sections")}>
          {SETUP_PARTS.map((p) => (
            <button key={p.id} className={part === p.id ? "on" : ""} aria-pressed={part === p.id} onClick={() => pickPart(p.id)}>
              {p.name}
            </button>
          ))}
        </nav>
        {L.undoLabel && (
          <button className="lx-link" onClick={L.undo}>
            {tr("Undo ")}{L.undoLabel}
          </button>
        )}
      </div>
      {part === "walk" && <SetupFlow onFinish={() => pickPart("patch")} />}
      {part === "patch" &&
        (show.fixtures.length ? (
          <PatchMap />
        ) : (
          <p className="lx-empty">{tr("Add your lights first, in Lights or the setup walk. Then every address shows here.")}</p>
        ))}
      {part === "lights" && (
        <div className="lx-setup-col">
        <section className="lx-panel">
          <div className="lx-setup-head">
            <div>
              <div className="lx-h1">{tr("Your rig")}</div>
              <div className="lx-muted">
                {show.fixtures.length}{tr(" lights ·")}{" "}
                {(() => {
                  const us = [...new Set(show.fixtures.map((f) => f.universe || 1))].sort((a, b) => a - b);
                  if (us.length <= 1) return tr`${used} of 512 channels used`;
                  return us.map((u) => tr`universe ${u}: ${show.fixtures.filter((f) => (f.universe || 1) === u).reduce((n, f) => n + (modeOf(f)?.channels.length ?? 0), 0)} of 512`).join(" · ");
                })()}
              </div>
            </div>
            <div className="lx-actions">
              <button className={`lx-btn${adding ? " primary" : ""}`} aria-pressed={adding} onClick={() => setAdding(!adding)}>
                {adding ? tr("Done adding") : tr("Add lights")}
              </button>
              <ImportRig
                primary
                label={tr("Import a file")}
                onDone={(r) => {
                  setNote(r.note);
                  setProblems(r.problems);
                  setUnknown(r.unknown);
                }}
              />
            </div>
          </div>
          {retype && (
            <AddLights
              key={retype.key}
              replace={{ ids: retype.ids, name: retype.name }}
              onDone={(m) => {
                setNote(m);
                setRetype(null);
              }}
            />
          )}
          {adding && (
            <AddLights
              onDone={(m) => {
                setNote(m);
                setAdding(false);
              }}
            />
          )}
          {note && (
            <div className="lx-notice">
              <span>{note}</span>
              <button className="lx-link" onClick={() => setNote("")}>
                {tr("Done")}
              </button>
            </div>
          )}
          <UnknownNotice unknown={unknown} setUnknown={setUnknown} onNote={setNote} />
          {
            <div className="lx-types">
              {[...types.values()]
                .sort((a, b) => b.count - a.count)
                .map((t) => (
                  <div key={t.model + t.mode} className="lx-type">
                    <span className={`lx-type-icon k-${t.kind}`}>
                      <span />
                    </span>
                    <span className="lx-type-text">
                      <span className="lx-strong">{t.model}</span>
                      <span className="lx-muted">
                        {t.maker} · {t.mode}
                      </span>
                    </span>
                    <span className="lx-type-end">
                      <span className="lx-num big">{t.count}</span>
                      <button className="lx-link" onClick={() => setRetype(retype?.key === t.key ? null : { key: t.key, ids: t.ids, name: t.count === 1 ? t.names[0] : tr`the ${t.count} ${t.model}` })}>
                        {tr("Change")}
                      </button>
                    </span>
                  </div>
                ))}
              {show.fixtures.length === 0 && !adding && <p className="lx-empty">{tr("Add your lights by searching for them, or import a Vista 3 show or a patch list (the tab or comma separated list most lighting apps export).")}</p>}
            </div>
          }
          {show.moved.length > 0 && (
            <div className="lx-notice">
              <span>
                {show.moved.length === 1 ? tr("1 light") : tr`${show.moved.length} lights`}{tr(" moved to fit on one DMX box. Set their addresses to match:")}{" "}
                {show.moved.map((m) => tr`${m.name} to ${m.to.replace("1.", "")}`).join(", ")}.
              </span>
              <button className="lx-link" onClick={() => L.updateShow((s) => ({ ...s, moved: [] }))}>
                {tr("Done")}
              </button>
            </div>
          )}
          {problems.length > 0 && (
            <ul className="lx-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </section>
        {show.fixtures.some((f) => moves(f)) && <MoversPanel />}
        {show.fixtures.length > 0 && <SetColoursPanel />}
        {show.fixtures.length > 0 && <TestLights />}
        </div>
      )}
      {part === "room" &&
        (show.fixtures.length ? (
        <section className="lx-panel lx-room-panel">
          <div>
            <div className="lx-h1">{tr("Room plan")}</div>
            <div className="lx-muted">
              {show.fixtures.filter((f) => f.plan).length}{tr(" of ")}{show.fixtures.length}{tr(" lights placed · the stage view and Build follow this plan")}
            </div>
          </div>
          <RoomEditor />
        </section>
        ) : (
          <p className="lx-empty">{tr("Add your lights first, in Lights. Then lay them out here where they really hang.")}</p>
        ))}
      {part === "connect" && (
        <div className="lx-setup-narrow">
          <OutputsPanel />
          <ControlsPanel />
          <FadersPanel />
          <ScreensPanel />
          <TempoPanel />
        <section className="lx-panel">
          <div className="lx-row">
            <span>
              <span className="lx-strong">{tr("Lights go dark when ProDeck quits")}</span>
              <span className="lx-muted">{show.quitDark ? tr("Quitting turns every light off, then hands the DMX line back so another desk or app can run the lights. Moving lights stay where they point.") : tr("Quitting hands the DMX line back without turning the lights off first.")}</span>
            </span>
            <button role="switch" aria-checked={show.quitDark} aria-label={tr("Lights go dark when ProDeck quits")} className={`lx-switch small${show.quitDark ? " on" : ""}`} onClick={() => L.updateShow((s) => ({ ...s, quitDark: !s.quitDark }))}>
              <span />
            </button>
          </div>
        </section>
        </div>
      )}
      {part === "schedule" && (
        <div className="lx-setup-narrow">
          <SchedulePanel />
          <HazerTankPanel />
        </div>
      )}
      {part === "backup" && (
        <div className="lx-setup-narrow">
          <BackupPanel />
        </div>
      )}
      {part === "lock" && (
        <div className="lx-setup-narrow">
          <LockPanel />
        </div>
      )}
    </div>
  );
}
