import { useEffect, useState } from "react";
import { useProDeck } from "../store";
import { ppClearLayer } from "../lib/tauri";
import { Icon } from "./Icon";
import { tr } from "../lib/i18n";

// ProPresenter clear layers (same keys the API accepts via /v1/clear/layer/{key}).
const CLEAR_LAYERS = [
  { key: "slide", label: tr("Slide") },
  { key: "media", label: tr("Media") },
  { key: "props", label: "Props" },
  { key: "messages", label: tr("Messages") },
  { key: "announcements", label: tr("Announce") },
  { key: "audio", label: "Audio" },
  { key: "video_input", label: tr("Video") },
];

// A sticky, collapsible "clear" control pinned to the right edge — available on
// every page while ProPresenter is connected, so the operator can always blank
// the screen (or a single layer) no matter where they are in the app.
export function ClearDock() {
  const { connected, settings } = useProDeck();
  const [open, setOpen] = useState(
    () => localStorage.getItem("prodeck.clearDock") !== "0",
  );
  const [flash, setFlash] = useState<string | null>(null);
  const [err, setErr] = useState("");

  // MUST run before the early return below: hooks cannot be conditional, and
  // putting this after `if (!connected)` meant the component rendered two
  // hooks while disconnected and three once ProPresenter connected — React
  // error #310, which blanks the entire app the instant a connection lands.
  useEffect(() => {
    document.documentElement.dataset.clearDock = connected && open ? "open" : "closed";
    return () => {
      delete document.documentElement.dataset.clearDock;
    };
  }, [open, connected]);

  // View-only ProPresenter: nothing here would be allowed to run.
  if (!connected || settings?.pp_view_only) return null;

  // The flash used to be set unconditionally on the line after a fire-and-
  // forget call, so pressing Clear All against a stale ProPresenter link
  // mid-service showed "done" while the screen stayed up.
  const flashFor = (key: string) => {
    setFlash(key);
    setTimeout(() => setFlash((f) => (f === key ? null : f)), 400);
  };
  const clear = (layer: string) => {
    setErr("");
    ppClearLayer(layer)
      .then(() => flashFor(layer))
      .catch((e) => setErr(String(e)));
  };
  const clearAll = () => {
    setErr("");
    Promise.allSettled(CLEAR_LAYERS.map((l) => ppClearLayer(l.key))).then((rs) => {
      const bad = rs.filter((r) => r.status === "rejected").length;
      if (bad) setErr(tr`${bad} of ${rs.length} layers didn't clear`);
      else flashFor("all");
    });
  };
  const toggle = () =>
    setOpen((v) => {
      const n = !v;
      localStorage.setItem("prodeck.clearDock", n ? "1" : "0");
      return n;
    });

  return (
    <div className={`clear-dock ${open ? "open" : "closed"}`}>
      <button
        className="clear-dock-tab"
        onClick={toggle}
        title={open ? tr("Hide clear controls") : tr("Show clear controls")}
      >
        <Icon name="clear" size={15} />
      </button>
      {open && (
        <div className="clear-dock-body">
          <span className="cd-title">{tr("Clear")}</span>
          <button
            className={`cd-btn all ${flash === "all" ? "flash" : ""}`}
            onClick={clearAll}
            title={tr("Clear all layers")}
          >
            <span className="cd-x">✕</span> Clear All
          </button>
          {CLEAR_LAYERS.map((l) => (
            <button
              key={l.key}
              className={`cd-btn ${flash === l.key ? "flash" : ""}`}
              onClick={() => clear(l.key)}
              title={tr`Clear ${l.label}`}
            >
              <Icon name="clear" size={12} /> {l.label}
            </button>
          ))}
          {err && <span className="cd-err">{err}</span>}
        </div>
      )}
    </div>
  );
}
