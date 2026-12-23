import { useState } from "react";
import { useAlerts, type Subsystem } from "../alertsStore";
import { useProDeck } from "../store";
import { deskHealthText } from "../lib/consoles";
import { tr } from "../lib/i18n";

// D17 — the troubleshooting strip. Four traffic lights, always visible in the
// sidebar footer; clicking one opens a card that says what the thing IS, what
// the color means, and the one thing to try. Every red banner elsewhere is a
// symptom — this is where a volunteer goes to understand it.

export const EXPLAIN: Record<
  string,
  { name: string; what: string; page?: string; fix: Record<string, string> }
> = {
  pp: {
    name: "ProPresenter",
    what: tr("The slides computer. ProDeck follows it for lyrics, slides, and triggers."),
    page: "propresenter",
    fix: {
      ok: tr("Connected and healthy."),
      bad: tr("Connection lost. Make sure ProPresenter is open on the presentation Mac — ProDeck reconnects by itself. Still red after a minute? Open the ProPresenter page and press Find."),
      idle: tr("Not connected yet this session. Open the ProPresenter page and press Find."),
    },
  },
  pco: {
    name: "Planning Center",
    what: tr("The service plan — the rundown, the team, call times."),
    page: "planning",
    fix: {
      ok: tr("Synced and live."),
      warn: tr("A plan is loaded but not syncing — open Planning Center and press Sync."),
      idle: tr("No plan selected. Open Planning Center and pick this week's plan."),
    },
  },
  audio: {
    name: "Audio",
    page: "settings",
    what: tr("The mix feed ProDeck listens to (over the Dante network) for SPL and the phone Listen stream."),
    fix: {
      ok: tr("Hearing sound."),
      idle: tr("Quiet — monitoring is off, or nothing is playing yet. That's normal before the band starts."),
      bad: tr("Sound was flowing and then stopped. Audio comes in over Dante — check the Dante route to this Mac and the network switch. The Routing page walks the whole chain."),
      warn: tr("The room has been very loud for a while. Nothing is broken — check levels."),
    },
  },
  desk: {
    name: tr("Sound desk"),
    page: "settings",
    what: tr("Your sound console: Allen & Heath (Avantis, dLive, SQ, Qu-5/6/7), Behringer X32 / Midas M32, or Yamaha (CL, QL, TF). ProDeck mirrors mutes, faders, scenes and channel names."),
    // Named for the desk actually picked: see deskHealthText.
    fix: {},
  },
  openlp: {
    name: "OpenLP",
    page: "settings",
    what: tr("The slides computer, when your church runs OpenLP. ProDeck follows it for what's live and next."),
    fix: {
      ok: tr("Connected."),
      bad: tr("OpenLP isn't answering. Make sure OpenLP is open on the slides computer, with Settings, Configure OpenLP, Remote turned on. ProDeck reconnects on its own."),
    },
  },
  obs: {
    name: "OBS",
    page: "settings",
    what: tr("OBS Studio, the streaming and recording app. ProDeck watches it over obs-websocket: are we live, and is the stream healthy."),
    fix: {
      ok: tr("Connected."),
      warn: tr("The stream is struggling: frames are dropping or OBS can't reach the stream service. Check the internet connection on the streaming computer."),
      bad: tr("OBS isn't answering. If it crashed, reopen it on the streaming computer and start the stream again. ProDeck reconnects on its own. Never connected? Check Settings, Connections, OBS: the address, port 4455 and the password from OBS, Tools, WebSocket Server Settings."),
    },
  },
  cam: {
    name: tr("Stage feed"),
    page: "settings",
    what: tr("ProPresenter's stage output shared over the network (NDI) — the confidence screen."),
    fix: {
      ok: tr("Feed alive."),
      bad: tr("The stage feed dropped. Check ProPresenter is running and its NDI output is on, then the network."),
      idle: tr("No stage feed in use right now."),
    },
  },
};

/** The one thing to try for a light, in its current state. */
export function fixText(sub: Subsystem, deskModel: string | null | undefined): string {
  if (sub.key === "desk") return deskHealthText(deskModel, sub.state, sub.detail === tr("unreachable") ? null : sub.detail);
  return EXPLAIN[sub.key]?.fix[sub.state] ?? sub.detail;
}

export function HealthStrip() {
  const { subsystems } = useAlerts();
  const { host, settings } = useProDeck();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = subsystems.find((s) => s.key === openKey) ?? null;
  const info = open ? EXPLAIN[open.key] : null;

  return (
    <div className="health-strip">
      {open && info && (
        <div className="health-pop">
          <div className="health-pop-head">
            <strong>{info.name}</strong>
            <span className={`hl-dot ${open.state}`} />
            <button className="btn small ghost" onClick={() => setOpenKey(null)}>
              ×
            </button>
          </div>
          <p className="muted small">{info.what}</p>
          <p className="small">
            {fixText(open, settings?.avantis_model)}
            {open.key === "pp" && open.state === "ok" && host ? ` (${host})` : ""}
          </p>
        </div>
      )}
      <div className="health-lights">
        {/* The stage-feed light only earns its spot when a feed is actually
            in use — an always-idle fourth light is noise. */}
        {subsystems
          .filter((s) => !(s.key === "cam" && s.state === "idle"))
          .map((s: Subsystem) => (
          <button
            key={s.key}
            className={`health-light ${openKey === s.key ? "open" : ""}${s.flash ? " flash" : ""}`}
            title={tr`${EXPLAIN[s.key]?.name ?? s.label}: ${s.detail} — click for what to do`}
            onClick={() => setOpenKey(openKey === s.key ? null : s.key)}
          >
            <span className={`hl-dot ${s.state}${s.flash ? " flash" : ""}`} />
            <span className="hl-label">{s.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
