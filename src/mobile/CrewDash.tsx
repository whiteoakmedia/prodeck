import { useEffect, useState } from "react";
import { useProDeck } from "../store";
import { usePco } from "../pcoStore";
import { ListenWidget, WIDGET_MAP, WidgetTitle } from "../widgets/registry";
import { loadDashboards, type Dashboard, type Widget } from "../lib/dashboards";
import { usePerms } from "../lib/perms";
import { tr } from "../lib/i18n";

// S10 — Dashboard on a phone.
//
// Deliberately NOT the desktop dashboard. That one is a freeform grid arranged
// for a 27" screen; rendered on a phone it becomes an endless scroll of widgets
// sized for a desk. This is a fixed, curated set — order of service, sound
// level, and Listen — and it is not editable. A dashboard you can rearrange
// one-handed mid-service is a dashboard you can break one-handed mid-service.
//
// Camera feeds are deliberately absent: the NDI MJPEG streams live on separate
// LAN-only ports and are never tunnelled (video would eat the church's upstream
// and starve chat and pages).
//
// The booth's own dashboards are offered too (S10's segmented control), one
// tap away across the top: each widget full width, one under another in the
// booth's order, read only, the way a TV kiosk shows them.

const DASH_KEY = "prodeck.crewDash";

const fmtLen = (sec: number) => {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

// The bar spans 40–100 dB SPL — the range a booth actually thinks in.
const splPct = (spl: number) => Math.max(0, Math.min(100, ((spl - 40) / 60) * 100));
// Below this dBFS the input is effectively silent (console off / quiet room):
// show "quiet" rather than a floor number — "−100 dB" on a phone reads as broken.
const QUIET_DBFS = -85;

export function CrewDash({ title = tr("Dashboards"), onBack }: { title?: string; onBack?: () => void } = {}) {
  const [dashes, setDashes] = useState<Dashboard[]>([]);
  const [pick, setPick] = useState(() => {
    try {
      return localStorage.getItem(DASH_KEY) ?? "service";
    } catch {
      return "service";
    }
  });
  useEffect(() => {
    let alive = true;
    loadDashboards()
      .then((d) => alive && setDashes((d ?? []).filter((x) => x.widgets?.length)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const choose = (id: string) => {
    setPick(id);
    try {
      localStorage.setItem(DASH_KEY, id);
    } catch {
      /* private storage */
    }
  };
  const booth = dashes.find((d) => d.id === pick);

  return (
    <div className="crew-page">
      {onBack ? (
        <header className="crew-thread-head">
          <button className="crew-back" onClick={onBack} aria-label={tr("Back")}>
            ‹
          </button>
          <h1 className="crew-title">{title}</h1>
        </header>
      ) : (
        <h1 className="crew-title">{title}</h1>
      )}
      {dashes.length > 0 && (
        <div className="dash-pick" role="tablist" aria-label={tr("Dashboard")}>
          {[{ id: "service", name: tr("Service") }, ...dashes].map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={(booth ? booth.id : "service") === d.id}
              className={`dash-chip${(booth ? booth.id : "service") === d.id ? " on" : ""}`}
              onClick={() => choose(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>
      )}
      {booth ? <BoothDash dash={booth} /> : <ServiceDash />}
    </div>
  );
}

/** Never on a phone: each one opens a camera stream on the booth per phone. */
const PHONE_NEVER = new Set(["video_input"]);
/** Buttons that change the service. The booth refuses them from a crew
 *  member's phone, so showing them would only be buttons that do nothing. */
const BOOTH_CONTROLS = new Set([
  "avantis", "key_change", "automix", "recorder", "obs", "atem", "atem-macros",
  "pro_macros", "walk_in_music", "stage_message", "lobby_tv", "timer", "tap_link",
]);

/** Which of a booth dashboard's widgets a phone shows. */
export function phoneWidgets<T extends { type: string; x: number; y: number }>(widgets: T[], canControl: boolean): T[] {
  return widgets
    .filter((w) => !PHONE_NEVER.has(w.type) && (canControl || !BOOTH_CONTROLS.has(w.type)))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

/** A booth dashboard on a phone: its widgets full width, top to bottom. */
function BoothDash({ dash }: { dash: Dashboard }) {
  const { can } = usePerms();
  const widgets = phoneWidgets(dash.widgets, can("control"));
  const left = dash.widgets.length - widgets.length;
  return (
    <div className="dash-stack">
      {left > 0 && (
        <p className="crew-hint">
          {left === 1 ? tr("One part of this dashboard is") : tr`${left} parts of this dashboard are`}{tr(" only on the booth screen.")}
        </p>
      )}
      {widgets.map((w) => (
        <WidgetCard key={w.id} w={w} />
      ))}
    </div>
  );
}

/** One booth widget on a phone, full width (also Director's Screens, Sound
 *  and Video). The booth's grid rows are about 48px; a phone gets the same
 *  height for each widget, within reason. */
export function WidgetCard({ w, title }: { w: Widget; title?: string }) {
  const def = WIDGET_MAP[w.type];
  if (!def) return null; // a widget this build doesn't have
  const Comp = def.component;
  const height = Math.max(176, Math.min(460, w.h * 48));
  return (
    <div className="widget dash-widget" style={{ height }}>
      <div className="widget-bar">
        {title ? <span className="widget-title">{title}</span> : <WidgetTitle def={def} />}
      </div>
      <div className="widget-body">
        <Comp widget={w} editing={false} update={() => {}} />
      </div>
    </div>
  );
}

/** The phone's own curated service view. */
function ServiceDash() {
  const { audioDb, audioPeakDb, audioRunning, splCalibration } = useProDeck();
  const pco = usePco();
  // Same calibrated scale as the booth's big SPL readout, not raw dBFS.
  const spl = audioDb + splCalibration;
  const splPeak = audioPeakDb + splCalibration;
  const quiet = audioDb <= QUIET_DBFS;

  const liveIdx = pco.items.findIndex((i) => i.id === pco.liveItemId);

  return (
    <>

      {/* Sound level */}
      <div className="crew-card edge">
        <div className="crew-row-head">
          <span className="mono" style={{ color: "var(--dim)" }}>{tr("Sound level")}</span>
          <span
            className="mono-data crew-count-of"
            style={{ color: audioRunning ? "var(--success)" : "var(--dim)" }}
          >
            {!audioRunning ? tr("not measuring") : quiet ? tr("quiet") : tr("measuring")}
          </span>
        </div>
        <div className="crew-spl">
          {audioRunning && !quiet ? (
            <>
              {Math.round(spl)}
              <small> dB SPL</small>
            </>
          ) : (
            <small>{tr("No reading")}</small>
          )}
        </div>
        <div className="crew-progress">
          <div
            className="crew-progress-fill accent"
            style={{ width: `${audioRunning && !quiet ? splPct(spl) : 0}%` }}
          />
        </div>
        <div className="crew-hint muted">
          {audioRunning && !quiet
            ? tr`peak ${Math.round(splPeak)} dB SPL`
            : audioRunning
              ? tr("Room is quiet. The meter wakes with the console.")
              : tr("The booth isn't measuring right now.")}
        </div>
      </div>

      {/* Overflow Listen — the existing widget, unchanged. It uses a plain
          <audio> element so iOS routes it through the media channel. */}
      <div className="crew-card edge">
        <span className="mono" style={{ color: "var(--dim)" }}>{tr("Overflow listen")}</span>
        <div style={{ marginTop: 8 }}>
          <ListenWidget />
        </div>
      </div>

      {/* Order of service, straight from Planning Center */}
      <div className="crew-card edge">
        <div className="crew-row-head">
          <span className="mono" style={{ color: "var(--dim)" }}>{tr("Order of service")}</span>
          {pco.items.length > 0 && (
            <span className="mono-data crew-count-of">{pco.items.length}{tr(" items")}</span>
          )}
        </div>

        {pco.items.length === 0 ? (
          <p className="crew-hint muted">{tr("No plan loaded at the booth.")}</p>
        ) : (
          <div className="crew-order">
            {pco.items.map((it, i) =>
              it.type === "header" ? (
                <div key={it.id} className="crew-order-head mono">
                  {it.title}
                </div>
              ) : (
                <div
                  key={it.id}
                  className={`crew-order-row ${it.id === pco.liveItemId ? "live" : ""} ${
                    liveIdx >= 0 && i < liveIdx ? "past" : ""
                  }`}
                >
                  <span className={`crew-order-dot ${it.type}`} />
                  <span className="crew-order-title">
                    {it.title}
                    {/* Songs answer the next three questions inline: who
                        leads, what key, which mic. */}
                    {it.type === "song" && (it.leader || it.key) && (
                      <span className="crew-order-sub mono-data">
                        {[
                          it.leader,
                          it.key ? tr`key ${it.key}` : "",
                          it.leader && pco.micForLeader(it.leader)
                            ? tr`mic ${pco.micForLeader(it.leader)}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  {it.id === pco.liveItemId && <span className="crew-order-now mono">{tr("Now")}</span>}
                  <span className="mono-data crew-order-len">{fmtLen(it.length)}</span>
                </div>
              ),
            )}
          </div>
        )}
      </div>

      <p className="crew-hint muted">
        {tr("Camera feeds stay on the booth network. They aren't sent outside the building.")}
      </p>
    </>
  );
}
