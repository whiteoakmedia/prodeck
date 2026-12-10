import { crewJoinUrl } from "../lib/crewCloud";
import { ndiForScreen } from "../lib/ndiMatch";
import { consoleLabel, deskControlSupported } from "../lib/consoles";
import { requestWizard } from "../lib/wizards";
import { useDragReorder } from "../lib/useDragReorder";
import { moveTo } from "../lib/reorder";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useProDeck } from "../store";
import { usePerms } from "../lib/perms";
import { atemBus, atemButtons, atemName, dskLabel, macroButtons, moveSource, tileMe, toggleHidden, withLabel, type AtemActionsAt, type AtemTileConfig, type MacroTileConfig } from "../lib/atem";
import { useProControl } from "../lib/proControl";
import { parseProMacros, proMacroButtons, textOn, type ProMacro, type ProMacroTileConfig } from "../lib/proMacros";
import { SlideThumb } from "../components/SlideThumb";
import {
  activePresentation,
  currentSlideIndex,
  stageMessageText,
  currentTotalCues,
} from "../lib/status";
import { useLiveTimers } from "../lib/liveTimers";
import { useTracking } from "../trackingStore";
import {
  avantisState,
  avantisSetMute,
  avantisSetName,
  avantisSetFader,
  avantisRecallScene,
  type AvantisSnapshot,
  webWhoami,
  listAudioInputs,
  mjpegUrl,
  IS_WEB,
  KIOSK_DASH,
  getSettings,
  updateSettings,
  ndiDiscover,
  ndiStart,
  ndiStop,
  on,
  chatHistory,
  type ChatMsg,
  ppAction,
  ppClearLayer,
  ppClearStageMessage,
  ppGet,
  ppTriggerMacro,
  ppSetStageMessage,
  ppTriggerMessage,
  ppClearMessage,
  ppCreateMessage,
  ppTimerOp,
  startAudioCapture,
  musicControl,
  type MusicAction,
  stopAudioCapture,
  tapEdgeState,
  tapOverride,
  tapStats,
  ga4State,
  type Ga4Snapshot,
  obsState,
  openlpAction,
  openlpGoItem,
  type OpenLpAction,
  type ObsSnapshot,
  atemState,
  atemCut,
  atemAuto,
  atemSetPreview,
  atemDskAuto,
  atemFtb,
  atemMacroRun,
  atemMacroStop,
  atemMacroContinue,
  type AtemSnapshot,
  type NdiSource,
  type TapEdgeState,
  type TapStatRow,
  PUBLIC_URL,
} from "../lib/tauri";
import type { Widget } from "../lib/dashboards";
import { usePco, fmtLen, type TeamMember , isDeclined } from "../pcoStore";
import { stageCallState, stageCallServiceState, serviceEndsAt, fmtClock } from "../lib/stageCall";
import { servicePhase, displayServiceTimeId, serviceTimesOnly } from "../lib/serviceClock";
import { silentAt } from "../lib/walkIn";
import { DEFAULT_CHILD_CALL, childCallBody, likelyChildCall, messagePreview, missingTokens, parseMessages, textTokens, triggerBody, type ProMessage } from "../lib/ppMessages";
import { itemStartTimes } from "../lib/planTimes";
import { freshness } from "../lib/planPick";
import { useAlerts } from "../alertsStore";
import { useRelay } from "../relayStore";
import { Avatar, MicCard } from "../components/PcoBits";
import { SongKeyLeader } from "../components/SongKeyLeader";
import { KeyStrip } from "../components/KeyStrip";
import { useAutomix } from "../automix";
import { fmtClock as fmtRecClock, useRecorder } from "../recorder";
import { useAutopilot } from "../autopilot";
import { askConfirm, askText } from "../lib/dialogs";
import { listenSnapshot, onListen, startListen, stopListen } from "../lib/listen";
import { Icon } from "../components/Icon";
import { currentAndNext, screenState, useOpenLp } from "../lib/openlp";
import {
  NeedsAudio,
  NeedsConnection,
  NeedsDesk,
  NeedsGa4,
  NeedsObs,
  NeedsOpenLp,
  NeedsAtem,
  NeedsNdi,
  NeedsPco,
  NeedsPro,
  NeedsTap,
  NeedsWeb,
} from "../components/NeedsConnection";
import { RtaGraph } from "../components/RtaGraph";
import { PlaylistControl, type Slide } from "../components/PlaylistControl";
import { parseSlides, slidesForActivePresentation } from "../lib/slideOrder";
import { useLiveItem } from "../lib/useLiveItem";
import { slideProgress, slideProgressText } from "../lib/slideProgress";
import { useFollowLive } from "../lib/followLive";
import { ppTriggerActiveCue } from "../lib/tauri";
import { useChop } from "../chopStore";
import { useMusic } from "../musicStore";
import { isBoothScreen, isResiMedia, liveSeekTarget, pickVariant, playlistEnded, resiEmbedId, resiLatestEvent, resiPlayerUrl, videoVariants } from "../lib/resi";
import { phaseOf } from "../lib/chop";
import { VistaWidget } from "./vista";
import { LightingAtmosWidget, LightingGoWidget, LightingLevelsWidget, LightingLooksWidget, LightingRoomWidget, LightingServiceWidget, LightingStageWidget, LightingStatusWidget } from "./lighting";

export interface WidgetProps {
  widget: Widget;
  editing: boolean;
  update: (patch: Record<string, any>) => void;
}

// Connection group a widget belongs to — drives the grouped widget picker.
export type WidgetGroup =
  | "Mission Control"
  | "ProPresenter"
  | "OpenLP"
  | "Planning Center"
  | "Audio"
  | "Video"
  | "Lighting"
  | "General";

export const WIDGET_GROUP_ORDER: WidgetGroup[] = [
  "Mission Control",
  "ProPresenter",
  "OpenLP",
  "Planning Center",
  "Audio",
  "Video",
  "Lighting",
  "General",
];

export interface WidgetDef {
  type: string;
  label: string;
  /** A title that depends on setup (the Sound Desk tile names the console). */
  title?: (s: { avantis_model?: string | null } | null | undefined) => string;
  group: WidgetGroup;
  w: number;
  h: number;
  component: ComponentType<WidgetProps>;
}

/** A tile's title bar: the widget's own words, with setup filled in. */
export function WidgetTitle({ def }: { def: WidgetDef }) {
  const { settings } = useProDeck();
  return <span className="widget-title">{def.title ? def.title(settings) : def.label}</span>;
}

/* ----------------------------------------------------------- Widgets */

// ProPresenter gate shared by every Pro widget. Never set up → teach (a
// "Set up" button to the Pro card); set up but unreachable → offline copy with
// no button, since the store's reconnect loop is already on it.
// Before settings load we can't tell which, so keep the old neutral text
// rather than flash a setup prompt at a configured booth.
//
// The test is `pp_auto_connect`, NOT `pp_host`: the host defaults to
// "localhost", so it is never empty and the teach branch was unreachable. A
// fresh install showed every Pro widget as "offline — reconnecting…" with no
// way to get to the setup it had never done. Same signal `isFreshInstall` uses.
function Disconnected() {
  const { settings } = useProDeck();
  if (!settings) return <div className="widget-empty">Not connected</div>;
  if (!settings.pp_auto_connect) return <NeedsPro />;
  return <NeedsPro offline />;
}

interface ScreenInfo {
  uuid: string;
  name: string;
  index: number;
  type: string;
}
const LAYER_KEYS = ["slide", "media", "video_input", "messages", "announcements", "props"];

/**
 * Slide Grid — the whole current presentation laid out as numbered cards,
 * grouped by section, with the live slide marked.
 *
 * Slide Preview answers "what is on the screen right now"; this answers "what
 * is coming in this song", which is the thing the booth actually leans over to
 * ask. Read-only on purpose: a mis-click on a dashboard during a service would
 * fire a cue, so triggering stays on the ProPresenter page.
 */
/**
 * Live Viewers — GA4 realtime active users on the Church Online watch page.
 *
 * Counts the web player only: the Facebook simulcast is invisible to GA4, so
 * the caption says so rather than letting the number read as total reach.
 */
/**
 * OBS Studio — the answer to the question a booth asks all morning: are we
 * actually live? Streaming state is the headline because "we thought we were
 * streaming" is the expensive mistake; dropped frames are the early warning
 * that the upload is failing before anyone watching complains.
 */
function ObsWidget() {
  const { settings } = useProDeck();
  const [snap, setSnap] = useState<ObsSnapshot | null>(null);

  useEffect(() => {
    let stop = false;
    obsState()
      .then((s) => !stop && setSnap(s))
      .catch(() => {});
    const un = on<ObsSnapshot>("obs:state", (s) => !stop && setSnap(s));
    return () => {
      stop = true;
      un.then((f) => f());
    };
  }, []);

  if (settings && !settings.obs_enabled) return <NeedsObs />;
  if (!snap) return <div className="widget-empty">Connecting to OBS…</div>;
  if (!snap.connected) {
    return <NeedsObs offline hint={snap.error ?? "Can't reach OBS — reconnecting…"} />;
  }

  const clock = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  };
  // Above ~1% the stream is visibly struggling; above 5% viewers are seeing it.
  const dropped = snap.droppedPct;
  const dropState = dropped >= 5 ? "bad" : dropped >= 1 ? "warn" : "ok";

  return (
    <div className="obs-w">
      <div className="obs-w-top">
        <span className={`obs-pill ${snap.streaming ? "live" : "off"}`}>
          <span className="obs-dot" />
          {snap.streaming ? "LIVE" : "OFF AIR"}
        </span>
        {snap.streaming && <span className="obs-time">{clock(snap.streamMs)}</span>}
        {snap.recording && (
          <span className="obs-pill rec">
            <span className="obs-dot" />REC {clock(snap.recordMs)}
          </span>
        )}
      </div>
      <div className="obs-scene">
        <span className="obs-label">Scene</span>
        <strong>{snap.scene || "—"}</strong>
      </div>
      {snap.streaming && (
        <div className="obs-stats">
          <span className={`obs-stat ${dropState}`}>
            {dropped.toFixed(dropped >= 1 ? 1 : 2)}% skipped (encoder)
          </span>
          <span className={`obs-stat ${snap.congestion === null ? "bad" : "ok"}`}>
            {snap.congestion === null
              ? "no connection to the stream service"
              : `${Math.round(snap.congestion * 100)}% congestion`}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Blackmagic ATEM: Program in red, Preview in green, like the switcher's own
 * panel. Tap a source to put it on Preview, then Cut or Auto takes it live.
 * There's deliberately no tap-to-Program: a stray tap would cut the room and
 * the stream to the wrong camera. Switching needs the control grant on a phone.
 *
 * Each tile picks its M/E and arranges its own buttons in edit mode: drag (or
 * the arrows, on a touch screen) to reorder, hide a source, rename it, and
 * choose where Cut and Auto sit. If the link drops, the last known tally stays
 * on screen, greyed, while ProDeck reconnects.
 */
function AtemWidget({ widget, editing, update }: WidgetProps) {
  const { settings } = useProDeck();
  const { can } = usePerms();
  const canSwitch = can("control");
  const [snap, setSnap] = useState<AtemSnapshot | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cfg = (widget.config ?? {}) as AtemTileConfig;

  useEffect(() => {
    let stop = false;
    atemState()
      .then((s) => !stop && setSnap(s))
      .catch(() => {});
    const un = on<AtemSnapshot>("atem:state", (s) => !stop && setSnap(s));
    return () => {
      stop = true;
      un.then((f) => f());
    };
  }, []);

  const shown = atemButtons(snap, cfg, { includeHidden: editing });
  const dnd = useDragReorder((_g, from, to) => update({ order: moveSource(shown.map((b) => b.id), from, to) }), "x");

  if (settings && !settings.atem_enabled) return <NeedsAtem />;
  if (!snap) return <div className="widget-empty">Connecting to the switcher…</div>;
  // Never connected this run (or a new address): nothing to show yet.
  const known = snap.inputs.length > 0;
  if (!snap.connected && !known) {
    return <NeedsAtem offline hint={snap.error ?? "Can't reach the switcher. Reconnecting…"} />;
  }
  if (snap.connected && !snap.ready && !known) return <div className="widget-empty">Reading the switcher…</div>;
  // The link dropped (or is re-reading): keep the last known tally, greyed.
  const stale = !snap.connected || !snap.ready;
  const me = tileMe(snap, cfg);
  const bus = atemBus(snap, me);
  const live = canSwitch && !stale && !editing;

  // Every action re-reads the state too, so the tile is right even if an
  // event is missed (and in demo mode, which has no events).
  const act = (f: () => Promise<void>) => {
    if (!live || busy) return;
    setErr("");
    setBusy(true);
    f()
      .then(() => atemState().then(setSnap))
      .catch((e) => setErr(String(e)))
      .finally(() => setBusy(false));
  };
  const at: AtemActionsAt = cfg.actions ?? "below";
  const cols = typeof cfg.cols === "number" && cfg.cols > 0 ? cfg.cols : 0;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const rename = async (id: number, current: string) => {
    const t = await askText("Label for this button (leave empty for the switcher's own name)", cfg.labels?.[String(id)] ?? current);
    if (t !== null) update({ labels: withLabel(cfg, id, t) });
  };

  const actions = canSwitch && !editing && (
    <div className={`atem-w-actions ${at === "side" ? "side" : ""}`}>
      <button type="button" className="btn small" disabled={!live || busy || bus.inTransition} onClick={() => act(() => atemCut(me))}>
        Cut
      </button>
      <button type="button" className="btn small primary" disabled={!live || busy || bus.inTransition} onClick={() => act(() => atemAuto(me))}>
        Auto
      </button>
    </div>
  );

  return (
    <div className={`atem-w${stale ? " stale" : ""}${editing ? " editing" : ""}`}>
      {editing && (
        <div className="atem-w-edit" onMouseDown={stop}>
          {snap.mes > 1 && (
            <label className="atem-w-opt">
              <span>M/E</span>
              <select className="input small" value={me} onChange={(e) => update({ me: Number(e.target.value) })}>
                {Array.from({ length: snap.mes }, (_, i) => (
                  <option key={i} value={i}>
                    M/E {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="atem-w-opt">
            <span>Cut and Auto</span>
            <select className="input small" value={at} onChange={(e) => update({ actions: e.target.value as AtemActionsAt })}>
              <option value="below">Below</option>
              <option value="above">Above</option>
              <option value="side">On the side</option>
            </select>
          </label>
          <label className="atem-w-opt">
            <span>Per row</span>
            <select className="input small" value={cols} onChange={(e) => update({ cols: Number(e.target.value) })}>
              <option value={0}>As many as fit</option>
              {[2, 3, 4, 5, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {(snap.dsks?.length ?? 0) > 0 && (
            <label className="atem-w-opt check">
              <input type="checkbox" checked={cfg.keys !== false} onChange={(e) => update({ keys: e.target.checked })} />
              <span>Key buttons</span>
            </label>
          )}
          <label className="atem-w-opt check">
            <input type="checkbox" checked={cfg.ftb !== false} onChange={(e) => update({ ftb: e.target.checked })} />
            <span>Fade to Black</span>
          </label>
          <button type="button" className="btn small ghost" onClick={() => update({ order: [], hidden: [], show: [], labels: {}, actions: "below", cols: 0 })}>
            Reset
          </button>
          <span className="muted small">Drag to reorder. Tap the eye to hide, the pencil to rename.</span>
        </div>
      )}
      <div className="atem-w-top">
        <span className="atem-tag pgm">PROGRAM</span>
        <strong className="atem-now">{atemName(snap, bus.program, cfg)}</strong>
        {snap.mes > 1 && <span className="atem-tag moving">M/E {me + 1}</span>}
        {bus.inTransition && <span className="atem-tag moving">TRANSITION</span>}
      </div>
      {stale && (
        <p className="hint atem-w-stale">
          {snap.connected ? "Re-reading the switcher." : "Reconnecting to the switcher."} Showing what it last said.
        </p>
      )}
      {at === "above" && actions}
      <div className={`atem-w-body ${at === "side" ? "side" : ""}`}>
        <div
          className="atem-grid"
          role="group"
          aria-label="Sources"
          style={cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined}
        >
          {shown.map((b, i) =>
            editing ? (
              <div
                key={b.id}
                className={`atem-src edit${b.hidden ? " off" : ""} ${dnd.dropClass("src", i)}`}
                {...dnd.rowProps("src", i)}
                onMouseDown={stop}
              >
                <span className="atem-src-short">{b.short}</span>
                <span className="atem-src-name">{b.label}</span>
                <span className="atem-src-tools">
                  <button type="button" className="atem-tool" title="Move earlier" aria-label={`Move ${b.label} earlier`} disabled={i === 0}
                    onClick={() => update({ order: moveSource(shown.map((x) => x.id), i, i - 1) })}>
                    <Icon name="prev" size={12} />
                  </button>
                  <button type="button" className="atem-tool" title="Move later" aria-label={`Move ${b.label} later`} disabled={i === shown.length - 1}
                    onClick={() => update({ order: moveSource(shown.map((x) => x.id), i, i + 1) })}>
                    <Icon name="next" size={12} />
                  </button>
                  <button type="button" className="atem-tool" title={b.hidden ? "Show this source" : "Hide this source"} aria-label={b.hidden ? `Show ${b.label}` : `Hide ${b.label}`}
                    onClick={() => update(toggleHidden(cfg, b.id, b.hidden))}>
                    <Icon name={b.hidden ? "eyeOff" : "eye"} size={12} />
                  </button>
                  <button type="button" className="atem-tool" title="Rename" aria-label={`Rename ${b.label}`} onClick={() => rename(b.id, b.label)}>
                    <Icon name="edit" size={12} />
                  </button>
                </span>
              </div>
            ) : (
              <button
                key={b.id}
                type="button"
                className={`atem-src${b.program ? " pgm" : ""}${b.preview ? " pvw" : ""}`}
                title={`${b.label}${b.program ? " (on Program)" : b.preview ? " (on Preview)" : live ? ". Tap to put it on Preview" : ""}`}
                aria-pressed={b.preview}
                disabled={!live || busy}
                onClick={() => act(() => atemSetPreview(b.id, me))}
              >
                <span className="atem-src-short">{b.short}</span>
                <span className="atem-src-name">{b.label}</span>
              </button>
            ),
          )}
          {shown.length === 0 && <p className="muted small">Every source is hidden. Edit the tile to show some.</p>}
        </div>
        {at === "side" && actions}
      </div>
      {!editing && ((cfg.keys !== false && (snap.dsks?.length ?? 0) > 0) || cfg.ftb !== false) && (
        <div className="atem-w-keys" role="group" aria-label="Keys and Fade to Black">
          {cfg.keys !== false &&
            (snap.dsks ?? []).map((k) => {
              const l = dskLabel(snap, k.index);
              return (
                <button
                  key={k.index}
                  type="button"
                  className={`atem-key${k.onAir ? " on" : ""}${k.inTransition ? " moving" : ""}`}
                  aria-pressed={k.onAir}
                  title={`${l.name}${l.source ? ` (${l.source})` : ""}: ${k.onAir ? "on air, tap to take it off" : "off, tap to put it on air"} with its transition`}
                  disabled={!live || busy}
                  onClick={() => act(() => atemDskAuto(k.index))}
                >
                  <span className="atem-key-name">{l.name}</span>
                  {l.source && <span className="atem-key-src">{l.source}</span>}
                </button>
              );
            })}
          {cfg.ftb !== false && (
            <button
              type="button"
              className={`atem-key ftb${snap.ftb?.[me]?.black ? " on" : ""}${snap.ftb?.[me]?.inTransition ? " moving" : ""}`}
              aria-pressed={!!snap.ftb?.[me]?.black}
              title={snap.ftb?.[me]?.black ? "Fade to Black is on: the output is black. Tap to fade back." : "Fade the output to black"}
              disabled={!live || busy}
              onClick={async () => {
                if (!snap.ftb?.[me]?.black && !(await askConfirm("Fade the room and the stream to black?"))) return;
                act(() => atemFtb(me));
              }}
            >
              <span className="atem-key-name">FTB</span>
              <span className="atem-key-src">{snap.ftb?.[me]?.black ? "Black" : "Fade to Black"}</span>
            </button>
          )}
        </div>
      )}
      <div className="atem-w-next">
        <span className="atem-tag pvw">PREVIEW</span>
        <strong className="atem-next-name">{atemName(snap, bus.preview, cfg)}</strong>
      </div>
      {at === "below" && actions}
      {!canSwitch && !editing && <p className="muted small">View only. Switching needs the control permission.</p>}
      {err && <p className="hint">{err}</p>}
    </div>
  );
}

/**
 * The switcher's own macros, one button each: the church builds the looks on
 * the ATEM ("Sermon look", "Walk-in loop") and the crew run them from here
 * or a Stream Deck. Edit the dashboard to reorder or hide them.
 */
function AtemMacrosWidget({ widget, editing, update }: WidgetProps) {
  const { settings } = useProDeck();
  const { can } = usePerms();
  const canRun = can("control");
  const [snap, setSnap] = useState<AtemSnapshot | null>(null);
  const [err, setErr] = useState("");
  const cfg = (widget.config ?? {}) as MacroTileConfig;
  useEffect(() => {
    let stop = false;
    atemState()
      .then((s) => !stop && setSnap(s))
      .catch(() => {});
    const un = on<AtemSnapshot>("atem:state", (s) => !stop && setSnap(s));
    return () => {
      stop = true;
      un.then((f) => f());
    };
  }, []);
  const shown = macroButtons(snap, cfg, { includeHidden: editing });
  const dnd = useDragReorder((_g, from, to) => update({ order: moveSource(shown.map((m) => m.index), from, to) }), "x");

  if (settings && !settings.atem_enabled) return <NeedsAtem />;
  if (!snap) return <div className="widget-empty">Connecting to the switcher…</div>;
  if (!snap.connected && !(snap.macros?.length)) {
    return <NeedsAtem offline hint={snap.error ?? "Can't reach the switcher. Reconnecting…"} />;
  }
  const live = canRun && snap.connected && snap.ready && !editing;
  const run = (f: () => Promise<void>) => {
    setErr("");
    f()
      .then(() => atemState().then(setSnap))
      .catch((e) => setErr(String(e)));
  };
  const stopEv = (e: { stopPropagation: () => void }) => e.stopPropagation();
  if ((snap.macros?.length ?? 0) === 0) {
    return <div className="widget-empty">No macros on the switcher yet. Record them in ATEM Software Control and they appear here.</div>;
  }
  return (
    <div className={`atem-w${snap.connected ? "" : " stale"}`}>
      {snap.macroRunning != null && (
        <div className="atem-w-top">
          <span className="atem-tag moving">{snap.macroWaiting ? "WAITING" : "RUNNING"}</span>
          <strong className="atem-now">{shown.find((m) => m.running)?.name ?? `Macro ${snap.macroRunning + 1}`}</strong>
          {canRun && snap.macroWaiting && (
            <button type="button" className="btn small primary" onClick={() => run(atemMacroContinue)}>Continue</button>
          )}
          {canRun && (
            <button type="button" className="btn small" onClick={() => run(atemMacroStop)}>Stop</button>
          )}
        </div>
      )}
      {editing && <p className="muted small" onMouseDown={stopEv}>Drag to reorder. Tap the eye to hide a macro.</p>}
      <div className="atem-grid" role="group" aria-label="Macros">
        {shown.map((m, i) =>
          editing ? (
            <div key={m.index} className={`atem-src edit${m.hidden ? " off" : ""} ${dnd.dropClass("mac", i)}`} {...dnd.rowProps("mac", i)} onMouseDown={stopEv}>
              <span className="atem-src-short">{m.name}</span>
              <span className="atem-src-tools">
                <button type="button" className="atem-tool" title={m.hidden ? "Show this macro" : "Hide this macro"} aria-label={m.hidden ? `Show ${m.name}` : `Hide ${m.name}`}
                  onClick={() => {
                    const h = new Set(cfg.hidden ?? []);
                    if (h.has(m.index)) h.delete(m.index);
                    else h.add(m.index);
                    update({ hidden: [...h] });
                  }}>
                  <Icon name={m.hidden ? "eyeOff" : "eye"} size={12} />
                </button>
              </span>
            </div>
          ) : (
            <button
              key={m.index}
              type="button"
              className={`atem-src${m.running ? " pvw" : ""}`}
              title={m.description || `Run macro ${m.index + 1}`}
              disabled={!live}
              onClick={() => run(() => atemMacroRun(m.index))}
            >
              <span className="atem-src-short">{m.name}</span>
              {m.description && <span className="atem-src-name">{m.description}</span>}
            </button>
          ),
        )}
      </div>
      {!canRun && !editing && <p className="muted small">View only. Running macros needs the control permission.</p>}
      {err && <p className="hint">{err}</p>}
    </div>
  );
}

/**
 * ProPresenter 7 macros, one button each, in the colour given them in Pro.
 * Tap to run (needs control on a phone; off in view-only mode). Edit the
 * dashboard to reorder or hide them. Pro doesn't say when a macro finishes,
 * so a run just flashes.
 */
function ProMacrosWidget({ widget, editing, update }: WidgetProps) {
  const { connected } = useProDeck();
  const { canControl, viewOnly } = useProControl();
  const [list, setList] = useState<ProMacro[] | null>(null);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const cfg = (widget.config ?? {}) as ProMacroTileConfig;
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    const load = () =>
      ppGet("macros")
        .then((j) => alive && setList(parseProMacros(j)))
        .catch(() => alive && setList((l) => l ?? []));
    load();
    // Macros are edited in Pro now and then; a slow re-read picks them up.
    const iv = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [connected]);
  const shown = proMacroButtons(list ?? [], cfg, { includeHidden: editing });
  const dnd = useDragReorder((_g, from, to) => update({ order: moveTo(shown.map((m) => m.uuid), from, to) }), "x");

  if (!connected) return <Disconnected />;
  if (list === null) return <div className="widget-empty">Reading macros…</div>;
  if (list.length === 0) return <div className="widget-empty">No macros in ProPresenter yet.</div>;
  const run = (m: ProMacro) => {
    if (!canControl || editing) return;
    setErr("");
    ppTriggerMacro(m.uuid)
      .then(() => {
        setFlash(m.uuid);
        setTimeout(() => setFlash((f) => (f === m.uuid ? null : f)), 700);
      })
      .catch((e) => setErr(String(e)));
  };
  const stopEv = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <div className="pm-w">
      {editing && <p className="muted small" onMouseDown={stopEv}>Drag to reorder. Tap the eye to hide a macro.</p>}
      <div className="atem-grid pm-grid" role="group" aria-label="ProPresenter macros">
        {shown.map((m, i) => {
          const style = m.color ? { background: m.color, borderColor: m.color, color: textOn(m.color) } : undefined;
          return editing ? (
            <div key={m.uuid} className={`atem-src edit${m.hidden ? " off" : ""} ${dnd.dropClass("pm", i)}`} style={style} {...dnd.rowProps("pm", i)} onMouseDown={stopEv}>
              <span className="atem-src-short">{m.name}</span>
              <span className="atem-src-tools">
                <button type="button" className="atem-tool" title={m.hidden ? "Show this macro" : "Hide this macro"} aria-label={m.hidden ? `Show ${m.name}` : `Hide ${m.name}`}
                  onClick={() => {
                    const h = new Set(cfg.hidden ?? []);
                    if (h.has(m.uuid)) h.delete(m.uuid);
                    else h.add(m.uuid);
                    update({ hidden: [...h] });
                  }}>
                  <Icon name={m.hidden ? "eyeOff" : "eye"} size={12} />
                </button>
              </span>
            </div>
          ) : (
            <button
              key={m.uuid}
              type="button"
              className={`atem-src pm-btn${flash === m.uuid ? " pm-flash" : ""}`}
              style={style}
              title={canControl ? `Run "${m.name}" in ProPresenter` : viewOnly ? "ProPresenter is view only on this ProDeck" : "Running macros needs the control permission"}
              disabled={!canControl}
              onClick={() => run(m)}
            >
              <span className="atem-src-short">{m.name}</span>
            </button>
          );
        })}
      </div>
      {!canControl && !editing && (
        <p className="muted small">{viewOnly ? "View only: ProPresenter is view only on this ProDeck." : "View only. Running macros needs the control permission."}</p>
      )}
      {err && <p className="hint">{err}</p>}
    </div>
  );
}

/**
 * Walk-in music: what Spotify or Music is playing on the booth, with play,
 * pause, skip, volume, Start walk-in (playlist, faded up) and Fade out. Fades
 * out by itself so it's silent as the service starts (musicStore).
 */
function WalkInMusicWidget() {
  const { settings } = useProDeck();
  const { serviceTimes } = usePco();
  const m = useMusic();
  const { can } = usePerms();
  const canControl = can("control");
  const [vol, setVol] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  if ((settings && !settings.music_app) || m?.state === "off")
    return (
      <NeedsConnection
        what="walk-in music"
        hint={IS_WEB ? "Walk-in music is set up on the booth computer" : "Choose Spotify or Music in Settings to control walk-in music from here"}
        page="settings"
        anchor="set-music"
        icon="mic"
        action={IS_WEB ? null : "Set up walk-in music"}
      />
    );
  if (!m) return <div className="widget-empty">Loading…</div>;

  const appName = m.app === "spotify" ? "Spotify" : "Music";
  const act = (a: MusicAction, v?: number) => {
    setErr("");
    musicControl(a, v).catch((e) => setErr(String(e)));
  };
  const playing = m.state === "playing";
  const running = m.state === "playing" || m.state === "paused" || m.state === "stopped";
  const shownVol = vol ?? m.volume;
  const pct = m.duration_ms ? Math.min(100, (m.position_ms / m.duration_ms) * 100) : 0;

  // When the automatic fade will happen, if it's on and a service is coming.
  let fadeLine = "";
  if (settings?.music_auto_fade !== false) {
    const next = serviceTimesOnly(serviceTimes).find((t) => t.ts > now);
    if (next) {
      const at = new Date(silentAt(next.ts, settings?.music_fade_lead_secs ?? 0) - (settings?.music_fade_secs ?? 15) * 1000);
      fadeLine = `Fades out by itself at ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })} for the ${new Date(next.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} service.`;
    }
  }

  return (
    <div className="w-music" onMouseDown={(e) => e.stopPropagation()}>
      <div className="music-now">
        {m.artwork ? <img className="music-art" src={m.artwork} alt="" /> : <div className="music-art music-art-ph" />}
        <div className="music-meta">
          <span className={`music-state ${m.state}${m.fading ? " fading" : ""}`}>
            {m.fading ? "Fading" : playing ? "Playing" : m.state === "paused" ? "Paused" : m.state === "stopped" ? "Stopped" : m.state === "not_running" ? `${appName} isn't open` : "Unavailable"}
          </span>
          {m.track ? (
            <>
              <strong className="music-track">{m.track}</strong>
              <span className="muted small music-artist">{m.artist}</span>
            </>
          ) : (
            <span className="muted small">{m.error || (m.state === "not_running" ? `Open ${appName} on the booth computer.` : "Nothing playing")}</span>
          )}
        </div>
      </div>
      {m.duration_ms > 0 && (
        <div className="music-bar" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {canControl && running && (
        <>
          <div className="music-btns">
            <button className="btn small ghost" aria-label="Previous" onClick={() => act("previous")}><Icon name="prev" size={13} /></button>
            <button className="btn small primary music-play" onClick={() => act(playing ? "pause" : "play")}>{playing ? "Pause" : "Play"}</button>
            <button className="btn small ghost" aria-label="Next" onClick={() => act("next")}><Icon name="next" size={13} /></button>
            <label className="music-vol">
              <span className="muted small">Vol</span>
              <input
                type="range"
                id="music-volume"
                min={0}
                max={100}
                value={shownVol}
                onChange={(e) => setVol(Number(e.target.value))}
                onPointerUp={() => vol !== null && (act("volume", vol), setVol(null))}
                onKeyUp={() => vol !== null && (act("volume", vol), setVol(null))}
              />
              <span className="small music-vol-n">{shownVol}</span>
            </label>
          </div>
          <div className="music-btns">
            <button className="btn small" onClick={() => act("start", 5)} disabled={m.fading}>Start walk-in</button>
            <button className="btn small" onClick={() => act("fade_out", settings?.music_fade_secs ?? 15)} disabled={!playing || m.fading}>Fade out</button>
          </div>
        </>
      )}
      {fadeLine && <span className="muted small">{fadeLine}</span>}
      {err && <span className="error small">{err}</span>}
    </div>
  );
}

/**
 * The stream on the booth: picture only, played by ProDeck itself. Resi sends
 * sound as a separate stream, and this plays one of the video streams
 * directly, so no audio is ever downloaded to this computer (lib/resi). The
 * element is held muted at volume zero anyway, with no controls to change it.
 */
function BoothStream({ id }: { id: string }) {
  const [st, setSt] = useState<{ name: string; url: string | null; error: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [canHls] = useState(() => document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "");

  useEffect(() => {
    if (!canHls) return;
    let alive = true;
    const tick = async () => {
      try {
        const ev = await resiLatestEvent(id);
        if (!ev) {
          if (alive) setSt({ name: "", url: null, error: "" });
          return;
        }
        const master = await (await fetch(ev.hlsUrl)).text();
        const v = pickVariant(videoVariants(master, ev.hlsUrl));
        if (!v || !isResiMedia(v.url)) throw new Error("Resi's stream had no picture to show.");
        const media = await (await fetch(v.url)).text();
        if (alive) setSt({ name: ev.name, url: playlistEnded(media) ? null : v.url, error: "" });
      } catch (e) {
        if (alive) setSt((s) => ({ name: s?.name ?? "", url: s?.url ?? null, error: e instanceof Error ? e.message : String(e) }));
      }
    };
    tick();
    const iv = setInterval(tick, 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [id, canHls]);

  // Belt and braces: there is no sound in this stream, and the player is held
  // muted at zero volume with every audio track off, whatever tries to change it.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const hush = () => {
      if (!v.muted) v.muted = true;
      if (v.volume !== 0) v.volume = 0;
      const tracks = (v as HTMLVideoElement & { audioTracks?: { length: number; [i: number]: { enabled: boolean } } }).audioTracks;
      if (tracks) for (let i = 0; i < tracks.length; i++) tracks[i].enabled = false;
    };
    hush();
    const evs = ["volumechange", "loadedmetadata", "play", "playing"];
    evs.forEach((e) => v.addEventListener(e, hush));
    // Stay at the live point: the Mac's player opens Resi's live playlist at
    // its first chunk, and a monitor that drifts behind is no monitor.
    const toLive = () => {
      const r = v.seekable;
      if (!r.length) return;
      const to = liveSeekTarget(r.start(r.length - 1), r.end(r.length - 1), v.currentTime);
      if (to !== null) v.currentTime = to;
    };
    const liveEvs = ["loadedmetadata", "canplay"];
    liveEvs.forEach((e) => v.addEventListener(e, toLive));
    const iv = setInterval(toLive, 10_000);
    return () => {
      evs.forEach((e) => v.removeEventListener(e, hush));
      liveEvs.forEach((e) => v.removeEventListener(e, toLive));
      clearInterval(iv);
    };
  }, [st?.url]);

  const note = (text: string) => (
    <div className="widget-empty needs-conn">
      <div className="needs-conn-inner">
        <p className="needs-conn-hint">{text}</p>
      </div>
    </div>
  );
  if (!canHls) return note("This computer can't play the stream silently yet. It shows on phones and kiosks.");
  if (!st) return <div className="widget-empty">Loading…</div>;
  if (!st.url) return note(st.error || (st.name ? `Not live right now. Last stream: ${st.name}.` : "Not live right now."));
  return (
    <div className="w-stream">
      <div className="stream-frame">
        <video
          ref={videoRef}
          src={st.url}
          muted
          autoPlay
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controls={false}
          style={{ pointerEvents: "none" }}
        />
      </div>
      <span className="muted small">
        {st.name ? `${st.name}. ` : ""}Picture only: on this computer ProDeck plays the stream without its sound. As
        viewers see it, about 20 to 40 seconds behind the room.
      </span>
    </div>
  );
}

/**
 * Stream Monitor: the church's Resi stream, as viewers at home see it. Phones
 * and kiosks get Resi's own player, starting muted. The booth computer never
 * loads Resi's player (its sound can feed the house); it gets BoothStream,
 * picture only.
 * Configured by pasting Resi's embed code into the tile.
 */
function StreamMonitorWidget({ widget, editing, update }: WidgetProps) {
  const [draft, setDraft] = useState("");
  const id: string = widget.config.resiId ?? "";
  if (editing) {
    const parsed = draft.trim() ? resiEmbedId(draft) : null;
    return (
      <div className="w-config" onMouseDown={(e) => e.stopPropagation()}>
        <span className="muted small">
          Paste your Resi embed code (Resi Studio, Web Channels, your channel, Embed) or the player link.
        </span>
        <textarea
          className="input"
          id={`stream-embed-${widget.id}`}
          rows={4}
          placeholder={id ? `Showing Resi player ${id.slice(0, 8)}…. Paste new code to change it.` : '<div …><iframe … src="https://control.resi.io/webplayer/video.html?id=…">'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        {draft.trim() && !parsed && <span className="error small">That isn't a Resi player. Copy the embed code from Resi Studio.</span>}
        <div className="field-row">
          <button className="btn small primary" disabled={!parsed} onClick={() => { update({ resiId: parsed }); setDraft(""); }}>
            Use this stream
          </button>
          {id && <button className="btn small ghost" onClick={() => update({ resiId: "" })}>Remove</button>}
        </div>
      </div>
    );
  }
  if (!id)
    return (
      <div className="widget-empty needs-conn">
        <div className="needs-conn-inner">
          <p className="needs-conn-hint">Edit this tile and paste your Resi embed code to watch the stream here.</p>
        </div>
      </div>
    );
  if (isBoothScreen(IS_WEB, location.hostname)) return <BoothStream id={id} />;
  return (
    <div className="w-stream">
      <div className="stream-frame">
        <iframe
          key={id}
          src={resiPlayerUrl(id)}
          title="Live stream"
          allow="autoplay; fullscreen"
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="no-referrer"
        />
      </div>
      <span className="muted small">
        As viewers see it, usually 20 to 40 seconds behind the room. Muted to start; unmute on this device if you need to hear it.
      </span>
    </div>
  );
}

/** "4:05", "1:02:30", or "3 days" for a service further off. */
function untilText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s >= 2 * 86400) return `${Math.round(s / 86400)} days`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/**
 * Church Online: the online service's countdown or live state, and (with
 * webhooks connected) who's watching, chatting, asking for prayer and
 * responding. Fed by chopStore; ChOP sends no chat or prayer text.
 */
function ChurchOnlineWidget() {
  const { settings } = useProDeck();
  const chop = useChop();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  if (settings && !(settings.chop_domain ?? "").trim() && !chop?.domain)
    return (
      <NeedsConnection
        what="Church Online"
        hint="Connect Church Online Platform to see your online service here"
        page="settings"
        anchor="set-chop"
        icon="captions"
      />
    );
  if (!chop) return <div className="widget-empty">Loading…</div>;

  const svc = chop.service;
  const phase = phaseOf(svc, now);
  const t = chop.tally;
  const sameService = !!t && !!svc && t.serviceId === svc.id;
  const at = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  return (
    <div className="w-chop">
      <div className="chop-head">
        <span className={`chop-phase ${phase}`}>
          {phase === "live" ? "Live online" : phase === "upcoming" ? `Starts in ${untilText(svc!.start - now)}` : phase === "ended" ? "Ended" : "Nothing scheduled"}
        </span>
        {svc && (
          <span className="chop-title">
            {svc.title}
            <span className="muted small">
              {" "}
              {phase === "live" ? `until ${at(svc.end)}` : new Date(svc.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
            </span>
          </span>
        )}
      </div>
      {chop.serviceError && <p className="error small">{chop.serviceError}</p>}

      {t ? (
        <>
          {!sameService && <span className="muted small">From the last service with activity</span>}
          <div className="chop-stats">
            <div className="chop-stat"><b>{t.attendees}</b><span>watched</span></div>
            <div className="chop-stat" title={`${t.messages} messages`}><b>{t.chatters}</b><span>chatted</span></div>
            <div className="chop-stat"><b>{t.prayers}</b><span>prayer</span></div>
            <div className="chop-stat"><b>{t.salvations}</b><span>salvations</span></div>
          </div>
          {t.recent.length > 0 && (
            <ul className="chop-recent">
              {t.recent.slice(0, 6).map((m, i) => (
                <li key={`${m.at}-${i}`}>
                  <span className={`chop-dot ${m.kind}`} />
                  {m.kind === "prayer" ? "Prayer request" : "Salvation response"}
                  {m.who ? ` from ${m.who}` : ""}
                  <span className="muted small"> {at(m.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : chop.webhooks.connected ? (
        <p className="muted small">Waiting for the first activity from Church Online.</p>
      ) : (
        <p className="muted small">
          {chop.webhooks.error ||
            "Connect webhooks in Settings, Church Online, to see who's watching, chatting, asking for prayer and responding."}
        </p>
      )}
    </div>
  );
}

function LiveViewersWidget() {
  const { settings } = useProDeck();
  const [snap, setSnap] = useState<Ga4Snapshot | null>(null);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      ga4State()
        .then((s) => {
          if (!stop) setSnap(s);
        })
        .catch((e) => {
          // A swallowed error here left member-tier kiosks on "Loading…"
          // forever when the command was admin-gated. Show the refusal.
          if (!stop) setSnap({ configured: true, viewers: null, updated: null, history: [], error: String(e) });
        });
    };
    tick();
    const t = setInterval(tick, 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  // No property id means nothing to poll — say so at once instead of sitting
  // on "Loading…" until the first tick. The backend's `configured` flag stays
  // authoritative (it also needs the key file, which browsers never see).
  if (settings && !(settings.ga4_property_id ?? "").trim()) return <NeedsGa4 />;
  if (!snap) return <div className="widget-empty">Loading…</div>;
  if (!snap.configured) return <NeedsGa4 />;
  if (snap.error && snap.viewers === null)
    return <div className="widget-empty lv-err">{snap.error}</div>;

  const n = snap.viewers ?? 0;
  const hist = snap.history ?? [];
  const peak = Math.max(1, ...hist.map((h) => h.viewers));
  const stale = snap.updated ? Date.now() / 1000 - snap.updated > 120 : false;

  return (
    <div className="w-liveviewers">
      <div className="metric">
        <span className={`metric-value ${n > 0 ? "is-good" : ""}`}>{n.toLocaleString()}</span>
        <span className="metric-unit">watching</span>
      </div>
      <div className="lv-spark">
        {hist.map((h, i) => (
          <span
            key={`${h.at}-${i}`}
            className="lv-bar"
            style={{ height: `${Math.max(4, (h.viewers / peak) * 100)}%` }}
            title={`${h.viewers}`}
          />
        ))}
      </div>
      <div className="metric-cap">
        {stale ? "stale — check the booth's connection" : "last 30 min · web player · Facebook not counted"}
      </div>
      {snap.error && <div className="lv-err small">{snap.error}</div>}
    </div>
  );
}

/**
 * Slide Grid. Two views:
 *   playlist (default): the whole live playlist with a picture of every slide,
 *     like the ProPresenter page, following ProPresenter from playlist to
 *     playlist and slide to slide.
 *   song: just the live song, as text cards (the original, compact view).
 */
function SlideGridWidget({ widget, editing, update }: WidgetProps) {
  const view = widget.config.view === "song" ? "song" : "playlist";
  if (editing) {
    return (
      <div className="w-config">
        <span className="muted small">Show</span>
        <select
          className="input"
          id={`sg-view-${widget.id}`}
          value={view}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ view: e.target.value })}
        >
          <option value="playlist">The whole playlist, with pictures</option>
          <option value="song">Only the live song, as text</option>
        </select>
      </div>
    );
  }
  return view === "song" ? <SlideGridSong /> : <SlideGridPlaylist widget={widget} update={update} />;
}

function SlideGridPlaylist({ widget, update }: Pick<WidgetProps, "widget" | "update">) {
  const { connected, status } = useProDeck();
  const { canControl } = useProControl();
  const pres = activePresentation(status);
  const live = useLiveItem(connected, pres.uuid ?? "", currentTotalCues(status));
  const livePlaylist = live?.playlistId ?? null;
  const [sel, setSel] = useState<string | null>(widget.config.playlistId ?? null);
  // Follow ProPresenter onto whichever playlist it's playing from. A playlist
  // picked by hand stays until ProPresenter moves to a different one.
  const lastLive = useRef<string | null>(null);
  useEffect(() => {
    if (!livePlaylist || livePlaylist === lastLive.current) return;
    lastLive.current = livePlaylist;
    setSel(livePlaylist);
    if (widget.config.playlistId !== livePlaylist) update({ playlistId: livePlaylist });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePlaylist]);

  if (!connected) return <Disconnected />;
  return (
    <PlaylistControl
      expandAll
      readOnly={!canControl}
      selectedId={sel}
      onSelect={(id) => {
        setSel(id);
        update({ playlistId: id });
      }}
      slideSize={typeof widget.config.slideSize === "number" ? widget.config.slideSize : 140}
      onSlideSize={(n) => update({ slideSize: n })}
    />
  );
}

function SlideGridSong() {
  const { connected, status } = useProDeck();
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const pres = activePresentation(status);
  const liveIdx = currentSlideIndex(status);
  const uuid = pres.uuid ?? "";
  const { canControl } = useProControl();
  // From slide_index, NOT from the presentation document — the two disagree
  // and only this one counts in the same space as liveIdx. Held in a ref so a
  // cue count arriving after the fetch doesn't re-trigger it.
  const liveCues = currentTotalCues(status);
  const cuesRef = useRef<number | null>(liveCues);
  cuesRef.current = liveCues;
  // Started from a playlist: the item names its arrangement, so no guessing.
  const live = useLiveItem(connected, uuid, liveCues);
  // Keep the live card on screen as the song moves (and when a song loads).
  const gridRef = useRef<HTMLDivElement>(null);
  useFollowLive(gridRef, ".sg-card.live", `${uuid}:${liveIdx}:${slides?.length ?? 0}`);

  useEffect(() => {
    if (!connected || !uuid) {
      setSlides(null);
      return;
    }
    if (live === undefined) return;
    let stale = false;
    setSlides(null);
    // Fetch the live presentation and lay its slides out in the order
    // ProPresenter is actually playing — the LIVE cue count decides, because
    // `current_arrangement` comes back empty on a real booth even while an
    // arrangement is plainly in use. Without this the grid numbered slides in
    // stored order while `slide_index` counts in arrangement order, so on a
    // song with repeats it highlighted the wrong card and, past the end of
    // the stored list, no card at all.
    ppGet(`presentation/${encodeURIComponent(uuid)}`)
      .then((j) => {
        if (stale) return;
        setSlides(live ? parseSlides(j, live.arrangementUuid) : slidesForActivePresentation(j, cuesRef.current));
      })
      .catch(() => {
        if (!stale) setSlides([]);
      });
    return () => {
      stale = true;
    };
  }, [connected, uuid, live]);

  if (!connected) return <Disconnected />;
  if (!uuid) return <div className="widget-empty">Nothing live in ProPresenter</div>;
  if (slides === null) return <div className="widget-empty">Loading slides…</div>;
  if (slides.length === 0) return <div className="widget-empty">No slides in {pres.name ?? "this presentation"}</div>;

  // Group runs into sections so each gets one caps rule, matching the rundown.
  // ProPresenter groups can carry a whitespace-only name, which is not "" and
  // so slipped past the fallback and rendered as a bare colour dot.
  const sections: { name: string; color?: string; slides: Slide[] }[] = [];
  for (const sl of slides) {
    const name = sl.group.trim();
    const last = sections[sections.length - 1];
    if (last && last.name === name) last.slides.push(sl);
    else sections.push({ name, color: sl.color, slides: [sl] });
  }

  return (
    <div className="w-slidegrid" ref={gridRef}>
      {sections.map((sec, i) => (
        <div className="sg-section" key={`${sec.name}-${i}`}>
          <div className="rule-cap sg-cap">
            {sec.color && <span className="sg-dot" style={{ background: sec.color }} />}
            {sec.name || "Slides"}
          </div>
          <div className="sg-cards">
            {sec.slides.map((sl) => (
              <button
                type="button"
                className={`sg-card ${sl.index === liveIdx ? "live" : ""}`}
                key={sl.index}
                title={canControl ? sl.text : "You don't have control permission"}
                disabled={!canControl}
                // mousedown is swallowed so clicking a slide inside a dashboard
                // tile doesn't start dragging the tile instead.
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => ppTriggerActiveCue(sl.index)}
              >
                <span className="sg-n">{sl.index + 1}</span>
                <span className="sg-text">{sl.text || <em className="faint">no text</em>}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- NDI for the Slide Preview: which NDI source is a ProPresenter screen?
// ProPresenter publishes a screen's NDI output as "HOST (Screen Name)"; the
// part in brackets is the screen's name. Found by scanning, cached a minute.
let ndiCache: { at: number; list: NdiSource[] } | null = null;
async function ndiSourcesCached(force = false): Promise<NdiSource[]> {
  if (!force && ndiCache && Date.now() - ndiCache.at < 60_000) return ndiCache.list;
  const list = await ndiDiscover().catch(() => [] as NdiSource[]);
  ndiCache = { at: Date.now(), list };
  return list;
}
/** A live MJPEG URL for an NDI source (a local receiver, or the relay host's
 *  feed on a client); null while connecting or with no source. */
function useNdiStream(source: string | null): string | null {
  const [port, setPort] = useState<number | null>(null);
  const relay = useRelay();
  const isClient = relay.mode === "client";
  useEffect(() => {
    if (!source || isClient) {
      setPort(null);
      return;
    }
    let cancelled = false;
    let started = false;
    ndiStart(source)
      .then((p) => {
        started = true;
        if (cancelled) {
          ndiStop(source).catch(() => {});
          return;
        }
        setPort(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (started) ndiStop(source).catch(() => {});
    };
  }, [source, isClient]);
  if (!source) return null;
  return isClient ? relay.relayNdiUrl(source) : port ? mjpegUrl(port) : null;
}

function SlidePreviewWidget({ widget, update }: WidgetProps) {
  const { connected, status } = useProDeck();
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  const [ndiList, setNdiList] = useState<NdiSource[]>([]);
  const relay = useRelay();
  const wantsScreen = widget.config.screenIndex != null;
  useEffect(() => {
    if (!wantsScreen) return;
    if (relay.mode === "client") {
      setNdiList(relay.ndiSources.map((n) => ({ name: n, url_address: "" })));
      return;
    }
    let alive = true;
    ndiSourcesCached().then((l) => alive && setNdiList(l));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsScreen, relay.mode]);

  // Screen list rarely changes — fetch once per connection.
  useEffect(() => {
    if (!connected) {
      setScreens([]);
      return;
    }
    ppGet("status/screens")
      .then((j: any) => {
        const list: ScreenInfo[] = Array.isArray(j)
          ? j.map((x: any) => ({
              uuid: x?.id?.uuid ?? "",
              name: x?.id?.name ?? "Screen",
              index: x?.id?.index ?? 0,
              type: x?.screen_type ?? "audience",
            }))
          : [];
        setScreens(list);
      })
      .catch(() => setScreens([]));
  }, [connected]);

  const sel = widget.config.screenIndex;
  const screen = screens.find((s) => s.index === sel) ?? null;
  // A picked screen shows ITSELF when ProPresenter sends it out over NDI;
  // ProPresenter's API only has the slide, not what each screen displays.
  const ndiSource = screen ? ndiForScreen(ndiList, screen.name) : null;
  const streamUrl = useNdiStream(connected ? ndiSource : null);
  // The picture is fetched through the live playlist item when there is one,
  // because only that endpoint counts slides the way the live slide number
  // does (lib/livePlaylistItem). Held back while it's being looked up, so the
  // wrong slide's picture never flashes up first.
  const live = useLiveItem(connected, activePresentation(status).uuid ?? "", currentTotalCues(status));

  if (!connected) return <Disconnected />;

  const pres = activePresentation(status);
  const idx = currentSlideIndex(status);

  // Per-screen layer composition from the current look (audience screens only).
  const lookScreens = (status.currentLook as any)?.screens ?? [];
  const layerState =
    screen && screen.type === "audience" ? lookScreens[screen.index] : null;
  const slideOff = layerState ? layerState.slide === false : false;

  return (
    <div className="w-slide">
      {screens.length > 0 && (
        <select
          className="input w-screen-select"
          value={sel ?? ""}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) =>
            update({
              screenIndex: e.target.value === "" ? null : Number(e.target.value),
            })
          }
        >
          <option value="">Program — active slide</option>
          {screens.map((s) => (
            <option key={s.uuid} value={s.index}>
              {s.name} · {s.type}
            </option>
          ))}
        </select>
      )}
      {screen && ndiSource ? (
        <div className="slide-thumb-wrap w-video">
          {streamUrl ? <img className="tile-stream" src={streamUrl} alt={`${screen.name} (NDI)`} /> : <span className="muted small">Connecting to {ndiSource}…</span>}
          {streamUrl && (
            <div className="tile-overlay">
              <span className="tile-chip live">
                <span className="rec-dot" />
                LIVE · NDI
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className={`slide-thumb-wrap ${slideOff ? "dim" : ""}`}>
          <SlideThumb
            uuid={pres.uuid}
            index={live === undefined ? null : idx}
            playlistId={live?.playlistId ?? null}
            itemIndex={live?.itemIndex ?? null}
            label="Live slide"
          />
          {slideOff && (
            <div className="slide-off-overlay">Slide layer off on {screen?.name}</div>
          )}
        </div>
      )}
      {screen && !ndiSource && (
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          Showing the live slide — ProPresenter can't report what {screen.name} itself displays. Turn on NDI output for
          {" "}{screen.name} in ProPresenter (Screens → {screen.name} → NDI) and it appears here live.{" "}
          <button className="btn small ghost" onMouseDown={(e) => e.stopPropagation()} onClick={() => ndiSourcesCached(true).then(setNdiList)}>
            Look again
          </button>
        </p>
      )}
      <div className="w-slide-meta">
        <span className="muted small">
          {screen ? screen.name : pres.name ?? "No presentation"}
        </span>
        {(() => {
          // "Slide 6 of 25 · 19 to go", so a transition can be seen coming.
          const p = slideProgress(idx, currentTotalCues(status));
          return (
            <span className={`small ${p?.last ? "slide-last" : "muted"}`}>
              {p ? `Slide ${slideProgressText(p)}` : "Slide —"}
            </span>
          );
        })()}
      </div>
      {layerState && (
        <div className="screen-layers">
          {LAYER_KEYS.filter((k) => layerState[k]).map((k) => (
            <span key={k} className="layer-chip">
              {k.replace("_", " ")}
            </span>
          ))}
          {LAYER_KEYS.every((k) => !layerState[k]) && (
            <span className="muted small">Screen cleared</span>
          )}
        </div>
      )}
    </div>
  );
}

function TimerWidget({ widget, editing, update }: WidgetProps) {
  const { connected } = useProDeck();
  const { canControl } = useProControl();
  const timers = useLiveTimers();
  const selected = widget.config.timerId
    ? timers.find((t) => t.id === widget.config.timerId)
    : null;

  if (editing) {
    return (
      <div className="w-config">
        <span className="muted small">Timer</span>
        <select
          className="input"
          value={widget.config.timerId ?? ""}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ timerId: e.target.value || null })}
        >
          <option value="">First active timer</option>
          {timers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (!connected) return <Disconnected />;
  if (timers.length === 0)
    return <div className="widget-empty">No active timers</div>;

  // A specific timer is featured (big + controls); otherwise show all synced
  // ProPresenter timers as a compact live list.
  if (selected) {
    return (
      <div className="w-timer">
        <span className="w-timer-name muted small">{selected.name}</span>
        <span className={`w-timer-time ${selected.state}`}>{selected.time}</span>
        {canControl && <div className="w-timer-btns" onMouseDown={(e) => e.stopPropagation()}>
          <button className="btn small" onClick={() => ppTimerOp(selected.id, "start")}>
            Start
          </button>
          <button className="btn small ghost" onClick={() => ppTimerOp(selected.id, "stop")}>
            Stop
          </button>
          <button className="btn small ghost" onClick={() => ppTimerOp(selected.id, "reset")}>
            Reset
          </button>
        </div>}
      </div>
    );
  }
  return (
    <div className="w-timers">
      {timers.map((t) => (
        <div key={t.id} className="w-timer-line">
          <span className="w-timer-line-name">{t.name}</span>
          <span className={`w-timer-time-sm ${t.state}`}>{t.time}</span>
        </div>
      ))}
    </div>
  );
}

function ClockWidget({ widget, update, editing }: WidgetProps) {
  const [now, setNow] = useState(new Date());
  const h24 = widget.config.h24 ?? true;
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: !h24,
  });
  const date = now.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return (
    <div className="w-clock">
      <span className="w-clock-time">{time}</span>
      <span className="muted small">{date}</span>
      {editing && (
        <button
          className="btn small ghost"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => update({ h24: !h24 })}
        >
          {h24 ? "24-hour" : "12-hour"}
        </button>
      )}
    </div>
  );
}

function VideoInputWidget({ widget, editing, update }: WidgetProps) {
  const [sources, setSources] = useState<NdiSource[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanErr, setScanErr] = useState("");
  const [port, setPort] = useState<number | null>(null);
  const source: string | null = widget.config.source ?? null;
  const relay = useRelay();
  const isClient = relay.mode === "client";

  async function scan() {
    setScanning(true);
    setScanErr("");
    try {
      setSources(await ndiDiscover());
    } catch (e) {
      // Without this a failed scan surfaced as an unhandled rejection.
      setScanErr(String(e));
      setSources([]);
    } finally {
      setScanning(false);
    }
  }

  // Start a local NDI receiver while assigned + not editing. On a relay client
  // we don't run NDI locally — we pull the host's MJPEG feed instead.
  useEffect(() => {
    if (editing || !source || isClient) {
      setPort(null);
      return;
    }
    let cancelled = false;
    let started = false;
    ndiStart(source)
      .then((p) => {
        started = true;
        if (cancelled) {
          // Unmounted while the start was in flight — release the ref we just
          // took, or the receiver would leak with no owner.
          ndiStop(source).catch(() => {});
          return;
        }
        setPort(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      // Only release a ref we actually acquired (stop-before-start would
      // decrement someone else's).
      if (started) ndiStop(source).catch(() => {});
    };
  }, [source, editing, isClient]);

  // On a client, the available sources are whatever the host is streaming.
  const pickSources = isClient
    ? relay.ndiSources.map((n) => ({ name: n, url_address: "" }))
    : sources;

  if (editing) {
    return (
      <div className="w-config">
        <span className="muted small">NDI source</span>
        <select
          className="input"
          value={source ?? ""}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ source: e.target.value || null })}
        >
          <option value="">{source ?? "Select a source"}</option>
          {pickSources.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        {isClient ? (
          <span className="muted small">Sources are provided by the relay host.</span>
        ) : (
          <button
            className="btn small"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={scan}
            disabled={scanning}
          >
            {scanning ? "Scanning…" : "Scan NDI"}
          </button>
        )}
        {!isClient && scanErr && <p className="error small">{scanErr}</p>}
      </div>
    );
  }

  if (!source) return <NeedsNdi />;

  const streamUrl = isClient
    ? relay.relayNdiUrl(source)
    : port
      ? mjpegUrl(port)
      : null;
  return (
    <div className="w-video">
      {streamUrl ? (
        <img className="tile-stream" src={streamUrl} alt={source} />
      ) : (
        <span className="muted small">{isClient ? "Waiting for host feed…" : "Connecting…"}</span>
      )}
      <div className="tile-overlay">
        {streamUrl && (
          <span className="tile-chip live">
            <span className="rec-dot" />
            LIVE
          </span>
        )}
        <span className="tile-chip">
          <span className="tile-chip-dot" />
          <span className="tile-name">{source}</span>
        </span>
      </div>
    </div>
  );
}

// Overflow "Listen" — plays the booth's overflow mix through a plain <audio>
// element fed a live MP3 stream (/api/listen.mp3). Using <audio> (not Web Audio)
// means iOS routes it through the media channel, so the ring/silent switch and
// volume buttons work normally. Browser-only (open the web app on a phone).
//
// Kiosk mode (unattended office screen, no inputs): the widget starts itself
// and retries forever when the stream drops — volume is the TV's job. Needs
// Chrome launched with --autoplay-policy=no-user-gesture-required (in the
// OFFICE_KIOSK.md launcher); without it we say so instead of retry-spamming.
export function ListenWidget() {
  const kiosk = KIOSK_DASH !== null;
  // The stream lives in lib/listen (a module singleton), so navigating away
  // from this widget — or unmounting the whole dashboard — never stops
  // playback. This component is just the remote control.
  const [, force] = useState(0);
  useEffect(() => onListen(() => force((n) => n + 1)), []);
  const { state, err } = listenSnapshot();
  const { settings } = useProDeck();

  // Kiosk: hands-free start, and the singleton resurrects the stream itself.
  useEffect(() => {
    if (!kiosk || !IS_WEB) return;
    if (listenSnapshot().state === "idle") startListen(true);
  }, [kiosk]);

  // The stream is served by the booth's web gateway, so on the booth itself
  // this tile is only useful once browser access is on for the phones.
  if (!IS_WEB && settings && !settings.web_enabled)
    return <NeedsWeb hint="Turn on browser access to listen to the overflow mix from a phone" />;

  return (
    <div className="w-listen">
      <span className={`chip ${state !== "idle" ? "online" : ""}`}>
        {state === "playing" ? "listening" : state === "loading" ? "connecting…" : "off"}
      </span>
      {state === "idle" ? (
        <button className="btn primary" onClick={() => startListen(kiosk)}>
          ▶ Listen
        </button>
      ) : (
        <button className="btn danger" onClick={stopListen}>
          Stop
        </button>
      )}
      <p className="muted small">
        {kiosk
          ? "Live booth audio — always on; set loudness on the TV."
          : "Live booth audio, the overflow mix. It keeps playing while you use other tabs."}
      </p>
      {err && <p className="error small">{err}</p>}
    </div>
  );
}

// TapLink: what the NFC discs currently point at, with one-tap overrides.
// Auto-follow happens in Rust (tap.rs) off the status/slide stream; this
// widget is the operator's window into it, from the booth or a phone on the
// gateway — the host proxies the edge calls so the token stays on the host.
function TapLinkWidget() {
  const { can } = usePerms();
  const { settings } = useProDeck();
  const [edge, setEdge] = useState<(TapEdgeState & { keywords?: string[] }) | null>(null);
  const [stats, setStats] = useState<TapStatRow[] | null>(null);
  const [err, setErr] = useState("");
  // Last push seen (any source). A same-keyword re-push changes nothing else
  // visible — the discs were already right — so this line is the proof that
  // the slide actually landed: "✓ prayer · just now", then the timer restarts.
  const [lastPush, setLastPush] = useState<{ state: string; at: number } | null>(null);
  const [, forceTick] = useState(0);
  const enabled = !!settings?.tap_enabled;

  // 1s ticker so "Xs ago" / "reverts in Ym" stay live between polls.
  useEffect(() => {
    if (!enabled) return;
    const iv = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [enabled]);

  // Usage counts. Slow-moving, so a much lazier poll than the state above.
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      tapStats()
        // Defensive: an edge from an older or newer TapLink must not take the
        // whole dashboard down with a render crash.
        .then((s) => alive && setStats(Array.isArray(s?.days) ? s.days : []))
        .catch(() => {}); // never let a stats hiccup mask the live state below
    load();
    const iv = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const refresh = () =>
      tapEdgeState()
        .then((s) => alive && (setEdge(s), setErr("")))
        .catch((e) => alive && setErr(String(e)));
    refresh();
    const iv = setInterval(refresh, 10_000);
    const subs = [
      on<{ state: string; keepalive?: boolean }>("tap:pushed", (p) => {
        // Keepalive re-asserts happen every minute while a tagged slide is
        // live — refresh the timer line but don't flash for them.
        if (!p.keepalive) setLastPush({ state: p.state, at: Date.now() });
        refresh();
      }),
      on<{ error: string }>("tap:error", (p) => setErr(`push failed: ${p.error}`)),
    ];
    return () => {
      alive = false;
      clearInterval(iv);
      subs.forEach((u) => u.then((fn) => fn()));
    };
  }, [enabled]);

  if (!enabled)
    return settings ? (
      <NeedsTap />
    ) : (
      <div className="widget-empty">TapLink is off — enable it in Settings</div>
    );

  const current = edge?.state ?? "default";
  const keywords = edge?.keywords ?? [];
  const hbAge = edge?.lastHeartbeat ? Math.round((Date.now() - edge.lastHeartbeat) / 1000) : null;

  // The edge buckets taps by UTC date, so an evening tap here already counts as
  // tomorrow. Never call the newest bucket "today" — sum a window instead, and
  // let the tooltip show the dated rows.
  const since = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
  const window7 = (stats ?? []).filter((r) => r.day >= since);
  const total7 = window7.reduce((n, r) => n + r.taps, 0);
  const byKeyword = new Map<string, number>();
  for (const r of window7) byKeyword.set(r.state, (byKeyword.get(r.state) ?? 0) + r.taps);
  const top = [...byKeyword.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const perDay = new Map<string, number>();
  for (const r of window7) perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.taps);
  return (
    <div className="w-stage">
      <div className="w-stage-current">
        <span className={`chip ${current !== "default" ? "online" : ""}`}>{current}</span>{" "}
        {/* Volunteers read "where do the discs go", not a raw URL — the full
            link stays one hover (or one click-to-copy) away. */}
        <span
          className="muted small"
          style={{ cursor: "copy" }}
          title={edge?.destination ? `${edge.destination} — click to copy` : ""}
          onClick={() =>
            edge?.destination && navigator.clipboard?.writeText(edge.destination).catch(() => {})
          }
        >
          {(() => {
            const d = edge?.destination;
            if (!d) return "…";
            try {
              const u = new URL(d);
              return `discs → ${u.hostname}${u.pathname !== "/" ? u.pathname : ""}`;
            } catch {
              return `discs → ${d}`;
            }
          })()}
        </span>
      </div>
      {(() => {
        const fmtAgo = (t: number) => {
          const s = Math.max(0, Math.round((Date.now() - t) / 1000));
          if (s < 60) return `${s}s ago`;
          if (s < 3600) return `${Math.floor(s / 60)}m ago`;
          return `${Math.floor(s / 3600)}h ago`;
        };
        const flash = lastPush && Date.now() - lastPush.at < 8_000;
        const revertMin =
          edge?.expiresAt && current !== "default"
            ? Math.max(0, Math.ceil((edge.expiresAt - Date.now()) / 60_000))
            : null;
        if (!flash && current === "default") return null;
        return (
          <div className="muted small">
            {flash && <span className="chip online">✓ {lastPush!.state}</span>}{" "}
            {current !== "default" && edge?.setAt
              ? `set ${fmtAgo(edge.setAt)}${revertMin !== null ? ` · reverts in ${revertMin}m` : ""}`
              : flash
                ? "pushed just now"
                : ""}
          </div>
        );
      })()}
      <div className="field-row" onMouseDown={(e) => e.stopPropagation()}>
        {keywords.map((k) => (
          <button
            key={k}
            className={`btn small ${current === k ? "primary" : ""}`}
            disabled={!can("tap")}
            title={can("tap") ? "" : "Needs the Tap discs permission"}
            onClick={() => tapOverride(k).catch((e) => setErr(String(e)))}
          >
            {k}
          </button>
        ))}
        <button
          className={`btn small ghost ${current === "default" ? "primary" : ""}`}
          disabled={!can("tap")}
          onClick={() => tapOverride(null).catch((e) => setErr(String(e)))}
        >
          default
        </button>
      </div>
      {total7 > 0 && (
        <div
          className="muted small"
          title={[...perDay.entries()]
            .sort((a, b) => (a[0] < b[0] ? 1 : -1))
            .map(([d, n]) => `${d}: ${n} tap${n === 1 ? "" : "s"}`)
            .join("\n")
            .concat("\n\n(dates are UTC, as logged by the edge)")}
        >
          {total7} tap{total7 === 1 ? "" : "s"} · 7d — {top.map(([k, n]) => `${k} ${n}`).join(" · ")}
        </div>
      )}
      <div className="muted small">
        {err ? <span className="error">{err}</span> : hbAge !== null ? `heartbeat ${hbAge}s ago` : ""}
      </div>
    </div>
  );
}

interface CheckItem {
  text: string;
  done: boolean;
}
interface NamedList {
  name: string;
  items: CheckItem[];
}

function ChecklistWidget({ widget, update }: WidgetProps) {
  // Migrate the old single-list format; brand-new widgets start with two
  // procedure types (Startup / Shutdown).
  const lists: NamedList[] = Array.isArray(widget.config.lists)
    ? widget.config.lists
    : Array.isArray(widget.config.items)
      ? [{ name: "Checklist", items: widget.config.items }]
      : [
          { name: "Startup", items: [] },
          { name: "Shutdown", items: [] },
        ];
  const active = Math.min(Math.max(0, widget.config.active ?? 0), lists.length - 1);
  const cur = lists[active] ?? lists[0];
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const stop = (e: ReactMouseEvent) => e.stopPropagation();

  const commit = (next: NamedList[], activeIdx = active) =>
    update({ lists: next, active: activeIdx, items: undefined });
  const setItems = (items: CheckItem[]) =>
    commit(lists.map((l, i) => (i === active ? { ...l, items } : l)));
  // Edit order: move a checklist tab (the selection follows it) or a step.
  const moveList = (from: number, to: number) => {
    const next = moveTo(lists, from, to);
    if (next === lists) return;
    commit(next, next.indexOf(lists[active]));
  };
  const moveStep = (from: number, to: number) => {
    const next = moveTo(cur.items, from, to);
    if (next !== cur.items) setItems(next);
  };
  const dnd = useDragReorder((group, from, to) => (group === "tabs" ? moveList(from, to) : moveStep(from, to)));
  const dndTabs = useDragReorder((_g, from, to) => moveList(from, to), "x");

  async function addList() {
    const name = await askText("New checklist name (e.g. Startup, Shutdown, Soundcheck)");
    if (!name?.trim()) return;
    commit([...lists, { name: name.trim(), items: [] }], lists.length);
  }
  async function renameList() {
    const name = await askText("Rename checklist", cur.name);
    if (!name?.trim()) return;
    commit(lists.map((l, i) => (i === active ? { ...l, name: name.trim() } : l)));
  }
  async function deleteList() {
    if (lists.length <= 1) return;
    if (!(await askConfirm(`Delete checklist "${cur.name}"?`, "Delete"))) return;
    const next = lists.filter((_, i) => i !== active);
    commit(next, Math.max(0, active - 1));
  }
  function resetChecks() {
    setItems(cur.items.map((x) => ({ ...x, done: false })));
  }

  const doneCount = cur.items.filter((x) => x.done).length;

  return (
    <div className="w-checklist">
      <div className="cl-tabs" onMouseDown={stop}>
        {lists.map((l, i) => (
          <button
            key={i}
            className={`cl-tab ${i === active ? "active" : ""} ${editing ? `cl-tab-edit ${dndTabs.dropClass("tabs", i)}` : ""}`}
            onClick={() => update({ active: i })}
            {...(editing ? dndTabs.rowProps("tabs", i) : {})}
          >
            {editing && <span className="cl-grip" aria-hidden="true">⠿</span>}
            {l.name}
          </button>
        ))}
        <button className="cl-tab add" title="New checklist type" onClick={addList}>
          +
        </button>
      </div>
      <div className="cl-bar" onMouseDown={stop}>
        <span className="cl-count muted small">
          {doneCount}/{cur.items.length} done
        </span>
        <div className="cl-actions">
          {editing && lists.length > 1 && (
            <>
              <button className="btn small ghost" disabled={active === 0} onClick={() => moveList(active, active - 1)} aria-label={`Move ${cur.name} left`}>
                ◂
              </button>
              <button className="btn small ghost" disabled={active === lists.length - 1} onClick={() => moveList(active, active + 1)} aria-label={`Move ${cur.name} right`}>
                ▸
              </button>
            </>
          )}
          {(lists.length > 1 || cur.items.length > 1) && (
            <button className={`btn small ${editing ? "primary" : "ghost"}`} onClick={() => setEditing((v) => !v)} title="Drag checklists and steps into a new order">
              {editing ? "Done" : "Edit order"}
            </button>
          )}
          {!editing && (
          <button className="btn small ghost" onClick={resetChecks} title="Uncheck all">
            Reset
          </button>
          )}
          <button className="btn small ghost" onClick={renameList}>
            Rename
          </button>
          {lists.length > 1 && (
            <button className="btn small ghost" onClick={deleteList}>
              Delete
            </button>
          )}
        </div>
      </div>
      <div className="w-check-items">
        {editing &&
          cur.items.map((it, i) => (
            <div key={i} className={`w-check-row w-check-edit ${dnd.dropClass("steps", i)}`} onMouseDown={stop} {...dnd.rowProps("steps", i)}>
              <span className="cl-grip" aria-hidden="true" title="Drag to reorder">
                ⠿
              </span>
              <button className="cl-move-btn" disabled={i === 0} aria-label={`Move ${it.text} up`} onClick={() => moveStep(i, i - 1)}>
                ↑
              </button>
              <button className="cl-move-btn" disabled={i === cur.items.length - 1} aria-label={`Move ${it.text} down`} onClick={() => moveStep(i, i + 1)}>
                ↓
              </button>
              <span className={it.done ? "done" : ""}>{it.text}</span>
            </div>
          ))}
        {!editing && cur.items.map((it, i) => (
          <label key={i} className="w-check-row" onMouseDown={stop}>
            <input
              type="checkbox"
              checked={it.done}
              onChange={() =>
                setItems(cur.items.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))
              }
            />
            <span className={it.done ? "done" : ""}>{it.text}</span>
            <button
              className="w-check-del"
              onClick={() => setItems(cur.items.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </label>
        ))}
        {cur.items.length === 0 && (
          <span className="muted small" style={{ padding: "4px 6px" }}>
            No steps yet — add the first below.
          </span>
        )}
      </div>
      <div className="field-row" onMouseDown={stop}>
        <input
          className="input"
          value={draft}
          placeholder={`Add to ${cur.name}…`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              setItems([...cur.items, { text: draft.trim(), done: false }]);
              setDraft("");
            }
          }}
        />
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Planning Center widgets */

// Planning Center gate shared by every PCO widget. No credentials → teach
// (the connect form lives on the Planning page, not in Settings); credentials
// but no plan picked → point at the plan picker instead. credsKnown is false
// on browser clients (the secret is redacted), so a visible app id or any
// loaded plan also counts as proof PCO is set up. Before settings load we
// can't tell which case we're in, so keep the old neutral text.
function PcoEmpty() {
  const { settings } = useProDeck();
  const { credsKnown, plans } = usePco();
  if (!settings) return <div className="widget-empty">No plan selected</div>;
  const configured = credsKnown || !!settings.pco_app_id || plans.length > 0;
  if (!configured) return <NeedsPco />;
  return (
    <NeedsConnection
      what="a plan"
      hint="Pick this week's plan to see the run of show"
      page="planning"
      icon="calendar"
      action="Choose a plan"
    />
  );
}

function ShowFlowWidget() {
  const {
    items, liveItemId, selectedPlanId, liveAction, liveBusy, liveError, controller, hasControl,
    serviceTimes, selectedServiceTimeId,
  } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  if (items.length === 0) return <div className="widget-empty">No items</div>;
  const heldByOther = !!controller?.controllerId && !hasControl;

  // Running clock time per item: service start + the sum of everything before
  // it. PCO gives durations but no per-item wall time, and "what time does the
  // sermon actually start" is the question the rundown gets asked all morning.
  // The service happening now (or next), not whichever one was selected at
  // 7am: with four services and auto-advance off, every later service used to
  // show the first one's start times.
  const shownTimeId = displayServiceTimeId(serviceTimes, selectedServiceTimeId, Date.now());
  const base = serviceTimes.find((t) => t.id === shownTimeId)?.ts ?? 0;
  // Laid out like PCO: pre-service items (rehearsal, countdown) count backwards
  // from the service start, so the first song is AT 8:00 — not at 8:56 after
  // a 45-minute rehearsal stacked in front of it.
  const startAt = new Map<string, string>();
  if (base > 0) {
    for (const [id, ts] of itemStartTimes(items, base)) {
      startAt.set(id, new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    }
  }
  return (
    <div className="w-showflow">
      <div className="sf-controls">
        {liveItemId && (
          <span className="live-badge">
            <span className="rec-dot" /> LIVE
          </span>
        )}
        {heldByOther && (
          <button
            className="btn small"
            disabled={liveBusy}
            title={`${controller?.controllerName ?? "Someone else"} is controlling PCO Live. Take control to drive it from here.`}
            onClick={() => liveAction("toggle_control")}
          >
            Take control
          </button>
        )}
        <button
          className="btn small"
          disabled={liveBusy}
          title="Previous item"
          onClick={() => liveAction("go_to_previous_item")}
        >
          <Icon name="prev" size={13} />
        </button>
        <button
          className="btn small primary"
          disabled={liveBusy}
          title="Next item"
          onClick={() => liveAction("go_to_next_item")}
        >
          <Icon name="next" size={13} />
        </button>
      </div>
      {/* A failed live action used to go only to pco.status, which renders on
          the Planning Center page — so pressing next from a dashboard failed
          in complete silence. */}
      {liveError && <div className="error small">{liveError}</div>}
      {/* On a kiosk or TV this list follows the live item (Kiosk.tsx). */}
      <div className="showflow" data-kiosk-scrolls>
        {items.map((it) =>
        it.type === "header" ? (
          <div key={it.id} className="sf-header">
            {it.title}
          </div>
        ) : (
          <div key={it.id} className={`sf-item ${it.id === liveItemId ? "live" : ""}`}>
            <span className="sf-gutter">
              <span className="sf-at">{startAt.get(it.id) ?? ""}</span>
              <span className="sf-dur">{fmtLen(it.length)}</span>
            </span>
            <span className={`sf-type ${it.type}`} />
            <span className="sf-title">{it.title}</span>
            <SongKeyLeader item={it} />
            {it.id === liveItemId && <span className="sf-live">LIVE</span>}
          </div>
        ),
        )}
      </div>
    </div>
  );
}

function PlanItemWidget() {
  const pco = usePco();
  const { items, liveItemId, selectedPlanId } = pco;
  if (!selectedPlanId) return <PcoEmpty />;
  const real = items.filter((i) => i.type !== "header");
  const liveIdx = items.findIndex((i) => i.id === liveItemId);
  const current = liveIdx >= 0 ? items[liveIdx] : null;
  const next =
    liveIdx >= 0
      ? items.slice(liveIdx + 1).find((i) => i.type !== "header") ?? null
      : real[0] ?? null;
  // Songs answer the booth's next three questions in one line: who leads,
  // what key, which mic they're on.
  const detail = (it: (typeof items)[number] | null) => {
    if (!it || it.type !== "song" || !it.leader) return null;
    const mic = pco.micForLeader(it.leader);
    return `${it.leader}${mic ? ` · Mic ${mic}` : ""}`;
  };
  const row = (it: (typeof items)[number] | null, live: boolean) => (
    <div className={live ? "pi-now" : "pi-next"}>
      <div className="pi-row-main">
        <span className={`pi-label ${live ? "live" : ""}`}>{live ? "NOW" : "NEXT"}</span>
        <span className="pi-title">{it ? it.title : "—"}</span>
        {it?.key && <span className="sf-key">{it.key}</span>}
        {it && <span className={`pi-len ${live ? "" : "muted small"}`}>{fmtLen(it.length)}</span>}
      </div>
      {detail(it) && <div className="pi-detail muted small">{detail(it)}</div>}
    </div>
  );
  return (
    <div className="w-planitem">
      {row(current, true)}
      {row(next, false)}
    </div>
  );
}

// ---------------------------------------------------------- Switcher Cues
// The video operator's whole job is anticipation, so this widget answers
// exactly three questions, big enough to read from a lean-back position:
// what's live NOW, what's NEXT, and what does the switcher DO about it —
// the shot call and the ATEM macro cue. Deliberately zero automation: it
// tells a human what's coming; the human presses the buttons.
//
// Shot calls resolve per item: a "shots: ..." line in the item's PCO
// description wins; otherwise the first matching rule (one per line,
// `match = call`; match is a case-insensitive title substring, or `type:song`
// for every song). Macro cues use the same matching plus `@start` for the
// pre-service moment. Rules are edited in dashboard Edit mode on the booth
// and render everywhere, including web clients like the switcher screen.
const DEFAULT_SHOT_RULES = [
  "type:song = CU main vocalist · wide/float for team",
  "sermon = Wide + follow",
  "welcome = Wide crowd, push to host",
].join("\n");
const DEFAULT_MACRO_RULES = [
  "@start = MACRO 2 at service start (MACRO 4 if unstreamed)",
  "bumper = AFTER bumper ends → MACRO 3",
].join("\n");

function parseRules(text: string): { match: string; text: string }[] {
  return text
    .split("\n")
    .map((l) => l.split("="))
    .filter((p) => p.length >= 2 && p[0].trim())
    .map((p) => ({ match: p[0].trim().toLowerCase(), text: p.slice(1).join("=").trim() }));
}

function ruleFor(
  rules: { match: string; text: string }[],
  it: { title: string; type: string; description?: string } | null,
): string | null {
  if (!it) return null;
  // Per-item override straight from PCO: "shots: wide + lectern" in the
  // item description beats every rule.
  const m = (it.description ?? "").match(/shots?:\s*(.+)/i);
  if (m) return m[1].trim();
  const title = it.title.toLowerCase();
  for (const r of rules) {
    if (r.match === "@start") continue;
    if (r.match.startsWith("type:") ? it.type === r.match.slice(5) : title.includes(r.match))
      return r.text;
  }
  return null;
}

function SwitcherCuesWidget({ widget, editing, update }: WidgetProps) {
  const pco = usePco();
  const { items, liveItemId, selectedPlanId } = pco;
  const shotRules = parseRules(widget.config.shotRules ?? DEFAULT_SHOT_RULES);
  const macroRules = parseRules(widget.config.macroRules ?? DEFAULT_MACRO_RULES);
  if (editing) {
    return (
      <div className="w-switcher-edit" onMouseDown={(e) => e.stopPropagation()}>
        <span className="muted small">Shot calls — one per line, match = call</span>
        <textarea
          className="w-notes"
          rows={4}
          value={widget.config.shotRules ?? DEFAULT_SHOT_RULES}
          onChange={(e) => update({ shotRules: e.target.value })}
        />
        <span className="muted small">
          Macro cues — match = cue (`@start` shows before the service begins)
        </span>
        <textarea
          className="w-notes"
          rows={3}
          value={widget.config.macroRules ?? DEFAULT_MACRO_RULES}
          onChange={(e) => update({ macroRules: e.target.value })}
        />
        <span className="muted small">
          Tip: a "shots: …" line in a PCO item description overrides these.
        </span>
      </div>
    );
  }
  if (!selectedPlanId) return <PcoEmpty />;
  const real = items.filter((i) => i.type !== "header");
  const liveIdx = items.findIndex((i) => i.id === liveItemId);
  const current = liveIdx >= 0 ? items[liveIdx] : null;
  const next =
    liveIdx >= 0
      ? items.slice(liveIdx + 1).find((i) => i.type !== "header") ?? null
      : real[0] ?? null;
  const preService = liveIdx < 0;
  const macroCue = preService
    ? macroRules.find((r) => r.match === "@start")?.text ?? null
    : ruleFor(macroRules, next) ?? ruleFor(macroRules, current);
  const block = (it: typeof current, live: boolean) => (
    <div className={`sw-block ${live ? "sw-now" : "sw-next"}`}>
      <div className="pi-row-main">
        <span className={`pi-label ${live ? "live" : ""}`}>{live ? "NOW" : "NEXT"}</span>
        <span className="pi-title" style={{ fontSize: live ? undefined : "1.25em" }}>
          {it ? it.title : "—"}
        </span>
        {it && <span className="pi-len muted small">{fmtLen(it.length)}</span>}
      </div>
      {ruleFor(shotRules, it) && (
        <div className={live ? "pi-detail small" : "pi-detail"} style={{ color: "var(--accent-hi)" }}>
          🎥 {ruleFor(shotRules, it)}
        </div>
      )}
    </div>
  );
  return (
    <div className="w-planitem">
      {block(current, true)}
      {block(next, false)}
      {macroCue && (
        <div
          className="pi-detail"
          style={{
            marginTop: 6,
            padding: "6px 10px",
            borderRadius: 8,
            background: "var(--warn-dim, rgba(224,160,48,.15))",
            color: "var(--warn, #e0a030)",
            fontWeight: 600,
          }}
        >
          ⚡ {macroCue}
        </div>
      )}
    </div>
  );
}

// Permanent crew-signup QR: encodes the crew address /join (or PUBLIC_URL/join
// without one), which survives invite rotation by design, so a screen can
// display it forever.
function CrewQrWidget() {
  const [qr, setQr] = useState("");
  // Read the URL from settings (reactive), not the module-level PUBLIC_URL
  // snapshot: on the desktop that is "" until settings load, and on a kiosk
  // it is the LAN origin — both baked a wrong QR into a widget meant to be
  // shown forever. Fall back to the page origin so it is never empty.
  const { settings } = useProDeck();
  const base = settings?.public_url?.trim() || settings?.local_url?.trim() || PUBLIC_URL || (typeof location !== "undefined" ? location.origin : "");
  useEffect(() => {
    if (!base) return;
    import("qrcode")
      // The church's crew address when it's on: iPhones then get the app.
      .then((Q) => Q.toDataURL(crewJoinUrl(settings, base), { margin: 1, width: 320 }))
      .then(setQr)
      .catch(() => {});
  }, [base, settings?.crew_cloud, settings?.crew_url]); // eslint-disable-line react-hooks/exhaustive-deps
  // On the booth, a QR that encodes tauri://localhost or a LAN address is
  // worse than none: phones need browser access on AND a public URL.
  if (!IS_WEB && settings) {
    if (!settings.web_enabled)
      return <NeedsWeb hint="Turn on browser access so the crew can join from their phones" />;
    // The crew address works from anywhere too, with nothing to set up.
    if (!(settings.public_url ?? "").trim() && !crewJoinUrl(settings, ""))
      return (
        <NeedsWeb
          hint="Set a public URL so the join QR works away from the booth"
          action="Set a public URL"
        />
      );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "center" }}>
      {qr && <img src={qr} alt="Join ProDeck Crew" style={{ maxWidth: "80%", maxHeight: "75%", borderRadius: 8 }} />}
      <span className="muted small">Join ProDeck Crew — scan</span>
    </div>
  );
}

function PeopleWidget({ widget, editing, update }: WidgetProps) {
  const { team, selectedPlanId } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  if (team.length === 0) return <div className="widget-empty">No one scheduled</div>;

  const allTeams = Array.from(new Set(team.map((m) => m.team).filter(Boolean))).sort();
  const picked: string[] = widget.config.teams ?? [];
  const showAll = picked.length === 0;

  // While editing, expose a team checklist. Nothing checked = show everyone.
  if (editing) {
    const toggle = (t: string) =>
      update({
        teams: picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t],
      });
    return (
      <div className="w-config">
        <span className="muted small">Show teams</span>
        <div className="team-filter">
          {allTeams.map((t) => (
            <label
              key={t}
              className="tf-row"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <input
                type="checkbox"
                checked={picked.includes(t)}
                onChange={() => toggle(t)}
              />
              <span>{t}</span>
            </label>
          ))}
        </div>
        <span className="muted small">None checked → show all teams</span>
      </div>
    );
  }

  const visible = showAll ? team : team.filter((m) => picked.includes(m.team));
  if (visible.length === 0)
    return <div className="widget-empty">No one on the selected teams</div>;
  const rank = (s: string) =>
    ({ confirmed: 0, unconfirmed: 1, declined: 3 } as Record<string, number>)[
      s.toLowerCase()
    ] ?? 2;
  const byTeam: Record<string, TeamMember[]> = {};
  for (const m of visible) (byTeam[m.team] ??= []).push(m);
  for (const k of Object.keys(byTeam))
    byTeam[k].sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
  return (
    <div className="w-people">
      {Object.entries(byTeam).map(([name, members]) => {
        const inC = members.filter((m) => m.status.toLowerCase() === "confirmed").length;
        const outC = members.filter((m) => isDeclined(m.status)).length;
        return (
          <div key={name} className="team-group">
            <div className="team-name">
              <span>{name}</span>
              <span className="team-counts">
                {inC > 0 && <span className="tc-ok">{inC} in</span>}
                {outC > 0 && <span className="tc-no">{outC} out</span>}
              </span>
            </div>
            {members.map((m) => (
              <div key={m.id} className={`team-row ${m.status.toLowerCase()}`}>
                <Avatar src={m.photo} name={m.name} size={24} />
                <div className="t-info">
                  <span className="t-name">{m.name}</span>
                  <span className="t-pos">{m.position}</span>
                </div>
                <span className={`t-status ${m.status.toLowerCase()}`}>{m.status}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// Per-song leaders from PCO (the "Leader" item note, or the song description).
function SongLeadersWidget() {
  const { items, liveItemId, selectedPlanId } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  const songs = items.filter((i) => i.type === "song");
  if (songs.length === 0) return <div className="widget-empty">No songs in this plan</div>;
  return (
    <div className="w-leaders">
      {songs.map((s) => (
        <div key={s.id} className={`lead-row ${s.id === liveItemId ? "live" : ""}`}>
          <span className="lead-name">{s.title}</span>
          <SongKeyLeader item={s} className="lead-edit" />
        </div>
      ))}
    </div>
  );
}


function MicAssignmentWidget() {
  const { team, selectedPlanId, micCount, micFor, setMic, micRoster } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  const roster = micRoster();
  if (roster.length === 0)
    return <div className="widget-empty">No one on a mic</div>;
  // Conflicts count unique PEOPLE per mic — PCO schedules the same person as
  // several team entries (per position/time), and one human on one mic twice
  // is not a conflict.
  const use: Record<string, number> = {};
  const seen = new Set<string>();
  for (const m of team) {
    // Declined people aren't serving — their remembered mics must not
    // manufacture conflicts with this week's real assignments.
    if (isDeclined(m.status)) continue;
    const person = m.name.trim().toLowerCase();
    if (seen.has(person)) continue;
    seen.add(person);
    const mic = micFor(m.id, m.position).mic;
    if (mic) use[mic] = (use[mic] ?? 0) + 1;
  }
  return (
    <div className="mic-grid">
      {roster.map((m) => {
        const info = micFor(m.id, m.position);
        return (
          <MicCard
            key={m.id}
            name={m.name}
            photo={m.photo}
            position={m.position}
            value={info.mic}
            count={micCount}
            fromTemplate={info.fromTemplate}
            conflict={!!info.mic && use[info.mic] > 1}
            onChange={(v) => setMic(m.id, v)}
          />
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------- Mic Wall */

/* ----------------------------------------------------------- SPL meter */

// Map a dB-SPL value to a percent along the meter. The bar spans dBFS -60..0,
// and SPL = dBFS + calibration, so dBFS = spl - cal.
function splPct(spl: number, cal: number): number {
  return Math.max(0, Math.min(100, ((spl - cal + 60) / 60) * 100));
}
// A left→right gradient: green up to greenMax, amber up to yellowMax, red beyond.
function splGradient(greenMax: number, yellowMax: number, cal: number): string {
  const g = splPct(greenMax, cal);
  const y = splPct(Math.max(yellowMax, greenMax), cal);
  return `linear-gradient(90deg, var(--online) 0 ${g}%, var(--amber) ${g}% ${y}%, var(--live) ${y}% 100%)`;
}
// The zone color for the current reading (used to tint the big number).
function splZoneColor(spl: number, greenMax: number, yellowMax: number): string {
  return spl <= greenMax
    ? "var(--online)"
    : spl <= yellowMax
      ? "var(--amber)"
      : "var(--live)";
}

/* ----------------------------------------------------------- SPL + RTA combined */

function AudioMeterWidget({ widget, editing, update }: WidgetProps) {
  const {
    audioDb, audioDbA, audioDbC, audioPeakDb, audioRunning, audioError,
    splCalibration, setSplCalibration, settings, startAudio,
  } = useProDeck();
  const [inputs, setInputs] = useState<string[]>([]);
  const [bands, setBands] = useState<number[]>([]);
  const [hold, setHold] = useState(-100);
  const [calibrating, setCalibrating] = useState(false);
  const [measured, setMeasured] = useState("");
  // Readings collected while the calibration box is open. A handheld meter is
  // read as a settled number over a few seconds; taking ProDeck's value from
  // the single instant the button was pressed is what made two calibrations of
  // the same pink noise land in different places.
  const calSamples = useRef<number[]>([]);
  const device: string | null = widget.config.device ?? null;
  const cal = splCalibration;
  const greenMax = widget.config.greenMax ?? 90;
  const yellowMax = widget.config.yellowMax ?? 100;

  useEffect(() => {
    listAudioInputs().then(setInputs).catch(() => {});
  }, []);
  useEffect(() => {
    const un = on<number[]>("audio:rta", (b) => setBands(b));
    return () => {
      un.then((f) => f());
    };
  }, []);

  const dbfs = audioDb;
  const peakDbfs = audioPeakDb;
  useEffect(() => {
    if (!calibrating) {
      calSamples.current = [];
      return;
    }
    if (dbfs > -100) calSamples.current.push(dbfs);
  }, [calibrating, dbfs]);
  useEffect(() => {
    if (!audioRunning) {
      setHold(-100);
      return;
    }
    setHold((h) => (peakDbfs > h ? peakDbfs : h));
  }, [peakDbfs, audioRunning]);

  if (editing) {
    return (
      <div className="w-config">
        <span className="muted small">Input device</span>
        <select
          className="input"
          value={device ?? ""}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ device: e.target.value || null })}
        >
          <option value="">System default</option>
          {inputs.map((i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </select>
        <span className="muted small">Calibration — dB SPL at 0 dBFS (global)</span>
        <input
          className="input"
          type="number"
          value={cal}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => setSplCalibration(parseFloat(e.target.value) || 0)}
        />
        <span className="muted small">Green up to (dB SPL)</span>
        <input
          className="input"
          type="number"
          value={greenMax}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ greenMax: parseFloat(e.target.value) || 0 })}
        />
        <span className="muted small">Yellow up to — louder is red (dB SPL)</span>
        <input
          className="input"
          type="number"
          value={yellowMax}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => update({ yellowMax: parseFloat(e.target.value) || 0 })}
        />
      </div>
    );
  }

  // An idle meter used to be "--" over an unlit bar and an "idle" footer.
  // Teach instead: one button starts capture on the booth. Browsers can only
  // watch (the gateway has no start_audio_capture route), so no button there.
  if (!audioRunning)
    return IS_WEB ? (
      <NeedsAudio hint="Audio monitoring is off — start it on the booth computer" action={null} />
    ) : (
      <NeedsAudio hint={audioError ?? undefined} action="Start monitoring" onAction={() => startAudio(device)} />
    );

  const fill = Math.max(0, Math.min(100, ((dbfs + 60) / 60) * 100));
  const peakPct = Math.max(0, Math.min(100, ((peakDbfs + 60) / 60) * 100));
  const spl = Math.round(dbfs + cal);
  // C minus A, the practitioner's low-end check. Both readings share the same
  // calibration offset, so it cancels and the gap is meaningful even on a
  // booth that has never been calibrated. Roughly 10-15 dB is a balanced
  // full-range mix; consistently above that is a bottom end running away.
  const spread =
    audioDbA > -100 && audioDbC > -100 ? Math.round(audioDbC - audioDbA) : null;
  // Say which curve the number is, because "94 dB" means different things
  // through A and through C and the difference is the whole point.
  const weightLabel =
    settings?.spl_freq_weighting === "c"
      ? "dB(C) SPL"
      : settings?.spl_freq_weighting === "z"
        ? "dB SPL (unweighted)"
        : "dB(A) SPL";
  function applyCal() {
    const m = parseFloat(measured);
    if (!Number.isFinite(m) || !audioRunning) return;
    // Average the level over the whole time the box was open, in the mean-square
    // domain rather than in dB — averaging decibels weights the quiet moments
    // too heavily and lands low.
    const xs = calSamples.current;
    const ref =
      xs.length > 0
        ? 10 * Math.log10(xs.reduce((a: number, d: number) => a + Math.pow(10, d / 10), 0) / xs.length)
        : dbfs;
    setSplCalibration(Math.round((m - ref) * 10) / 10);
    setCalibrating(false);
    setMeasured("");
    calSamples.current = [];
  }

  return (
    <div className="w-audiometer">
      <div className="am-top">
        <div className="spl-readout">
          <span
            className="spl-num"
            style={audioRunning ? { color: splZoneColor(spl, greenMax, yellowMax) } : undefined}
          >
            {audioRunning ? spl : "--"}
          </span>
          <span className="spl-unit">{weightLabel}</span>
          {spread !== null && audioRunning && (
            <span
              className={`spl-spread ${spread > 15 ? "hot" : ""}`}
              title="C minus A — how much of the level is low end. Roughly 10-15 dB is a balanced full-range mix; above that the bottom is running away."
            >
              C−A {spread}
            </span>
          )}
        </div>
        <div className="am-actions" onMouseDown={(e) => e.stopPropagation()}>
          {audioRunning && (
            <button
              className={`btn small ${calibrating ? "primary" : "ghost"}`}
              title="Match this meter to a real SPL meter — changes readings on every screen"
              onClick={() => setCalibrating((c) => !c)}
            >
              Calibrate…
            </button>
          )}
          {audioRunning ? (
            <button className="btn small ghost" onClick={() => stopAudioCapture()}>
              Stop
            </button>
          ) : (
            <button className="btn small primary" onClick={() => startAudio(device)}>
              Monitor
            </button>
          )}
        </div>
      </div>
      <div className="spl-meter" style={{ background: splGradient(greenMax, yellowMax, cal) }}>
        <div className="spl-unlit" style={{ width: `${100 - fill}%` }} />
        {audioRunning && <div className="spl-peak" style={{ left: `${peakPct}%` }} />}
      </div>
      {calibrating && audioRunning && (
        <div className="spl-cal" onMouseDown={(e) => e.stopPropagation()}>
          <span className="muted small">Read your real SPL meter, enter it:</span>
          <div className="spl-cal-row">
            <input
              className="input"
              type="number"
              placeholder="e.g. 85"
              value={measured}
              onChange={(e) => setMeasured(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyCal()}
            />
            <span className="muted small">dB SPL</span>
            <button className="btn small primary" onClick={applyCal}>
              Calibrate
            </button>
          </div>
        </div>
      )}
      <div className="am-rta">
        {!audioRunning || bands.length === 0 ? (
          <div className="rta-idle">{audioRunning ? "Analyzing…" : "Monitoring off"}</div>
        ) : (
          <RtaGraph bands={bands} />
        )}
      </div>
      <div
        className="am-foot muted small"
        title={audioRunning ? `raw input level ${Math.round(dbfs)} dBFS` : undefined}
      >
        {audioRunning
          ? dbfs <= -59
            ? "quiet"
            : `peak ${Math.round(hold + cal)} dB`
          : "idle"}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Sunday readiness */

// One glance, one button: everything the booth needs running before a
// service, each row green or red, and "Get ready" fixes whatever it can
// (connect PP, pick this week's plan, start sync, start audio). Rows ProDeck
// can't fix itself (desk, TapLink edge) say what to check instead.
function ReadinessWidget() {
  const pl = useProDeck();
  const pco = usePco();
  const [tap, setTap] = useState<TapEdgeState | null>(null);
  const [deskSnap, setDeskSnap] = useState<AvantisSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pl.settings?.tap_enabled) tapEdgeState().then(setTap).catch(() => {});
    avantisState().then(setDeskSnap).catch(() => {});
    const subs = [
      on<AvantisSnapshot>("avantis:state", setDeskSnap),
      on<{ connected: boolean }>("avantis:status", (s) =>
        setDeskSnap((p) => (p ? { ...p, connected: s.connected } : p)),
      ),
    ];
    return () => {
      subs.forEach((u) => u.then((f) => f()));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pl.settings?.tap_enabled]);
  const deskUp = !!deskSnap?.connected;

  // The desk only transmits mute CHANGES and this board runs solid-state
  // (saved, never recalled) — so ProDeck caches every state it has ever seen
  // across restarts. A mapped mic is only "unknown" if it has NEVER been
  // touched while ProDeck was listening: a one-time setup task per channel.
  const mappedMics = Object.values(pco.micDeskMap ?? {});
  const knownMics = mappedMics.filter((id) => deskSnap?.mutes?.[id] !== undefined).length;

  // Weekly desk names: compare what the vocal channels are called on the
  // console against this week's roster — stale names get a one-tap fix right
  // here instead of a trip into Planning Center.
  const weeklyNames = deskUp ? pco.weeklyMicNames() : [];
  const staleNames = weeklyNames.filter((p) =>
    p.targets.some((t) => (deskSnap?.names?.[t] ?? "").trim() !== p.label),
  );
  const [pushingNames, setPushingNames] = useState(false);
  async function pushWeeklyNames() {
    const total = staleNames.reduce((n, p) => n + p.targets.length, 0);
    const summary = staleNames.map((p) => `Mic ${p.mic} → ${p.label}`).join(" · ");
    if (!(await askConfirm(`Rename ${total} desk channels for this week?\n${summary}`))) return;
    setPushingNames(true);
    try {
      for (const p of staleNames)
        for (const t of p.targets) await avantisSetName(t, p.label).catch(() => {});
    } finally {
      setPushingNames(false);
    }
  }

  // "This week's plan": the first plan dated today or later. Shares
  // lib/planPick with the store's auto-target so the readiness tile can't
  // disagree with the thing that actually selects the plan — and so this
  // copy doesn't re-acquire the bug that one just lost, where dating a plan
  // from Planning Center's display text read "December 23 & 24, 2026" as
  // 2024 and marked every two-day service long expired.
  const now = Date.now();
  const targetPlan = pco.plans.find((p) => freshness(p, now) === "fresh") ?? null;
  const planOk = !!pco.selectedPlanId && (!targetPlan || pco.selectedPlanId === targetPlan.id);

  interface Row {
    label: string;
    ok: boolean;
    detail: string;
  }
  const rows: Row[] = [
    {
      label: "Pro",
      ok: pl.connected,
      detail: pl.connected ? pl.host || "connected" : "not connected",
    },
    {
      label: "Plan",
      ok: planOk,
      detail: planOk
        ? pco.plans.find((p) => p.id === pco.selectedPlanId)?.date ?? "selected"
        : targetPlan
          ? `should be ${targetPlan.date}`
          : "no plan selected",
    },
    { label: "Sync", ok: pco.syncing, detail: pco.syncing ? "live" : "off" },
    {
      label: "Audio",
      ok: pl.audioRunning,
      detail: pl.audioRunning ? "listening" : "off",
    },
    ...(pl.settings?.avantis_enabled
      ? [
          {
            label: "Desk",
            ok: deskUp,
            detail: deskUp ? "mirroring" : "check power / network",
          },
          ...(deskUp && mappedMics.length > 0
            ? [
                {
                  label: "Mic states",
                  ok: knownMics === mappedMics.length,
                  detail:
                    knownMics === mappedMics.length
                      ? `all ${mappedMics.length} tracked`
                      : `${knownMics}/${mappedMics.length} known — tap each vocal mute once; ProDeck remembers from then on`,
                },
              ]
            : []),
          ...(deskUp && weeklyNames.length > 0
            ? [
                {
                  label: "Names",
                  ok: staleNames.length === 0,
                  detail:
                    staleNames.length === 0
                      ? "match this week"
                      : `${staleNames.length} stale`,
                },
              ]
            : []),
        ]
      : []),
    ...(pl.settings?.tap_enabled
      ? [
          {
            label: "TapLink",
            ok: tap?.state === "default",
            detail: tap ? (tap.state === "default" ? "on default" : `on "${tap.state}"`) : "unreachable",
          },
        ]
      : []),
  ];
  const allOk = rows.every((r) => r.ok);

  // Fix what's fixable, in dependency order. Best-effort: each row re-renders
  // from real state, so anything that didn't take stays red and honest.
  async function getReady() {
    setBusy(true);
    try {
      const s = pl.settings;
      if (!pl.connected && s?.pp_host) await pl.connect(s.pp_host, s.pp_port).catch(() => {});
      if (targetPlan && pco.selectedPlanId !== targetPlan.id) {
        pco.selectPlan(targetPlan.id);
        await new Promise((r) => setTimeout(r, 1500)); // let the plan load
      }
      if (!pco.syncing && (pco.selectedPlanId || targetPlan)) await pco.startSync();
      if (!pl.audioRunning && !IS_WEB)
        await startAudioCapture(s?.audio_input ?? null).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  // Compact layout: healthy checks are one-word pills (detail in the
  // tooltip); only failing checks spend pixels explaining themselves.
  return (
    <div className="w-ready">
      <div className="w-ready-chips">
        {rows.map((r) => (
          <span
            key={r.label}
            className={`w-ready-chip ${r.ok ? "ok" : "bad"}`}
            title={r.detail}
          >
            <span className={`hl-dot ${r.ok ? "ok" : "bad"}`} />
            {r.label}
            {!r.ok && <span className="w-ready-why">{r.detail}</span>}
          </span>
        ))}
      </div>
      <div className="w-ready-actions">
        {allOk && <span className="w-ready-all">✓ Ready for service</span>}
        {!allOk && !IS_WEB && (
          <button className="btn small primary" disabled={busy} onClick={getReady}>
            {busy ? "Getting ready…" : "Get ready"}
          </button>
        )}
        {staleNames.length > 0 && !IS_WEB && deskControlSupported(deskSnap?.model) && (
          <button className="btn small" disabled={pushingNames} onClick={pushWeeklyNames}>
            {pushingNames ? "Renaming…" : `Write ${staleNames.length} mic name${staleNames.length === 1 ? "" : "s"} to console`}
          </button>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Avantis desk */

// Read-only mirror of the sound desk: every named channel with its live mute
// state, fader position, and desk colour. The tile a volunteer reads when the
// question is "is the pastor's mic on?" — without touching the console.
const AVANTIS_COLORS: Record<number, string> = {
  1: "#e0645b", // red
  2: "#3fcf8e", // green
  3: "#f0b429", // yellow
  4: "#5b8def", // blue
  5: "#b07ce8", // purple
  6: "#5bc8ef", // light blue
  7: "#eef3fa", // white
};
const KIND_LABEL: Record<string, string> = {
  input: "In", dca: "DCA", main: "Main", grp: "Grp", sgrp: "Grp",
  aux: "Aux", saux: "Aux", mtx: "Matrix", smtx: "Matrix", fxs: "FX", sfxs: "FX", fxr: "FXr", mgrp: "MGrp",
  ufxs: "UFX", ufxr: "UFXr",
};
/** Output buses: picked by hand, never part of "show all". */
const OUTPUT_KINDS = ["aux", "saux", "mtx", "smtx"];
const KIND_ORDER = ["main", "dca", "input", "grp", "sgrp", "aux", "saux", "mtx", "smtx", "fxs", "sfxs", "fxr", "ufxs", "ufxr", "mgrp"];

import { fmtSince, muteConfidence, wavesState } from "../lib/deskConfidence";

function faderDb(v: number): string {
  const db = (v / 127) * 64 - 54;
  if (v === 0) return "-∞";
  return `${db >= 0 ? "+" : ""}${db.toFixed(0)} dB`;
}

function AvantisWidget({ widget, editing, update }: WidgetProps) {
  const { settings } = useProDeck();
  const [snap, setSnap] = useState<AvantisSnapshot | null>(null);
  // Watch list: channel ids this tile shows. Empty/absent = every named
  // channel. Each widget instance keeps its own list, so one dashboard can
  // have a "Vocals" tile and another a "Band" tile.
  const picked: string[] = widget.config.channels ?? [];
  // Control is opt-in PER TILE and admin-only: a monitoring tile stays inert
  // no matter who taps it; a control tile mirrors the desk's own mute keys.
  const allowControl: boolean = !!widget.config.allowControl;
  const [isAdmin, setIsAdmin] = useState(!IS_WEB);
  useEffect(() => {
    if (IS_WEB) webWhoami().then((w) => setIsAdmin(w.tier === "admin")).catch(() => {});
  }, []);
  // A desk ProDeck only watches (Yamaha, for now) never shows controls,
  // whatever the tile says; the backend refuses the writes as well.
  const deskWritable = deskControlSupported(snap?.model) && snap?.controlSupported !== false;
  const canControl = allowControl && isAdmin && deskWritable;

  useEffect(() => {
    avantisState().then(setSnap).catch(() => {});
    const subs = [
      on<AvantisSnapshot>("avantis:state", setSnap),
      on<{ connected: boolean }>("avantis:status", (s) =>
        setSnap((p) => (p ? { ...p, connected: s.connected } : p)),
      ),
    ];
    return () => {
      subs.forEach((u) => u.then((f) => f()));
    };
  }, []);

  const named = Object.entries(snap?.names ?? {})
    .filter(([, name]) => name.trim())
    .map(([id, name]) => {
      const [kind, idxs] = id.split(":");
      return { id, kind, idx: parseInt(idxs), name };
    })
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.idx - b.idx,
    );

  if (editing) {
    const toggle = (id: string) =>
      update({
        channels: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id],
      });
    const groups = new Map<string, typeof named>();
    for (const r of named) {
      const g = KIND_LABEL[r.kind] ?? r.kind;
      (groups.get(g) ?? groups.set(g, []).get(g)!).push(r);
    }
    return (
      <div className="w-avantis av-pick" onMouseDown={(e) => e.stopPropagation()}>
        <div className="w-avantis-head">
          <span className="muted small">
            {picked.length === 0
              ? "Showing every named channel. Check some to watch only those, or pick Aux and Matrix outputs like the lobby and outside feeds."
              : `Watching ${picked.length} channel${picked.length === 1 ? "" : "s"}.`}
          </span>
          {picked.length > 0 && (
            <button className="btn small ghost" onClick={() => update({ channels: [] })}>
              Show all
            </button>
          )}
        </div>
        <label className="av-pick-item" style={{ maxWidth: 380 }}>
          <input
            type="checkbox"
            checked={allowControl}
            onChange={(e) => update({ allowControl: e.target.checked })}
          />
          <span>
            Allow mute control from this tile (admin only — taps press the
            desk's mute keys)
          </span>
        </label>
        {named.length === 0 ? (
          <p className="muted small">Connect the desk to load channel names.</p>
        ) : (
          [...groups.entries()].map(([g, rows]) => (
            <div key={g}>
              <div className="av-pick-group">{g}</div>
              <div className="av-pick-grid">
                {rows.map((r) => (
                  <label key={r.id} className={`av-pick-item ${picked.includes(r.id) ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={picked.includes(r.id)}
                      onChange={() => toggle(r.id)}
                    />
                    <span>{r.name}</span>
                    <span className="muted small">{r.idx}</span>
                  </label>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  if (!settings?.avantis_enabled)
    return settings ? (
      <NeedsDesk />
    ) : (
      <div className="widget-empty">The sound desk is off. Turn it on in Settings, Connections, Sound Console.</div>
    );
  if (!snap || !snap.connected)
    return <NeedsDesk offline hint="Can't reach the console — check it's on and networked" />;

  // "Show all" means the mixing channels. Aux and matrix outputs (monitor,
  // lobby and outside feeds) show once someone picks them.
  const rows = picked.length === 0 ? named.filter((r) => !OUTPUT_KINDS.includes(r.kind)) : named.filter((r) => picked.includes(r.id));

  return (
    <div className="w-avantis">
      <div className="w-avantis-head">
        <span className="chip online" title={allowControl && !deskWritable ? "ProDeck can only watch this desk for now" : undefined}>
          {canControl ? "control" : allowControl && !deskWritable ? "view only" : "mirroring"}
        </span>
        {snap.scene != null && (
          <span className="muted small">
            Scene {snap.scene}
            {settings?.avantis_scene_labels?.[String(snap.scene)]
              ? ` — ${settings.avantis_scene_labels[String(snap.scene)]}`
              : snap.sceneName
                ? ` · ${snap.sceneName}`
                : ""}
            {snap.sceneAt ? ` · ${fmtSince(snap.sceneAt, Date.now())}` : ""}
          </span>
        )}
        {(() => {
          const ws = wavesState(snap.scene, settings?.avantis_waves_on_scene ?? 0, settings?.avantis_waves_off_scene ?? 0);
          if (ws === "unknown") return null;
          return (
            <span className={`chip ${ws === "on" ? "online" : "warn"}`} title="From the last scene recall the desk announced">
              Waves {ws.toUpperCase()}
            </span>
          );
        })()}
        {canControl && (
          <select
            className="input av-scene-pick"
            value=""
            title="Recall a scene on the desk"
            onChange={async (e) => {
              const v = e.target.value;
              e.target.value = "";
              const n =
                v === "other"
                  ? parseInt((await askText("Recall which scene? (1-500)", "")) ?? "")
                  : parseInt(v);
              if (!Number.isFinite(n) || n < 1 || n > 500) return;
              const label = settings?.avantis_scene_labels?.[String(n)];
              // A scene resets the whole console — never one accidental tap.
              if (
                await askConfirm(
                  `Recall scene ${n}${label ? ` — ${label}` : ""} on the Avantis? This changes the entire desk state.`,
                )
              )
                avantisRecallScene(n).catch(() => {});
            }}
          >
            <option value="">Recall scene…</option>
            {Object.entries(settings?.avantis_scene_labels ?? {})
              .sort((a, b) => parseInt(a[0]) - parseInt(b[0]))
              .map(([n, l]) => (
                <option key={n} value={n}>
                  {n} — {l}
                </option>
              ))}
            <option value="other">Scene number…</option>
          </select>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="muted small">
          Listening… channel names load on connect; mutes and faders appear as
          the desk transmits changes.
        </p>
      ) : (
        <>
          {/* Named mute groups get big toggle buttons on control tiles —
              they're the desk's own "mute the whole stage" switches. */}
          {canControl && rows.some((r) => r.kind === "mgrp") && (
            <div className="av-mgrps">
              {rows
                .filter((r) => r.kind === "mgrp")
                .map((r) => {
                  const active = snap.mutes[r.id] === true;
                  return (
                    <button
                      key={r.id}
                      className={`av-mgrp ${active ? "active" : ""}`}
                      title={`Mute Group ${r.idx} — ${active ? "release" : "engage"}`}
                      onClick={() => avantisSetMute(r.id, !active).catch(() => {})}
                    >
                      {r.name}
                      <span className="av-mgrp-state">{active ? "MUTED" : "open"}</span>
                    </button>
                  );
                })}
            </div>
          )}
          <div className="w-avantis-grid">
            {rows
              .filter((r) => !(canControl && r.kind === "mgrp"))
              .map((r) => {
                const muted = snap.mutes[r.id];
                const fader = snap.faders[r.id];
                const col = AVANTIS_COLORS[snap.colors[r.id] ?? 0];
                const conf = muteConfidence(snap, r.id);
                const cls = `av-chan ${muted === true ? "muted" : muted === false ? "live" : ""} ${conf === "remembered" ? "remembered" : ""}`;
                const rememberedTitle =
                  conf === "remembered"
                    ? ` — remembered${snap.muteSeen?.[r.id] ? ` from ${fmtSince(snap.muteSeen[r.id], Date.now())}` : ""}, not confirmed since the desk connected. Tap its mute on the desk to confirm.`
                    : "";
                // ±1 dB per press (the protocol maps 64 dB across 127 steps).
                const nudge = (d: number) => {
                  const cur = snap.faders[r.id];
                  if (cur === undefined) return;
                  avantisSetFader(r.id, Math.max(0, Math.min(127, cur + d))).catch(() => {});
                };
                return (
                  <div
                    key={r.id}
                    className={cls}
                    style={col ? { borderLeftColor: col } : undefined}
                    title={`${KIND_LABEL[r.kind] ?? r.kind} ${r.idx}${rememberedTitle}`}
                  >
                    <span className="av-name">{r.name}</span>
                    <span className="av-sub">
                      {muted === true ? (conf === "remembered" ? "MUTED?" : "MUTED") : muted === false ? (conf === "remembered" ? "live?" : "live") : "—"}
                      {fader !== undefined ? ` · ${faderDb(fader)}` : ""}
                    </span>
                    {canControl && (
                      <div className="av-ctl-row">
                        <button
                          className={`btn small ${muted === true ? "" : "danger"}`}
                          title={
                            muted === true
                              ? "Unmute on the desk"
                              : "Mute on the desk (unknown state mutes — the safe direction)"
                          }
                          onClick={() => avantisSetMute(r.id, muted !== true).catch(() => {})}
                        >
                          {muted === true ? "Unmute" : "Mute"}
                        </button>
                        {fader !== undefined && (
                          <>
                            <button className="btn small ghost" title="−1 dB" onClick={() => nudge(-2)}>
                              −
                            </button>
                            <button className="btn small ghost" title="+1 dB" onClick={() => nudge(2)}>
                              +
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- Service Tracking */

function fmtSec(s: number): string {
  if (s <= 0) return "—";
  const t = Math.round(s);
  const m = Math.floor(t / 60);
  const sec = t % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function ServiceTrackingWidget() {
  const { rows, resetPlan, rehearsal, rehearsalAuto, setRehearsal, loadError } = useTracking();
  const { selectedPlanId } = usePco();
  // Loud, because the failure mode it replaces was silent: the service simply
  // wasn't being recorded and nobody knew until the report came up empty.
  if (loadError)
    return (
      <div className="widget-empty">
        <span className="error">Not recording — {loadError}</span>
      </div>
    );
  // Tracking rows come from the selected PCO plan — no plan, nothing to track.
  if (!selectedPlanId) return <PcoEmpty />;
  if (rows.length === 0) return <div className="widget-empty">No plan loaded</div>;
  const plannedTotal = rows.reduce((s, r) => s + r.planned, 0);
  const actualTotal = rows.reduce((s, r) => s + (r.tracked ? r.actual : 0), 0);
  return (
    <div className="w-track">
      <div className="track-bar">
        <span className="muted small">planned {fmtSec(plannedTotal)} · actual {fmtSec(actualTotal)}</span>
        <button
          className={`btn small ${rehearsal ? "primary" : "ghost"}`}
          title={
            rehearsalAuto
              ? "Set from the scheduled service time — rehearsals are tracked separately so they never mix into the service's report. Click to override."
              : "Manually set — click to switch, or press auto to follow the service time again."
          }
          onClick={() => setRehearsal(!rehearsal)}
        >
          {rehearsal ? "Rehearsal" : "Service"}
        </button>
        {!rehearsalAuto && (
          <button className="btn small ghost" title="Follow the scheduled service time" onClick={() => setRehearsal(null)}>
            auto
          </button>
        )}
        <button
          className="btn small ghost"
          title="Erase this service's tracked times and SPL. Saved reports are untouched."
          onClick={async () => {
            // One unlabelled click used to wipe a whole service. Name what's
            // about to go, and where it still survives.
            const tracked = rows.filter((r) => r.tracked).length;
            const mins = Math.round(
              rows.reduce((s, r) => s + (r.tracked ? r.actual : 0), 0) / 60,
            );
            if (
              await askConfirm(
                `Erase tracking for this ${rehearsal ? "rehearsal" : "service"} — ${tracked} item${
                  tracked === 1 ? "" : "s"
                }, ${mins} min recorded? This can't be undone. Reports you've already saved are not affected.`,
                "Erase",
              )
            )
              resetPlan();
          }}
        >
          Reset
        </button>
      </div>
      <div className="track-head">
        <span className="tc-title">Item</span>
        <span className="tc">Plan</span>
        <span className="tc">Actual</span>
        <span className="tc">Δ</span>
        <span className="tc">SPL pk/avg</span>
      </div>
      <div className="track-rows">
        {rows.map((r) => {
          const delta = r.tracked ? Math.round(r.actual - r.planned) : null;
          return (
            <div key={r.itemId} className={`track-row ${r.live ? "live" : ""}`}>
              <span className="tc-title">{r.title}</span>
              <span className="tc mono">{fmtSec(r.planned)}</span>
              <span className="tc mono">{r.tracked ? fmtSec(r.actual) : "—"}</span>
              <span
                className={`tc mono ${delta != null ? (delta > 0 ? "over" : "under") : ""}`}
              >
                {delta != null ? `${delta > 0 ? "+" : ""}${delta}s` : "—"}
              </span>
              <span className="tc mono">
                {r.splPeak > -100
                  ? `${Math.round(r.splPeak)}/${Math.round(r.splAvg)}`
                  : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Playlist control */

/* ----------------------------------------------------------- OpenLP */

const OPENLP_SCREEN: Record<string, string> = { live: "On screen", blank: "Blank", theme: "Theme only", desktop: "Desktop" };

// What OpenLP has live, the slide on screen and the next one, and the
// service order. With the control grant: move slides and items, blank, and
// put any item live.
function OpenLpWidget() {
  const { settings } = useProDeck();
  const { can } = usePerms();
  const canControl = can("control");
  const snap = useOpenLp(!!settings?.openlp_enabled);
  const [err, setErr] = useState("");
  if (!settings?.openlp_enabled) return <NeedsOpenLp />;
  if (!snap?.connected) return <NeedsOpenLp offline hint={snap?.error || "Can't reach OpenLP. Is it open, with its Remote on?"} />;
  const { now, next } = currentAndNext(snap);
  const screen = screenState(snap);
  const act = (a: OpenLpAction) => {
    setErr("");
    openlpAction(a).catch((e) => setErr(String(e)));
  };
  const go = (id: string) => {
    setErr("");
    openlpGoItem(id).catch((e) => setErr(String(e)));
  };
  return (
    <div className="w-openlp">
      <div className="olp-head">
        <span className="olp-title">{snap.item?.title || "Nothing live"}</span>
        <span className={`olp-screen ${screen}`}>{OPENLP_SCREEN[screen]}</span>
      </div>
      <div className="olp-slides">
        <div className="olp-now">
          {now ? (
            <>
              {now.tag && <span className="olp-tag">{now.tag}</span>}
              <span className="olp-text">{now.text || "(picture)"}</span>
            </>
          ) : (
            <span className="muted small">No slide live</span>
          )}
        </div>
        {next && (
          <div className="olp-next">
            <span className="olp-next-label">Next</span>
            {next.tag && <span className="olp-tag">{next.tag}</span>}
            <span className="olp-text">{next.text || "(picture)"}</span>
          </div>
        )}
      </div>
      {canControl && (
        <div className="olp-ctl">
          <button className="btn small" onClick={() => act("prev_item")} title="Previous service item">Item back</button>
          <button className="btn small" onClick={() => act("prev_slide")} title="Previous slide">Slide back</button>
          <button className="btn small primary" onClick={() => act("next_slide")} title="Next slide">Next slide</button>
          <button className="btn small" onClick={() => act("next_item")} title="Next service item">Next item</button>
          {screen === "live" ? (
            <button className="btn small danger" onClick={() => act("blank")} title="Blank the screens">Blank</button>
          ) : (
            <button className="btn small primary" onClick={() => act("show")} title="Show the slides again">Show</button>
          )}
        </div>
      )}
      {err && <p className="error small">{err}</p>}
      {snap.items.length > 0 && (
        <ol className="olp-items">
          {snap.items.map((it) => {
            const live = it.id === snap.item?.id;
            return (
              <li key={it.id} className={live ? "live" : ""}>
                {canControl && !live ? (
                  <button className="olp-item-btn" onClick={() => go(it.id)} title="Put this item live">
                    {it.title}
                  </button>
                ) : (
                  <span>{it.title}</span>
                )}
                <span className="olp-plugin">{it.plugin}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- Mission Control */

// One-glance health of every department.
function HealthStripWidget() {
  const { subsystems } = useAlerts();
  return (
    <div className="w-health">
      {subsystems.map((s) => (
        <div key={s.key} className={`hs-item ${s.state}${s.flash ? " flash" : ""}`}>
          <span className="hs-dot" />
          <div className="hs-text">
            <span className="hs-label">{s.label}</span>
            <span className="hs-detail">{s.detail}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// NOW / NEXT / IN 2 — the director's pre-cue peek.
function RunOrderWidget() {
  const { items, liveItemId, selectedPlanId } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  const reals = items.filter((i) => i.type !== "header");
  const liveIdx = items.findIndex((i) => i.id === liveItemId);
  const cur = liveIdx >= 0 ? items[liveIdx] : null;
  const after =
    liveIdx >= 0 ? items.slice(liveIdx + 1).filter((i) => i.type !== "header") : reals;
  const next = after[0] ?? null;
  const in2 = after[1] ?? null;
  return (
    <div className="w-runorder">
      <div className="ro-now">
        <span className="ro-tag live">NOW</span>
        <span className="ro-title">{cur ? cur.title : "—"}</span>
        {cur?.key && <span className="sf-key">{cur.key}</span>}
        {cur && <span className="ro-len">{fmtLen(cur.length)}</span>}
      </div>
      <div className="ro-line">
        <span className="ro-tag">NEXT</span>
        <span className="ro-title">{next ? next.title : "—"}</span>
        {next?.key && <span className="sf-key">{next.key}</span>}
        {next && <span className="ro-len muted small">{fmtLen(next.length)}</span>}
      </div>
      <div className="ro-line dim">
        <span className="ro-tag">IN 2</span>
        <span className="ro-title">{in2 ? in2.title : "—"}</span>
        {in2?.key && <span className="sf-key">{in2.key}</span>}
        {in2 && <span className="ro-len muted small">{fmtLen(in2.length)}</span>}
      </div>
    </div>
  );
}

// Run-of-show pacing: are we ahead of or behind the plan, right now?
function ServiceTimelineWidget() {
  const { rows } = useTracking();
  const { selectedPlanId } = usePco();
  if (!selectedPlanId) return <PcoEmpty />;
  if (rows.length === 0) return <div className="widget-empty">No plan loaded</div>;
  const plannedTotal = rows.reduce((s, r) => s + r.planned, 0);
  const reached = rows.filter((r) => r.tracked);
  const plannedSoFar = reached.reduce((s, r) => s + r.planned, 0);
  const actualSoFar = reached.reduce((s, r) => s + r.actual, 0);
  const delta = Math.round(actualSoFar - plannedSoFar);
  const pct = plannedTotal > 0 ? Math.min(100, (actualSoFar / plannedTotal) * 100) : 0;
  const state = Math.abs(delta) <= 15 ? "ontime" : delta > 0 ? "over" : "under";
  const label =
    state === "ontime"
      ? "ON TIME"
      : `${delta > 0 ? "+" : "−"}${fmtSec(Math.abs(delta))} ${delta > 0 ? "OVER" : "UNDER"}`;
  return (
    <div className="w-timeline">
      <div className="tl-head">
        <span className="muted small">Run of show</span>
        <span className={`tl-delta ${state}`}>{label}</span>
      </div>
      <div className="tl-bar">
        <div className={`tl-fill ${state}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="tl-foot muted small">
        elapsed {fmtSec(actualSoFar)} · planned {fmtSec(plannedTotal)}
      </div>
    </div>
  );
}

// Big countdown to a target time (service start, segment, etc.).
function ServiceClockWidget({ widget, editing, update }: WidgetProps) {
  const { serviceTimes } = usePco();
  // Like the phone's Home screen: while ProPresenter runs a timer (the
  // pre-service countdown, a sermon clock), show that, since it's the number
  // the room is watching. Off in Edit for a plain service countdown.
  const proTimer = useLiveTimers().find((t) => t.state === "running");
  const followPro = widget.config.followPro !== false;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A hand-typed HH:MM overrides Planning Center. It used to be the ONLY
  // source, which meant a fixed time all morning — wrong for every service
  // but one, and "Set a target time in Edit" on every fresh kiosk.
  const manual: string = widget.config.target ?? "";
  const wall = new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  if (editing) {
    return (
      <div className="w-config">
        <span className="muted small">
          {manual ? "Counting to a fixed time each day." : "Following Planning Center: the next service time on this plan."}
        </span>
        <div className="field-row">
          <input
            className="input"
            type="time"
            value={manual}
            onMouseDown={(e) => e.stopPropagation()}
            onChange={(e) => update({ target: e.target.value })}
          />
          {manual && (
            <button className="btn small ghost" onMouseDown={(e) => e.stopPropagation()} onClick={() => update({ target: "" })}>
              Follow Planning Center
            </button>
          )}
        </div>
        <span className="muted small">Leave the time empty to follow the plan's service times automatically.</span>
        <label className="field-row" onMouseDown={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={followPro} onChange={(e) => update({ followPro: e.target.checked })} />
          <span className="small">Show ProPresenter's timer while one is running</span>
        </label>
      </div>
    );
  }
  if (followPro && proTimer) {
    return (
      <div className="w-svcclock">
        <span className="sc-label">{proTimer.name.toUpperCase()}</span>
        <span className="sc-big live">{proTimer.time}</span>
        <span className="sc-wall muted small">{wall}</span>
      </div>
    );
  }

  let label: string;
  let big: string;
  let cls = "";
  const mmss = (sec: number) => {
    const s = Math.abs(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  };
  if (/^\d{1,2}:\d{2}$/.test(manual)) {
    const [h, m] = manual.split(":").map(Number);
    const tgt = new Date(now);
    tgt.setHours(h, m, 0, 0);
    const diff = Math.round((tgt.getTime() - now) / 1000);
    const before = diff > 0;
    label = before ? "ON AIR IN" : "ON AIR";
    big = before ? mmss(diff) : `+${mmss(diff)}`;
    cls = before ? (diff <= 60 ? "urgent" : "") : "live";
  } else {
    const p = servicePhase(serviceTimes, now);
    if (p.phase === "before") {
      label = `ON AIR IN${p.time.name ? ` · ${p.time.name}` : ""}`;
      big = mmss(p.secondsUntil);
      cls = p.secondsUntil <= 60 ? "urgent" : "";
    } else if (p.phase === "live") {
      label = `ON AIR${p.time.name ? ` · ${p.time.name}` : ""}`;
      big = `+${mmss(p.secondsSince)}`;
      cls = "live";
    } else {
      return (
        <div className="w-svcclock">
          <span className="muted small">
            {serviceTimes.length === 0 ? "No service times on this plan" : "No more services today"}
          </span>
          <span className="sc-wall muted small">{wall}</span>
        </div>
      );
    }
  }
  return (
    <div className="w-svcclock">
      <span className="sc-label">{label}</span>
      <span className={`sc-big ${cls}`}>{big}</span>
      <span className="sc-wall muted small">{wall}</span>
    </div>
  );
}


/* ----------------------------------------------------------- Registry */

// Lobby TVs — ProPresenter's ANNOUNCEMENTS layer, which plays independently
// of the service and feeds the lobby screens. Buttons are auto-discovered:
// any playlist item whose destination is "announcements" (that's how Pro
// marks them — e.g. "Pre-Service Slides", "14DaysPrayer"). Trigger plays the
// loop on the lobby TVs without touching the sanctuary output; Clear darkens
// them. Verified live: playlist/{id}/{index}/trigger → announcement/active →
// clear/layer/announcements.
function LobbyTvWidget(_: WidgetProps) {
  const { connected } = useProDeck();
  const { canControl } = useProControl();
  const [active, setActive] = useState<string | null>(null);
  const [buttons, setButtons] = useState<{ pl: string; plName: string; index: number; name: string }[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  // The standing loop the booth watchdog restores whenever the layer goes
  // dark (Pro reboots dark — this is what makes lobby TVs zero-touch).
  const [auto, setAuto] = useState<{ pl: string; index: number; name: string } | null>(null);

  useEffect(() => {
    getSettings()
      .then((s: any) => {
        if (s?.lobby_auto_playlist)
          setAuto({ pl: s.lobby_auto_playlist, index: s.lobby_auto_index ?? 0, name: s.lobby_auto_name ?? "" });
      })
      .catch(() => {});
  }, []);

  async function saveAuto(next: { pl: string; index: number; name: string } | null) {
    try {
      const s: any = await getSettings();
      await updateSettings({
        ...s,
        lobby_auto_playlist: next?.pl ?? "",
        lobby_auto_index: next?.index ?? 0,
        lobby_auto_name: next?.name ?? "",
      });
      setAuto(next);
    } catch (e) {
      setErr(String(e));
    }
  }

  // What's on the lobby TVs right now (poll — the status stream doesn't
  // carry the announcements layer).
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    const poll = () =>
      ppGet("announcement/active")
        .then((j: any) => alive && setActive(j?.announcement?.id?.name ?? null))
        .catch(() => {});
    poll();
    const t = setInterval(poll, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [connected]);

  // Discover the announcement loops across every playlist. Keyed on the
  // connection so a widget mounted before Pro came up still finds them.
  useEffect(() => {
    if (!connected) return;
    setErr("");
    (async () => {
      try {
        const pl = (await ppGet("playlists")) as any[];
        const flat: { uuid: string; name: string }[] = [];
        const walk = (xs: any[]) => {
          for (const p of xs ?? []) {
            if (p.field_type === "playlist") flat.push({ uuid: p.id.uuid, name: p.id.name });
            walk(p.children ?? []);
          }
        };
        walk(Array.isArray(pl) ? pl : []);
        const found: { pl: string; plName: string; index: number; name: string }[] = [];
        for (const p of flat) {
          const d = (await ppGet(`playlist/${p.uuid}`)) as any;
          (d?.items ?? []).forEach((it: any, i: number) => {
            if (it.destination === "announcements" && it.type === "presentation")
              found.push({ pl: p.uuid, plName: p.name, index: i, name: it.id.name });
          });
        }
        setButtons(found);
      } catch (e) {
        setErr(String(e));
      }
    })();
  }, [connected]);

  async function play(b: { pl: string; index: number; name: string }) {
    setBusy(b.name);
    setErr("");
    try {
      // ppAction, not ppGet: ppGet ignores the HTTP status, so a stale
      // playlist id flashed success while the TVs stayed dark.
      await ppAction(`playlist/${b.pl}/${b.index}/trigger`);
      setActive(b.name);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy("");
    }
  }

  if (!connected) return <Disconnected />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      <div>
        <span className="muted small">On lobby TVs: </span>
        <strong>{active ?? "nothing"}</strong>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {buttons.map((b) => (
          <button
            key={`${b.pl}:${b.index}`}
            className={`btn small ${active === b.name ? "primary" : ""}`}
            disabled={!canControl || busy === b.name}
            title={`From playlist "${b.plName}"`}
            onClick={() => play(b)}
          >
            ▶ {b.name}
          </button>
        ))}
        {buttons.length === 0 && !err && (
          <span className="muted small">
            No announcement loops found — mark a playlist item's destination
            as Announcements in Pro and it shows up here.
          </span>
        )}
      </div>
      <button
        className="btn small ghost"
        disabled={!canControl || !active}
        title={auto ? "Also turns off auto-restore — otherwise the watchdog would relight the TVs within a minute" : undefined}
        onClick={async () => {
          try {
            // Clearing while auto-restore is armed would be undone in ≤60 s —
            // an explicit Clear means "off", so it disarms the watchdog too.
            if (auto) await saveAuto(null);
            await ppClearLayer("announcements");
            setActive(null);
          } catch (e) {
            setErr(String(e));
          }
        }}
      >
        ✕ Clear lobby TVs
      </button>
      <label className="muted small" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        Auto-restore
        <select
          className="input"
          style={{ flex: 1 }}
          value={auto ? `${auto.pl}:${auto.index}` : ""}
          onChange={(e) => {
            const b = buttons.find((x) => `${x.pl}:${x.index}` === e.target.value);
            saveAuto(b ? { pl: b.pl, index: b.index, name: b.name } : null);
          }}
        >
          <option value="">Off — manual only</option>
          {buttons.map((b) => (
            <option key={`${b.pl}:${b.index}`} value={`${b.pl}:${b.index}`}>
              Keep "{b.name}" on the TVs
            </option>
          ))}
        </select>
      </label>
      {err && <span className="small" style={{ color: "var(--warn, #e6a23c)" }}>{err}</span>}
    </div>
  );
}

/**
 * Stage Message — put a line on the stage displays and take it off again.
 *
 * The reason this exists is the child alert: a kids worker needs a parent, and
 * the only person who can reach the stage is whoever is sitting at the booth
 * computer with ProPresenter's own window open. This puts it on any dashboard,
 * including a phone, so the person who actually knows about the alert can send
 * it themselves.
 *
 * A stage message stays up until something takes it down, which is exactly the
 * wrong default for an alert — one left up all service is worse than one never
 * sent. So there is an optional auto-clear with a visible countdown. It runs in
 * this widget, so it only counts down while a dashboard showing it is open;
 * that is stated on screen rather than assumed, and Keep up cancels it.
 */
// Child calls, and any other ProPresenter message with blanks to fill (Kris,
// Haven): pick the message, type the number, Show. Saves walking over to the
// slide operator mid-service. Which message is remembered per tile.
function ChildCallWidget({ widget, update, editing }: WidgetProps) {
  const { connected } = useProDeck();
  const { can, isAdmin } = usePerms();
  const { viewOnly } = useProControl();
  const locked = !can("control") || viewOnly;
  const [list, setList] = useState<ProMessage[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      setList(parseMessages(await ppGet("messages")));
    } catch {
      setList((l) => l ?? []);
    }
  }, []);
  // Read again every so often, so "On screen" stays true when the operator
  // clears it from Pro.
  useEffect(() => {
    if (!connected) return;
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [connected, load]);

  if (!connected) return <Disconnected />;
  if (list === null) return <div className="widget-empty">Reading ProPresenter's messages…</div>;
  if (list.length === 0)
    return (
      <div className="widget-empty">
        No messages in ProPresenter yet. Make one in Pro's Messages panel, like "Parent of {"{Number}"}, please come to
        the nursery".
      </div>
    );

  const picked = list.find((m) => m.id === widget.config.messageId);
  const msg = picked ?? likelyChildCall(list)!;
  const blanks = textTokens(msg);
  const missing = missingTokens(msg, values);

  async function show() {
    if (missing.length) return setErr(`Fill in ${missing.join(" and ")} first.`);
    setErr("");
    setBusy(true);
    try {
      await ppTriggerMessage(msg.id, triggerBody(msg, values));
    } finally {
      setBusy(false);
      load();
    }
  }
  async function clear() {
    setBusy(true);
    try {
      await ppClearMessage(msg.id);
      setValues({});
    } finally {
      setBusy(false);
      load();
    }
  }
  // Pro only fills in a {blank}; a message without one can't carry a code.
  // One tap makes a Child Call message with a Code blank in Pro itself.
  async function makeChildCall() {
    const text = await askText("What the screens say. {Code} is where the code goes.", DEFAULT_CHILD_CALL);
    if (text === null) return;
    const body = childCallBody(list ?? [], text);
    if (!body) return setErr("Make any message in ProPresenter first, so the new one can use its look.");
    setErr("");
    setBusy(true);
    try {
      const made = (await ppCreateMessage(body)) as { id?: { uuid?: string } } | null;
      const fresh = parseMessages(await ppGet("messages"));
      setList(fresh);
      const id = made?.id?.uuid || fresh.find((m) => m.name === (body.id as { name: string }).name)?.id;
      if (id) update({ messageId: id });
    } catch (e) {
      setErr(`ProPresenter didn't make the message: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-childcall" onMouseDown={(e) => e.stopPropagation()}>
      <div className="w-childcall-head">
        <select
          className="input small"
          id={`childcall-msg-${widget.id}`}
          value={msg.id}
          onChange={(e) => update({ messageId: e.target.value })}
          aria-label="ProPresenter message"
        >
          {list.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {msg.showing && <span className="w-childcall-on">On screen</span>}
      </div>
      {blanks.map((t, i) => (
        <input
          key={t.name}
          className="input w-childcall-input"
          id={`childcall-${widget.id}-${i}`}
          placeholder={locked ? "Needs the Control permission" : t.name}
          aria-label={t.name}
          value={values[t.name] ?? ""}
          disabled={busy || locked}
          autoFocus={!editing && i === 0}
          onChange={(e) => setValues((v) => ({ ...v, [t.name]: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") show();
          }}
        />
      ))}
      <p className="w-childcall-preview">{messagePreview(msg, values) || msg.name}</p>
      {blanks.length === 0 && (
        <div className="w-childcall-noblank">
          <p className="muted small">
            This message has no blank for a code.{" "}
            {list.some((m) => textTokens(m).length > 0) ? "Pick one that has one, or make a new one." : "Make one with a blank for the code:"}
          </p>
          {isAdmin && (
            <button className="btn small" disabled={busy || locked} onClick={makeChildCall}>
              Make a child call message
            </button>
          )}
        </div>
      )}
      {err && <p className="error small">{err}</p>}
      <div className="w-childcall-actions">
        <button className="btn primary" disabled={busy || locked} onClick={show}>
          {msg.showing ? "Update" : "Show"}
        </button>
        <button className="btn" disabled={busy || locked} onClick={clear}>
          Clear
        </button>
      </div>
    </div>
  );
}

function StageMessageWidget({ widget, update, editing }: WidgetProps) {
  const { connected, status } = useProDeck();
  const { can } = usePerms();
  const { viewOnly } = useProControl();
  const locked = !can("stage") || viewOnly;
  const live = stageMessageText(status);
  const presets: string[] = Array.isArray(widget.config.presets)
    ? widget.config.presets
    : DEFAULT_STAGE_PRESETS;
  const autoClearSec: number = widget.config.autoClearSec ?? 0;

  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  // Countdown for the auto-clear. Keyed on the message itself, so re-sending
  // (or someone else changing it) restarts rather than clears early.
  useEffect(() => {
    if (!live || autoClearSec <= 0) {
      setLeft(null);
      return;
    }
    setLeft(autoClearSec);
    const t = setInterval(() => setLeft((n) => (n === null ? null : n - 1)), 1000);
    return () => clearInterval(t);
  }, [live, autoClearSec]);

  // Reaching zero clears the message. This is deliberately its own effect and
  // not a call inside the setLeft updater above: React may run an updater more
  // than once for the same tick, which would fire the clear twice.
  useEffect(() => {
    if (left !== 0) return;
    setLeft(null);
    if (!locked) ppClearStageMessage();
  }, [left]);

  if (!connected) return <Disconnected />;

  async function send(msg: string) {
    const m = msg.trim();
    if (!m) return;
    setBusy(true);
    await ppSetStageMessage(m);
    setBusy(false);
    setText("");
  }

  return (
    <div className="w-stagemsg">
      {live ? (
        <div className="w-stagemsg-live">
          <span className="w-stagemsg-label">On stage now</span>
          <strong>{live}</strong>
          <div className="w-stagemsg-liveactions">
            <button
              className="btn small primary"
              disabled={busy || locked}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => ppClearStageMessage()}
            >
              Clear
            </button>
            {left !== null && (
              <>
                <span className="muted small">clears in {left}s</span>
                <button
                  className="btn small ghost"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => setLeft(null)}
                >
                  Keep up
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="w-stagemsg-idle muted small">Nothing on the stage displays.</div>
      )}

      <div className="w-stagemsg-send">
        <input
          className="input"
          placeholder={locked ? "Needs the Stage permission" : "Message for the stage…"}
          value={text}
          disabled={busy || locked}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") send(text);
          }}
        />
        <button
          className="btn small primary"
          disabled={busy || locked || !text.trim()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => send(text)}
        >
          Send
        </button>
      </div>

      {presets.length > 0 && (
        <div className="w-stagemsg-presets">
          {presets.map((p, i) => (
            <button
              key={`${p}-${i}`}
              className="btn small"
              disabled={busy || locked}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => send(p)}
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {editing && (
        <div className="w-stagemsg-edit">
          <button
            className="btn small ghost"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={async () => {
              const next = await askText(
                "Quick buttons — one per line",
                presets.join("\n"),
              );
              if (next === null) return;
              update({
                presets: next
                  .split("\n")
                  .map((l) => l.trim())
                  .filter(Boolean),
              });
            }}
          >
            Edit quick buttons
          </button>
          <button
            className="btn small ghost"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => {
              const cycle = [0, 30, 60, 120];
              const i = cycle.indexOf(autoClearSec);
              update({ autoClearSec: cycle[(i + 1) % cycle.length] });
            }}
          >
            {autoClearSec === 0 ? "No auto-clear" : `Auto-clear after ${autoClearSec}s`}
          </button>
          {autoClearSec > 0 && (
            <span className="muted small">
              Counts down only while a dashboard showing this widget is open.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Child alerts are the reason this widget was asked for, so they lead. */
const DEFAULT_STAGE_PRESETS = [
  "Parent needed in Kids Ministry",
  "Please see the check-in desk",
  "5 minutes",
  "Wrap up",
];

/**
 * Confidence Banner — the message the booth sends to the people on stage.
 *
 * chat.rs has always described "confidence" as taking over confidence-screen
 * widgets as a big banner, and the whole backend for it shipped: the target is
 * validated, the message is broadcast, `chat:confidence_clear` is emitted and
 * forwarded to browsers, and there is a TTL constant. The widget itself never
 * existed. So the Confidence destination and the "Clear confidence banner"
 * button were both UI that did nothing at all — and nothing said so.
 *
 * Put this on the dashboard you point at a confidence monitor.
 */
const CONFIDENCE_TTL_MS = 60_000;

function ConfidenceWidget({ widget }: WidgetProps) {
  const [msg, setMsg] = useState<ChatMsg | null>(null);
  const [, setTick] = useState(0);
  const hold: number = widget.config.holdSecs
    ? Number(widget.config.holdSecs) * 1000
    : CONFIDENCE_TTL_MS;

  useEffect(() => {
    // A banner sent before this screen was opened should still be up.
    chatHistory()
      .then((all) => {
        const last = [...all].reverse().find((m) => m.target === "confidence");
        if (last && Date.now() - last.ts < hold) setMsg(last);
      })
      .catch(() => {});
    const subs = [
      on<ChatMsg>("chat:message", (m) => {
        if (m.target === "confidence") setMsg(m);
      }),
      on("chat:confidence_clear", () => setMsg(null)),
    ];
    // Re-render so the banner expires on its own rather than waiting for the
    // next message to arrive.
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      subs.forEach((u) => u.then((fn) => fn()).catch(() => {}));
    };
  }, [hold]);

  const live = msg && Date.now() - msg.ts < hold ? msg : null;
  if (!live)
    return (
      <div className="w-confidence idle">
        <span className="muted small">
          Nothing on the confidence screens. Send to <strong>Confidence</strong> from team
          chat to put a message here.
        </span>
      </div>
    );
  return (
    <div className="w-confidence live">
      <strong>{live.text}</strong>
      <span className="muted small">{live.from}</span>
    </div>
  );
}

/**
 * Keys to the Stage — the worship team's cue, for a green-room TV.
 *
 * Counts down the live item's planned length. When songs come next and the
 * countdown is inside the lead time (five minutes by default), the tile turns
 * into a CALL: TO THE STAGE, the countdown, and the next songs with their keys
 * in the biggest type on the wall. The people reading it are eating breakfast
 * two rooms away and about to play; the keys are the one thing they'll ask.
 *
 * The clock is Planning Center's own (live_end_at for the current LIVE item),
 * so a kiosk that switches on mid-sermon shows the same number as the booth.
 */
function StageCallWidget({ widget, update, editing }: WidgetProps) {
  // The countdown is Planning Center's, not ours: `liveEndsAt` is the
  // live_end_at PCO publishes for the current LIVE item — the same clock the
  // LIVE screen shows whoever is driving it. No local start-time guessing, so
  // the booth and a kiosk that just switched on agree to the second.
  const { items, liveItemId, liveEndsAt, serviceTimes, selectedServiceTimeId } = usePco();
  const leadMin: number = Number(widget.config.leadMin ?? 5);
  // "service" (default): five minutes before the SERVICE is planned to end —
  // its PCO start time plus the plan's total length. For back-to-back services
  // the end is the hard constraint and the sermon is what flexes, so this is
  // when the team must be walking however long the message ran. It fires off
  // the clock whether or not anyone advanced PCO LIVE.
  // "item": five minutes before the live item's own PCO countdown ends.
  const mode: "service" | "item" = widget.config.mode === "item" ? "item" : "service";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const svcId = displayServiceTimeId(serviceTimes, selectedServiceTimeId, now);
  const svcStart = serviceTimes.find((t) => t.id === svcId)?.ts ?? null;
  const st =
    mode === "service"
      ? stageCallServiceState(items, liveItemId, serviceEndsAt(items, svcStart || null), now, leadMin * 60)
      : stageCallState(items, liveItemId, liveEndsAt, now, leadMin * 60);
  const endLabel = mode === "service" ? "service ends" : "item ends";
  const calling = st.phase === "call" || st.phase === "over";

  if (items.length === 0) return <NeedsPco hint="Pick this week's plan to see the closing set and its keys" />;

  return (
    <div className={`w-stagecall ${calling ? "call" : ""}`}>
      {calling ? (
        <>
          <div className="w-stagecall-head">
            <span className="w-stagecall-eyebrow">To the stage</span>
            <span className="w-stagecall-clock">
              {st.phase === "over" ? `over by ${fmtClock(st.remaining!)}` : fmtClock(st.remaining!)}
            </span>
          </div>
          <div className="w-stagecall-songs big">
            {st.next.map((sng) => (
              <div key={sng.id} className="w-stagecall-song">
                <span className="w-stagecall-key">{sng.key || "—"}</span>
                <span className="w-stagecall-title">{sng.title}</span>
                {sng.leader && <span className="w-stagecall-leader">{sng.leader}</span>}
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="w-stagecall-head">
            <span className="w-stagecall-eyebrow">
              {st.live ? `Now · ${st.live.title}` : mode === "service" && st.remaining !== null ? "Service running" : "Waiting for the service"}
            </span>
            {st.remaining !== null && (
              <span className="w-stagecall-clock small">
                {fmtClock(st.remaining)} until the {endLabel}
              </span>
            )}
          </div>
          <div className="w-stagecall-songs">
            {st.next.length === 0 ? (
              <span className="muted small">No songs coming up next.</span>
            ) : (
              <>
                <span className="muted small">{st.live ? "Up next" : "Opening set"}</span>
                {st.next.map((sng) => (
                  <div key={sng.id} className="w-stagecall-song">
                    <span className="w-stagecall-key">{sng.key || "—"}</span>
                    <span className="w-stagecall-title">{sng.title}</span>
                    {sng.leader && <span className="w-stagecall-leader">{sng.leader}</span>}
                  </div>
                ))}
              </>
            )}
          </div>
          {st.next.length > 0 && st.remaining !== null && (
            <span className="muted small w-stagecall-foot">
              Calls the team {leadMin} min before the {endLabel}
              {mode === "service" && svcStart ? ` (planned ${new Date(serviceEndsAt(items, svcStart) ?? 0).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` : ""}.
            </span>
          )}
          {mode === "service" && !svcStart && (
            <span className="muted small w-stagecall-foot">No service time on this plan to count to.</span>
          )}
        </>
      )}
      {editing && (
        <div className="field-row" onMouseDown={(e) => e.stopPropagation()}>
          <button
            className="btn small ghost"
            onClick={() => {
              const cycle = [3, 5, 7, 10];
              const i = cycle.indexOf(leadMin);
              update({ leadMin: cycle[(i + 1) % cycle.length] });
            }}
          >
            Call {leadMin} min before
          </button>
          <button
            className="btn small ghost"
            title="Service end: PCO start time + the plan's total length (back-to-back services). Item end: the live item's own countdown."
            onClick={() => update({ mode: mode === "service" ? "item" : "service" })}
          >
            {mode === "service" ? "…the service ends" : "…the live item ends"}
          </button>
        </div>
      )}
    </div>
  );
}

function KeyChangeWidget() {
  return (
    <div className="w-keychange">
      <KeyStrip />
    </div>
  );
}


// Automix on the home screen: one button to arm it, and a feed of every move
// it (and the speech-mic Autopilot) makes, newest first.
function AutomixWidget() {
  const am = useAutomix();
  const ap = useAutopilot();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  if (!am) return <div className="muted small">Automix runs on the booth.</div>;
  const feed = [...am.log.map((l) => ({ ...l, tag: "mix" })), ...ap.log.map((l) => ({ ...l, tag: "mic" }))].sort((a, b) => b.at - a.at).slice(0, 40);
  return (
    <div className="w-automix">
      <div className="w-automix-top">
        {am.armed ? (
          <button className="btn danger w-automix-arm" onClick={am.disarm}>
            Automix ON — disarm
          </button>
        ) : (
          <button className="btn primary w-automix-arm" onClick={am.arm}>
            Arm automix
          </button>
        )}
        {!am.armed && !IS_WEB && (
          <button className="btn" onClick={() => requestWizard("automix")}>
            Set up
          </button>
        )}
        {am.armed && (
          <button className={`btn ${am.held ? "primary" : ""}`} onClick={am.toggleHold}>
            {am.held ? "Release" : "Hold"}
          </button>
        )}
        {am.armed && (
          <button className="btn" onClick={am.goHome}>
            Home
          </button>
        )}
      </div>
      <div className="w-automix-status small">
        <span className={`chip ${am.bpm ? "online" : ""}`}>{am.bpm ? `clock ${Math.round(am.bpm)} BPM` : "no clock"}</span>
        <span className="chip">{am.last ? `guide: ${am.last}` : "no guide call yet"}</span>
        {am.pending && <span className="chip online">{am.pending.key} lands in {Math.max(0, (am.pending.at - now) / 1000).toFixed(1)} s</span>}
        {am.held && <span className="chip warn">held</span>}
        {am.armed && am.bgv.on && am.bgv.lead && <span className={`chip ${am.bgv.singing ? "online" : ""}`}>BGVs {am.bgv.singing ? "singing" : "tucked"}</span>}
        {am.nudges.map((n) => (
          <span key={n} className="chip">{n}</span>
        ))}
        {am.suggestions.length > 0 && <span className="chip warn" title="Settings → Automix → Learned from you">{am.suggestions.length} to review</span>}
      </div>
      <div className="w-automix-dcas small">
        {am.dcas.map((d) => (
          <span key={d.id} className={`chip ${d.letGo ? "warn" : d.now == null ? "" : "online"}`} title={d.now == null ? "Move this DCA once so ProDeck knows where it is" : d.letGo ? "You have this one for the rest of the song" : ""}>
            {d.name} {d.now != null ? `${d.now.toFixed(1)}` : "?"}
            {am.armed && d.home != null && d.now != null && Math.abs(d.now - d.home) >= 0.5 ? ` (${(d.now - d.home > 0 ? "+" : "") + (d.now - d.home).toFixed(1)})` : ""}
            {d.letGo ? " · yours" : ""}
          </span>
        ))}
      </div>
      <ul className="w-automix-feed small">
        {feed.length === 0 && <li className="muted">Nothing yet — arm it and play a song with the guide.</li>}
        {feed.map((l) => (
          <li key={l.at + l.text}>
            <span className="mono muted">{new Date(l.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>{" "}
            <span className={`w-automix-tag ${l.tag}`}>{l.tag === "mix" ? "MIX" : "MIC"}</span> {l.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Multitrack recorder on the home screen: one big REC, how it's going, a marker.
function RecorderWidget() {
  const rec = useRecorder();
  const [note, setNote] = useState("");
  if (!rec) return <div className="muted small">Recording runs on the booth.</div>;
  const l = rec.live;
  return (
    <div className="w-rec">
      <div className="w-rec-top">
        <button className={`btn w-rec-btn ${rec.recording ? "on" : ""}`} onClick={rec.recording ? rec.stop : rec.start}>
          <span className="w-rec-dot" aria-hidden="true" />
          {rec.recording ? "Stop" : "Record"}
        </button>
        <div className="w-rec-clock mono">{rec.recording ? fmtRecClock(l?.secs ?? 0) : "0:00:00"}</div>
      </div>
      {rec.recording && l ? (
        <div className="w-rec-stats small">
          <span className="chip online">{l.withSignal ?? 0}/{l.channels ?? 0} with signal</span>
          <span className={`chip ${(l.hoursLeft ?? 99) < 3 ? "warn" : ""}`}>{l.freeGb} GB · ~{l.hoursLeft} h left</span>
          {!!l.dropped && <span className="chip bad">{l.dropped} dropped</span>}
        </div>
      ) : rec.last ? (
        <div className="w-rec-stats small muted">
          Last: {rec.last.label} · {fmtRecClock(rec.last.secs)} · {rec.last.tracks} tracks
          <button className="btn small ghost" onClick={rec.reveal}>
            Show
          </button>
        </div>
      ) : (
        <div className="w-rec-stats small muted">Nothing recorded yet.</div>
      )}
      {rec.error && <div className="error small">{rec.error}</div>}
      {rec.recording && l?.levels && (
        <div className="w-rec-meters" aria-label="Input levels">
          {l.levels.map((db, i) => (
            <span key={i} className="w-rec-m" title={`In ${i + 1}: ${db.toFixed(0)} dBFS`} style={{ ["--h" as string]: `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%` }} />
          ))}
        </div>
      )}
      {rec.recording && (
        <form
          className="w-rec-mark"
          onSubmit={(e) => {
            e.preventDefault();
            rec.marker(note);
            setNote("");
          }}
        >
          <input className="input" id="w-rec-note" placeholder="Marker (e.g. great take)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn small" type="submit">
            Mark
          </button>
        </form>
      )}
    </div>
  );
}

export const WIDGETS: WidgetDef[] = [
  // Mission Control — director overview
  { type: "health_strip", label: "System Health", group: "Mission Control", w: 12, h: 2, component: HealthStripWidget },
  { type: "run_order", label: "Run Order (Now/Next)", group: "Mission Control", w: 4, h: 4, component: RunOrderWidget },
  { type: "service_timeline", label: "Run-of-Show Timing", group: "Mission Control", w: 6, h: 2, component: ServiceTimelineWidget },
  { type: "service_clock", label: "Service Timer", group: "Mission Control", w: 3, h: 3, component: ServiceClockWidget },
  { type: "service_tracking", label: "Service Tracking", group: "Mission Control", w: 6, h: 6, component: ServiceTrackingWidget },
  // ProPresenter
  { type: "openlp", label: "OpenLP", group: "OpenLP", w: 5, h: 6, component: OpenLpWidget },
  { type: "slide_preview", label: "Slide Preview", group: "ProPresenter", w: 5, h: 5, component: SlidePreviewWidget },
  { type: "slide_grid", label: "Slide Grid", group: "ProPresenter", w: 4, h: 8, component: SlideGridWidget },
  { type: "timer", label: "Timer", group: "ProPresenter", w: 4, h: 3, component: TimerWidget },
  { type: "tap_link", label: "TapLink (NFC)", group: "ProPresenter", w: 4, h: 3, component: TapLinkWidget },
  { type: "lobby_tv", label: "Lobby TVs (Announcements)", group: "ProPresenter", w: 4, h: 3, component: LobbyTvWidget },
  { type: "stage_message", label: "Stage Message (Alerts)", group: "ProPresenter", w: 4, h: 4, component: StageMessageWidget },
  { type: "child_call", label: "Child Call (Pro Messages)", group: "ProPresenter", w: 4, h: 4, component: ChildCallWidget },
  { type: "confidence", label: "Confidence Banner", group: "ProPresenter", w: 6, h: 3, component: ConfidenceWidget },
  // Planning Center
  { type: "show_flow", label: "Show Flow", group: "Planning Center", w: 4, h: 6, component: ShowFlowWidget },
  { type: "plan_item", label: "Now / Next", group: "Planning Center", w: 4, h: 3, component: PlanItemWidget },
  { type: "people", label: "Team", group: "Planning Center", w: 3, h: 5, component: PeopleWidget },
  { type: "song_leaders", label: "Song Leaders", group: "Planning Center", w: 4, h: 4, component: SongLeadersWidget },
  { type: "mic_assignment", label: "Mic Assignments", group: "Planning Center", w: 4, h: 5, component: MicAssignmentWidget },
  { type: "stage_call", label: "Keys to the Stage", group: "Planning Center", w: 6, h: 4, component: StageCallWidget },
  // Audio
  { type: "audio_meter", label: "SPL + RTA", group: "Audio", w: 5, h: 5, component: AudioMeterWidget },
  { type: "listen", label: "Overflow Listen", group: "Audio", w: 3, h: 3, component: ListenWidget },
  { type: "avantis", label: "Sound Desk", title: (s) => `Sound Desk (${consoleLabel(s?.avantis_model)})`, group: "Audio", w: 6, h: 4, component: AvantisWidget },
  { type: "key_change", label: "Song Key → Waves", group: "Audio", w: 6, h: 2, component: KeyChangeWidget },
  { type: "automix", label: "Automix", group: "Audio", w: 4, h: 6, component: AutomixWidget },
  { type: "recorder", label: "Multitrack Recorder", group: "Audio", w: 4, h: 4, component: RecorderWidget },
  { type: "readiness", label: "Sunday Readiness", group: "General", w: 4, h: 4, component: ReadinessWidget },
  // Video & Switcher
  { type: "obs", label: "OBS — Live & Scene", group: "Video", w: 4, h: 3, component: ObsWidget },
  { type: "atem", label: "ATEM Switcher", group: "Video", w: 5, h: 5, component: AtemWidget },
  { type: "atem-macros", label: "ATEM Macros", group: "Video", w: 4, h: 4, component: AtemMacrosWidget },
  { type: "pro_macros", label: "ProPresenter Macros", group: "ProPresenter", w: 4, h: 4, component: ProMacrosWidget },
  { type: "video_input", label: "Stage Feed (NDI)", group: "Video", w: 4, h: 4, component: VideoInputWidget },
  { type: "church_online", label: "Church Online", group: "Video", w: 4, h: 4, component: ChurchOnlineWidget },
  { type: "stream_monitor", label: "Stream Monitor (Resi)", group: "Video", w: 5, h: 5, component: StreamMonitorWidget },
  { type: "walk_in_music", label: "Walk-in Music", group: "Audio", w: 4, h: 4, component: WalkInMusicWidget },
  { type: "live_viewers", label: "Live Viewers (Online)", group: "ProPresenter", w: 3, h: 4, component: LiveViewersWidget },
  { type: "switcher_cues", label: "Switcher Cues (What's Next)", group: "Video", w: 5, h: 5, component: SwitcherCuesWidget },
  { type: "crew_qr", label: "Join QR (Crew Signup)", group: "General", w: 3, h: 3, component: CrewQrWidget },
  // Lighting
  { type: "lx_go", label: "Lighting GO", group: "Lighting", w: 4, h: 3, component: LightingGoWidget },
  { type: "lx_looks", label: "Lighting Looks", group: "Lighting", w: 4, h: 6, component: LightingLooksWidget },
  { type: "lx_stage", label: "Stage Lights (Live)", group: "Lighting", w: 6, h: 5, component: LightingStageWidget },
  { type: "lx_levels", label: "Lighting Levels", group: "Lighting", w: 4, h: 4, component: LightingLevelsWidget },
  { type: "lx_room", label: "Blackout and House Lights", group: "Lighting", w: 3, h: 3, component: LightingRoomWidget },
  { type: "lx_atmos", label: "Haze, Tempo and Effects", group: "Lighting", w: 3, h: 4, component: LightingAtmosWidget },
  { type: "lx_service", label: "Lighting Through the Service", group: "Lighting", w: 8, h: 2, component: LightingServiceWidget },
  { type: "lx_status", label: "Lighting Status", group: "Lighting", w: 3, h: 3, component: LightingStatusWidget },
  { type: "vista", label: "Vista Lighting Desk", group: "Lighting", w: 5, h: 4, component: VistaWidget },
  // General
  { type: "clock", label: "Clock", group: "General", w: 4, h: 2, component: ClockWidget },
  { type: "checklist", label: "Checklist", group: "General", w: 4, h: 5, component: ChecklistWidget },
];

export const WIDGET_MAP: Record<string, WidgetDef> = Object.fromEntries(
  WIDGETS.map((w) => [w.type, w]),
);
