// Lighting on the Dashboard: the same controls as Lighting, Run, as tiles.
// On the booth they drive the lighting directly. On a phone or another
// computer (the browser build) GO, the looks and the hold buttons ask the
// booth the way a Stream Deck key does, and the booth checks the person may;
// the rest needs the booth's own screen and says so.

import { useEffect, useRef, useState } from "react";
import { useLighting } from "../lightingStore";
import { IS_WEB, lightingDeck, lightingDeckState, type LightingDeckState } from "../lib/tauri";
import { CATEGORIES, lookOutline, nextLook, prevLook, type LookCategory } from "../lib/lighting/show";
import { Fader, HoldButton, lookPreview, triggerText } from "../pages/lighting/controls";
import { RunPlan } from "../pages/lighting/RunPlan";
import { ServiceTimeline } from "../pages/lighting/ServiceTimeline";
import { StageView } from "../pages/lighting/StageView";
import { ScreenRunCard, TankWarning } from "../pages/lighting/Extras";
import { outputLive } from "../pages/lighting/OutputsPanel";
import { describeWhat, whenNext } from "../pages/lighting/SchedulePanel";
import type { WidgetProps } from "./registry";
import "../pages/lighting/lighting.css";
import "./lighting.css";
import { tr } from "../lib/i18n";

const PLAN_PAD = { x: 14, top: 14, bottom: 10 };

/** What the booth's lighting is doing, asked every two seconds (browser build). */
function useDeck() {
  const [st, setSt] = useState<LightingDeckState | null>(null);
  const [err, setErr] = useState("");
  const load = () =>
    lightingDeckState()
      .then((s) => {
        setSt(s ?? null);
        setErr("");
      })
      .catch((e) => setErr(String(e)));
  useEffect(() => {
    if (!IS_WEB) return;
    void load();
    const iv = setInterval(() => void load(), 2000);
    return () => clearInterval(iv);
  }, []);
  const press = (action: string, n = 0, text = "") =>
    lightingDeck(action, n, text)
      .then(() => setTimeout(() => void load(), 300))
      .catch((e) => setErr(String(e)));
  return { st, err, press };
}

function Waiting({ err }: { err?: string }) {
  return <div className="wlx-note">{err || tr("Waiting for the booth's lighting.")}</div>;
}

/** Tiles that need the booth's own screen. */
function BoothOnly() {
  return <div className="wlx-note">{tr("This one shows on the booth computer.")}</div>;
}

/** Nothing patched yet: say where to start. */
function NoLights() {
  return <div className="wlx-note">{tr("No lights yet. Set them up in Lighting.")}</div>;
}

/* ------------------------------------------------------------------ GO */

export function LightingGoWidget() {
  if (IS_WEB) return <GoWeb />;
  return <GoBooth />;
}

function GoBooth() {
  const L = useLighting();
  const { show, currentId } = L;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!L.followOn) return;
    const iv = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [L.followOn]);
  if (!show.fixtures.length) return <NoLights />;
  const cur = show.looks.find((l) => l.id === currentId);
  const next = nextLook(show.looks, currentId);
  const followSecs = L.followOn ? Math.max(0, Math.ceil((L.followOn.at - Date.now()) / 1000)) : null;
  const nextUp = followSecs !== null ? show.looks.find((l) => l.id === L.followOn!.lookId) : next;
  const nowName = L.blackout ? "Blackout" : cur?.name ?? (L.houseUp ? tr("House lights up") : show.looks.length ? tr("Nothing yet") : tr("No looks yet"));
  return (
    <div className="wlx wlx-go">
      <div className="wlx-now">
        <span className="wlx-cap">{L.blackout ? tr("Stage") : tr("Now", "heading")}</span>
        <span className="wlx-now-name">{nowName}</span>
        <span className="wlx-line" style={{ background: cur && !L.blackout ? lookPreview(cur) : undefined }} aria-hidden />
      </div>
      <div className="wlx-next">
        <span className="wlx-cap">{followSecs !== null ? tr`Next in ${followSecs}s` : tr("Next")}</span>
        <span className="wlx-next-sw" style={{ background: nextUp ? lookPreview(nextUp) : "transparent" }} aria-hidden />
        <span className="wlx-next-name">{nextUp?.name ?? tr("End of the list")}</span>
        {nextUp && <span className="wlx-dim">{triggerText(nextUp.trigger, nextUp.fade)}</span>}
      </div>
      <div className="wlx-go-row">
        <button className="wlx-back" aria-label={tr("Back one look")} onClick={L.goBack} disabled={!prevLook(show.looks, currentId)}>
          <BackIcon />
        </button>
        <button className="wlx-gobtn" onClick={L.goNext} disabled={!next}>
          GO
        </button>
      </div>
      <button className="wlx-follow" role="switch" aria-checked={L.follow} onClick={() => L.setFollow(!L.follow)}>
        <span className={`wlx-switch${L.follow ? " on" : ""}`} aria-hidden>
          <span />
        </span>
        {L.follow ? tr("Following ProPresenter and the plan") : tr("Paused, looks change when you tap")}
      </button>
    </div>
  );
}

function GoWeb() {
  const { st, err, press } = useDeck();
  if (!st) return <Waiting err={err} />;
  return (
    <div className="wlx wlx-go">
      <div className="wlx-now">
        <span className="wlx-cap">{st.blackout ? tr("Stage") : tr("Now", "heading")}</span>
        <span className="wlx-now-name">{st.blackout ? "Blackout" : st.look || tr("Nothing playing", "lighting")}</span>
        <span className="wlx-line" aria-hidden />
      </div>
      <div className="wlx-next">
        <span className="wlx-cap">{tr("Next")}</span>
        <span className="wlx-next-name">{st.next || tr("End of the list")}</span>
      </div>
      <div className="wlx-go-row">
        <button className="wlx-back" aria-label={tr("Back one look")} onClick={() => void press("back")}>
          <BackIcon />
        </button>
        <button className="wlx-gobtn" onClick={() => void press("go")} disabled={!st.next}>
          GO
        </button>
      </div>
      <button className="wlx-follow" role="switch" aria-checked={st.follow} onClick={() => void press(st.follow ? "follow-off" : "follow-on")}>
        <span className={`wlx-switch${st.follow ? " on" : ""}`} aria-hidden>
          <span />
        </span>
        {st.follow ? tr("Following ProPresenter and the plan") : tr("Paused, looks change when you tap")}
      </button>
      {err && <div className="wlx-err">{err}</div>}
    </div>
  );
}

function BackIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

/* --------------------------------------------------------------- looks */

export function LightingLooksWidget({ widget, editing, update }: WidgetProps) {
  const cat = (widget.config.category as LookCategory | "All" | undefined) ?? "All";
  if (IS_WEB) return <LooksWeb />;
  return <LooksBooth cat={cat} editing={editing} setCat={(c) => update({ category: c })} />;
}

function LooksBooth({ cat, editing, setCat }: { cat: LookCategory | "All"; editing: boolean; setCat: (c: LookCategory | "All") => void }) {
  const L = useLighting();
  const { show, currentId } = L;
  if (!show.fixtures.length) return <NoLights />;
  const outline = lookOutline(show.looks);
  if (!outline.length) return <div className="wlx-note">{tr("No looks yet. Make them in Lighting, Build.")}</div>;
  const cats = ["All", ...CATEGORIES.filter((c) => outline.some((o) => o.look.category === c))] as (LookCategory | "All")[];
  const shown = outline.map((o, i) => ({ ...o, n: i + 1 })).filter((o) => cat === "All" || o.look.category === cat);
  return (
    <div className="wlx wlx-looks">
      {(editing || cats.length > 2) && (
        <div className="wlx-tabs" role="group" aria-label={tr("Show looks for")}>
          {cats.map((c) => (
            <button key={c} className={cat === c ? "on" : ""} aria-pressed={cat === c} onClick={() => setCat(c)}>
              {tr(c)}
            </button>
          ))}
        </div>
      )}
      <div className="wlx-rows">
        {shown.map(({ look: l, parts, n }) => {
          const livePart = parts.find((p) => p.id === currentId);
          const live = (l.id === currentId || !!livePart) && !L.blackout;
          return (
            <div key={l.id} className={`wlx-row${live ? " live" : ""}`}>
              <button className="wlx-row-main" aria-pressed={l.id === currentId} onClick={() => L.go(l.id)} title={triggerText(l.trigger, l.fade)}>
                <span className="wlx-row-no">{live ? <span className="wlx-dot" aria-label={tr("Live")} /> : String(n).padStart(2, "0")}</span>
                <span className="wlx-row-sw" style={{ background: lookPreview(l) }} aria-hidden />
                <span className="wlx-row-name">{l.name}</span>
              </button>
              {parts.length > 0 && (
                <span className="wlx-parts" role="group" aria-label={tr`${l.name} parts`}>
                  {parts.map((p) => (
                    <button key={p.id} className={p.id === currentId && !L.blackout ? "on" : ""} aria-pressed={p.id === currentId} onClick={() => L.go(p.id)}>
                      {p.section}
                    </button>
                  ))}
                </span>
              )}
              <span className="wlx-row-fade">{l.fade}s</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LooksWeb() {
  const { st, err, press } = useDeck();
  if (!st) return <Waiting err={err} />;
  if (!st.looks.length) return <div className="wlx-note">{tr("No looks yet.")}</div>;
  return (
    <div className="wlx wlx-looks">
      <div className="wlx-rows">
        {st.looks.map((name, i) => {
          const live = i + 1 === st.number && !st.blackout;
          return (
            <div key={`${i}-${name}`} className={`wlx-row${live ? " live" : ""}`}>
              <button className="wlx-row-main" onClick={() => void press("look", i + 1)}>
                <span className="wlx-row-no">{live ? <span className="wlx-dot" aria-label={tr("Live")} /> : String(i + 1).padStart(2, "0")}</span>
                <span className="wlx-row-name">{name}</span>
              </button>
            </div>
          );
        })}
      </div>
      {err && <div className="wlx-err">{err}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- stage */

export function LightingStageWidget({ widget, update }: WidgetProps) {
  const L = useLighting();
  if (IS_WEB) return <BoothOnly />;
  if (!L.show.fixtures.length) return <NoLights />;
  const placed = L.show.fixtures.some((f) => f.plan);
  const view: "room" | "stage" = placed ? (widget.config.view === "stage" ? "stage" : "room") : "stage";
  const cur = L.show.looks.find((l) => l.id === L.currentId);
  return (
    <div className="wlx wlx-stage">
      <div className="wlx-stage-box">
        {view === "room" ? <RunPlan watch pad={PLAN_PAD} /> : <StageFit />}
      </div>
      <div className="wlx-stage-bar">
        <span className="wlx-onair">{tr("Live")}</span>
        <span className="wlx-stage-look">{L.blackout ? "Blackout" : cur?.name ?? ""}</span>
        <span className="wlx-spacer" />
        {placed && (
          <div className="wlx-seg" role="group" aria-label={tr("Show the stage as")}>
            <button className={view === "room" ? "on" : ""} aria-pressed={view === "room"} onClick={() => update({ view: "room" })}>
              {tr("Room")}
            </button>
            <button className={view === "stage" ? "on" : ""} aria-pressed={view === "stage"} onClick={() => update({ view: "stage" })}>
              {tr("Stage")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The front-on stage, as tall as its box. */
function StageFit() {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="wlx-fill">
      {h > 0 && <StageView mode="run" height={h} />}
    </div>
  );
}

/* -------------------------------------------------------------- levels */

export function LightingLevelsWidget() {
  const L = useLighting();
  if (IS_WEB) return <BoothOnly />;
  if (!L.show.fixtures.length) return <NoLights />;
  return (
    <div className="wlx wlx-levels">
      <div className="lx-faders">
        <Fader label={tr("All")} value={L.allLights} onChange={L.setAllLights} main />
        {L.show.areas.map((a) => (
          <Fader key={a.id} label={tr(a.name)} value={a.level} onChange={(v) => L.setAreaLevel(a.id, v)} />
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------- blackout, house */

export function LightingRoomWidget() {
  if (IS_WEB) return <RoomWeb />;
  return <RoomBooth />;
}

function RoomBooth() {
  const L = useLighting();
  if (!L.show.fixtures.length) return <NoLights />;
  return (
    <div className="wlx wlx-room">
      {L.blackout ? (
        <button className="wlx-wide on" onClick={() => L.setBlackout(false)}>
          {tr("Blackout. Tap to bring the stage back")}
        </button>
      ) : (
        <HoldButton label={tr("Hold for blackout")} active={false} activeLabel="" onDone={() => L.setBlackout(true)} />
      )}
      <div className="wlx-house">
        <HoldButton label={tr("Hold for house lights up")} active={L.houseUp} activeLabel="House lights are up" onDone={L.serviceOver} />
      </div>
      <span className="wlx-dim">{tr("House up turns the stage off and brings the room lights up.")}</span>
    </div>
  );
}

function RoomWeb() {
  const { st, err, press } = useDeck();
  if (!st) return <Waiting err={err} />;
  return (
    <div className="wlx wlx-room">
      {st.blackout ? (
        <button className="wlx-wide on" onClick={() => void press("blackout-off")}>
          {tr("Blackout. Tap to bring the stage back")}
        </button>
      ) : (
        <HoldButton label={tr("Hold for blackout")} active={false} activeLabel="" onDone={() => void press("blackout-on")} />
      )}
      <div className="wlx-house">
        <HoldButton label={tr("Hold for house lights up")} active={false} activeLabel="" onDone={() => void press("house")} />
      </div>
      {err && <div className="wlx-err">{err}</div>}
    </div>
  );
}

/* ------------------------------------------------ haze, tempo, effects */

export function LightingAtmosWidget() {
  if (IS_WEB) return <AtmosWeb />;
  return <AtmosBooth />;
}

function AtmosBooth() {
  const L = useLighting();
  if (!L.show.fixtures.length) return <NoLights />;
  const from =
    L.tempo.from === "tap" ? tr("Tapped") : L.tempo.from === "clock" ? tr("From the tracks' MIDI clock") : L.tempo.from === "click" ? tr("From the tracks' click") : L.tempo.from === "band" ? tr("From the kick drum") : L.tempo.from === "song" ? tr("From the song in the plan") : tr("No song tempo yet");
  return (
    <div className="wlx wlx-atmos">
      <div className="lx-panel lx-tempo">
        <div>
          <div className="lx-strong">
            Tempo <span className="lx-num">{L.tempo.bpm}</span>
          </div>
          <div className="lx-muted">{from}</div>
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
      {L.haze.present && (
        <div className="lx-panel lx-haze-row">
          <div>
            <div className="lx-strong">{tr("Haze")}</div>
            <div className="lx-muted">{L.haze.on ? (L.haze.why === "schedule" ? tr("On by the schedule") : tr("On")) : tr("Off")}</div>
            <TankWarning />
          </div>
          <button role="switch" aria-checked={L.haze.on} aria-label={tr("Haze")} className={`lx-switch${L.haze.on ? " on" : ""}`} onClick={() => L.setHazeManual(!L.haze.on)}>
            <span />
          </button>
        </div>
      )}
      <ScreenRunCard />
      <div className="lx-panel lx-tempo">
        <div>
          <div className="lx-strong">{tr("Effects")}</div>
          <div className="lx-muted">{L.effectsRunning.length ? L.effectsRunning.join(", ") : tr("None running")}</div>
        </div>
        <button className="lx-btn" onClick={L.stopEffects} disabled={!L.effectsRunning.length}>
          {tr("Stop")}
        </button>
      </div>
    </div>
  );
}

function AtmosWeb() {
  const { st, err, press } = useDeck();
  if (!st) return <Waiting err={err} />;
  return (
    <div className="wlx wlx-atmos">
      <div className="lx-panel lx-haze-row">
        <div>
          <div className="lx-strong">{tr("Haze")}</div>
          <div className="lx-muted">{st.haze ? tr("On") : tr("Off")}</div>
        </div>
        <button role="switch" aria-checked={st.haze} aria-label={tr("Haze")} className={`lx-switch${st.haze ? " on" : ""}`} onClick={() => void press(st.haze ? "haze-off" : "haze-on")}>
          <span />
        </button>
      </div>
      <div className="lx-panel lx-tempo">
        <div>
          <div className="lx-strong">{tr("Effects")}</div>
          <div className="lx-muted">{tr("Stops any chases or movement")}</div>
        </div>
        <button className="lx-btn" onClick={() => void press("stop-effects")}>
          {tr("Stop")}
        </button>
      </div>
      {err && <div className="wlx-err">{err}</div>}
    </div>
  );
}

/* ------------------------------------------------------------- service */

export function LightingServiceWidget() {
  const L = useLighting();
  if (IS_WEB) return <BoothOnly />;
  if (!L.show.fixtures.length) return <NoLights />;
  return (
    <div className="wlx wlx-service">
      <ServiceTimeline />
    </div>
  );
}

/* -------------------------------------------------------------- status */

export function LightingStatusWidget() {
  const L = useLighting();
  if (IS_WEB) return <BoothOnly />;
  const st = L.snapshot?.status;
  const live = outputLive(st);
  const { show } = L;
  const out = live
    ? tr`${show.fixtures.length} lights connected`
    : st?.error?.startsWith("Another app")
      ? tr("Another app has the DMX box")
      : show.output.net.length
        ? tr("Not reaching the lights")
        : tr("No DMX box");
  const next = L.scheduleNow.next;
  return (
    <div className="wlx wlx-status">
      <div className={`wlx-stat ${live ? "good" : "warn"}`}>
        <span className="wlx-dot" />
        <span>{out}</span>
      </div>
      <div className="wlx-kv">
        <span>{tr("Follow")}</span>
        <b>{L.follow ? tr("On") : tr("Paused")}</b>
      </div>
      <div className="wlx-kv">
        <span>Tempo</span>
        <b>{L.tempo.bpm}</b>
      </div>
      {L.haze.present && (
        <div className="wlx-kv">
          <span>{tr("Haze")}</span>
          <b>{L.haze.on ? tr("On") : tr("Off")}</b>
        </div>
      )}
      {L.tankLeft !== null && (
        <div className={`wlx-kv${L.tankLeft < 0.2 ? " warn" : ""}`}>
          <span>{tr("Hazer fluid")}</span>
          <b>{Math.round(L.tankLeft * 100)}%</b>
        </div>
      )}
      {next && (
        <div className="wlx-kv">
          <span>{tr("Next on the schedule")}</span>
          <b>
            {describeWhat(next.item.what, show)}, {whenNext(next.at)}
          </b>
        </div>
      )}
    </div>
  );
}
