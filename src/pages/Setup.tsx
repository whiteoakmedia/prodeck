import { useAlerts } from "../alertsStore";
import { requestWizard } from "../lib/wizards";
import { useProDeck } from "../store";
import { EXPLAIN, fixText } from "../components/HealthStrip";
import { Icon } from "../components/Icon";
import { IS_WEB } from "../lib/tauri";
import { requestOnboarding } from "../lib/onboarding";
import { tr } from "../lib/i18n";

/**
 * Setup & status — the self-service page that keeps a downloaded copy from
 * becoming a support inbox. One row per connection: live status, plain-English
 * meaning, the one thing to try when it's not green, and a jump to where it's
 * configured. A confused operator comes here instead of emailing anyone.
 */

const LABEL: Record<string, string> = {
  ok: tr("Connected"),
  idle: tr("Not set up"),
  warn: tr("Attention"),
  bad: tr("Problem"),
};

export function Setup({ onNavigate }: { onNavigate: (p: string) => void }) {
  const { subsystems } = useAlerts();
  const { connected, settings } = useProDeck();

  const rows = subsystems.filter((s) => !(s.key === "cam" && s.state === "idle"));
  const greens = rows.filter((s) => s.state === "ok").length;

  // Reopens the full-screen onboarding on demand (desktop only — the
  // onboarding never mounts on web clients, so send those to Settings).
  const rerun = () => {
    if (IS_WEB) onNavigate("settings");
    else requestOnboarding();
  };

  return (
    <div className="page setup-page">
      <header className="page-head">
        <h1>{tr("Setup")}</h1>
        <span className="page-sub">
          {greens}/{rows.length}{tr(" connected")}
        </span>
      </header>

      {!IS_WEB && (
        <div className="call setup-intro">
          <p>
            {tr("ProDeck is the hub — it only shows what your other tools tell it. Each row below is one connection: green means it's working, anything else says exactly what to do. Nothing here is required; set up what you use and ignore the rest.")}
          </p>
        </div>
      )}

      <div className="setup-list">
        {rows.map((s) => {
          const info = EXPLAIN[s.key];
          if (!info) return null;
          const fix = fixText(s, settings?.avantis_model);
          return (
            <div key={s.key} className={`setup-row ${s.state}`}>
              <span className={`hl-dot ${s.state}`} />
              <div className="setup-row-body">
                <div className="setup-row-head">
                  <strong>{info.name}</strong>
                  <span className={`setup-badge ${s.state}`}>{LABEL[s.state] ?? s.state}</span>
                </div>
                <p className="muted small">{info.what}</p>
                {s.state !== "ok" && <p className="small setup-fix">{fix}</p>}
              </div>
              {info.page && s.state !== "ok" && (
                <button className="btn small" onClick={() => onNavigate(info.page!)}>
                  {s.state === "idle" ? tr("Set up") : tr("Fix")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="setup-more">
        <h3>{tr("Add the rest")}</h3>
        <div className="setup-cards">
          <button className="setup-card" onClick={() => onNavigate("settings")}>
            <Icon name="settings" size={18} />
            <span className="setup-card-t">{tr("Browser access & crew")}</span>
            <span className="setup-card-d">
              {tr("Dashboards on phones and kiosks, crew approvals, passwords.")}
            </span>
          </button>
          <button className="setup-card" onClick={() => onNavigate("settings")}>
            <Icon name="mic" size={18} />
            <span className="setup-card-t">{tr("Audio, console & MIDI")}</span>
            <span className="setup-card-d">
              {tr("SPL metering, the Allen & Heath console mirror, song-key send — each its own card.")}
            </span>
          </button>
          <button className="setup-card" onClick={() => onNavigate("report")}>
            <Icon name="report" size={18} />
            <span className="setup-card-t">{tr("Live viewers & reports")}</span>
            <span className="setup-card-d">
              {tr("GA4 watch-page count and per-service timing / SPL reports.")}
            </span>
          </button>
          <button className="setup-card" onClick={() => requestWizard("recording")}>
            <Icon name="mic" size={18} />
            <span className="setup-card-t">{tr("Multitrack recording")}</span>
            <span className="setup-card-d">
              {tr("Record every channel to its own track: pick the source, check levels, name tracks, choose a drive.")}
            </span>
          </button>
          <button className="setup-card" onClick={() => requestWizard("automix")}>
            <Icon name="settings" size={18} />
            <span className="setup-card-t">{tr("Automix")}</span>
            <span className="setup-card-d">
              {tr("Let ProDeck ride your faders through each song: your console, which fader is which, and song timing.")}
            </span>
          </button>
          <button className="setup-card" onClick={rerun}>
            <Icon name="checklist" size={18} />
            <span className="setup-card-t">{tr("Re-run the walkthrough")}</span>
            <span className="setup-card-d">
              {tr("The guided first-run tour: what ProDeck does, what it connects, and each connection step by step.")}
            </span>
          </button>
        </div>
      </div>

      <p className="setup-foot muted small">
        {tr("The full phased guide — tap discs, kiosks, your own domain, booth-off resilience — is ")}<code>docs/ADOPTERS_GUIDE.html</code>{tr(" in the ProDeck download.")}{" "}
        {!connected && tr("Start by connecting ProPresenter above.")}
      </p>
    </div>
  );
}
