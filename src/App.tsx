import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  IS_WEB,
  KIOSK_DASH,
  TALLY_PARAM,
  getWebToken,
  JOIN_CLOSED,
  setWebToken,
  getSettings,
  cloudPasswordOk,
  identityList,
  identitySetRole,
  on,
  IS_DEMO,
  IS_SHOTS,
  SHOT_LAB,
  SHOT_CHAT,
  SHOT_PAGE,
  SHOT_PHONE,
  setDemo,
  pcoOauthStatus,
} from "./lib/tauri";
import { KioskPage } from "./pages/Kiosk";
import { WidgetLab } from "./pages/WidgetLab";
import { TallyPage } from "./pages/Tally";
import { ChatProvider, useChat } from "./chatStore";
import { PagesProvider } from "./pagesStore";
import { ScheduleProvider } from "./scheduleStore";
import { startOutbox } from "./lib/outbox";
import { CrewPageTakeover } from "./mobile/CrewPages";
import { PosterJoin, hasJoinTicket } from "./components/PosterJoin";
import { FirstRunSetup } from "./components/FirstRunSetup";
import { GiftCredit } from "./components/GiftCredit";
import { crewLayout, readLayoutPref, switchLayout } from "./lib/layout";
import { syncHomeScreenManifest } from "./lib/homeScreen";
import { IN_CREW_APP } from "./lib/crewApp";
import { BackToChurches } from "./components/BackToChurches";
import { SoundcheckWatch } from "./components/SoundcheckWatch";
import { SetupWizards } from "./components/wizard/SetupWizards";
import { WhatsNewHost } from "./components/WhatsNew";
import { isFreshInstall } from "./lib/onboarding";
import { NAVIGATE_EVENT } from "./lib/navigate";
import { PAGE_GEAR, shows } from "./lib/gear";
import { useGearFillIn, useShownGear } from "./lib/useGear";
import { requestSettingsJump } from "./lib/settingsJump";
import { Setup } from "./pages/Setup";
import { ChatDrawer } from "./components/ChatDrawer";
import { usePco } from "./pcoStore";
import lockupStacked from "./assets/prodeck-lockup-stacked-color.svg";
import { MobileShell } from "./mobile/MobileShell";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./mobile/tokens.css";
import "./mobile/mobile.css";

// Phone-width web clients get the ProDeck Crew shell (design/mobile); the
// desktop app and full-size browsers keep the sidebar UI. Evaluated once —
// a phone doesn't become a desktop mid-session.
const IS_PHONE = crewLayout({
  isWeb: IS_WEB,
  shotPhone: SHOT_PHONE,
  // The ProDeck Crew app is the crew layout, even on a tablet.
  narrow: IN_CREW_APP || (typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches),
  pref: IS_WEB ? readLayoutPref() : null,
});
import { ProDeckProvider, useProDeck } from "./store";
import { PcoProvider } from "./pcoStore";
import { TrackingProvider } from "./trackingStore";
import { AlertsProvider, useAlerts } from "./alertsStore";
import { RelayProvider } from "./relayStore";
import { UpdaterProvider, useUpdater } from "./updaterStore";
import { ChecklistProvider, useChecklists } from "./checklistStore";
import { RoutingProvider } from "./routingStore";
import { LyricFollowProvider } from "./lyricFollow";
import { AutopilotProvider } from "./autopilot";
import { AutomixProvider } from "./automix";
import { RecorderProvider } from "./recorder";
import { DialogHost, askConfirm } from "./lib/dialogs";
import { isSettingsDirty } from "./lib/settingsDirty";
import { goBack, useNavHistory } from "./lib/navHistory";
import { ChecklistsPage } from "./pages/Checklists";
import { ClearDock } from "./components/ClearDock";
import { Icon } from "./components/Icon";
import { useProFollow } from "./lib/proFollow";
import { HealthStrip } from "./components/HealthStrip";
import { useKeySend } from "./lib/keySend";
import { useAutoScene } from "./lib/autoScene";
import { Dashboard } from "./pages/Dashboard";
import { ProPresenterPage } from "./pages/ProPresenter";
import { Multiview } from "./pages/Multiview";
import { Captions } from "./pages/Captions";
import { PlanningCenter } from "./pages/PlanningCenter";
import { Report } from "./pages/Report";
import { RecordingPage } from "./pages/Recording";
import { SettingsPage } from "./pages/Settings";
import { HelpPage } from "./pages/Help";
import { HELP_EVENT } from "./help/nav";
import { RoutingPage } from "./pages/Routing";
import { LightingPage } from "./pages/Lighting";
import { WebsitePage, WEBSITE_SEEN_KEY } from "./pages/Website";
import { showStudio } from "./lib/tip";
import { LightingProvider } from "./lightingStore";
import { FeedbackHost } from "./components/FeedbackDialog";
import { ChopRunner } from "./chopStore";
import { WalkInRunner } from "./musicStore";
import { openFeedback } from "./lib/feedback";
import "./App.css";
import { tr } from "./lib/i18n";

type Page =
  | "dashboard"
  | "setup"
  | "propresenter"
  | "multiview"
  | "captions"
  | "planning"
  | "checklists"
  | "routing"
  | "lighting"
  | "report"
  | "recording"
  | "settings"
  | "help"
  | "website";

// Multiview is hidden (Aug 2026): the only NDI source here is ProPresenter's
// stage output — there are no NDI cameras. The Captions page came back in
// Sep 2026 as "Auto-Follow" (lyrics → ProPresenter slides live there).
const NAV: { id: Page; label: string; icon: string }[] = [
  { id: "dashboard", label: tr("Dashboard"), icon: "dashboard" },
  { id: "setup", label: tr("Setup"), icon: "checklist" },
  { id: "propresenter", label: "ProPresenter", icon: "slides" },
  { id: "captions", label: tr("Auto-Follow"), icon: "captions" },
  { id: "planning", label: "Planning Center", icon: "calendar" },
  { id: "checklists", label: tr("Checklists"), icon: "checklist" },
  { id: "routing", label: tr("Routing"), icon: "grid" },
  { id: "lighting", label: tr("Lighting"), icon: "lighting" },
  { id: "recording", label: tr("Recording"), icon: "mic" },
  { id: "report", label: tr("Analytics"), icon: "report" },
  { id: "help", label: tr("Help"), icon: "help" },
  { id: "settings", label: tr("Settings"), icon: "settings" },
];

function Shell() {
  // Each page change is a history step, so Back (Cmd+[, the mouse's back
  // button, the arrow by the logo) returns to the page before. Backing out of
  // Settings with edits not saved asks first, like the sidebar does.
  const nav = useNavHistory<Page>(
    "page",
    (IS_SHOTS && (SHOT_PAGE as Page)) || "dashboard",
    async (from, to) =>
      !(from === "settings" && to !== "settings" && isSettingsDirty()) ||
      askConfirm(tr("Leave Settings without saving your changes?"), tr("Leave without saving")),
  );
  const page = nav.value;
  const setPage = nav.go;
  const [websiteSeen, setWebsiteSeen] = useState(() => {
    try {
      return localStorage.getItem(WEBSITE_SEEN_KEY) === "1";
    } catch {
      return true;
    }
  });
  // However the Website page was reached (sidebar, What's new), its New tag goes.
  useEffect(() => {
    if (page !== "website" || websiteSeen) return;
    setWebsiteSeen(true);
    try {
      localStorage.setItem(WEBSITE_SEEN_KEY, "1");
    } catch {
      /* private window */
    }
  }, [page, websiteSeen]);
  useEffect(() => {
    const editable = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "[") {
        if (goBack()) e.preventDefault();
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "]") {
        history.forward();
      } else if (e.altKey && e.key === "ArrowLeft" && !editable(e.target)) {
        if (goBack()) e.preventDefault();
      }
    };
    // Mice with side buttons: 3 is back, 4 is forward.
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) goBack();
      else if (e.button === 4) history.forward();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
    };
  }, []);
  // An iPad on the full layout can be added to the Home Screen too.
  useEffect(() => syncHomeScreenManifest(), []);
  // Which help topic to open; set by the `?` on a Settings card, or anywhere
  // else that calls openHelp().
  const [helpTopic, setHelpTopic] = useState<string | undefined>(undefined);
  useEffect(() => {
    const onHelp = (e: Event) => {
      const t = (e as CustomEvent<{ topic?: string }>).detail?.topic;
      setHelpTopic(t || undefined);
      setPage("help");
    };
    window.addEventListener(HELP_EVENT, onHelp);
    return () => window.removeEventListener(HELP_EVENT, onHelp);
  }, []);
  const [navHidden, setNavHidden] = useState(
    () => localStorage.getItem("prodeck.navHidden") === "1",
  );
  const { settings } = useProDeck();
  // A fresh install (nothing connected yet) opens on Setup, not an empty
  // dashboard — the first thing a downloader sees should be the guided path,
  // not a blank grid. Runs once, only when truly unconfigured; a configured
  // booth always opens on Dashboard.
  // Widgets / empty states ask to switch pages via a window event (no prop
  // drilling through the dashboard grid). Optional Settings anchor rides along.
  useEffect(() => {
    const onNav = (e: Event) => {
      const d = (e as CustomEvent).detail as { page?: string; settingsAnchor?: string } | undefined;
      if (!d?.page) return;
      if (d.settingsAnchor) requestSettingsJump(d.settingsAnchor);
      setPage(d.page as Page);
    };
    window.addEventListener(NAVIGATE_EVENT, onNav);
    return () => window.removeEventListener(NAVIGATE_EVENT, onNav);
  }, []);

  const firstRouteDone = useRef(false);
  useEffect(() => {
    if (IS_WEB || firstRouteDone.current || settings === null) return;
    firstRouteDone.current = true;
    // A Planning Center OAuth sign-in leaves no trace in settings, so ask the
    // backend before concluding this booth has never been set up.
    void pcoOauthStatus()
      .then((o) => o.connected)
      .catch(() => false)
      .then((pco) => {
        if (isFreshInstall(settings, pco)) nav.replace("setup");
      });
  }, [settings === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const checklists = useChecklists();
  const chat = useChat();
  // Screenshot mode: `chat=1` opens the Messages drawer.
  useEffect(() => {
    if (IS_SHOTS && SHOT_CHAT) chat.setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const overdueCount = checklists.overdue().length;
  useProFollow();
  useKeySend();
  useAutoScene();
  // What the church has decides which pages the sidebar lists (lib/gear.ts).
  const gear = useShownGear();
  const gearNote = useGearFillIn();

  // New crew signups used to wait invisibly until someone happened to open
  // Settings → Crew Members. Surface them: badge on Settings + a banner that
  // deep-links straight there.
  const [pendingCrew, setPendingCrew] = useState<string[]>([]);
  useEffect(() => {
    if (IS_WEB) return; // booth-only; web admins manage crew from Settings
    const load = () =>
      identityList()
        .then((l) => setPendingCrew(l.filter((u) => !u.approved).map((u) => u.name)))
        .catch(() => {});
    load();
    const un = on("identity:changed", load);
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Position is Planning Center's, full stop. The booth mirrors each week's
  // plan onto the crew accounts so the backend, the pager and role channels
  // keep a position to work with — but nobody types one into ProDeck. An
  // account that drops off the plan has its position cleared, which is what
  // makes "not scheduled = no position checklist" true.
  const pcoSync = usePco();

  useEffect(() => {
    if (IS_WEB) return; // the booth owns the roster; phones only read it
    if (pcoSync.team.length === 0) return; // no plan loaded — never wipe on empty
    let alive = true;
    const sync = () =>
      identityList()
        .then((list) => {
          if (!alive) return;
          for (const u of list) {
            if (!u.approved) continue;
            const want = pcoSync.arrivalFor(u.name, "").position.trim();
            if ((u.role ?? "").trim() === want) continue; // no write, no event loop
            identitySetRole(u.id, want).catch(() => {});
          }
        })
        .catch(() => {});
    sync();
    const un = on("identity:changed", sync);
    return () => {
      alive = false;
      un.then((f) => f());
    };
  }, [pcoSync.team]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme ?? "dark";
  }, [settings?.theme]);

  function toggleNav() {
    setNavHidden((v) => {
      const next = !v;
      localStorage.setItem("prodeck.navHidden", next ? "1" : "0");
      return next;
    });
  }

  return (
    <div className={`app ${navHidden ? "nav-hidden" : ""}`}>
      <FirstRunSetup onNavigate={(p) => setPage(p as Page)} />
      <SetupWizards />
      {/* Once per edition after an update, never over a service (lib/whatsNew). */}
      <WhatsNewHost />
      {/* Always rendered so the mobile bottom-nav (CSS) shows even when the
          desktop sidebar is collapsed; desktop collapse hides it via CSS. */}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" />
          <span className="brand-name">ProDeck</span>
          {nav.depth > 0 && (
            <button className="nav-back" title={tr("Back to the page before (⌘[)")} aria-label={tr("Back")} onClick={() => goBack()}>
              ‹
            </button>
          )}
          <button className="nav-collapse" title={tr("Hide sidebar")} onClick={toggleNav}>
            «
          </button>
        </div>
        <nav className="nav">
          {NAV.filter((n) => n.id === page || shows(PAGE_GEAR[n.id], gear)).map((n) => (
            <button
              key={n.id}
              className={`nav-item ${page === n.id ? "active" : ""}`}
              onClick={async () => {
                // Leaving Settings with edits not saved: ask, don't drop them.
                if (page === "settings" && n.id !== "settings" && isSettingsDirty() &&
                  !(await askConfirm(tr("Leave Settings without saving your changes?"), tr("Leave without saving")))) return;
                setPage(n.id);
              }}
            >
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {n.id === "checklists" && overdueCount > 0 && (
                <span className="nav-badge">{overdueCount}</span>
              )}
              {n.id === "settings" && pendingCrew.length > 0 && (
                <span className="nav-badge">{pendingCrew.length}</span>
              )}
            </button>
          ))}
          <button
            className={`nav-item ${chat.open ? "active" : ""}`}
            onClick={() => chat.setOpen(!chat.open)}
          >
            <Icon name="captions" />
            <span>{tr("Messages")}</span>
            {chat.unread > 0 && <span className="nav-badge">{chat.unread}</span>}
          </button>
          {/* Church Studio, from the people who give ProDeck away. Booth only. */}
          {showStudio() && (
            <button
              className={`nav-item ${page === "website" ? "active" : ""}`}
              onClick={async () => {
                if (page === "settings" && isSettingsDirty() &&
                  !(await askConfirm(tr("Leave Settings without saving your changes?"), tr("Leave without saving")))) return;
                setPage("website");
              }}
            >
              <Icon name="website" />
              <span>{tr("Website")}</span>
              {!websiteSeen && <span className="nav-new">{tr("New")}</span>}
            </button>
          )}
        </nav>
        <div className="sidebar-footer">
          {/* Traffic lights + click-for-what-to-do; replaces the old
              PP-only pill (PP is the first light). */}
          <HealthStrip />
          {/* A tablet in a browser can take the crew layout: comms, tally
              light, the phone tabs. Never offered on the booth computer. */}
          {IS_WEB && (
            <button className="btn ghost small crew-layout-switch" onClick={() => switchLayout("crew")}>
              {tr("Crew view: comms and tally light")}
            </button>
          )}
          <div className="fb-links">
            <button className="link-btn" onClick={() => openFeedback({ kind: "bug" })}>{tr("Report a bug")}</button>
            <span aria-hidden="true">·</span>
            <button className="link-btn" onClick={() => openFeedback({ kind: "feature" })}>{tr("Request a feature")}</button>
          </div>
          <GiftCredit />
        </div>
      </aside>
      <FeedbackHost page={page} console={settings?.avantis_enabled ? settings.avantis_model || "avantis" : ""} />
      <ChopRunner />
      <WalkInRunner />

      <main className="main">
        {navHidden && (
          <button className="nav-show" title={tr("Show sidebar")} onClick={toggleNav}>
            »
          </button>
        )}
        <DemoBanner />
        <SoundcheckWatch />
        <UpdateBanner />
        {gearNote.note && (
          <div className="banner">
            {tr("ProDeck now shows only what you use: ")}{gearNote.note}{tr(". Anything you set up later shows up too.")}
            <button
              className="btn small"
              onClick={() => {
                gearNote.dismiss();
                requestSettingsJump("set-gear");
                setPage("settings");
              }}
            >
              {tr("Change")}
            </button>
            <button className="btn small primary" onClick={gearNote.dismiss}>
              {tr("Got it")}
            </button>
          </div>
        )}
        {pendingCrew.length > 0 && page !== "settings" && (
          <div className="banner">
            {pendingCrew.length === 1
              ? tr`${pendingCrew[0]} is waiting to join the crew.`
              : tr`${pendingCrew.length} people are waiting to join the crew: ${pendingCrew.join(", ")}.`}
            <button className="btn small primary" onClick={() => setPage("settings")}>
              {tr("Review & approve")}
            </button>
          </div>
        )}
        <AlertStack />
        <ControlToast />
        <ClearDock />
        <DialogHost />
        <ChatDrawer />
        {page === "dashboard" && <Dashboard onNavigate={setPage} />}
        {page === "setup" && <Setup onNavigate={(p) => setPage(p as Page)} />}
        {page === "propresenter" && <ProPresenterPage />}
        {page === "multiview" && <Multiview />}
        {page === "captions" && <Captions />}
        {page === "planning" && <PlanningCenter />}
        {page === "checklists" && <ChecklistsPage />}
        {page === "routing" && <RoutingPage />}
        {page === "lighting" && <LightingPage />}
        {page === "website" && <WebsitePage />}
        {page === "report" && <Report />}
        {page === "recording" && <RecordingPage />}
        {page === "settings" && <SettingsPage />}
        {page === "help" && (
          <HelpPage
            initialTopic={helpTopic}
            onNavigate={(p, anchor) => {
              // Settings opens the card's section itself (lib/settingsJump).
              if (anchor && p === "settings") requestSettingsJump(anchor);
              setPage(p as Page);
              if (anchor && p !== "settings") setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }), 80);
            }}
          />
        )}
      </main>
    </div>
  );
}

// Floating stack of active alerts, visible on every page. Mic/desk alerts
// live in a fixed right-hand column: the top banner shares width with page
// content and cut their text off; the side stack floats over everything and
// wraps.
function AlertStack() {
  const { alerts, dismiss } = useAlerts();
  if (alerts.length === 0) return null;
  const mic = alerts.filter((a) => a.id.startsWith("mic:"));
  const rest = alerts.filter((a) => !a.id.startsWith("mic:"));
  const toast = (a: (typeof alerts)[number]) => (
    <div key={a.id} className={`alert-toast ${a.severity}`}>
      <span className="alert-dot" />
      <span className="alert-msg">{a.message}</span>
      <button className="alert-x" title={tr("Dismiss")} onClick={() => dismiss(a.id)}>
        ×
      </button>
    </div>
  );
  return (
    <>
      {rest.length > 0 && <div className="alert-stack">{rest.map(toast)}</div>}
      {mic.length > 0 && <div className="alert-side">{mic.map(toast)}</div>}
    </>
  );
}

// Transient toast when a ProPresenter control action fails (dead link, 404,
// etc.) — control calls used to fail silently.
function ControlToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onErr = (e: Event) => {
      setMsg(((e as CustomEvent).detail as string) || tr("Control action failed"));
      if (t) clearTimeout(t);
      t = setTimeout(() => setMsg(null), 4000);
    };
    window.addEventListener("prodeck-control-error", onErr);
    return () => {
      window.removeEventListener("prodeck-control-error", onErr);
      if (t) clearTimeout(t);
    };
  }, []);
  if (!msg) return null;
  return (
    <div className="control-toast" onClick={() => setMsg(null)}>
      <span className="alert-dot" />
      <span>{tr("Couldn’t reach ProPresenter — ")}{msg}</span>
    </div>
  );
}

// Demo mode is loud on purpose: sample data on a real booth machine must
// never be mistaken for the real thing.
function DemoBanner() {
  if (!IS_DEMO || IS_SHOTS) return null;
  return (
    <div className="demo-banner" role="status">
      <span className="demo-dot" />
      <span>
        <strong>{tr("Demo mode")}</strong>{tr(" — everything on screen is sample data. Nothing is saved and none of your equipment is connected.")}
      </span>
      <button className="btn small primary" onClick={() => setDemo(false)}>
        {tr("Exit demo")}
      </button>
    </div>
  );
}

// Announcement at the top of the main screen when a software update is
// available / installing: version, what changed, and one-click install. The
// notes come from the release feed (latest.json "notes"), i.e. whatever was
// written at publish time — so the changelog people see is the real one.
function UpdateBanner() {
  const u = useUpdater();
  const [showNotes, setShowNotes] = useState(true);
  if (u.status === "available") {
    // Light markdown: "#" lines are headings, "-"/"*"/"•" lines are bullets,
    // everything else a paragraph. Enough for release notes without a parser.
    const blocks = (u.notes ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) =>
        /^#+\s/.test(l)
          ? { t: "h" as const, v: l.replace(/^#+\s*/, "") }
          : /^[-*•]\s/.test(l)
            ? { t: "li" as const, v: l.replace(/^[-*•]\s*/, "") }
            : { t: "p" as const, v: l },
      );
    return (
      <div className="update-announce" role="status">
        <div className="update-announce-head">
          <span className="dot online" />
          <div className="update-announce-title">
            <strong>ProDeck v{u.newVersion}{tr(" is ready to install")}</strong>
            <span className="muted small">
              {tr("You're on v")}{u.version}{tr(". Installing takes a few seconds and restarts the app.")}
            </span>
          </div>
          <div className="update-announce-actions">
            <button className="btn small primary" onClick={() => u.install()}>
              {tr("Install & Restart")}
            </button>
            <button className="btn small ghost" onClick={() => u.dismiss()}>
              {tr("Later")}
            </button>
          </div>
        </div>
        {blocks.length > 0 && (
          <div className="update-announce-notes">
            <button className="update-announce-toggle" onClick={() => setShowNotes((v) => !v)}>
              {tr("What's new ")}{showNotes ? "▾" : "▸"}
            </button>
            {showNotes && (
              <div className="update-announce-body">
                {blocks.map((b, i) =>
                  b.t === "h" ? (
                    <h4 key={i}>{b.v}</h4>
                  ) : b.t === "li" ? (
                    <li key={i}>{b.v}</li>
                  ) : (
                    <p key={i}>{b.v}</p>
                  ),
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
  if (u.status === "downloading" || u.status === "ready") {
    return (
      <div className="update-banner">
        <span>{u.status === "ready" ? tr("Restarting…") : tr`Downloading update… ${u.progress}%`}</span>
        <div className="update-bar">
          <div className="update-fill" style={{ width: `${u.progress}%` }} />
        </div>
      </div>
    );
  }
  // A failed install used to render NOTHING: the banner simply vanished, which
  // read as "the update button does nothing" — and then came back at the next
  // launch, which read as "it won't go away". Say what happened, and always
  // offer the escape hatch that can't fail.
  if (u.status === "error") {
    return (
      <div className="update-banner err">
        <span className="dot bad" />
        <span>
          <strong>{tr("Update didn't install.")}</strong>{" "}
          {u.error || tr("Something went wrong downloading or replacing the app.")}
        </span>
        <button className="btn small" onClick={() => u.check()}>
          {tr("Try again")}
        </button>
        <button
          className="btn small primary"
          onClick={() =>
            window.open("https://github.com/whiteoakmedia/prodeck/releases/latest", "_blank", "noopener")
          }
        >
          {tr("Download it manually")}
        </button>
        <button className="btn small ghost" onClick={() => u.dismiss()}>
          {tr("Dismiss")}
        </button>
      </div>
    );
  }
  return null;
}

// In browser (web-gateway) mode, gate the app behind the access password before
// any provider mounts (so we don't fire unauthorized requests at the host).
function WebGate({ children }: { children: ReactNode }) {
  // Demo mode never talks to a booth, so there is nothing to sign in to.
  const [authed, setAuthed] = useState(() => IS_DEMO || !IS_WEB || !!getWebToken());
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!IS_WEB) return;
    const onUnauth = () => {
      if (IS_DEMO) return; // demo mode has no session to expire
      setAuthed(false);
      setErr(tr("Session expired — sign in again."));
    };
    window.addEventListener("prodeck-web-unauthorized", onUnauth);
    return () => window.removeEventListener("prodeck-web-unauthorized", onUnauth);
  }, []);

  if (authed) return <>{children}</>;

  // Scanned the green-room poster while joining was closed, or asked to join
  // and is waiting for the booth: ask to join, then wait to be approved.
  if (JOIN_CLOSED || hasJoinTicket()) return <PosterJoin />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw) return;
    setBusy(true);
    setErr("");
    setWebToken(pw);
    try {
      await getSettings(); // round-trips the token against the host
      setAuthed(true);
    } catch (e) {
      // The booth is off (or out of reach): its crew address can still check
      // the password against the last copy it sent (lib/crewCloud.ts).
      const offline = String((e as Error)?.message ?? "") !== "unauthorized";
      const ok = offline ? await cloudPasswordOk(pw).catch(() => null) : false;
      if (ok) setAuthed(true);
      else if (ok === null) setErr(tr("Can't reach the booth right now."));
      else setErr(tr("Wrong password."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="web-login">
      <form className="web-login-card" onSubmit={submit}>
        <img className="login-lockup" src={lockupStacked} alt={tr("ProDeck by White Oak Media")} />
        {/* "view & control" oversold the member tier — most phones sign in
            with the crew password and get a viewer + chat + check-in. */}
        <p className="muted">
          {tr("Enter the password set on the ProDeck computer. The member password gets you in; the admin password also unlocks controls.")}
        </p>
        <input
          className="input"
          type="password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder={tr("Access password")}
        />
        <button className="btn primary" disabled={busy || !pw}>
          {busy ? tr("Connecting…") : tr("Connect")}
        </button>
        {err && <p className="error">{err}</p>}
      </form>
      <BackToChurches />
    </div>
  );
}

// Replay anything queued while the booth was unreachable, as soon as it's back.
startOutbox();

export default function App() {
  // A camera tally screen needs none of the app around it: keep it light,
  // since it runs on old phones for months.
  if (TALLY_PARAM !== null) {
    return (
      <WebGate>
        <TallyPage param={TALLY_PARAM} />
      </WebGate>
    );
  }
  return (
    <WebGate>
      <UpdaterProvider>
        <RelayProvider>
          <ProDeckProvider>
            <PcoProvider>
              <TrackingProvider>
                <LyricFollowProvider>
                <AutopilotProvider>
                <AutomixProvider>
                <RecorderProvider>
                  <ChecklistProvider>
                    <AlertsProvider>
                      <RoutingProvider>
                      <LightingProvider>
                      <ChatProvider>
                        <PagesProvider>
                         <ScheduleProvider>
                          {IS_SHOTS && SHOT_LAB ? (
                            <WidgetLab />
                          ) : KIOSK_DASH ? (
                            <KioskPage name={KIOSK_DASH} />
                          ) : IS_PHONE ? (
                            <MobileShell />
                          ) : (
                            <Shell />
                          )}
                          {/* Above every shell so a page can't be navigated out
                              from under. Not on the kiosk: a wall display has
                              nobody standing at it to confirm. */}
                          {!KIOSK_DASH && <CrewPageTakeover />}
                         </ScheduleProvider>
                        </PagesProvider>
                      </ChatProvider>
                      </LightingProvider>
                      </RoutingProvider>
                    </AlertsProvider>
                  </ChecklistProvider>
                </RecorderProvider>
                </AutomixProvider>
                </AutopilotProvider>
                </LyricFollowProvider>
              </TrackingProvider>
            </PcoProvider>
          </ProDeckProvider>
        </RelayProvider>
      </UpdaterProvider>
    </WebGate>
  );
}
