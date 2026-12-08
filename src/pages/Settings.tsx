import { assistModel } from "../lib/assist";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { openWhatsNew } from "../lib/whatsNew";
import { tvStatus, type TvScreen } from "../lib/tvScreens";
import { CONSOLES, consoleLabel, consoleNeedsMidi, isNrpnConsole, midiBaseForSwitch, portForSwitch } from "../lib/consoles";
import { rebase } from "../lib/formRebase";
import { NdiNotice } from "../components/NdiNotice";
import { openExternal } from "../lib/openExternal";
import { showStudio, showTips, studioUrl, tipUrl } from "../lib/tip";
import { LegalDialog, type LegalKind } from "../components/LegalDialog";
import { requestWizard } from "../lib/wizards";
import { ReleaseNotesOptIn } from "../components/ReleaseNotesOptIn";
import { ANCHOR_TOPIC, openHelp } from "../help/nav";
import { consumeSettingsJump, SETTINGS_JUMP_EVENT } from "../lib/settingsJump";
import { SECTIONS, cardMatches, isDirty, sectionOf } from "../lib/settingsSections";
import { setSettingsDirty } from "../lib/settingsDirty";
import { ipBaseUrl, lanBaseUrl, secureBase, useLanAddress } from "../lib/lanUrl";
import { useProDeck } from "../store";
import { openFeedback } from "../lib/feedback";
import { useChop } from "../chopStore";
import { chopHost, createInbox, deleteInbox, fetchCurrentService, setInboxSecret, webhookUrl } from "../lib/chop";
import { joinPosterHtml } from "../lib/joinPoster";
import { crewJoinUrl } from "../lib/crewCloud";
import { setCrashReportsEnabled } from "../lib/crashReports";
import { setUsageCountEnabled, usageCountEnabled } from "../lib/usageCount";
import { tallyQuery, tallySources, type TallyView } from "../lib/tally";
import { useAutopilot } from "../autopilot";
import { useAutomix } from "../automix";
import { fmtClock, useRecorder } from "../recorder";
import { formatNames, namesFromSettings, parseNames } from "../lib/recorderAuto";
import { multitrackVolumes, type RecVolume } from "../lib/tauri";
import { VISTA_COLORS, VISTA_KINDS, VISTA_SPB, kindInfo, newVistaButton, parseVistaAddress, vistaSummary } from "../lib/vista";
import { DEFAULT_RULES } from "../lib/automix";
import { DEFAULT_LAPEL_WORDS, DEFAULT_MC_WORDS, micFor, parseWords } from "../lib/speechMics";
import { useAlerts } from "../alertsStore";
import { useRelay } from "../relayStore";
import { useUpdater } from "../updaterStore";
import {
  audioInputChannels,
  connectMidi,
  disconnectMidi,
  assistStatus,
  assistKnowledgeDir,
  type AssistStatus,
  invoke,
  IS_WEB,
  listAudioInputs,
  on,
  listMidiInputs,
  listMidiOutputs,
  connectMidiOut,
  midiSendKey,
  oscSendKey,
  tapTest,
  identityList,
  identityApprove,
  identitySetPerms,
  PERMS,
  identityRemove,
  identityUpdateProfile,
  type CrewUser,
  tapMappings,
  tapSaveMappings,
  tapCheckLinks,
  startOsc,
  stopOsc,
  updateSettings,
  getSettings,
  webStart,
  webStatus,
  webStop,
  type Settings,
  type AvantisSoftkey,
  type VistaButton,
  type VistaKind,
  type Invite,
  inviteCreate,
  inviteList,
  inviteRevoke,
  openPrintHtml,
  PUBLIC_URL,
  type TapMappings,
  type TapLinkCheck,
  crewJoinOpen,
  crewJoinState,
  keepaliveStatus,
  keepaliveInstall,
  keepaliveUninstall,
  keepaliveRelaunch,
  keepAwakeSet,
  diagBundle,
  diagOpenIssue,
  diagRecentLog,
  helpOpen,
  backupExport,
  backupImport,
  REPORT_REPO,
  DOCS_URL,
  IS_DEMO,
  setDemo,
  obsState,
  type ObsSnapshot,
  openlpState,
  type OpenLpSnapshot,
  atemState,
  atemReconnect,
  type AtemSnapshot,
  tvPending,
  tvApprove,
  tvDismiss,
  tvScreens,
  tvUpdate,
  tvShow,
  type TvPending,
  ndiDiscover,
  type NdiSource,
  type KeepaliveStatus,
  avantisReconnect,
  obsReconnect,
  ndiStop,
  pcoOauthDisconnect,
} from "../lib/tauri";
import { relaunch } from "@tauri-apps/plugin-process";
import lockupHorizontal from "../assets/prodeck-lockup-horizontal-color.svg";
import { askConfirm } from "../lib/dialogs";
import { SecureLocalCard } from "../components/SecureLocalCard";
import { CrewAddressCard } from "../components/CrewAddressCard";
import QRCode from "qrcode";
import { loadDashboards as loadDashList } from "../lib/dashboards";
import { useSchedules } from "../scheduleStore";
import { usePco , isDeclined } from "../pcoStore";
import { useLighting } from "../lightingStore";
import { CARD_GEAR, configuredGear, hiddenGearNames, shownGear, shows, type GearId } from "../lib/gear";
import { GearPicker } from "../components/GearPicker";

const SECTION_KEY = "prodeck.settingsSection";

/** Is this card on screen right now (its section, or a search match)? */
const SecCtx = createContext<(cardId: string) => boolean>(() => true);

/** One card, filed under its section (lib/settingsSections) by its anchor id. */
function Sec({ id, children }: { id: string; children: ReactNode }) {
  const visible = useContext(SecCtx)(id);
  return (
    <div className="set-sec" data-card={id} hidden={!visible}>
      {children}
    </div>
  );
}

/** "3 min", "2 h 5 min": how long the ATEM link has been up. */
function linkAge(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function SettingsPage() {
  const { settings, refreshSettings, midiLog, oscLog, connected: ppUp, host: ppHost, connect: ppConnect, disconnect: ppDisconnect } = useProDeck();
  // Mic numbers come from the Planning Center page's own count, so the list
  // below uses the same numbering as the mic assignments and the desk map.
  const { micCount, saveCredentials: pcoSaveCredentials } = usePco();
  const { config: alertCfg, setConfig: setAlertCfg, subsystems: health } = useAlerts();
  // OBS isn't on the health strip; listen for its own state for the row below.
  const [obsUp, setObsUp] = useState<boolean | null>(null);
  useEffect(() => {
    obsState().then((o) => setObsUp(!!o.connected)).catch(() => {});
    const un = on<{ connected: boolean }>("obs:state", (o) => setObsUp(!!o.connected));
    return () => void un.then((f) => f());
  }, []);
  const relay = useRelay();
  const upd = useUpdater();
  const [form, setForm] = useState<Settings | null>(null);
  const [legal, setLegal] = useState<LegalKind | null>(null);
  // Raw text of the scene-labels box while it's being edited (parsed map
  // lives in form.avantis_scene_labels).
  const [sceneLabelsText, setSceneLabelsText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [midiPorts, setMidiPorts] = useState<string[]>([]);
  const [midiOutPorts, setMidiOutPorts] = useState<string[]>([]);
  const [keysendMsg, setKeysendMsg] = useState("");
  const [tapMsg, setTapMsg] = useState("");
  const [crew, setCrew] = useState<CrewUser[] | null>(null);
  const [obs, setObs] = useState<ObsSnapshot | null>(null);
  const [openlp, setOpenlp] = useState<OpenLpSnapshot | null>(null);
  const [atem, setAtem] = useState<AtemSnapshot | null>(null);

  // Sections: one at a time, remembered on this computer; search spans all.
  const [section, setSectionState] = useState<string>(() => {
    try {
      const v = localStorage.getItem(SECTION_KEY);
      return v && SECTIONS.some((s) => s.id === v) ? v : SECTIONS[0].id;
    } catch {
      return SECTIONS[0].id;
    }
  });
  const setSection = (id: string) => {
    setSectionState(id);
    try {
      localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* remembered for this visit only */
    }
  };
  const [query, setQuery] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);
  // Cards for gear the church didn't tick are tucked away (lib/gear.ts);
  // "Show them" brings this section's back for the visit. Search finds all.
  const lightsPatched = useLighting().show.fixtures.length > 0;
  // TVs aren't saved anywhere; they count once one has checked in.
  const [tvsSeen, setTvsSeen] = useState(false);
  useEffect(() => {
    if (IS_WEB) return;
    tvScreens().then((l) => setTvsSeen(l.length > 0)).catch(() => {});
  }, []);
  const inUse: GearId[] = [...(lightsPatched ? (["lighting"] as GearId[]) : []), ...(tvsSeen ? (["tv"] as GearId[]) : [])];
  const [reveal, setReveal] = useState(false);
  const gearRef = useRef<Set<GearId> | null>(null);
  const lan = useLanAddress();
  // Which cards exist on this screen (some are booth-only) and which match
  // the search: read from the cards themselves, so search covers every word
  // on a card without a list to keep up to date.
  const [present, setPresent] = useState<string[]>([]);
  const [matches, setMatches] = useState<string[] | null>(null);

  // Crew roster (PIN identities). Available on the booth and admin web
  // clients; member clients get an error and the card simply hides.
  // Deep-jump from onboarding: land on the exact card, not the page top.
  useEffect(() => {
    // Consume inside the timeout: StrictMode runs effect→cleanup→effect in
    // dev, and consuming eagerly handed the second run a null target.
    let t = 0;
    const go = () => {
      clearTimeout(t);
      t = window.setTimeout(() => {
        const target = consumeSettingsJump();
        if (!target) return;
        // Open the section the card lives in, then scroll to it once shown.
        const card = document.getElementById(target)?.closest<HTMLElement>(".set-sec")?.dataset.card;
        setQuery("");
        if (card) setSection(sectionOf(card));
        // Sent straight to a card that's tucked away: show it.
        if (card && !shows(CARD_GEAR[card], gearRef.current)) setReveal(true);
        window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
      }, 60);
    };
    go();
    window.addEventListener(SETTINGS_JUMP_EVENT, go);
    return () => {
      clearTimeout(t);
      window.removeEventListener(SETTINGS_JUMP_EVENT, go);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      identityList()
        .then((u) => alive && setCrew(u))
        .catch(() => alive && setCrew(null));
    load();
    obsState().then(setObs).catch(() => {});
    const unObs = on<ObsSnapshot>("obs:state", setObs);
    openlpState().then(setOpenlp).catch(() => {});
    const unOpenlp = on<OpenLpSnapshot>("openlp:state", setOpenlp);
    atemState().then(setAtem).catch(() => {});
    const unAtem = on<AtemSnapshot>("atem:state", setAtem);
    const un = on("identity:changed", load);
    return () => {
      alive = false;
      unObs.then((f) => f());
      unOpenlp.then((f) => f());
      unAtem.then((f) => f());
      un.then((f) => f());
    };
  }, []);
  const [audioInputs, setAudioInputs] = useState<string[]>([]);
  const [oscOn, setOscOn] = useState(false);
  const [status, setStatus] = useState("");
  const [webInfo, setWebInfo] = useState<{ running: boolean; port: number; error?: string }>({
    running: false,
    port: 0,
  });
  // Browser clients receive ga4_key_path redacted, so including it here made
  // a working setup read as "off" everywhere except the booth.
  const ga4Ok = !!form?.ga4_property_id;
  const [assist, setAssist] = useState<AssistStatus | null>(null);
  useEffect(() => {
    assistStatus().then(setAssist).catch(() => {});
  }, []);
  const [chCount, setChCount] = useState(0);
  const [chanLevels, setChanLevels] = useState<number[]>([]);

  // Channel count of the selected input device, for the routing chips.
  useEffect(() => {
    audioInputChannels(form?.audio_input ?? null)
      .then(setChCount)
      .catch(() => setChCount(0));
  }, [form?.audio_input]);

  // Live per-channel input levels so you can see which channels carry signal.
  useEffect(() => {
    const un = on<number[]>("audio:channels", (lv) =>
      setChanLevels(Array.isArray(lv) ? lv : []),
    );
    return () => {
      un.then((f) => f());
    };
  }, []);

  function setMicChan(mic: string, ch: number | null) {
    setForm((f) => {
      if (!f) return f;
      const next = { ...(f.audio_mic_channels ?? {}) };
      if (ch === null) delete next[mic];
      else next[mic] = ch;
      return { ...f, audio_mic_channels: next };
    });
  }

  function toggleChan(
    key: "audio_measure_channels" | "audio_overflow_channels" | "caption_channels",
    ch: number,
  ) {
    setForm((f) => {
      if (!f) return f;
      const cur = f[key] ?? [];
      const next = cur.includes(ch)
        ? cur.filter((c) => c !== ch)
        : [...cur, ch].sort((a, b) => a - b);
      return { ...f, [key]: next };
    });
  }

  useEffect(() => {
    refreshSettings();
    listMidiInputs().then(setMidiPorts).catch(() => {});
    listMidiOutputs().then(setMidiOutPorts).catch(() => {});
    listAudioInputs().then(setAudioInputs).catch(() => {});
    if (!IS_WEB) webStatus().then(setWebInfo).catch(() => {});
  }, []);
  // The gateway can fail to open its port a few seconds after a save, so keep
  // the chip honest while this page is open.
  useEffect(() => {
    if (IS_WEB) return;
    const iv = setInterval(() => webStatus().then(setWebInfo).catch(() => {}), 3000);
    return () => clearInterval(iv);
  }, []);

  // Follow settings saved elsewhere (a setup wizard, the Recording page)
  // without losing what's being edited here: see lib/formRebase.
  const formBase = useRef<Settings | null>(null);
  useEffect(() => {
    if (!settings) return;
    setForm((f) => {
      const r = f && formBase.current ? rebase(f, formBase.current, settings) : settings;
      formBase.current = settings;
      return r;
    });
  }, [settings]);

  // Read the cards on screen: which exist here, and which match the search.
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>(".set-sec"));
    const ids = els.map((e) => e.dataset.card ?? "");
    setPresent((prev) => (prev.join() === ids.join() ? prev : ids));
    setMatches(query.trim() ? els.filter((e) => cardMatches(e.textContent ?? "", query)).map((e) => e.dataset.card ?? "") : null);
  }, [form !== null, crew === null, query]);

  // Unsaved changes: tell the sidebar, so leaving asks first.
  useEffect(() => setSettingsDirty(isDirty(form, settings)), [form, settings]);
  useEffect(() => () => setSettingsDirty(false), []);

  if (!form) return <div className="page"><header className="page-head"><h1>Settings</h1></header></div>;
  // Follows the form, so ticking gear shows its cards before Save.
  const gearShown = shownGear(form, inUse);
  gearRef.current = gearShown;
  const has = (g: GearId) => shows([g], gearShown);
  const cardShown = (id: string) => reveal || shows(CARD_GEAR[id], gearShown);

  // Functional update, NOT { ...form }. Spreading the value captured in this
  // render meant two set() calls in one handler silently discarded the first:
  // the console picker sets the model AND the port, so choosing dLive or X32
  // saved the port and reverted the model. Composing off the latest state
  // makes any number of set() calls in one handler add up.
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  async function save() {
    if (!form) return;
    setSaveErr("");
    try {
      await updateSettings(form);
    } catch (e) {
      // There was no catch here at all: a rejected save (a member-tier browser,
      // a disk error) left the button never flipping to "Saved ✓" with nothing
      // on screen — indistinguishable from a dead button.
      setSaveErr(String(e));
      return;
    }
    await refreshSettings();
    // Let the key-send hook re-read its config + (re)connect the MIDI output.
    window.dispatchEvent(new Event("prodeck:keysend"));
    document.documentElement.dataset.theme = form.theme;
    // Apply the web gateway (host only): start when enabled + password set.
    if (!IS_WEB) {
      try {
        if (form.web_enabled && form.web_password) await webStart(form.web_port);
        else await webStop();
        setWebInfo(await webStatus());
      } catch {
        /* ignore */
      }
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  async function toggleOsc() {
    if (oscOn) {
      await stopOsc();
      setOscOn(false);
      setStatus("OSC listener stopped");
    } else {
      try {
        await startOsc(form!.osc_port);
        setOscOn(true);
        setStatus(`OSC listening on :${form!.osc_port}`);
      } catch (e) {
        setStatus(String(e));
      }
    }
  }

  // Save config, then push a sample key (G = pitch class 7) out both paths so the
  // operator can confirm the rig receives it.
  async function testKeySend() {
    if (!form) return;
    setKeysendMsg("");
    try {
      await updateSettings(form);
      await refreshSettings();
      window.dispatchEvent(new Event("prodeck:keysend"));
      const sent: string[] = [];
      if (form.keysend_osc_host) {
        await oscSendKey(form.keysend_osc_host, form.keysend_osc_port, "G", 7);
        sent.push(`OSC /key "G" 7 → ${form.keysend_osc_host}:${form.keysend_osc_port}`);
      }
      if (form.keysend_midi_port) {
        await connectMidiOut(form.keysend_midi_port);
        await midiSendKey(form.keysend_midi_channel, 7, form.keysend_cc);
        sent.push(
          `MIDI PC 7${form.keysend_cc >= 0 ? ` + CC${form.keysend_cc}=7` : ""} ch${form.keysend_midi_channel} → ${form.keysend_midi_port}`,
        );
      }
      setKeysendMsg(sent.length ? `✓ Sent test key G — ${sent.join("  ·  ")}` : "Set an OSC host and/or a MIDI output first.");
    } catch (e) {
      setKeysendMsg(`✗ ${e}`);
    }
  }

  // Save config, then verify the edge is reachable and the token works.
  async function testTapLink() {
    if (!form) return;
    setTapMsg("");
    try {
      await updateSettings(form);
      await refreshSettings();
      const r = await tapTest(form.tap_edge_url, form.tap_token);
      setTapMsg(`✓ ${r}`);
    } catch (e) {
      setTapMsg(`✗ ${e}`);
    }
  }

  async function toggleMidi() {
    if (form!.midi_port) {
      try {
        await connectMidi(form!.midi_port);
        setStatus(`MIDI connected: ${form!.midi_port}`);
      } catch (e) {
        setStatus(String(e));
      }
    } else {
      await disconnectMidi();
      setStatus("MIDI disconnected");
    }
  }


  return (
    <div className="page">
      <header className="page-head">
        <h1>Settings</h1>
        <button className="btn primary small" onClick={save}>
          {saved ? "Saved ✓" : "Save"}
        </button>
      </header>

      {saveErr && (
        <div className="banner">
          Couldn't save your settings — {saveErr}
          <button className="btn small" onClick={() => setSaveErr("")}>
            Dismiss
          </button>
        </div>
      )}

      {status && <div className="banner">{status}</div>}

      <div className="set-layout">
        <aside className="set-rail" aria-label="Settings sections">
          <input
            className="input set-search"
            id="settings-search"
            type="search"
            placeholder="Find a setting"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
          <nav className="set-rail-list">
            {SECTIONS.filter((s) => !present.length || s.cards.some((c) => present.includes(c))).map((s) => {
              const pending = s.id === "crew" ? (crew ?? []).filter((u) => !u.approved).length : 0;
              return (
                <button
                  key={s.id}
                  className={`set-rail-item ${!query.trim() && section === s.id ? "on" : ""}`}
                  aria-current={!query.trim() && section === s.id ? "page" : undefined}
                  onClick={() => {
                    setQuery("");
                    setSection(s.id);
                    contentRef.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  <span>{s.label}</span>
                  {pending > 0 && <span className="nav-badge" title={`${pending} waiting to join`}>{pending}</span>}
                </button>
              );
            })}
          </nav>
        </aside>
        <div className="set-content" ref={contentRef}>
          {query.trim() ? (
            <div className="set-section-head">
              <h2>{matches?.length ? `Settings matching "${query.trim()}"` : `Nothing matches "${query.trim()}"`}</h2>
              <p className="muted small">
                {matches?.length ? `${matches.length} ${matches.length === 1 ? "card" : "cards"}. ` : "Try fewer or different words. "}
                <button className="link-btn" onClick={() => setQuery("")}>Clear search</button>
              </p>
            </div>
          ) : (
            (() => {
              const s = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0];
              const tucked = hiddenGearNames(s.cards.filter((c) => present.includes(c)), gearShown);
              return (
                <div className="set-section-head">
                  <h2>{s.label}</h2>
                  <p className="muted small">{s.blurb}</p>
                  {tucked.length > 0 && (
                    <p className="muted small set-tucked">
                      {reveal ? "Showing settings for gear you didn't tick. " : `Tucked away because you didn't tick them: ${tucked.join(", ")}. `}
                      <button className="link-btn" onClick={() => setReveal(!reveal)}>{reveal ? "Tuck them away" : "Show them"}</button>
                    </p>
                  )}
                </div>
              );
            })()
          )}
          <SecCtx.Provider value={(id) => (matches ? matches.includes(id) : sectionOf(id) === section && cardShown(id))}>


      <Sec id="set-update">
        <section className="card">
          <div className="card-head">
            <h3 id="set-update">Software Update</h3><HelpLink section="care" />
            <span className="chip">v{upd.version || "…"}</span>
          </div>
          <div className="settings-grid">
            <label className="field wide">
              <span>Status</span>
              <input
                className="input"
                readOnly
                value={
                  upd.status === "checking"
                    ? "Checking for updates…"
                    : upd.status === "available"
                      ? `Update v${upd.newVersion} available`
                      : upd.status === "downloading"
                        ? `Downloading… ${upd.progress}%`
                        : upd.status === "ready"
                          ? "Installed — restarting"
                          : upd.status === "uptodate"
                            ? "Up to date"
                            : upd.status === "error"
                              ? "Update server unreachable"
                              : "—"
                }
              />
            </label>
            <div className="field btn-field">
              <span>&nbsp;</span>
              {upd.status === "available" ? (
                <button className="btn primary" onClick={() => upd.install()}>
                  Install &amp; Restart
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => upd.check()}
                  disabled={upd.status === "checking" || upd.status === "downloading"}
                >
                  Check for updates
                </button>
              )}
            </div>
          </div>
          <p className="hint">
            ProDeck checks for updates a few seconds after launch and shows a banner when one
            is ready. Updates are signed releases from the ProDeck GitHub repository (or your
            own fork's feed, if you build it yourself); installing restarts the app.
          </p>
          <ReleaseNotesOptIn compact />
          <p className="hint made-by">
            Made by White Oak Media, church websites and Google Ad Grants.{" "}
            <a href="https://whiteoakmedia.io" onClick={(e) => { e.preventDefault(); openExternal("https://whiteoakmedia.io/?utm_source=prodeck&utm_medium=app&utm_campaign=about"); }}>
              whiteoakmedia.io
            </a>
          </p>
          <p className="hint">
            ProDeck is free and MIT licensed, with no warranty. It can change ProPresenter and your console, so rehearse
            with it before you rely on it in a service. It's an independent project, not affiliated with or endorsed by
            Renewed Vision, Planning Center, Audinate, Allen &amp; Heath, Elgato or the other products it works with.
          </p>
          <p className="hint made-by-links">
            <a href="#privacy" onClick={(e) => { e.preventDefault(); setLegal("privacy"); }}>Privacy</a>
            <a href="#licences" onClick={(e) => { e.preventDefault(); setLegal("licences"); }}>Licences and trademarks</a>
            <a href="https://github.com/whiteoakmedia/prodeck" onClick={(e) => { e.preventDefault(); openExternal("https://github.com/whiteoakmedia/prodeck"); }}>Source code</a>
          </p>
          {legal && <LegalDialog kind={legal} onClose={() => setLegal(null)} />}
        </section>
      </Sec>

      <Sec id="set-gear">
        <section className="card">
          <div className="card-head">
            <h3 id="set-gear">What you have</h3>
            <HelpLink section="gear" />
          </div>
          <p className="muted small">
            Tick what your church uses. ProDeck shows the pages, settings and dashboard tiles for these and tucks the
            rest away, here and on phones. Anything you've already set up stays, ticked or not.
          </p>
          <GearPicker
            value={(form.gear_set ? (form.gear ?? []) : configuredGear(form)) as GearId[]}
            locked={[...configuredGear(form), ...inUse]}
            disabled={!!form.gear_all}
            onChange={(g) => {
              set("gear", g);
              set("gear_set", true);
            }}
          />
          <label className="field check" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={!!form.gear_all} onChange={(e) => set("gear_all", e.target.checked)} />
            <span>Show everything, whatever is ticked</span>
          </label>
        </section>
      </Sec>

      <Sec id="set-connections">
        <section className="card">
          {/* Connections — one place to drop and redial anything, without
              restarting ProDeck. Every integration reconnects on its own when a
              link falls over; this is for the case it can't see: a socket that is
              open and dead, a desk or OBS rebooted behind it, a mirror that has
              drifted, ProPresenter moved to a new address. Until this existed the
              remedy was "quit ProDeck", mid-service, with everything else on it. */}
          <div className="card-head"><h3 id="set-connections">Connections</h3><HelpLink section="care" /></div>
          <p className="muted small">
            Each line reconnects on its own when it drops. Use these when something says it's
            connected but isn't behaving — they reconnect the one thing, and leave the rest alone.
          </p>
          <ul className="conn-list">
            {(() => {
              const st = (k: string) => health.find((h) => h.key === k)?.state ?? "idle";
              const Dot = ({ s }: { s: string }) => <span className={`dot ${s === "ok" ? "online" : s === "bad" ? "offline" : ""}`} />;
              return (
                <>
                  {has("propresenter") && <li>
                    <Dot s={ppUp ? "ok" : "bad"} /><span className="conn-name">ProPresenter</span>
                    <span className="muted small conn-detail">{ppUp ? ppHost : "not connected"}</span>
                    <span className="conn-actions">
                      <button className="btn small" onClick={() => ppConnect(form.pp_host, form.pp_port).catch(() => {})}>Reconnect</button>
                      {ppUp && <button className="btn small ghost" onClick={() => ppDisconnect()}>Disconnect</button>}
                    </span>
                  </li>}
                  {has("pco") && <li>
                    <Dot s={st("pco")} /><span className="conn-name">Planning Center</span>
                    <span className="muted small conn-detail">{health.find((h) => h.key === "pco")?.detail ?? ""}</span>
                    <span className="conn-actions">
                      <button className="btn small ghost" title="Forget the saved credentials so you can sign in again"
                        onClick={async () => {
                          if (!(await askConfirm("Disconnect Planning Center? You can sign in again straight away — plans and mic assignments are kept."))) return;
                          await pcoOauthDisconnect().catch(() => {});
                          await pcoSaveCredentials("", "");
                        }}>Disconnect</button>
                    </span>
                  </li>}
                  {has("desk") && <li>
                    <Dot s={st("desk")} /><span className="conn-name">Sound console</span>
                    <span className="muted small conn-detail">{health.find((h) => h.key === "desk")?.detail ?? ""}</span>
                    <span className="conn-actions">
                      <button className="btn small" onClick={() => avantisReconnect()}>Reconnect</button>
                    </span>
                  </li>}
                  {has("obs") && <li>
                    <Dot s={obsUp === null ? "idle" : obsUp ? "ok" : "bad"} /><span className="conn-name">OBS Studio</span>
                    <span className="muted small conn-detail">{obsUp === null ? "" : obsUp ? "connected" : "not connected"}</span>
                    <span className="conn-actions">
                      <button className="btn small" onClick={() => obsReconnect()}>Reconnect</button>
                    </span>
                  </li>}
                  {has("ndi") && <li>
                    <Dot s={st("cam")} /><span className="conn-name">Stage feed (NDI)</span>
                    <span className="muted small conn-detail">{health.find((h) => h.key === "cam")?.detail ?? ""}</span>
                    <span className="conn-actions">
                      <button className="btn small ghost" title="Stop the receiver; widgets that need it start it again" onClick={() => ndiStop()}>Disconnect</button>
                    </span>
                  </li>}
                  <li>
                    <Dot s={form.web_enabled ? "ok" : "idle"} /><span className="conn-name">Browser access (phones &amp; kiosks)</span>
                    <span className="muted small conn-detail">{form.web_enabled ? `port ${form.web_port}` : "off"}</span>
                    <span className="conn-actions">
                      <button className="btn small" onClick={async () => { await webStop().catch(() => {}); await webStart(form.web_port).catch(() => {}); }}>Restart</button>
                    </span>
                  </li>
                </>
              );
            })()}
          </ul>
        </section>
      </Sec>

      <Sec id="set-pp">
        <section className="card">
          <div className="card-head"><h3 id="set-pp">ProPresenter</h3><HelpLink section="features" /></div>
          <div className="settings-grid">
            <label className="field">
              <span>Host / IP</span>
              <input className="input" value={form.pp_host}
                onChange={(e) => set("pp_host", e.target.value)} />
            </label>
            <label className="field">
              <span>Port</span>
              <input className="input" type="number" value={form.pp_port}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("pp_port", n); }} />
            </label>
            <label className="field check">
              <input type="checkbox" checked={form.pp_auto_connect}
                onChange={(e) => set("pp_auto_connect", e.target.checked)} />
              <span>Auto-connect on launch</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={form.pp_view_only}
                onChange={(e) => set("pp_view_only", e.target.checked)} />
              <span>View only: show what ProPresenter is doing, never change it</span>
            </label>
          </div>
          {form.pp_view_only && (
            <p className="muted small">
              ProDeck won't trigger slides, clear layers, send stage messages, run timers or edit playlists, from this
              computer or any phone. Auto-Follow and Stream Deck slide buttons stop too. Everything still shows live.
            </p>
          )}
        </section>
      </Sec>

      <Sec id="set-avantis">
        <section className="card">
          <div className="card-head">
            <h3 id="set-avantis">Sound Console</h3><HelpLink section="features" />
            <span className="chip">{consoleLabel(form.avantis_model)} · mirror</span>
          </div>
          <p className="muted small">
            Watches the sound desk over the network: mutes, faders, scenes and
            channel names show up live in ProDeck. Allen &amp; Heath desks use MIDI
            over TCP, Behringer X32 / Midas M32 use OSC, and Yamaha CL, QL and TF
            use Yamaha's remote control protocol. Control (mutes, faders, names,
            scene recall) is admin only and off by default in the dashboards, and
            not available on Yamaha desks yet.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={form.avantis_enabled}
                onChange={(e) => set("avantis_enabled", e.target.checked)} />
              <span>Mirror the console</span>
            </label>
            <label className="field">
              <span>Console</span>
              <select
                className="input"
                value={form.avantis_model || "avantis"}
                onChange={(e) => {
                  const m = e.target.value;
                  set("avantis_model", m);
                  // Each desk's own default port and channel limit. A port that
                  // is just another desk's default follows the desk; one typed
                  // on purpose stays.
                  set("avantis_port", portForSwitch(m, form.avantis_port));
                  set("avantis_midi_base", midiBaseForSwitch(m, form.avantis_midi_base));
                }}
              >
                {CONSOLES.map((c) => (
                  <option key={c.id} value={c.id}>{c.option}</option>
                ))}
              </select>
            </label>
            <HardwareStatus model={form.avantis_model || "avantis"} />
            <label className="field">
              <span>Console IP</span>
              <input className="input" placeholder="192.168.1.60" value={form.avantis_host}
                onChange={(e) => set("avantis_host", e.target.value.trim())} />
            </label>
            <label className="field">
              <span>
                TCP port{" "}
                <span className="muted">
                  {(form.avantis_model || "avantis") === "dlive"
                    ? "(MixRack 51325 · Surface 51328)"
                    : (form.avantis_model || "avantis") === "x32"
                      ? "(10023)"
                      : (form.avantis_model || "avantis") === "wing"
                        ? "(2223)"
                      : (form.avantis_model || "avantis") === "yamaha"
                        ? "(49280, rarely needs a change)"
                        : "(51325)"}
                </span>
              </span>
              <input className="input" type="number" min={1} max={65535} value={form.avantis_port || 51325}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("avantis_port", Math.min(65535, Math.max(1, n))); }} />
            </label>
            {/* The X32 speaks OSC — it has no MIDI channel to match. Rendered
                conditionally, not `hidden`: .field sets display:flex, and an
                author rule beats the browser's [hidden] style. */}
            {consoleNeedsMidi(form.avantis_model) && (
            <label className="field">
              <span>
                {isNrpnConsole(form.avantis_model)
                  ? "MIDI channel (desk: Utility → General → MIDI)"
                  : "Base MIDI channel (desk: Utility → Control → MIDI)"}
              </span>
              <input className="input" type="number" min={1} max={isNrpnConsole(form.avantis_model) ? 16 : 12} value={form.avantis_midi_base}
                onChange={(e) => { const n = parseInt(e.target.value); const mx = isNrpnConsole(form.avantis_model) ? 16 : 12; if (Number.isFinite(n)) set("avantis_midi_base", Math.min(mx, Math.max(1, n))); }} />
            </label>
            )}
            {isNrpnConsole(form.avantis_model) && (
              <p className="hint wide">
                The {consoleLabel(form.avantis_model)}'s MIDI protocol carries no channel names or colours, so channels show
                as numbers here (Ch 1, Aux 3 …). Mutes and levels are read on connect,
                so the mirror starts complete. Scenes 1–300.
                {(form.avantis_model || "avantis") === "qu" &&
                  " On a Qu-5D, Qu-6D or Qu-7D wired through its Dante port, turn on Control Network Bridge under Setup → Network."}
              </p>
            )}
            {(form.avantis_model || "avantis") === "x32" && (
              <p className="hint wide">
                Nothing to set on the console — ProDeck subscribes over OSC on port
                10023 and reads every channel, DCA, bus, matrix and mute group on
                connect. Give the desk a fixed IP so this keeps working after a router
                restart. Scenes 1–100.
              </p>
            )}
            {(form.avantis_model || "avantis") === "wing" && (
              <p className="hint wide">
                Nothing to set on the console, as long as Remote Lock for OSC is off (Setup → Remote). ProDeck
                connects over OSC on port 2223 and reads every channel, aux input, bus, matrix, main, DCA and mute
                group. Scene recall loads scenes from the show open on the desk. The WING sends live changes to one
                OSC app at a time; if Companion also talks OSC to it, ProDeck still catches up every 30 seconds.
                Give the desk a fixed IP so this keeps working after a router restart.
              </p>
            )}
            {(form.avantis_model || "avantis") === "yamaha" && (
              <p className="hint wide">
                Nothing to set on the console. ProDeck connects on port 49280 and reads
                channel names, mutes, faders, mix buses, matrices, DCAs, mute groups and
                the current scene with its name. Works with CL, QL and TF series desks;
                RIVAGE PM and DM series aren't supported yet. ProDeck only watches a
                Yamaha desk for now: mutes, faders, names and scene recall can't be
                changed from ProDeck. Give the desk a fixed IP so this keeps working
                after a router restart.
              </p>
            )}
            {(form.avantis_model || "avantis") === "dlive" && (
              <p className="hint wide">
                dLive reports current mutes and fader levels on connect, so the mirror
                starts complete. Inputs 1–128, DCAs 1–24, Mains 1–6, UFX included.
              </p>
            )}
            <label className="field">
              <span>Desk watchdog — page this person when the desk changes</span>
              <select
                className="input"
                value={form.avantis_watch_user ?? ""}
                onChange={(e) => set("avantis_watch_user", e.target.value)}
              >
                <option value="">Off — nobody watches</option>
                {(crew ?? [])
                  .filter((u) => u.approved)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field check">
              <input
                type="checkbox"
                checked={form.avantis_watch_armed}
                disabled={!form.avantis_watch_user}
                onChange={(e) => set("avantis_watch_armed", e.target.checked)}
              />
              <span>
                Armed — <strong>setup</strong> changes are paged, batched every 45s: FX
                send/return levels &amp; mutes, channel renames (an FX swap renames its
                return), and scene recalls. Normal mixing — input/DCA faders and mutes —
                never alerts. Names are re-checked every 5 minutes while armed.
              </span>
            </label>
            <SoftkeyEditor
              list={form.avantis_softkeys ?? []}
              crew={crew}
              onChange={(next) => set("avantis_softkeys", next)}
            />
            <label className="field wide">
              <span>Scene names — one per line, e.g. "1 = Pre-service" (the desk only sends numbers)</span>
              <textarea
                className="input"
                rows={4}
                value={
                  sceneLabelsText ??
                  Object.entries(form.avantis_scene_labels ?? {})
                    .sort((a, b) => parseInt(a[0]) - parseInt(b[0]))
                    .map(([n, l]) => `${n} = ${l}`)
                    .join("\n")
                }
                onChange={(e) => {
                  setSceneLabelsText(e.target.value);
                  const map: Record<string, string> = {};
                  for (const line of e.target.value.split("\n")) {
                    const m = line.match(/^\s*(\d+)\s*[=:—-]\s*(.+)$/);
                    if (m) map[m[1]] = m[2].trim();
                  }
                  set("avantis_scene_labels", map);
                }}
              />
            </label>
            <label className="field">
              <span>Scene that turns the outboard rig (Waves) ON</span>
              <input className="input" type="number" min={0} value={form.avantis_waves_on_scene ?? 0} onChange={(e) => set("avantis_waves_on_scene", Math.max(0, parseInt(e.target.value || "0", 10)))} />
            </label>
            <label className="field">
              <span>Scene that turns it OFF (0 = not used)</span>
              <input className="input" type="number" min={0} value={form.avantis_waves_off_scene ?? 0} onChange={(e) => set("avantis_waves_off_scene", Math.max(0, parseInt(e.target.value || "0", 10)))} />
            </label>
            <p className="muted small" style={{ gridColumn: "1 / -1", margin: 0 }}>
              The desk announces every scene recall. With these two set, the Sound Desk tile shows <strong>Waves ON / OFF</strong>,
              the troubleshooter knows it, and an alert appears if Waves is off within 90 minutes of a service. Mutes ProDeck only
              remembers from before the desk connected show with a <strong>?</strong> — the console can't be asked for its mute state,
              so tap a mute once on the desk to confirm it.
            </p>
          </div>
        </section>
      </Sec>

      <Sec id="set-obs">
        <section className="card">
          <div className="card-head">
            <h3 id="set-obs">OBS Studio</h3>
            <HelpLink section="features" />
            <span className={`chip ${obs?.connected ? "online" : ""}`}>
              {obs?.connected ? (obs.streaming ? "live" : "connected") : "not connected"}
            </span>
          </div>
          <p className="muted small">
            Shows what's actually going out of the building: which scene is on, whether
            you're streaming and recording, how long for, and whether frames are being
            dropped. In OBS, turn on <strong>Tools → WebSocket Server Settings →
            Enable WebSocket server</strong> and copy the port and password here.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={form.obs_enabled}
                onChange={(e) => set("obs_enabled", e.target.checked)} />
              <span>Connect to OBS</span>
            </label>
            <label className="field">
              <span>OBS computer <span className="muted">(127.0.0.1 if OBS is on this Mac)</span></span>
              <input className="input" placeholder="127.0.0.1" value={form.obs_host}
                onChange={(e) => set("obs_host", e.target.value.trim())} />
            </label>
            <label className="field">
              <span>Port <span className="muted">(OBS default 4455)</span></span>
              <input className="input" type="number" min={1} max={65535} value={form.obs_port || 4455}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("obs_port", Math.min(65535, Math.max(1, n))); }} />
            </label>
            <label className="field">
              <span>WebSocket password <span className="muted">(blank if OBS has auth off)</span></span>
              <input className="input" type="password" autoComplete="new-password" value={form.obs_password}
                onChange={(e) => set("obs_password", e.target.value)} />
            </label>
          </div>
          {obs?.error && <p className="error small">{obs.error}</p>}
          {obs?.connected && (
            <p className="hint">
              Connected to OBS {obs.version || ""} — scene <strong>{obs.scene || "—"}</strong>
              {obs.streaming ? ", streaming" : ", not streaming"}
              {obs.recording ? " and recording." : "."}
            </p>
          )}
        </section>
      </Sec>

      <Sec id="set-openlp">
        <section className="card">
          <div className="card-head">
            <h3 id="set-openlp">OpenLP</h3>
            <HelpLink section="openlp" />
            <span className={`chip ${openlp?.connected ? "online" : ""}`}>
              {openlp?.connected ? "connected" : "not connected"}
            </span>
          </div>
          <p className="muted small">
            For churches that run their slides in <strong>OpenLP</strong> instead of ProPresenter. ProDeck shows
            what's live and what's next, lets the crew move slides and service items, and can move Planning Center
            Live along with OpenLP. In OpenLP, open <strong>Settings, Configure OpenLP, Remote</strong> and use the
            address it shows. OpenLP 3 or newer.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={!!form.openlp_enabled}
                onChange={(e) => set("openlp_enabled", e.target.checked)} />
              <span>Connect to OpenLP</span>
            </label>
            <label className="field">
              <span>OpenLP computer <span className="muted">(127.0.0.1 if it's on this computer)</span></span>
              <input className="input" placeholder="192.168.1.30" value={form.openlp_host ?? ""}
                onChange={(e) => set("openlp_host", e.target.value.trim())} />
            </label>
            <label className="field">
              <span>Port <span className="muted">(OpenLP default 4316)</span></span>
              <input className="input" type="number" min={1} max={65535} value={form.openlp_port || 4316}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("openlp_port", Math.min(65535, Math.max(1, n))); }} />
            </label>
            <label className="field">
              <span>Remote password <span className="muted">(only if OpenLP asks for one)</span></span>
              <input className="input" type="password" autoComplete="new-password" value={form.openlp_password ?? ""}
                onChange={(e) => set("openlp_password", e.target.value)} />
            </label>
          </div>
          {openlp?.error && <p className="error small">{openlp.error}</p>}
          {openlp?.connected && (
            <p className="hint">
              Connected to OpenLP. {openlp.items.length} items in the service
              {openlp.item ? <>, <strong>{openlp.item.title}</strong> is live.</> : ", nothing live yet."}
            </p>
          )}
        </section>
      </Sec>

      <Sec id="set-vista">
        <section className="card">
          <div className="card-head">
            <h3 id="set-vista">Vista lighting desk</h3>
            <HelpLink section="vista" />
          </div>
          <p className="muted small">
            For churches that run lights on a <strong>Chroma-Q Vista</strong> desk. Set up buttons here and add the{" "}
            <strong>Vista Lighting Desk</strong> tile to a dashboard to press them. Playback buttons and Action Grid
            cells go over OSC (Vista 3 R5 or newer: File, Preferences, OSC). Going to a cue, releasing a cuelist,
            snapshots and blackout go over MIDI Show Control (Vista: Preferences, MIDI Input). New in this version, so
            tell us how it goes.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={!!form.vista_enabled}
                onChange={(e) => set("vista_enabled", e.target.checked)} />
              <span>Control a Vista desk</span>
            </label>
            <label className="field">
              <span>Vista computer <span className="muted">(for OSC)</span></span>
              <input className="input" placeholder="192.168.1.40" value={form.vista_host ?? ""}
                onChange={(e) => set("vista_host", e.target.value.trim())} />
            </label>
            <label className="field">
              <span>OSC port <span className="muted">(the receive port in Vista's OSC settings)</span></span>
              <input className="input" type="number" min={1} max={65535} value={form.vista_port || 8000}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("vista_port", Math.min(65535, Math.max(1, n))); }} />
            </label>
            <label className="field">
              <span>Virtual EX number <span className="muted">(1 unless you added more than one)</span></span>
              <input className="input" type="number" min={1} max={16} value={form.vista_ex || 1}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("vista_ex", Math.min(16, Math.max(1, n))); }} />
            </label>
            <label className="field">
              <span>MIDI output to Vista <span className="muted">(for MIDI Show Control)</span></span>
              <select className="input" value={form.vista_midi_out ?? ""}
                onChange={(e) => set("vista_midi_out", e.target.value)}>
                <option value="">None</option>
                {form.vista_midi_out && !midiOutPorts.includes(form.vista_midi_out) && (
                  <option value={form.vista_midi_out}>{form.vista_midi_out} (not found)</option>
                )}
                {midiOutPorts.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>MIDI device ID <span className="muted">(match Vista; 127 reaches any)</span></span>
              <input className="input" type="number" min={0} max={127} value={form.vista_msc_device ?? 127}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("vista_msc_device", Math.min(127, Math.max(0, n))); }} />
            </label>
            <VistaButtonEditor
              list={form.vista_buttons ?? []}
              onChange={(next) => set("vista_buttons", next)}
              onEx={(ex) => set("vista_ex", ex)}
            />
          </div>
          {IS_WEB && <p className="hint">Buttons are pressed from the booth computer, so the MIDI list shows its outputs.</p>}
        </section>
      </Sec>

      <Sec id="set-atem">
        <section className="card">
          <div className="card-head">
            <h3 id="set-atem">ATEM Switcher</h3>
            <HelpLink section="features" />
            <span className={`chip ${atem?.connected ? "online" : ""}`}>
              {atem?.connected ? "connected" : "not connected"}
            </span>
          </div>
          <p className="muted small">
            For Blackmagic ATEM switchers. The <strong>ATEM Switcher</strong> tile shows what's on Program and
            Preview with the names you gave your inputs, and lets the crew pick Preview and take it with Cut or
            Auto. Use the address shown in ATEM Setup under <strong>Network</strong>. The switcher and this
            computer need to be on the same network. New in this version, so tell us how it goes.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={form.atem_enabled}
                onChange={(e) => set("atem_enabled", e.target.checked)} />
              <span>Connect to an ATEM switcher</span>
            </label>
            <label className="field">
              <span>Switcher address <span className="muted">(for example 192.168.10.240)</span></span>
              <input className="input" placeholder="192.168.10.240" value={form.atem_host ?? ""}
                onChange={(e) => set("atem_host", e.target.value.trim())} />
            </label>
            {(atem?.mes ?? 1) > 1 && (
              <label className="field">
                <span>Default M/E <span className="muted">(this switcher has {atem?.mes}; each tile can pick its own)</span></span>
                <select className="input" value={form.atem_me ?? 0}
                  onChange={(e) => set("atem_me", Number(e.target.value))}>
                  {Array.from({ length: atem?.mes ?? 1 }, (_, i) => (
                    <option key={i} value={i}>M/E {i + 1}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {atem?.error && <p className="error small">{atem.error}</p>}
          {atem?.connected && (
            <p className="hint">
              Connected to {atem.product || "the switcher"}
              {atem.mes > 1 ? `, ${atem.mes} M/Es` : ""}.{" "}
              {atem.linkSince ? `Up for ${linkAge(Date.now() - atem.linkSince)}. ` : ""}
              {atem.drops ? `It has dropped ${atem.drops} time${atem.drops === 1 ? "" : "s"} since ProDeck started; each time it reconnected by itself.` : "No drops since ProDeck started."}
            </p>
          )}
          {atem && !atem.connected && form.atem_enabled && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn small" onClick={() => atemReconnect().catch(() => {})}>
                Reconnect now
              </button>
              <span className="muted small">ProDeck keeps trying by itself, waiting a little longer each time the switcher doesn't answer.</span>
            </div>
          )}
        </section>
      </Sec>

      <Sec id="set-ndi">
        {!IS_WEB && <NdiCard />}
      </Sec>

      <Sec id="set-audio">
        <section className="card">
          <div className="card-head"><h3 id="set-audio">Audio &amp; Captions</h3><HelpLink section="features" /></div>
          <div className="settings-grid">
            <label className="field wide">
              <span>Default audio input</span>
              <select className="input" value={form.audio_input ?? ""}
                onChange={(e) => set("audio_input", e.target.value || null)}>
                <option value="">System default</option>
                {audioInputs.map((i) => <option key={i} value={i}>{i}</option>)}
              </select>
            </label>
            {chCount > 1 && (
              <>
                <div className="field wide">
                  <span>Measurement channels ({chCount} available)</span>
                  <div className="chan-row">
                    {Array.from({ length: chCount }, (_, i) => i + 1).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        className={`chan-chip ${(form.audio_measure_channels ?? []).includes(ch) ? "on" : ""}`}
                        onClick={() => toggleChan("audio_measure_channels", ch)}
                      >
                        <span
                          className="chan-lvl"
                          style={{ height: `${Math.min(100, (chanLevels[ch - 1] ?? 0) * 160)}%` }}
                        />
                        <span className="chan-n">{ch}</span>
                      </button>
                    ))}
                  </div>
                  <span className="hint">
                    Channels the SPL/RTA/LUFS meter mixes. Empty = all. (e.g. pick 1, 2 for your
                    measurement mic.)
                  </span>
                </div>
                <label className="field">
                  <span>SPL frequency weighting</span>
                  <select
                    className="input"
                    value={form.spl_freq_weighting || "a"}
                    onChange={(e) => set("spl_freq_weighting", e.target.value)}
                  >
                    <option value="a">A — matches exposure limits and handheld meters</option>
                    <option value="c">C — keeps the low end</option>
                    <option value="z">Z — unweighted</option>
                  </select>
                  <span className="hint">
                    A is what hearing-damage limits and noise rules are written in, so it's the
                    number that can be compared to anything. C is measured alongside it either way —
                    the gap between them is the size of your bottom end.
                    <strong> Changing this means recalibrating</strong>, since the offset depends on
                    the curve.
                  </span>
                </label>
                <label className="field">
                  <span>SPL time weighting</span>
                  <select
                    className="input"
                    value={form.spl_time_weighting || "slow"}
                    onChange={(e) => set("spl_time_weighting", e.target.value)}
                  >
                    <option value="slow">Slow — 1 s (matches most handheld meters)</option>
                    <option value="fast">Fast — 125 ms</option>
                  </select>
                  <span className="hint">
                    How long the SPL reading averages over, the way a sound level meter does it.
                    Set this to whatever your handheld is on before you calibrate — the two have to
                    match or the offset you land on won't hold.
                  </span>
                </label>
                <div className="field wide">
                  <span>Vocal mic channels</span>
                  <div className="mic-map">
                    {Array.from({ length: micCount }, (_, i) => String(i + 1)).map((mic) => {
                      const ch = form.audio_mic_channels?.[mic];
                      const peak = ch ? (chanLevels[ch - 1] ?? 0) : 0;
                      return (
                        <label key={mic} className="mic-map-row">
                          <span className="mic-map-n">Mic {mic}</span>
                          <select
                            className="input"
                            value={ch ?? ""}
                            onChange={(e) => setMicChan(mic, e.target.value ? Number(e.target.value) : null)}
                          >
                            <option value="">not watched</option>
                            {Array.from({ length: chCount }, (_, i) => i + 1).map((c) => (
                              <option key={c} value={c}>Channel {c}</option>
                            ))}
                          </select>
                          {/* Live proof the mapping is right: talk into the mic
                              and this lights. Far quicker than trusting a
                              Dante routing sheet. */}
                          <span className={`mic-map-lamp ${ch && peak > 0.003 ? "on" : ""}`}>
                            {ch ? (peak > 0.003 ? "signal" : "quiet") : ""}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <span className="hint">
                    Route each vocal mic to its own channel on this input, then map it here — the
                    desk can't report signal, so this is how ProDeck knows a mic has gone dead.
                    Talk into a mic and watch its lamp to confirm the mapping.
                  </span>
                </div>
                <div className="field wide">
                  <span>Overflow / Listen channels</span>
                  <div className="chan-row">
                    {Array.from({ length: chCount }, (_, i) => i + 1).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        className={`chan-chip ${(form.audio_overflow_channels ?? []).includes(ch) ? "on" : ""}`}
                        onClick={() => toggleChan("audio_overflow_channels", ch)}
                      >
                        <span
                          className="chan-lvl"
                          style={{ height: `${Math.min(100, (chanLevels[ch - 1] ?? 0) * 160)}%` }}
                        />
                        <span className="chan-n">{ch}</span>
                      </button>
                    ))}
                  </div>
                  <span className="hint">
                    Streamed to the “Overflow Listen” widget for phones in other rooms. Empty = off.
                    Restart audio capture after changing channels.
                  </span>
                </div>
                <div className="field wide">
                  <span>Auto-Follow listens to</span>
                  <div className="chan-row">
                    {Array.from({ length: chCount }, (_, i) => i + 1).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        className={`chan-chip ${(form.caption_channels ?? []).includes(ch) ? "on" : ""}`}
                        onClick={() => toggleChan("caption_channels", ch)}
                      >
                        <span
                          className="chan-lvl"
                          style={{ height: `${Math.min(100, (chanLevels[ch - 1] ?? 0) * 160)}%` }}
                        />
                        <span className="chan-n">{ch}</span>
                      </button>
                    ))}
                  </div>
                  <span className="hint">
                    What Whisper hears for Auto-Follow and captions. Empty = the Listen channels above (a
                    board mix). Best of all is a vocals-only feed — patch the lead-vocal group to a spare
                    channel in Dante Controller and pick it here. Restart audio capture after changing.
                  </span>
                </div>
              </>
            )}
            <label className="field wide">
              <span>Whisper binary (whisper.cpp CLI)</span>
              <input className="input" placeholder="/opt/homebrew/bin/whisper-cli"
                value={form.whisper_bin ?? ""}
                onChange={(e) => set("whisper_bin", e.target.value || null)} />
            </label>
            <label className="field wide">
              <span>Whisper model (.bin)</span>
              <input className="input" placeholder="…/ggml-base.en.bin"
                value={form.whisper_model ?? ""}
                onChange={(e) => set("whisper_model", e.target.value || null)} />
            </label>
          </div>
        </section>
      </Sec>

      <Sec id="set-chop">
        {!IS_WEB && <ChopCard form={form} set={set} crew={crew} />}
      </Sec>
      <Sec id="set-music">
        {!IS_WEB && <WalkInCard form={form} set={set} />}
      </Sec>

      <Sec id="set-ga4">
        <section className="card">
          <div className="card-head">
            <h3 id="set-ga4">Live Viewers (Google Analytics)</h3><HelpLink section="phase3" />
            <span className={`chip ${ga4Ok ? "online" : ""}`}>{ga4Ok ? "on" : "off"}</span>
          </div>
          <p className="muted small">
            Live count of people watching on the Church Online web player, from GA4's realtime
            report. Church Online has no viewer API of its own, so this reads the analytics tag
            already running on the watch page. <strong>The Facebook simulcast is not counted</strong> —
            only the web player.
          </p>
          <div className="settings-grid">
            <label className="field">
              <span>GA4 property ID</span>
              <input
                className="input"
                placeholder="e.g. 520479442"
                value={form.ga4_property_id ?? ""}
                onChange={(e) => set("ga4_property_id", e.target.value.trim())}
              />
            </label>
            <label className="field wide">
              <span>Service-account key file</span>
              <input
                className="input"
                placeholder={
                  form.ga4_property_id && !form.ga4_key_path
                    ? "set on the booth Mac — hidden from browsers"
                    : "/Users/…/ProDeck/ga4-key.json"
                }
                value={form.ga4_key_path ?? ""}
                onChange={(e) => set("ga4_key_path", e.target.value.trim())}
              />
            </label>
            <label className="field">
              <span>Page filter (optional)</span>
              <input
                className="input"
                placeholder="blank = whole property"
                value={form.ga4_page_filter ?? ""}
                onChange={(e) => set("ga4_page_filter", e.target.value.trim())}
              />
            </label>
          </div>
          <p className="hint">
            The property ID is the number in GA4 Admin → Property Settings, <em>not</em> the
            <code>G-</code> measurement ID. Add the service account as a <strong>Viewer</strong> on
            that property, and enable the Google Analytics Data API in its Cloud project. Leave the
            page filter blank when the property only covers the watch subdomain.
          </p>
        </section>
      </Sec>

      <Sec id="set-assist">
        <section className="card">
          <div className="card-head">
            <h3 id="set-assist">Troubleshooter — Ask ProDeck</h3><HelpLink section="ask-prodeck" />
            <span className={`chip ${form.assist_api_key ? "online" : ""}`}>{form.assist_api_key ? "on" : "off"}</span>
          </div>
          <p className="muted small">
            A volunteer types what is wrong in their own words — on a phone under <strong>No sound?</strong> or here under
            Routing — and gets what ProDeck already checked plus the next thing to walk to. It answers only from the routing
            map, the knowledge files below and live state, cites every fact, and never touches the desk. The key stays on
            this machine; phones ask through it. Each question is sent to Anthropic with the routing map and live status
            it needs, on your church's own key.
          </p>
          <div className="settings-grid">
            <label className="field wide">
              <span>Anthropic API key (console.anthropic.com)</span>
              <input
                className="input"
                type="password"
                autoComplete="off"
                placeholder="sk-ant-… — stored only on this machine"
                value={form.assist_api_key ?? ""}
                onChange={(e) => set("assist_api_key", e.target.value || null)}
              />
            </label>
            <label className="field">
              <span>Workspace ID (only for an account-level key)</span>
              <input className="input" autoComplete="off" placeholder="wrkspc_… — console.anthropic.com → Settings → Workspaces" value={form.assist_workspace_id ?? ""} onChange={(e) => set("assist_workspace_id", e.target.value.trim())} />
            </label>
            <label className="field">
              <span>Model</span>
              <select className="input" id="set-assist-model" value={assistModel(form.assist_model)} onChange={(e) => set("assist_model", e.target.value)}>
                <option value="claude-opus-5-5">Claude Opus 5.5, best answers (recommended)</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5, about half the cost</option>
                <option value="claude-haiku-5-5">Claude Haiku 5.5, cheapest</option>
              </select>
            </label>
            <label className="field">
              <span>Calls per month before it stops (0 = no cap)</span>
              <input className="input" type="number" min={0} value={form.assist_monthly_cap ?? 500} onChange={(e) => set("assist_monthly_cap", Math.max(0, parseInt(e.target.value || "0", 10)))} />
            </label>
            <label className="field check">
              <input type="checkbox" checked={form.assist_members} onChange={(e) => set("assist_members", e.target.checked)} />
              <span>Let crew phones ask (the booth always can)</span>
            </label>
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>
            {assist ? `Used ${assist.usedThisMonth} of ${assist.monthlyCap || "∞"} calls this month · model ${assist.model}.` : ""}
            {" "}
            <strong>Knowledge files</strong>: {assist && assist.knowledgeFiles.length ? assist.knowledgeFiles.join(", ") : "none yet"}.
            {" "}Plain markdown about your building, read on every question. Folder:{" "}
            <button className="btn small ghost" onClick={() => assistKnowledgeDir().then((d) => { navigator.clipboard?.writeText(d).catch(() => {}); assistStatus().then(setAssist).catch(() => {}); })} title="Create the folder if needed and copy its path">
              copy path
            </button>
            {assist?.knowledgeDir ? <span className="mono"> {assist.knowledgeDir}</span> : null}
          </p>
        </section>
      </Sec>

      <Sec id="set-gemini">
        <section className="card">
          <div className="card-head">
            <h3 id="set-gemini">Auto‑Follow</h3><HelpLink section="features" />
            <span className={`chip ${form.assist_api_key ? "online" : ""}`}>{form.assist_api_key ? "model on standby" : "by ear only"}</span>
          </div>
          <p className="muted small">
            Auto‑Follow (its own page in the sidebar) hears the singing on this Mac with Whisper — audio never leaves
            the building — and moves ProPresenter at the end of each slide. When two slides are equally
            likely it asks Claude to read the lyric, using the Anthropic key from the Troubleshooter
            card above, on its own monthly budget. Without a key it follows by ear alone.
          </p>
          <div className="settings-grid">
            <label className="field">
              <span>Model</span>
              <input className="input" placeholder="claude-haiku-4-5" value={form.follow_model ?? ""}
                onChange={(e) => set("follow_model", e.target.value)} />
            </label>
            <label className="field">
              <span>Model calls per month (0 = no cap)</span>
              <input className="input" type="number" min={0} value={form.follow_monthly_cap ?? 2000}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("follow_monthly_cap", n); }} />
            </label>
            <label className="field">
              <span>Click channel (0 = none)</span>
              <input className="input" type="number" min={0} max={128} value={form.follow_click_channel ?? 0}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("follow_click_channel", n); }} />
            </label>
            <label className="field">
              <span>Guide channel (0 = none)</span>
              <input className="input" type="number" min={0} max={128} value={form.follow_guide_channel ?? 0}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("follow_guide_channel", n); }} />
            </label>
            <label className="field">
              <span>Whisper audio context (0 = full)</span>
              <input className="input" type="number" min={0} max={1500} value={form.whisper_audio_ctx ?? 768}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("whisper_audio_ctx", n); }} />
            </label>
          </div>
          <p className="hint">
            <strong>Click and guide</strong> from the playback rig (the channels on this Mac's audio input they're
            routed to): with them Follow knows the beat and hears the guide's section calls a bar early, and lands each
            section on its downbeat. Restart audio capture after changing.
          </p>
          <p className="hint">
            Whisper's model: leave the path under Audio empty and ProDeck uses the best one in its models
            folder (large‑v3‑turbo). What it listens to is under Audio → “Auto‑Follow listens to”.
          </p>
        </section>
      </Sec>

      <Sec id="set-autopilot">
        <AutopilotCard form={form} set={set} />
      </Sec>
      <Sec id="set-automix">
        <AutomixCard form={form} set={set} />
      </Sec>
      <Sec id="set-recorder">
        <RecorderCard form={form} set={set} />
      </Sec>

      <Sec id="set-inputs">
        <section className="card">
          <div className="card-head"><h3 id="set-inputs">Control Inputs</h3><HelpLink section="features" /></div>
          <div className="settings-grid">
            <label className="field">
              <span>OSC port</span>
              <input className="input" type="number" value={form.osc_port}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("osc_port", n); }} />
            </label>
            <div className="field btn-field">
              <span>&nbsp;</span>
              <button className={`btn ${oscOn ? "danger" : ""}`} onClick={toggleOsc}>
                {oscOn ? "Stop OSC" : "Start OSC"}
              </button>
            </div>
            <label className="field wide">
              <span>MIDI input</span>
              <div className="inline">
                <select className="input" value={form.midi_port ?? ""}
                  onChange={(e) => set("midi_port", e.target.value || null)}>
                  <option value="">None</option>
                  {midiPorts.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <button className="btn" onClick={toggleMidi}>
                  {form.midi_port ? "Connect" : "Disconnect"}
                </button>
              </div>
            </label>
          </div>
          <p className="hint">
            MIDI: notes D3/C3/E3 → next / previous / clear. OSC: <code>/prodeck/next</code>,{" "}
            <code>/prodeck/previous</code>, <code>/prodeck/clear/&lt;layer&gt;</code>.
          </p>
          {(midiLog.length > 0 || oscLog.length > 0) && (
            <div className="log-strip">
              {[...oscLog, ...midiLog].slice(-3).map((l, i) => (
                <span key={i} className="log-line">{l.text}</span>
              ))}
            </div>
          )}
        </section>
      </Sec>

      <Sec id="set-songkey">
        <section className="card">
          <div className="card-head">
            <h3 id="set-songkey">Song Key → Backing Track / Vocal Tune</h3><HelpLink section="features" />
            <span className={`chip ${form.keysend_enabled ? "online" : ""}`}>
              {form.keysend_enabled ? "on" : "off"}
            </span>
          </div>
          <p className="muted small">
            Sends the live song's key (from Planning Center, or your in-app override) to your Waves /
            MultiTracks PC as a <strong>pitch class 0–11</strong>, so the rig switches to a per-key
            state automatically. Sent both as OSC and as a MIDI Program Change (+ optional CC) — wire
            up whichever your rig uses.
          </p>
          <div className="settings-grid">
            <label className="field check">
              <input
                type="checkbox"
                checked={form.keysend_enabled}
                onChange={(e) => set("keysend_enabled", e.target.checked)}
              />
              <span>Auto-send the live song's key</span>
            </label>
            <label className="field">
              <span>OSC host — rig PC's IP (blank = off)</span>
              <input
                className="input"
                placeholder="e.g. 192.168.1.50"
                value={form.keysend_osc_host}
                onChange={(e) => set("keysend_osc_host", e.target.value)}
              />
            </label>
            <label className="field">
              <span>OSC port</span>
              <input
                className="input"
                type="number"
                value={form.keysend_osc_port}
                onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) set("keysend_osc_port", n); }}
              />
            </label>
            <label className="field wide">
              <span>MIDI output — e.g. a Network/rtpMIDI session (None = off)</span>
              <select
                className="input"
                value={form.keysend_midi_port ?? ""}
                onChange={(e) => set("keysend_midi_port", e.target.value || null)}
              >
                <option value="">None</option>
                {midiOutPorts.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>MIDI channel</span>
              <input
                className="input"
                type="number"
                min={1}
                max={16}
                value={form.keysend_midi_channel}
                onChange={(e) =>
                  set("keysend_midi_channel", Math.min(16, Math.max(1, parseInt(e.target.value) || 1)))
                }
              />
            </label>
            <label className="field">
              <span>Also send CC# (−1 = Program Change only)</span>
              <input
                className="input"
                type="number"
                min={-1}
                max={127}
                value={form.keysend_cc}
                onChange={(e) => {
                  const n = parseInt(e.target.value);
                  set("keysend_cc", Number.isNaN(n) ? -1 : Math.min(127, Math.max(-1, n)));
                }}
              />
            </label>
            <div className="field btn-field">
              <span>&nbsp;</span>
              <button className="btn" onClick={testKeySend}>
                Save &amp; send test (G)
              </button>
            </div>
          </div>
          {keysendMsg && (
            <p className={keysendMsg.startsWith("✓") ? "hint" : "error"}>{keysendMsg}</p>
          )}
          <details className="hint">
            <summary>How to receive it on the Waves / MultiTracks PC</summary>
            <p>
              The key is sent as a number 0–11 (C=0, C#=1, … B=11; minor keys use the root — Am→9).
              It selects a <em>pre-built per-key state</em>; it is not a live transpose.
            </p>
            <ul>
              <li>
                <strong>Waves Tune Real-Time in SuperRack (recommended):</strong> build 12 snapshots,
                one per key, ordered so snapshot 1 = C … snapshot 12 = B. Program Change <em>N</em>{" "}
                recalls snapshot <em>N+1</em>. On Windows install <code>rtpMIDI</code>, connect to this
                Mac's Network MIDI session, then choose that session as the MIDI output above.
              </li>
              <li>
                <strong>Waves Tune in a DAW (Ableton/Logic/Cubase):</strong> right-click Scale Root →
                Learn, then send a CC once to bind it (set a CC# above).
              </li>
              <li>
                <strong>Prefer OSC?</strong> Run Bitfocus Companion on the rig PC, enable its OSC
                listener (port 12321), and map <code>/key/pc &lt;n&gt;</code> → send Program Change{" "}
                <em>n</em> to the rig.
              </li>
              <li>
                <strong>MultiTracks Playback</strong> has no remote key control — keep setting its key
                per song in advance (it cloud-syncs). This drives Waves, not Playback.
              </li>
            </ul>
          </details>
        </section>
      </Sec>

      <Sec id="set-taplink">
        <section className="card">
          <div className="card-head">
            <h3 id="set-taplink">TapLink (NFC giving link)</h3><HelpLink section="phase3" />
            <span className={`chip ${form.tap_enabled ? "online" : ""}`}>
              {form.tap_enabled ? "armed" : "off"}
            </span>
          </div>
          <p className="muted small">
            NFC discs in your lobby all open one link, and that link follows the service: put{" "}
            <code>tap:give</code> in a slide's notes and every disc points at giving the moment that
            slide goes live; <code>tap:default</code> reverts. Only this booth instance follows
            slides; phones can watch and override, but not change the setup here.{" "}
            <button className="link-btn" onClick={() => openHelp("taplink-overview")}>What this is</button>
          </p>
          <TapLinkGuide form={form} tested={tapMsg.startsWith("✓")} />
          <div className="settings-grid">
            <label className="field check">
              <input
                type="checkbox"
                checked={form.tap_enabled}
                onChange={(e) => set("tap_enabled", e.target.checked)}
                disabled={IS_WEB}
              />
              <span>Follow slides (arm the watcher)</span>
            </label>
            <label className="field wide">
              <span>Edge URL</span>
              <input
                className="input"
                value={form.tap_edge_url}
                onChange={(e) => set("tap_edge_url", e.target.value)}
                disabled={IS_WEB}
              />
            </label>
            <label className="field wide">
              <span>API token (from taplink-edge deploy)</span>
              <input
                className="input"
                type="password"
                value={form.tap_token}
                onChange={(e) => set("tap_token", e.target.value)}
                disabled={IS_WEB}
                placeholder={IS_WEB ? "hidden on web clients" : ""}
              />
            </label>
            {!IS_WEB && (
              <div className="field btn-field">
                <span>&nbsp;</span>
                <button className="btn" onClick={testTapLink}>
                  Save &amp; test connection
                </button>
              </div>
            )}
          </div>
          {tapMsg && <p className={tapMsg.startsWith("✓") ? "hint" : "error"}>{tapMsg}</p>}
          {/* Configured, not armed: disarming only stops slide-following, so the
              links must stay editable. */}
          {!IS_WEB && !!form.tap_edge_url && !!form.tap_token && <TapMappingEditor />}
        </section>
      </Sec>

      <Sec id="set-crew">
        {crew !== null && (
          <section className="card">
            <div className="card-head">
              <h3 id="set-crew">Crew Members</h3><HelpLink section="phase1" />
              {crew.some((u) => !u.approved) && (
                <span className="chip">{crew.filter((u) => !u.approved).length} pending</span>
              )}
            </div>
            <p className="muted small">
              PIN identities for phones — messages carry these verified names. New joins
              wait here until you approve them — or skip the wait entirely by
              sending a personal invite link below.{" "}
              <button className="link-btn" onClick={() => openHelp("crew-overview")}>How the crew system works</button>
            </p>
            <div className="guide-steps">
              <div className={`guide-step ${form.web_member_password ? "done" : ""}`}>
                <span className="guide-step-n">1</span>
                <div>
                  <strong>Set the crew password</strong>
                  <span className="muted small">In Browser Access. It's what the join link carries, and what every crew phone holds.</span>
                </div>
              </div>
              <div className={`guide-step ${form.web_invite_token ? "done" : ""}`}>
                <span className="guide-step-n">2</span>
                <div>
                  <strong>Share the poster, or send personal invites</strong>
                  <span className="muted small">While joining is open (below), people who scan the poster join straight away. While it's closed, they ask to join and you approve them here. A personal invite is for one person and arrives pre-approved.</span>
                </div>
              </div>
              <div className={`guide-step ${crew.some((u) => u.approved) ? "done" : ""}`}>
                <span className="guide-step-n">3</span>
                <div>
                  <strong>Approve people as they join</strong>
                  <span className="muted small">Once each. Roles come from this week's Planning Center plan through the PCO link on each person.</span>
                </div>
              </div>
            </div>
            <CrewRolesEditor roles={form.crew_roles ?? []} onChange={(r) => set("crew_roles", r)} />
            <PersonalInvites roleSuggestions={form.crew_roles ?? []} />
            {crew.length === 0 && <p className="muted small">Nobody has joined yet.</p>}
            {crew.map((u) => (
              <CrewRow key={u.id} u={u} />
            ))}
          </section>
        )}
      </Sec>

      <Sec id="set-schedule">
        {!IS_WEB && <ScheduledAlerts crew={crew ?? []} />}
      </Sec>

      <Sec id="set-relay">
        <section className="card">
          <div className="card-head">
            <h3 id="set-relay">LAN Relay (multi-instance sync)</h3><HelpLink section="features" />
            <span className={`chip ${relay.mode !== "off" ? "online" : "offline"}`}>
              {relay.mode === "host"
                ? `Hosting · ${relay.clients} client${relay.clients === 1 ? "" : "s"}`
                : relay.mode === "client"
                  ? relay.connected
                    ? "Client · connected"
                    : "Client · connecting…"
                  : "Off"}
            </span>
          </div>
          <div className="settings-grid">
            <label className="field">
              <span>Mode</span>
              <select
                className="input"
                value={relay.mode}
                onChange={(e) => {
                  const m = e.target.value;
                  if (m === "host") relay.startHost();
                  else if (m === "client") relay.connectClient();
                  else relay.stop();
                }}
              >
                <option value="off">Off</option>
                <option value="host">Host (this machine shares its state)</option>
                <option value="client">Client (mirror another machine)</option>
              </select>
            </label>
            {relay.mode !== "client" && (
              <label className="field">
                <span>Host port</span>
                <input
                  className="input"
                  type="number"
                  value={relay.hostPort}
                  onChange={(e) => relay.setHostPort(parseInt(e.target.value) || 51421)}
                />
              </label>
            )}
            {relay.mode !== "host" && (
              <label className="field wide">
                <span>Host address (ws://IP:port)</span>
                <input
                  className="input"
                  placeholder="ws://192.168.1.50:51421"
                  value={relay.clientUrl}
                  onChange={(e) => relay.setClientUrl(e.target.value)}
                />
              </label>
            )}
          </div>
          <p className="hint">
            Make the booth machine (the one connected to ProPresenter / NDI / audio) the{" "}
            <strong>Host</strong>. On each other machine, choose <strong>Client</strong> and enter{" "}
            <code>ws://HOST-IP:{relay.hostPort}</code>. Clients mirror ProPresenter state, audio
            levels, dashboards, and pull camera/NDI video from the host. Control stays on the host.
          </p>
        </section>
      </Sec>

      <Sec id="set-alerts">
        <section className="card">
          <div className="card-head"><h3 id="set-alerts">Alerts &amp; Monitoring</h3><HelpLink section="care" /></div>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" checked={alertCfg.enabled}
                onChange={(e) => setAlertCfg({ enabled: e.target.checked })} />
              <span>Enable smart alerts (visual only)</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.ppDisconnect}
                onChange={(e) => setAlertCfg({ ppDisconnect: e.target.checked })} />
              <span>ProPresenter disconnect</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.obsDisconnect}
                onChange={(e) => setAlertCfg({ obsDisconnect: e.target.checked })} />
              <span>OBS disconnects or crashes</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.ndiLoss}
                onChange={(e) => setAlertCfg({ ndiLoss: e.target.checked })} />
              <span>Stage feed (NDI) loss</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.tapPushFail}
                onChange={(e) => setAlertCfg({ tapPushFail: e.target.checked })} />
              <span>TapLink push failed (NFC discs)</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.micMuted}
                onChange={(e) => setAlertCfg({ micMuted: e.target.checked })} />
              <span>Scheduled mic muted on the sound desk during service</span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.micSilent}
                onChange={(e) => setAlertCfg({ micSilent: e.target.checked })} />
              <span>
                Scheduled mic open but silent
                <span className="muted small">
                  {" "}— 90 s before each service and during songs. Needs the mic channels mapped below.
                </span>
              </span>
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.audioSilence}
                onChange={(e) => setAlertCfg({ audioSilence: e.target.checked })} />
              <span>Dead-feed alert</span>
            </label>
            <label className="field">
              <span>Silence below (dBFS)</span>
              <input className="input" type="number" value={alertCfg.silenceDb}
                onChange={(e) => setAlertCfg({ silenceDb: parseInt(e.target.value) || -80 })} />
            </label>
            <label className="field">
              <span>Silence after (sec)</span>
              <input className="input" type="number" min={1} value={alertCfg.silenceSecs}
                onChange={(e) => setAlertCfg({ silenceSecs: parseInt(e.target.value) || 1 })} />
            </label>
            <label className="field check">
              <input type="checkbox" checked={alertCfg.overSpl}
                onChange={(e) => setAlertCfg({ overSpl: e.target.checked })} />
              <span>Sustained over-SPL</span>
            </label>
            <label className="field">
              <span>Over-SPL threshold (dB)</span>
              <input className="input" type="number" value={alertCfg.overSplValue}
                onChange={(e) => setAlertCfg({ overSplValue: parseInt(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span>Over-SPL after (sec)</span>
              <input className="input" type="number" min={1} value={alertCfg.overSecs}
                onChange={(e) => setAlertCfg({ overSecs: parseInt(e.target.value) || 1 })} />
            </label>
          </div>
          <p className="hint">
            Alerts pop as banners on any screen (with optional sound). Add the{" "}
            <strong>System Health</strong> widget to a dashboard for an at-a-glance status row.
          </p>
        </section>
      </Sec>

      <Sec id="set-web">
        {!IS_WEB && (
          <section className="card">
            <div className="card-head">
              <h3 id="set-web">Browser Access (LAN)</h3><HelpLink section="phase1" />
              {webInfo.running ? (
                <span className="chip online">serving · :{webInfo.port}</span>
              ) : webInfo.error ? (
                <span className="chip bad">not serving</span>
              ) : (
                <span className="chip">off</span>
              )}
            </div>
            {webInfo.error && (
              <p className="error small">
                Phones and kiosks can't reach this Mac. {webInfo.error}
              </p>
            )}
            <p className="muted small">
              Serve the dashboards to phones, tablets, and laptops on the church network.
              They open this Mac's address in a browser and sign in with the password below.
            </p>
            <CrewInviteLink form={form} set={set} />
            <AutoCheckin form={form} set={set} />
            <div className="settings-grid">
            <label className="field wide">
              <span>Public URL — the domain volunteers reach from anywhere (your tunnel), e.g. https://booth.yourchurch.org. Blank = LAN only.</span>
              <input className="input" placeholder="https://…"
                value={form.public_url ?? ""}
                onChange={(e) => set("public_url", e.target.value.trim())} />
            </label>
              <label className="field switch">
                <input
                  type="checkbox"
                  checked={form.web_enabled}
                  onChange={(e) => set("web_enabled", e.target.checked)}
                />
                <span>Enable browser access</span>
              </label>
              <label className="field">
                <span>Port</span>
                <input
                  className="input"
                  type="number"
                  value={form.web_port}
                  onChange={(e) => set("web_port", parseInt(e.target.value) || 8088)}
                />
              </label>
              <label className="field wide">
                <span>Admin password — full view &amp; control</span>
                <input
                  className="input"
                  type="text"
                  value={form.web_password}
                  onChange={(e) => set("web_password", e.target.value)}
                  placeholder="Required — admins sign in with this"
                />
              </label>
              <label className="field wide">
                <span>Member password — dashboards + team chat only (blank = off)</span>
                <input
                  className="input"
                  type="text"
                  value={form.web_member_password}
                  onChange={(e) => set("web_member_password", e.target.value)}
                  placeholder="Members can't message stage/confidence or control anything"
                />
              </label>
              {form.web_enabled && form.web_password && (
                <div className="field wide">
                  <span>Open in a browser</span>
                  <code className="web-url">{lanBaseUrl("", lan, form.device_name, form.web_port)}/</code>
                  {ipBaseUrl(lan, form.web_port) && (
                    <span className="muted small">or, for devices that can't find .local names: <code>{ipBaseUrl(lan, form.web_port)}/</code></span>
                  )}
                </div>
              )}
            </div>
            {form.web_enabled && !form.web_password && (
              <p className="error">Set a password — browser access stays off until you do.</p>
            )}
            <p className="hint">
              Press Save to apply. Admin password = view and control everything. Member
              password = see dashboards, hear Listen, and send <strong>team</strong> chat —
              no stage or confidence messages, no controls (enforced by the host, not the
              browser). Give volunteers the member password only.
            </p>
          </section>
        )}
      </Sec>
      {!IS_WEB && <Sec id="set-local"><SecureLocalCard form={form} /></Sec>}
      {!IS_WEB && <Sec id="set-crewaddr"><CrewAddressCard form={form} set={(v) => set("crew_cloud", v)} /></Sec>}

      {!IS_WEB && <Sec id="set-reliability"><ReliabilityCard /></Sec>}
      {!IS_WEB && <Sec id="set-kiosk"><KioskCard form={form} /></Sec>}
      {!IS_WEB && <Sec id="set-tv"><TvScreensCard form={form} /></Sec>}
      {!IS_WEB && form.atem_enabled && <Sec id="set-tally"><TallyCard form={form} atem={atem} /></Sec>}
      {!IS_WEB && (
        <Sec id="set-comms">
          <section className="card">
            <div className="card-head">
              <h3 id="set-comms">Comms</h3>
              {form.comms_enabled ? <span className="chip online">on</span> : <span className="chip">off</span>}
            </div>
            <label className="field check">
              <input type="checkbox" checked={!!form.comms_enabled}
                onChange={(e) => set("comms_enabled", e.target.checked)} />
              <span>Crew comms: hold to talk between phones, iPads and camera tally stations</span>
            </label>
            <p className="muted small">
              Leave this off if your team already has an intercom. When it's on, crew find it under More, Comms,
              and a camera tally link gets a Join comms button. Phones talk straight to each other over the church
              Wi-Fi; this computer only connects them and never plays comms.
            </p>
            {form.comms_enabled && (
              <ul className="muted small">
                <li>
                  Phones only allow the microphone on a secure (https) address, so crew must open ProDeck from your
                  public address.{" "}
                  {secureBase(form as any)
                    ? <>Yours is <code>{secureBase(form as any)}</code>.</>
                    : <strong>Claim a secure local address (below Browser Access) or set a public address first.</strong>}
                </li>
                <li>Use the staff Wi-Fi. A phone on cellular or a guest network can join but can't reach the others.</li>
                <li>Earbuds or a headset, and the app open with the screen on. A locked iPhone stops comms.</li>
              </ul>
            )}
          </section>
        </Sec>
      )}
      {!IS_WEB && <Sec id="set-backup"><BackupCard /></Sec>}
      {!IS_WEB && <Sec id="set-help"><HelpCard /></Sec>}

      <Sec id="set-appearance">
        <section className="card">
          <div className="card-head"><h3 id="set-appearance">Appearance</h3><HelpLink section="features" /></div>
          <div className="settings-grid">
            <label className="field">
              <span>Theme</span>
              <select className="input" value={form.theme}
                onChange={(e) => set("theme", e.target.value)}>
                <option value="dark">Dark (Slate / Indigo)</option>
                <option value="midnight">Midnight</option>
                <option value="light">Light</option>
              </select>
            </label>
          </div>
        </section>
      </Sec>
          </SecCtx.Provider>
        </div>
      </div>

      {isDirty(form, settings) && (
        <div className="set-savebar" role="status">
          <span>You have unsaved changes.</span>
          <button className="btn small ghost" onClick={() => { setForm(settings); setSceneLabelsText(null); }}>Discard</button>
          <button className="btn small primary" onClick={save}>Save changes</button>
        </div>
      )}

      <img
        className="settings-credit-lockup"
        src={lockupHorizontal}
        alt="ProDeck by White Oak Media"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// TapLink mapping editor — keyword → destination, edited in-app and PUT to the
// edge (which re-validates everything). Booth-only, like the token and the arm
// switch: the gateway lets a phone PICK a keyword, not redefine one.
//
// Renaming/removing a keyword is the sharp edge: the trigger lives in the
// ProPresenter slide's notes, which this app can't rewrite. So the editor
// always says so, and a save that drops a keyword asks for confirmation and
// names the slides' old keywords explicitly.
// ---------------------------------------------------------------------------

interface KwRow {
  id: number;
  key: string;
  url: string;
  ttl: string; // blank = inherit the global TTL
}

const KEY_RE = /^[a-z0-9_-]{1,32}$/;
const RESERVED = ["default", "__default"];

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Verdict for one checked link. 401/403/405/429 are deliberately NOT failures:
// giving providers bot-block non-browser clients, so a red "dead link" there
// would be a lie that trains the operator to ignore this column.
function LinkVerdict({ check }: { check?: TapLinkCheck }) {
  if (!check) return null;
  const { status, error } = check;
  if (status && status >= 200 && status < 300)
    return <span className="chip online" title={`HTTP ${status}`}>ok</span>;
  if (status && [401, 403, 405, 429].includes(status))
    return (
      <span className="chip warn" title={`HTTP ${status} — the host blocks automated checks. Open it in a browser to be sure.`}>
        {status}?
      </span>
    );
  return (
    <span className="chip bad" title={error ?? `HTTP ${status}`}>
      {status ?? "dead"}
    </span>
  );
}

function TapMappingEditor() {
  const [rows, setRows] = useState<KwRow[]>([]);
  const [def, setDef] = useState("");
  const [ttl, setTtl] = useState("180");
  // Keywords as the edge currently knows them — the baseline a save is diffed
  // against to spot renames/removals.
  const [known, setKnown] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // Verdicts keyed by URL, so an edited row loses its stale badge for free.
  const [checks, setChecks] = useState<Record<string, TapLinkCheck>>({});
  const [checking, setChecking] = useState(false);
  const nextId = useRef(1);

  const load = useCallback(() => {
    tapMappings()
      .then((m) => {
        setRows(
          Object.entries(m.keywords).map(([key, v]) => ({
            id: nextId.current++,
            key,
            url: typeof v === "string" ? v : v.url,
            ttl: typeof v === "string" || v.ttl_minutes == null ? "" : String(v.ttl_minutes),
          })),
        );
        setDef(m.default);
        setTtl(String(m.ttl_minutes));
        setKnown(Object.keys(m.keywords));
        setErr("");
      })
      .catch((e) => setErr(String(e)));
  }, []);

  // Wrapped: load() returns a promise, and React would take that for a cleanup.
  useEffect(() => {
    load();
  }, [load]);

  const patch = (id: number, f: Partial<KwRow>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...f } : r)));

  // Fetch every destination and report what answered. Checks what's in the
  // boxes, not what's saved, so a bad paste is caught before it goes live.
  async function checkLinks() {
    setErr("");
    setMsg("");
    const urls = Array.from(
      new Set([def.trim(), ...rows.map((r) => r.url.trim())].filter(isHttpUrl)),
    );
    if (!urls.length) return setErr("No valid links to check yet.");
    setChecking(true);
    try {
      const results = await tapCheckLinks(urls);
      const byUrl: Record<string, TapLinkCheck> = {};
      for (const c of results) byUrl[c.url] = c;
      setChecks(byUrl);
      const dead = results.filter((c) => !c.status || c.status >= 400).length;
      const blocked = results.filter(
        (c) => c.status && [401, 403, 405, 429].includes(c.status),
      ).length;
      setMsg(
        dead - blocked > 0
          ? `${dead - blocked} link${dead - blocked === 1 ? "" : "s"} did not answer — see the badges.`
          : blocked > 0
            ? `All links reachable (${blocked} host${blocked === 1 ? "" : "s"} blocks automated checks — open those by hand).`
            : "✓ Every link answered.",
      );
    } catch (e) {
      setErr(String(e));
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    setMsg("");
    setErr("");
    const keywords: TapMappings["keywords"] = {};
    if (!isHttpUrl(def)) return setErr("Default URL must be a http(s) link.");
    const ttlNum = Number(ttl);
    if (!Number.isFinite(ttlNum) || ttlNum <= 0 || ttlNum > 10080)
      return setErr("Default timer must be 1–10080 minutes.");

    for (const r of rows) {
      const key = r.key.trim().toLowerCase();
      const url = r.url.trim();
      if (!key && !url) continue; // untouched blank row
      if (!KEY_RE.test(key))
        return setErr(`Keyword "${r.key}" must be lower-case letters, numbers, - or _ (max 32).`);
      if (RESERVED.includes(key)) return setErr(`"${key}" is reserved — pick another keyword.`);
      if (keywords[key]) return setErr(`"${key}" is listed twice.`);
      if (!isHttpUrl(url)) return setErr(`The link for "${key}" must be a http(s) URL.`);
      if (r.ttl.trim()) {
        const t = Number(r.ttl);
        if (!Number.isFinite(t) || t <= 0 || t > 10080)
          return setErr(`Timer for "${key}" must be 1–10080 minutes.`);
        keywords[key] = { url, ttl_minutes: t };
      } else {
        keywords[key] = url;
      }
    }
    if (!Object.keys(keywords).length) return setErr("Keep at least one keyword.");

    // A rename reads as remove-then-add, so both land in `gone`.
    const gone = known.filter((k) => !(k in keywords));
    if (gone.length) {
      const list = gone.map((k) => `tap:${k}`).join(", ");
      const ok = await askConfirm(
        `Heads up: ${list} will no longer exist. Any ProPresenter slide with ${
          gone.length === 1 ? "that keyword" : "those keywords"
        } in its notes will stop switching the discs — open those slides and change the notes to the new keyword. Save anyway?`,
        "Save mappings",
      );
      if (!ok) return;
    }

    setBusy(true);
    try {
      await tapSaveMappings({ default: def.trim(), ttl_minutes: ttlNum, keywords });
      setKnown(Object.keys(keywords));
      setMsg(
        gone.length
          ? `✓ Saved. Remember to update slides that still say ${gone
              .map((k) => `tap:${k}`)
              .join(", ")}.`
          : "✓ Saved — live on the discs now.",
      );
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tap-map">
      <div className="card-head">
        <h4>Keywords &amp; links</h4>
        <button className="btn small ghost" onClick={load} disabled={busy}>
          Reload
        </button>
      </div>
      <p className="hint">
        A slide's notes say <code>tap:&lt;keyword&gt;</code>. Renaming a keyword here does{" "}
        <strong>not</strong> update ProPresenter — any slide already tagged with the old keyword
        must be re-tagged by hand, or it will silently stop switching the discs.
      </p>

      {rows.map((r) => (
        <div className="field-row" key={r.id}>
          <input
            className="input kw"
            value={r.key}
            placeholder="keyword"
            onChange={(e) => patch(r.id, { key: e.target.value })}
          />
          <input
            className="input"
            value={r.url}
            placeholder="https://…"
            onChange={(e) => patch(r.id, { url: e.target.value })}
          />
          <input
            className="input port"
            value={r.ttl}
            placeholder="min"
            title="Minutes before this keyword reverts to the default link. Blank = use the default timer."
            onChange={(e) => patch(r.id, { ttl: e.target.value })}
          />
          <LinkVerdict check={checks[r.url.trim()]} />
          <button
            className="btn small ghost"
            title="Remove this keyword"
            onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
          >
            ✕
          </button>
        </div>
      ))}

      <div className="field-row">
        <button
          className="btn small ghost"
          onClick={() =>
            setRows((rs) => [...rs, { id: nextId.current++, key: "", url: "", ttl: "" }])
          }
        >
          + Add keyword
        </button>
      </div>

      <div className="settings-grid">
        <label className="field wide">
          <span>
            Default link (every tap outside a tagged moment){" "}
            <LinkVerdict check={checks[def.trim()]} />
          </span>
          <input className="input" value={def} onChange={(e) => setDef(e.target.value)} />
        </label>
        <label className="field">
          <span>Default timer (minutes)</span>
          <input className="input port" value={ttl} onChange={(e) => setTtl(e.target.value)} />
        </label>
        <div className="field btn-field">
          <span>&nbsp;</span>
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save mappings"}
          </button>
        </div>
        <div className="field btn-field">
          <span>&nbsp;</span>
          <button
            className="btn"
            onClick={checkLinks}
            disabled={checking}
            title="Fetch every link and report what answers — catches an archived form or a rotated giving URL before Sunday."
          >
            {checking ? "Checking…" : "Check links"}
          </button>
        </div>
      </div>

      {err && <p className="error">{err}</p>}
      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}

// Scheduled alerts — fire a page at a clock time or T-minus the service.
//
// Booth-only card: the schedule is evaluated on the booth (every phone running
// the same timer would fire the same alert once per phone), so this is where it
// is configured too. "Fires ..." is computed live so a mis-set time is obvious
// before Sunday rather than after it.
const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function ScheduledAlerts({ crew }: { crew: CrewUser[] }) {
  const sch = useSchedules();
  const pco = usePco();
  const approved = crew.filter((u) => u.approved);
  // Teams come from whoever is on the plan, so the list follows PCO rather than
  // needing its own configuration.
  const teams = [...new Set(pco.team.map((m) => m.team.trim()).filter(Boolean))].sort();
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-schedule">Scheduled alerts</h3>
        <button className="btn small" onClick={sch.add}>
          Add alert
        </button>
      </div>
      <p className="muted small">
        Sends a real page at the scheduled time — it takes over recipients' screens, pushes to
        locked phones, and reports who acknowledged. Each alert fires once per service.
      </p>
      <p className="muted small">
        Scope an alert to a service type and the days it runs, and it stays out of the way of
        every other service. Address a PCO team instead of named people and it follows whoever
        is rostered that week. A before service alert fires for each service time on the day's
        plan, and reaches the ProDeck Crew app on locked phones.
      </p>

      {sch.alerts.length === 0 && (
        <p className="hint">No scheduled alerts yet.</p>
      )}

      {sch.alerts.map((a) => (
        <div key={a.id} className="sched-alert">
          <div className="field-row">
            <label className="field check" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={(e) => sch.update(a.id, { enabled: e.target.checked })}
              />
              <span>On</span>
            </label>
            <input
              className="input"
              value={a.label}
              placeholder="Name (for you)"
              onChange={(e) => sch.update(a.id, { label: e.target.value })}
            />
            <select
              className="input"
              value={a.kind}
              onChange={(e) => sch.update(a.id, { kind: e.target.value as "clock" | "relative" })}
            >
              <option value="relative">Before service</option>
              <option value="clock">At a time</option>
            </select>
            {a.kind === "relative" ? (
              <input
                className="input port"
                type="number"
                value={a.beforeMin}
                title="Minutes before the service start. Negative = after (T+10)."
                onChange={(e) => sch.update(a.id, { beforeMin: Number(e.target.value) })}
              />
            ) : (
              <input
                className="input port"
                type="time"
                value={a.at}
                onChange={(e) => sch.update(a.id, { at: e.target.value })}
              />
            )}
            <button className="btn small ghost" onClick={() => sch.remove(a.id)}>
              Remove
            </button>
          </div>

          <div className="field-row">
            <input
              className="input"
              value={a.body}
              placeholder="What the page says — e.g. Mic check, all positions"
              onChange={(e) => sch.update(a.id, { body: e.target.value })}
            />
            <label className="field check" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={a.buzz}
                onChange={(e) => sch.update(a.id, { buzz: e.target.checked })}
              />
              <span>Buzz until read</span>
            </label>
          </div>

          <div className="field-row">
            <select
              className="input"
              value={a.serviceTypeId}
              title="Only fire for this service type"
              onChange={(e) => sch.update(a.id, { serviceTypeId: e.target.value })}
            >
              <option value="">Any service</option>
              {pco.serviceTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={a.team}
              title="Page a PCO team instead of named people"
              onChange={(e) => sch.update(a.id, { team: e.target.value })}
            >
              <option value="">Pick people below</option>
              {teams.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {a.team && (
              <label className="field check" style={{ margin: 0 }} title="Off: everyone from the team on this week's plan, wherever they are">
                <input
                  type="checkbox"
                  checked={a.hereOnly}
                  onChange={(e) => sch.update(a.id, { hereOnly: e.target.checked })}
                />
                <span>Only people who have checked in</span>
              </label>
            )}
          </div>

          <div className="sched-days">
            <span className="muted small">Days</span>
            {DAY_LABELS.map((d, i) => {
              const on = a.days.includes(i);
              return (
                <button
                  key={d}
                  className={`chip ${on ? "online" : ""}`}
                  title={a.days.length === 0 ? "Any day" : ""}
                  onClick={() =>
                    sch.update(a.id, {
                      days: on ? a.days.filter((x) => x !== i) : [...a.days, i].sort(),
                    })
                  }
                >
                  {d}
                </button>
              );
            })}
            <span className="muted small">{a.days.length === 0 ? "any day" : ""}</span>
          </div>

          {/* Hidden when a team is addressed — the roster decides, and showing
              a stale hand-picked list next to it invites the wrong assumption
              about who is actually getting paged. */}
          <div className="sched-recips" hidden={!!a.team}>
            <span className="muted small">
              {a.recipients.length === 0 ? "Everyone" : `${a.recipients.length} selected`}
            </span>
            {approved.map((u) => {
              const on = a.recipients.includes(u.id);
              return (
                <button
                  key={u.id}
                  className={`chip ${on ? "online" : ""}`}
                  onClick={() =>
                    sch.update(a.id, {
                      recipients: on
                        ? a.recipients.filter((x) => x !== u.id)
                        : [...a.recipients, u.id],
                    })
                  }
                >
                  {u.name}
                  {u.role ? ` · ${u.role}` : ""}
                </button>
              );
            })}
          </div>

          <p className="hint small">{sch.nextFire(a)}</p>
        </div>
      ))}
    </section>
  );
}

// Desk softkeys → crew pages. "Learn" listens to the mirror's MIDI stream for
// the next unrecognised note (press the softkey on the Avantis), then the row
// just needs a message and who gets it. Softkeys must transmit on a MIDI
// channel OUTSIDE the desk's base range (use channel 1) so they can never be
// read as mutes.
function SoftkeyEditor({
  list,
  crew,
  onChange,
}: {
  list: AvantisSoftkey[];
  crew: CrewUser[] | null;
  onChange: (next: AvantisSoftkey[]) => void;
}) {
  const [learning, setLearning] = useState(false);
  const [captured, setCaptured] = useState<{ channel: number; note: number } | null>(null);
  const [body, setBody] = useState("");
  const [recips, setRecips] = useState<string[]>([]);

  useEffect(() => {
    if (!learning) return;
    const un = on<{ channel: number; note: number; velocity: number }>(
      "avantis:midi",
      (m) => {
        setCaptured({ channel: m.channel, note: m.note });
        setLearning(false);
      },
    );
    const t = setTimeout(() => setLearning(false), 15_000);
    return () => {
      clearTimeout(t);
      un.then((f) => f());
    };
  }, [learning]);

  const approved = (crew ?? []).filter((u) => u.approved);

  return (
    <div className="field wide">
      <span>Desk softkeys → crew pages</span>
      {list.map((k, i) => (
        <div key={i} className="field-row" style={{ alignItems: "center", padding: "3px 0" }}>
          <span className="chip">ch {k.midi_channel} · note {k.note}</span>
          <span style={{ flex: 1, fontWeight: 600 }}>"{k.body}"</span>
          <span className="muted small">
            → {k.recipients.length === 0 ? "everyone" : `${k.recipients.length} people`}
          </span>
          <button
            className="btn small ghost"
            title="Remove this softkey mapping"
            onClick={() => onChange(list.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}

      <div className="field-row" style={{ marginTop: 6, alignItems: "center" }}>
        <button
          className={`btn small ${learning ? "primary" : ""}`}
          onClick={() => {
            setCaptured(null);
            setLearning(true);
          }}
        >
          {learning ? "Press the softkey on the desk…" : captured ? `Captured ch ${captured.channel} · note ${captured.note}` : "Learn key…"}
        </button>
        <input
          className="input"
          placeholder="Page message (e.g. FOH needs the producer)"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <button
          className="btn small primary"
          disabled={!captured || !body.trim()}
          onClick={() => {
            if (!captured) return;
            onChange([
              ...list,
              { midi_channel: captured.channel, note: captured.note, body: body.trim(), recipients: recips },
            ]);
            setCaptured(null);
            setBody("");
            setRecips([]);
          }}
        >
          Add
        </button>
      </div>
      {approved.length > 0 && (
        <div className="field-row" style={{ flexWrap: "wrap", gap: 6, marginTop: 4 }}>
          <span className="muted small" style={{ width: "100%" }}>
            Who gets paged (none checked = everyone):
          </span>
          {approved.map((u) => (
            <label key={u.id} className="chip" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={recips.includes(u.id)}
                onChange={(e) =>
                  setRecips((p) =>
                    e.target.checked ? [...p, u.id] : p.filter((x) => x !== u.id),
                  )
                }
              />{" "}
              {u.name}
            </label>
          ))}
        </div>
      )}
      <span className="hint">
        On the Avantis, assign a SoftKey to send a custom MIDI note on channel
        1 (Utility → Control → MIDI / SoftKeys). Pages fire once per press.
      </span>
    </div>
  );
}

// Auto check-in: phones prove presence when the app opens — on the church
// wifi via the request's own addresses (nothing to configure; the detected
// WAN IPs are shown so it's inspectable), or within a geo fence for people
// still on cellular in the lot. Coordinates blank = geo path off, no
// location prompts ever.
function AutoCheckin({
  form,
  set,
}: {
  form: Settings;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}) {
  const [wan, setWan] = useState<string[]>([]);
  useEffect(() => {
    if (IS_WEB) return;
    invoke<string[]>("checkin_wan_ip").then(setWan).catch(() => setWan([]));
  }, []);
  return (
    <div className="field wide">
      <span>
        Auto check-in — phones on the church wifi check in the moment they open
        ProDeck{wan.length > 0 ? ` (this building: ${wan.join(", ")})` : ""}
      </span>
      <div className="field-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
        <input
          className="input"
          style={{ width: 140 }}
          placeholder="Latitude"
          value={form.church_lat}
          onChange={(e) => set("church_lat", e.target.value.trim())}
        />
        <input
          className="input"
          style={{ width: 140 }}
          placeholder="Longitude"
          value={form.church_lng}
          onChange={(e) => set("church_lng", e.target.value.trim())}
        />
        <input
          className="input"
          style={{ width: 90 }}
          type="number"
          min={25}
          placeholder="Radius m"
          value={form.checkin_radius_m || 150}
          onChange={(e) => set("checkin_radius_m", Math.max(25, Number(e.target.value) || 150))}
        />
      </div>
      {(() => {
        // Non-numeric coordinates silently disable the whole geo path while
        // the fields LOOK configured (audit finding) — say which state it's in.
        const lat = parseFloat(form.church_lat);
        const lng = parseFloat(form.church_lng);
        const blank = !form.church_lat.trim() && !form.church_lng.trim();
        const valid =
          Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
        return (
          <span className="hint" style={!blank && !valid ? { color: "var(--warn, #e0a030)" } : undefined}>
            {blank
              ? "Geo fence off — phones never ask for location. Wifi detection needs no setup."
              : valid
                ? `Geo fence ACTIVE: within ${form.checkin_radius_m || 150} m of ${lat.toFixed(5)}, ${lng.toFixed(5)} counts as on-site.`
                : "These coordinates don't parse — the geo fence is OFF until both are plain numbers (e.g. 41.51234, -72.98765)."}
          </span>
        );
      })()}
      <label className="field switch" style={{ marginTop: 6 }}>
        <input
          type="checkbox"
          checked={form.checkin_nudge}
          onChange={(e) => set("checkin_nudge", e.target.checked)}
        />
        <span>
          Page crew at their call time if they haven't checked in (uses the
          per-position times in PCO Setup → Check-in times)
        </span>
      </label>
    </div>
  );
}

// The rotatable crew link: anyone with it lands signed-in at member tier —
// no password typing. Rotate to kill every previously shared copy. The QR +
// printable poster make it self-serve in the green room.
function CrewInviteLink({
  form,
  set,
}: {
  form: Settings;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}) {
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = form.web_invite_token
    ? `${PUBLIC_URL}/?join=${form.web_invite_token}`
    : "";
  // The QR/poster encode the tokenless /join redirect, so a printed code
  // survives every rotation; the copyable text link stays on the raw token
  // (rotate to kill texted copies).
  // The church's crew address when it's on: ProDeck Crew opens straight
  // from it on an iPhone (lib/crewCloud.ts crewJoinUrl).
  const posterLink = form.web_invite_token ? crewJoinUrl(form, PUBLIC_URL) : "";

  useEffect(() => {
    if (!posterLink) return setQr("");
    QRCode.toDataURL(posterLink, { margin: 1, width: 220 })
      .then(setQr)
      .catch(() => setQr(""));
  }, [posterLink]);

  function rotate() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    set(
      "web_invite_token",
      Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
    );
  }

  async function printPoster() {
    if (!qr) return;
    const html = joinPosterHtml(qr);
    openPrintHtml(html).catch(() => {});
  }

  return (
    <div className="field wide">
      <span>Crew invite link — no password needed, member access</span>
      {link ? (
        <>
          <div className="field-row" style={{ alignItems: "center" }}>
            <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button
              className="btn small"
              onClick={() => {
                navigator.clipboard?.writeText(link).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
            <button className="btn small ghost" title="Kill every shared copy of this link and mint a new one" onClick={rotate}>
              Rotate
            </button>
            {!IS_WEB && (
              <button className="btn small ghost" onClick={printPoster} disabled={!qr}>
                Print poster…
              </button>
            )}
          </div>
          {qr && <img src={qr} alt="Invite QR" style={{ width: 160, height: 160, borderRadius: 8, marginTop: 6 }} />}
          <JoinWindow />
          <span className="hint">
            Remember to Save after generating or rotating. Text this link (dies on
            rotate), or hang the poster — its QR points at /join, which always
            follows the current link, so printed posters never expire.
          </span>
        </>
      ) : (
        <div className="field-row">
          <button className="btn small primary" onClick={rotate}>
            Generate invite link
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The joining window.
 *
 * /join has to answer a phone that has never been here before, so it cannot ask
 * for a password — and because the Cloudflare worker fronts the whole domain,
 * it was answering the open internet: anyone could request it and read a
 * working crew credential straight out of the redirect. Time is the only honest
 * gate. Open it at the volunteer meeting; it closes itself.
 */
function JoinWindow() {
  const [st, setSt] = useState<{ open: boolean; secondsLeft: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const load = () => crewJoinState().then(setSt).catch(() => {});
    load();
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, []);

  async function set(minutes: number) {
    setBusy(true);
    setErr("");
    try {
      await crewJoinOpen(minutes);
      setSt(await crewJoinState());
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  const left = st?.secondsLeft ?? 0;
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <div className="join-window">
      <div className="field-row" style={{ alignItems: "center", gap: 8 }}>
        <span className={`chip ${st?.open ? "online" : ""}`}>
          {st === null ? "…" : st.open ? `open · ${mmss} left` : "closed"}
        </span>
        {st?.open ? (
          <button className="btn small" disabled={busy} onClick={() => set(0)}>
            Close now
          </button>
        ) : (
          <>
            <button className="btn small primary" disabled={busy} onClick={() => set(15)}>
              Open for 15 min
            </button>
            <button className="btn small" disabled={busy} onClick={() => set(60)}>
              1 hour
            </button>
          </>
        )}
      </div>
      <span className="hint">
        While this is open, scanning the poster lets people straight in. While
        it's closed, the poster still works: people ask to join and wait for
        you to approve them under Crew Members. Crew who have already joined
        are unaffected.
      </span>
      {err && <span className="hint err">{err}</span>}
    </div>
  );
}

/**
 * Say plainly which desks have actually met hardware.
 *
 * Only the Avantis ever has. Everything else is written from the published
 * protocol and covered by tests — which is genuinely different from "known to
 * work", and the difference was buried in a changelog nobody re-reads. It
 * belongs at the moment someone picks their desk, where it can set an
 * expectation instead of becoming a surprise on a Sunday.
 */
function HardwareStatus({ model }: { model: string }) {
  const tested = model === "avantis";
  const yamaha = model === "yamaha";
  return (
    <div className="field wide">
      <span className={`chip ${tested ? "online" : "warn"}`}>
        {tested ? "tested on real hardware" : yamaha ? "view only · not yet run on a real desk" : "built from the published protocol"}
      </span>
      <span className="hint">
        {tested
          ? "This is the desk ProDeck was developed against, in weekly use."
          : yamaha
            ? "Built from Yamaha's remote control protocol as other tools use it, and covered by tests, but never run against a real CL, QL or TF. It should work. If it doesn't, that's a bug worth reporting, and if it does, saying so is just as useful."
            : "Written from the manufacturer's protocol document and covered by tests, but never run against a real one. It should work. If it doesn't, that's a bug worth reporting, and if it does, saying so is just as useful."}
      </span>
    </div>
  );
}

// Personal one-time invites: pre-approved, name+role locked to the link, gone
// once claimed. The fastest onboarding there is — send it, they pick a PIN.
/**
 * The TapLink setup, as a checklist that knows what's done.
 *
 * Another church hitting "Edge URL" and "API token" had no idea what to put
 * there — those only exist once you've deployed the edge, and nothing said so.
 * Each step is derived from real state (a URL entered, a test passed, links
 * saved, the watcher armed) so it can't drift from the truth; the commands are
 * the exact ones, copyable.
 */
function TapLinkGuide({ form, tested }: { form: Settings; tested: boolean }) {
  const [kw, setKw] = useState<number | null>(null);
  const configured = !!form.tap_edge_url && !!form.tap_token;
  useEffect(() => {
    if (!configured || IS_WEB) return;
    tapMappings()
      .then((m) => setKw(Object.keys(m?.keywords ?? {}).length))
      .catch(() => setKw(null));
  }, [configured, form.tap_edge_url]);
  const [copied, setCopied] = useState("");
  const copy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(id);
    setTimeout(() => setCopied(""), 1400);
  };
  const Cmd = ({ id, text }: { id: string; text: string }) => (
    <div className="cmd">
      <code>{text}</code>
      <button className="btn small ghost" onClick={() => copy(id, text)}>{copied === id ? "Copied ✓" : "Copy"}</button>
    </div>
  );
  const edge = form.tap_edge_url.replace(/\/+$/, "");
  const discUrl = edge ? `${edge}/now` : "https://<your edge>/now";
  return (
    <div className="guide-steps">
      <div className={`guide-step ${form.tap_edge_url ? "done" : ""}`}>
        <span className="guide-step-n">1</span>
        <div>
          <strong>Deploy your edge (once, ~10 minutes)</strong>
          <span className="muted small">
            A tiny free Cloudflare Worker that the discs point at. From the ProDeck source, in the{" "}
            <code>taplink-edge</code> folder. The last command prints your token — copy it, Cloudflare won't show it again.
          </span>
          <Cmd id="c1" text="npm install && npx wrangler login && npx wrangler deploy" />
          <Cmd id="c2" text="openssl rand -hex 32 | tee /dev/stderr | npx wrangler secret put TAPLINK_TOKEN" />
          <span className="muted small">Deploy prints your worker URL — that's the Edge URL below. <button className="link-btn" onClick={() => openHelp("taplink-deploy")}>Full steps</button></span>
        </div>
      </div>
      <div className={`guide-step ${tested ? "done" : ""}`}>
        <span className="guide-step-n">2</span>
        <div>
          <strong>Connect ProDeck</strong>
          <span className="muted small">Paste the Edge URL and token below, then <em>Save &amp; test connection</em>. Green means reachable and the token works.</span>
        </div>
      </div>
      <div className={`guide-step ${kw && kw > 0 ? "done" : ""}`}>
        <span className="guide-step-n">3</span>
        <div>
          <strong>Set your links</strong>
          <span className="muted small">
            In <em>Keywords &amp; links</em> (appears once connected): <code>give</code>, <code>connect</code>, <code>prayer</code>, and a default. Every URL is yours.
            {kw !== null && ` ${kw} keyword${kw === 1 ? "" : "s"} saved.`}
          </span>
        </div>
      </div>
      <div className="guide-step">
        <span className="guide-step-n">4</span>
        <div>
          <strong>Write the discs</strong>
          <span className="muted small">Every disc gets the same URL, written once with any NFC-writer app (NTAG213 or better):</span>
          <Cmd id="c3" text={discUrl} />
        </div>
      </div>
      <div className={`guide-step ${form.tap_enabled ? "done" : ""}`}>
        <span className="guide-step-n">5</span>
        <div>
          <strong>Tag your slides and arm the watcher</strong>
          <span className="muted small">Put <code>tap:give</code> in the notes of the giving slide (and so on), then tick <em>Follow slides</em> below and Save.</span>
        </div>
      </div>
    </div>
  );
}

/**
 * The roles this church uses. Roles on people come from this week's Planning
 * Center plan; this list is offered wherever a role is typed by hand instead
 * (a personal invite for someone not on the plan), so the leader board and
 * role channels don't fragment into "Camera 1", "Cam 1" and "camera1".
 */
function CrewRolesEditor({ roles, onChange }: { roles: string[]; onChange: (r: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const r = draft.trim();
    if (!r) return;
    if (!roles.some((x) => x.toLowerCase() === r.toLowerCase())) onChange([...roles, r]);
    setDraft("");
  };
  return (
    <div className="field wide">
      <span>
        Roles you use{" "}
        <button className="link-btn" onClick={() => openHelp("crew-roles")}>what roles do</button>
      </span>
      <span className="hint">
        Suggested wherever a role is typed by hand. People on this week's Planning Center plan get their
        position automatically — this list is for everyone else. Remember to Save.
      </span>
      <div className="role-chips">
        {roles.map((r) => (
          <span key={r} className="role-chip">
            {r}
            <button title={`Remove ${r}`} onClick={() => onChange(roles.filter((x) => x !== r))}>×</button>
          </span>
        ))}
      </div>
      <div className="field-row" style={{ marginTop: 6 }}>
        <input
          className="input"
          placeholder="Add a role, e.g. Camera 3"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        />
        <button className="btn small" onClick={add} disabled={!draft.trim()}>Add</button>
      </div>
    </div>
  );
}

function PersonalInvites({ roleSuggestions = [] }: { roleSuggestions?: string[] }) {
  const pco = usePco();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [who, setWho] = useState("");
  // Typed only when the person isn't on this week's plan; a roster match wins.
  const [typedRole, setTypedRole] = useState("");
  const [copiedTok, setCopiedTok] = useState("");

  const load = () => inviteList().then(setInvites).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const roster = pco.team.filter((m) => !isDeclined(m.status));
  const linkFor = (t: string) => `${PUBLIC_URL}/?invite=${t}`;

  async function create() {
    const name = who.trim();
    if (!name) return;
    const onPlan = roster.find((m) => m.name.toLowerCase() === name.toLowerCase())?.position;
    const role = onPlan ?? typedRole.trim();
    await inviteCreate(name, role).catch(() => {});
    setTypedRole("");
    setWho("");
    load();
  }

  return (
    <div className="field wide">
      <span>Personal invites — pre-approved, one-time links</span>
      {invites
        .filter((i) => !i.used)
        .map((i) => (
          <div key={i.token} className="field-row" style={{ alignItems: "center", padding: "3px 0" }}>
            <span style={{ flex: 1, fontWeight: 600 }}>
              {i.name}
              {i.role ? <span className="muted small"> · {i.role}</span> : null}
              {i.expired ? <span className="muted small"> · expired</span> : null}
            </span>
            <button
              className="btn small"
              disabled={!!i.expired}
              onClick={() => {
                navigator.clipboard?.writeText(linkFor(i.token)).catch(() => {});
                setCopiedTok(i.token);
                setTimeout(() => setCopiedTok(""), 1500);
              }}
            >
              {copiedTok === i.token ? "Copied ✓" : "Copy link"}
            </button>
            <button
              className="btn small ghost"
              title="Revoke this invite"
              onClick={() => inviteRevoke(i.token).then(load)}
            >
              ×
            </button>
          </div>
        ))}
      <div className="field-row" style={{ marginTop: 6 }}>
        <input
          className="input"
          list="invite-roster"
          placeholder="Name (pick from this week's plan or type)"
          value={who}
          onChange={(e) => setWho(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <datalist id="invite-roster">
          {roster.map((m) => (
            <option key={m.id} value={m.name} />
          ))}
        </datalist>
        {/* Only when the name isn't on the plan: the plan's position wins, so
            offering a role field for a rostered person would just be ignored. */}
        {who.trim() && !roster.some((m) => m.name.toLowerCase() === who.trim().toLowerCase()) && (
          <>
            <input
              className="input"
              list="invite-roles"
              placeholder="Role (optional)"
              value={typedRole}
              onChange={(e) => setTypedRole(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create()}
              style={{ maxWidth: 180 }}
            />
            <datalist id="invite-roles">
              {roleSuggestions.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </>
        )}
        <button className="btn small primary" disabled={!who.trim()} onClick={create}>
          Invite
        </button>
      </div>
      <span className="hint">
        The link signs them in, fills their name and role, and skips approval —
        they only pick a PIN. Links die after one use or 7 days.
      </span>
    </div>
  );
}

/**
 * One crew member, with an inline editor for the three things an admin fixes
 * by hand: the display name (a typo at signup), a nickname (what people
 * actually call them — also unlocks their PIN), and WHICH Planning Center
 * person this account is. Choosing a PCO person pins the link so the weekly
 * auto-match can never undo the fix.
 */
function CrewRow({ u }: { u: CrewUser }) {
  const pco = usePco();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(u.name);
  const [nick, setNick] = useState(u.nickname ?? "");
  const [link, setLink] = useState(u.pco_name ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // Names on this week's plan (deduped) — the usual fix is "pick the right
  // person", not "type a spelling". Free text still works for someone not
  // scheduled this week.
  const planNames = Array.from(
    new Set(pco.team.filter((m) => !isDeclined(m.status)).map((m) => m.name.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));
  const linkIsCustom = !!link && !planNames.includes(link);

  const open = () => {
    setName(u.name);
    setNick(u.nickname ?? "");
    setLink(u.pco_name ?? "");
    setErr("");
    setEditing(true);
  };
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const patch: { name?: string; nickname?: string; pco_name?: string } = {};
      if (name.trim() !== u.name) patch.name = name.trim();
      if (nick.trim() !== (u.nickname ?? "")) patch.nickname = nick.trim();
      if (link.trim() !== (u.pco_name ?? "")) patch.pco_name = link.trim();
      if (Object.keys(patch).length) await identityUpdateProfile(u.id, patch);
      setEditing(false);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`crew-row-wrap ${editing ? "editing" : ""}`}>
      <div className="field-row crew-row">
        <span className={`chip ${u.approved ? "online" : ""}`}>
          {u.approved ? "approved" : "pending"}
        </span>
        <span className="crew-name">
          {u.name}
          {u.nickname && <span className="crew-nick">“{u.nickname}”</span>}
        </span>
        {/* Read-only: the position comes from THIS WEEK'S Planning Center
            plan, matched through the PCO link below. */}
        <span
          className={`crew-role-view ${u.role ? "" : "muted"}`}
          title="From this week's Planning Center plan — change it in PCO"
        >
          {u.role || "not on this week's plan"}
        </span>
        {(u.perms?.length ?? 0) > 0 && (
          <span className="crew-perms" title="Grants beyond viewing">
            {u.perms!.map((p) => (
              <span key={p} className="chip">{PERMS.find((x) => x.id === p)?.label ?? p}</span>
            ))}
          </span>
        )}
        <span
          className={`crew-pco ${u.pco_name ? "" : "muted"}`}
          title={u.pco_pinned ? "Linked by hand — the auto-match won't change it" : "Auto-matched to Planning Center"}
        >
          {u.pco_name ? `PCO: ${u.pco_name}${u.pco_pinned ? " 📌" : ""}` : "PCO: not linked"}
        </span>
        <span className="muted small">
          {u.last_seen_ms
            ? `seen ${new Date(u.last_seen_ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
            : "never signed in"}
        </span>
        <button className="btn small ghost" onClick={editing ? () => setEditing(false) : open}>
          {editing ? "Cancel" : "Edit"}
        </button>
        <button
          className={`btn small ${u.approved ? "ghost" : "primary"}`}
          onClick={() => identityApprove(u.id, !u.approved).catch(() => {})}
        >
          {u.approved ? "Revoke" : "Approve"}
        </button>
        <button className="btn small ghost" onClick={() => identityRemove(u.id).catch(() => {})}>
          Remove
        </button>
      </div>
      {editing && (
        <div className="crew-edit">
          <label className="field">
            <span>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            <span className="hint">What they signed up as. Fixing a typo here keeps their PIN.</span>
          </label>
          <label className="field">
            <span>Nickname</span>
            <input className="input" placeholder="e.g. Zach" value={nick} onChange={(e) => setNick(e.target.value)} />
            <span className="hint">Shown alongside their name; also unlocks their PIN.</span>
          </label>
          <div className="field wide">
            <span>
              Permissions{" "}
              <button className="link-btn" onClick={() => openHelp("crew-permissions")}>what each one unlocks</button>
            </span>
            <span className="hint">
              What this person may do from a phone signed in with the crew password. No ticks = a viewer.
              Only the admin password can change these. Saved as you tick.
            </span>
            <div className="perm-grid">
              {PERMS.map((p) => {
                const on = (u.perms ?? []).includes(p.id);
                return (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...(u.perms ?? []), p.id]
                          : (u.perms ?? []).filter((x) => x !== p.id);
                        identitySetPerms(u.id, next).catch(() => {});
                      }}
                    />
                    <span>
                      {p.label}
                      <span>{p.blurb}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <label className="field">
            <span>Planning Center person</span>
            <select
              className="input"
              value={linkIsCustom ? "__custom" : link}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__custom") setLink(link || " ");
                else setLink(v);
              }}
            >
              <option value="">Not linked (let ProDeck auto-match)</option>
              {planNames.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
              <option value="__custom">Someone not on this week's plan…</option>
            </select>
            {linkIsCustom && (
              <input
                className="input"
                placeholder="Exact name as it appears in Planning Center"
                value={link.trim()}
                onChange={(e) => setLink(e.target.value || " ")}
              />
            )}
            <span className="hint">
              Which PCO person this account is. Picking one pins the link — the weekly
              auto-match will never change it. Their position, call time and checklists follow this.
            </span>
          </label>
          {err && <p className="error small">{err}</p>}
          <div className="crew-edit-actions">
            <button className="btn small ghost" onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn small primary" disabled={busy || !name.trim()} onClick={save}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "?" on a card head → the matching section of the Adopter's Guide (bundled offline copy on the desktop; the published copy on the web). */
function HelpLink({ section }: { section: string }) {
  return (
    <button
      className="help-link"
      title="Help for this"
      aria-label="Help"
      onClick={(e) => {
        // Open the in-app Help topic for THIS card. The card is found from the
        // button's position rather than a prop, so no card has to be told
        // which topic it is; the anchor→topic map lives in help/nav.ts. Cards
        // without a topic fall back to the guide section, as before.
        const anchor = e.currentTarget.closest(".card-head")?.querySelector("h3[id]")?.id ?? "";
        const topic = ANCHOR_TOPIC[anchor];
        if (topic) return openHelp(topic);
        if (IS_WEB) window.open(`${DOCS_URL}#${section}`, "_blank", "noopener");
        else helpOpen(section).catch(() => window.open(`${DOCS_URL}#${section}`, "_blank", "noopener"));
      }}
    >
      ?
    </button>
  );
}

/**
 * Reliability: the two things a booth computer must do unattended — relaunch after
 * a crash / start at login, and never fall asleep. The DMG install used to get
 * neither; both are now switches here.
 */
function ReliabilityCard() {
  const [st, setSt] = useState<KeepaliveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => keepaliveStatus().then(setSt).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const run = async (f: () => Promise<KeepaliveStatus | void>, ok: string) => {
    setBusy(true);
    setMsg("");
    try {
      const r = await f();
      if (r) setSt(r as KeepaliveStatus);
      else await load();
      setMsg(ok);
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy(false);
    }
  };
  const on = !!st?.installed && !!st?.matchesCurrent;
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-reliability">Reliability</h3>
        <HelpLink section="phase1" />
        <span className={`chip ${on ? "online" : ""}`}>{on ? (st?.supervises === false ? "starts at login" : st?.underLaunchd ? "watchdog running" : "watchdog armed") : "not set up"}</span>
      </div>
      <p className="muted small">
        A booth computer has to run unattended. These two switches are what keep ProDeck
        up through a crash, a reboot, or a machine that wants to nap.
      </p>
      <div className="rel-rows">
        <div className="rel-row">
          <div>
            <strong>{st?.supervises === false ? "Start ProDeck at login" : "Keep ProDeck running"}</strong>
            <span className="muted small">
              {st === null
                ? "Checking…"
                : on
                  ? st.supervises === false
                    ? "On — ProDeck opens automatically when you sign in. (On Windows it can't also relaunch itself after a crash.)"
                    : st.underLaunchd
                      ? "On — starts at login and relaunches within ~10 s of any crash. Running under the watchdog now."
                      : "On — starts at login and relaunches after a crash. This session isn't under it yet."
                  : st.installed
                    ? `The watchdog points at a different copy of ProDeck (${st.program}). Update it to this one.`
                    : st.inApplications
                      ? "Off — if ProDeck crashes or the computer restarts, it stays down until someone opens it."
                      : st.installHint ?? "Move ProDeck to your Applications folder first — the watchdog needs a permanent path."}
            </span>
          </div>
          <div className="rel-actions">
            {st && !on && (
              <button className="btn small primary" disabled={busy || !st.inApplications} onClick={() => run(keepaliveInstall, "Watchdog on.")}>
                {st.installed ? "Update to this copy" : "Turn on"}
              </button>
            )}
            {st && on && !st.underLaunchd && st.supervises !== false && (
              <button className="btn small" disabled={busy} title="Restarts ProDeck once so the watchdog owns it from now on" onClick={() => run(keepaliveRelaunch, "Relaunching…")}>
                Relaunch under the watchdog
              </button>
            )}
            {st && st.installed && (
              <button className="btn small ghost" disabled={busy} onClick={() => run(keepaliveUninstall, "Watchdog off.")}>
                Turn off
              </button>
            )}
          </div>
        </div>
        <div className="rel-row">
          <div>
            <strong>Keep this computer awake while ProDeck is open</strong>
            <span className="muted small">Prevents idle and system sleep for as long as ProDeck runs (the display may still dim). Nothing is left behind when ProDeck quits.</span>
          </div>
          <div className="rel-actions">
            <label className="field check" style={{ margin: 0 }}>
              <input type="checkbox" checked={!!st?.keepAwake} disabled={busy || st === null} onChange={(e) => run(() => keepAwakeSet(e.target.checked), e.target.checked ? "Sleep guard on." : "Sleep guard off.")} />
              <span>{st?.keepAwake ? "On" : "Off"}</span>
            </label>
          </div>
        </div>
      </div>
      {msg && <p className="hint">{msg}</p>}
      <p className="hint">
        {st?.supervises === false
          ? "Quitting stays quit — reopen ProDeck to restart it."
          : "A deliberate Quit stays quit — the watchdog only relaunches crashes. To restart on purpose, just open ProDeck again."}
      </p>
    </section>
  );
}

/** Kiosk screens: a ready-made URL + QR for an office TV, lobby screen, or switcher PC. */
function KioskCard({ form }: { form: Settings }) {
  const [dashes, setDashes] = useState<{ name: string }[]>([]);
  const [name, setName] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    loadDashList()
      .then((ds: any) => {
        const list = ((ds ?? []) as { name: string }[]).filter((d) => d?.name);
        setDashes(list);
        if (!name && list[0]) setName(list[0].name);
      })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const f = form as any;
  const token = f.web_member_password || "";
  const lan = useLanAddress();
  const base = lanBaseUrl(secureBase(f), lan, f.device_name, f.web_port);
  const ipBase = secureBase(f) ? null : ipBaseUrl(lan, f.web_port);
  const q = name && token ? `/?kiosk=${encodeURIComponent(name)}&token=${encodeURIComponent(token)}` : "";
  const url = q ? `${base}${q}` : "";
  const ipUrl = q && ipBase ? `${ipBase}${q}` : "";
  useEffect(() => {
    if (!url) return setQr("");
    QRCode.toDataURL(url, { margin: 1, width: 180 }).then(setQr).catch(() => setQr(""));
  }, [url]);
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-kiosk">Kiosk screens</h3>
        <HelpLink section="phase1" />
      </div>
      <p className="muted small">
        Put a dashboard on an office TV, lobby screen, or the switcher PC: pick the dashboard,
        open the link on that device, and it boots straight into it — no sign-in screen.
      </p>
      {!f.web_enabled ? (
        <p className="hint">Turn on <strong>Browser Access</strong> above first — kiosks connect through it.</p>
      ) : !token ? (
        <p className="hint">Set a <strong>member password</strong> in Browser Access — kiosk links use it.</p>
      ) : (
        <div className="kiosk-wrap">
          <div className="kiosk-side">
            <label className="field">
              <span>Dashboard</span>
              <select className="input" value={name} onChange={(e) => setName(e.target.value)}>
                {dashes.map((d) => (
                  <option key={d.name} value={d.name}>{d.name}</option>
                ))}
              </select>
            </label>
            <code className="kiosk-url">{url}</code>
            <div className="kiosk-actions">
              <button className="btn small" onClick={() => { navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
                {copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
            {ipUrl && (
              <p className="muted small">
                Not opening on a TV or Windows PC? Some can't find names ending in .local. Use this address instead:{" "}
                <code className="kiosk-url">{ipUrl}</code>{" "}
                <button className="link-btn" onClick={() => navigator.clipboard.writeText(ipUrl).catch(() => {})}>Copy</button>
              </p>
            )}
            <ol className="kiosk-steps muted small">
              <li><strong>Mac:</strong> open the link in Safari or Chrome, go full screen (⌃⌘F), and add it to Login Items so it comes back after a restart.</li>
              <li><strong>Windows PC:</strong> a shortcut to <code>chrome.exe --kiosk "&lt;link&gt;"</code> in the Startup folder.</li>
              <li><strong>iPad:</strong> open the link, Share → Add to Home Screen, then Settings → Accessibility → Guided Access to lock it.</li>
            </ol>
            <p className="hint">The link carries the member password. Rotating that password (Browser Access) invalidates every kiosk link at once — update the shortcuts when you do.</p>
          </div>
          {qr && <img src={qr} alt="Kiosk link" className="kiosk-qr" />}
        </div>
      )}
    </section>
  );
}

/**
 * TV screens: a Fire TV or Android TV stick running the ProDeck Display app
 * shows a code; it appears here, someone picks what it should show, and the
 * TV opens it full screen from then on (tv.rs). No typing links on a remote.
 */
function TvScreensCard({ form }: { form: Settings }) {
  const f = form as any;
  const lan = useLanAddress();
  // Downloader on a Fire TV is happiest with a plain address it can type.
  const appUrl = `${(ipBaseUrl(lan, f.web_port) ?? lanBaseUrl(secureBase(f), lan, f.device_name, f.web_port)).replace(/^https?:\/\//, "")}/tv.apk`;
  const [pending, setPending] = useState<TvPending[]>([]);
  const [dashes, setDashes] = useState<{ name: string }[]>([]);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  // Many TVs crop the picture's edges (overscan); a small margin keeps every
  // tile on screen. On by default: a margin costs little, a cut-off tile a lot.
  const [safe, setSafe] = useState(true);
  useEffect(() => {
    let alive = true;
    const load = () => tvPending().then((p) => alive && setPending(p)).catch(() => {});
    load();
    const iv = setInterval(load, 3000);
    const un = on<TvPending[]>("tv:pending", (p) => alive && p && setPending(p));
    loadDashList()
      .then((ds: any) => alive && setDashes(((ds ?? []) as { name: string }[]).filter((d) => d?.name)))
      .catch(() => {});
    return () => {
      alive = false;
      clearInterval(iv);
      un.then((x) => x());
    };
  }, []);
  const choice = (code: string) => target[code] ?? dashes[0]?.name ?? "";
  // TVs already paired: each checks in about once a minute.
  const [screens, setScreens] = useState<TvScreen[]>([]);
  const [showOn, setShowOn] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    const load = () => tvScreens().then((l) => alive && setScreens(l)).catch(() => {});
    load();
    const iv = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);
  const outdated = screens.filter((s) => s.online && s.outdated && !s.updateAsked);
  const ask = (id: string, label: string) =>
    tvUpdate(id)
      .then((n) => setMsg(n ? `Asked ${label} to update. Someone presses Update on the TV's remote, then opens ProDeck Display again.` : "Nothing to update."))
      .then(() => tvScreens().then(setScreens))
      .catch((e) => setMsg(String(e)));
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-tv">TV screens</h3>
        <HelpLink section="phase1" />
      </div>
      <p className="muted small">
        Put a dashboard on a TV with a Fire TV Stick or an Android TV box. Install the ProDeck Display app on it and open
        it: the TV shows a code, which appears here. Check the code matches, choose what the TV should show, and press
        <strong> Send to TV</strong>. From then on it opens that dashboard by itself.
      </p>
      {f.web_enabled && (
        <ol className="kiosk-steps muted small">
          <li><strong>Once per Fire TV:</strong> Settings, My Fire TV, About: click the device name seven times. Then Developer Options, Install unknown apps: allow Downloader.</li>
          <li>Install <strong>Downloader</strong> from the Fire TV app store, open it and type <code className="kiosk-url">{appUrl}</code></li>
          <li>Install and open <strong>ProDeck Display</strong>. Its code appears below within a few seconds.</li>
        </ol>
      )}
      {screens.length > 0 && (
        <>
          <div className="field-row" style={{ alignItems: "center", gap: 8 }}>
            <strong className="small">Your TVs</strong>
            {outdated.length > 1 && (
              <button type="button" className="btn small primary" onClick={() => ask("all", `${outdated.length} TVs`)}>
                Update all ({outdated.length})
              </button>
            )}
          </div>
          <ul className="tv-pending">
            {screens.map((s) => {
              const st = tvStatus(s);
              const pick = showOn[s.id] ?? s.showing;
              return (
                <li key={s.id}>
                  <span className="tv-name">
                    {s.name} <span className="muted small">{s.showing || "nothing yet"}</span>
                    <span className={`hint ${st.tone === "warn" ? "warn" : ""}`} style={{ display: "block" }}>{st.text}</span>
                  </span>
                  <select className="input small" aria-label={`What ${s.name} shows`} value={pick} disabled={!s.online}
                    onChange={(e) => setShowOn((m) => ({ ...m, [s.id]: e.target.value }))}>
                    {!dashes.some((d) => d.name === pick) && <option value={pick}>{pick || "Choose"}</option>}
                    {dashes.map((d) => (
                      <option key={d.name} value={d.name}>{d.name}</option>
                    ))}
                    {f.atem_enabled && <option value="tally:all">Camera tally board</option>}
                  </select>
                  <button type="button" className="btn small" disabled={!s.online || !pick || pick === s.showing}
                    onClick={() =>
                      tvShow(s.id, pick, safe)
                        .then(() => setMsg(`${s.name} switches within a minute.`))
                        .catch((e) => setMsg(String(e)))
                    }>
                    Show
                  </button>
                  {s.online && s.outdated && !s.updateAsked && (
                    <button type="button" className="btn small primary" onClick={() => ask(s.id, s.name)}>
                      Update
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {!f.web_enabled ? (
        <p className="hint">Turn on <strong>Browser Access</strong> above first. TV screens connect through it.</p>
      ) : !f.web_member_password ? (
        <p className="hint">Set a <strong>member password</strong> in Browser Access. TV screens use it, like kiosk links.</p>
      ) : pending.length === 0 ? (
        <p className="muted small">No TVs waiting. Open ProDeck Display on the TV and its code shows up here.</p>
      ) : (
        <ul className="tv-pending">
          {pending.map((p) => (
            <li key={p.code}>
              <span className="tv-code" aria-label={`Code ${p.code.split("").join(" ")}`}>{p.code}</span>
              <span className="tv-name">
                {p.name} <span className="muted small">{p.ip.replace(/^cf:/, "")}</span>
              </span>
              <select className="input small" aria-label={`What ${p.name} should show`} value={choice(p.code)}
                onChange={(e) => setTarget((t) => ({ ...t, [p.code]: e.target.value }))}>
                {dashes.map((d) => (
                  <option key={d.name} value={d.name}>{d.name}</option>
                ))}
                {f.atem_enabled && <option value="tally:all">Camera tally board</option>}
              </select>
              <button type="button" className="btn small primary" disabled={!choice(p.code)}
                onClick={() =>
                  tvApprove(p.code, choice(p.code), safe)
                    .then(() => setMsg(`Sent to ${p.name}. It opens in a moment.`))
                    .then(() => tvPending().then(setPending))
                    .catch((e) => setMsg(String(e)))
                }>
                Send to TV
              </button>
              <button type="button" className="btn small ghost" onClick={() => tvDismiss(p.code).then(() => tvPending().then(setPending))}>
                Not mine
              </button>
            </li>
          ))}
        </ul>
      )}
      {(pending.length > 0 || screens.length > 0) && (
        <label className="field check">
          <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} />
          <span>Leave a margin round the edges, for TVs that crop the picture</span>
        </label>
      )}
      {msg && <p className="hint">{msg}</p>}
      <p className="muted small">
        <strong>Service audio on a TV:</strong> turn on <strong>Room audio</strong> for that dashboard (in its top bar while
        editing). Every TV and kiosk showing it then plays what ProDeck hears (Settings, Audio input), and the TV remote sets
        the volume. To change what a TV shows, use <strong>Show</strong> above, or press <strong>Menu</strong> (or the centre button) on its remote and choose there.
      </p>
      <p className="muted small">
        <strong>Updating the TV app:</strong> when a new ProDeck Display comes with an update, press <strong>Update</strong> next to a
        TV (or Update all). The TV downloads it and asks; someone presses <strong>Update</strong> on its remote, then opens
        ProDeck Display again. Nothing is uninstalled and the TV keeps its screen. The first time, the TV asks to allow
        installing apps for ProDeck Display. TVs set up before version 0.9.115 don't appear in this list: install the new app
        over the top once with Downloader, and they update from here after that.
      </p>
      <p className="hint">A TV gets the member password, like a kiosk link. Changing that password disconnects every TV; open ProDeck Display on each to pair it again.</p>
    </section>
  );
}

/**
 * Camera tally: a link and QR code per camera for a phone or tablet mounted on
 * it (pages/Tally.tsx). Same member password as kiosk links, so no sign-in.
 */
function TallyCard({ form, atem }: { form: Settings; atem: AtemSnapshot | null }) {
  const f = form as any;
  const token = f.web_member_password || "";
  const lan = useLanAddress();
  const base = lanBaseUrl(secureBase(f), lan, f.device_name, f.web_port);
  const ipBase = secureBase(f) ? null : ipBaseUrl(lan, f.web_port);
  const sources = tallySources(atem);
  const [pick, setPick] = useState<number | null>(null);
  const [preview, setPreview] = useState(true);
  const [dim, setDim] = useState(false);
  const [view, setView] = useState<TallyView>("light");
  // The board's cameras; null = every named camera.
  const [boardCams, setBoardCams] = useState<number[] | null>(null);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const cam = sources.find((s) => s.id === pick) ?? sources[0] ?? null;
  const board = view === "board";
  const q = token && (board || cam) ? tallyQuery(board ? null : cam!.id, token, { preview, dim, view, cams: boardCams ?? undefined }) : "";
  const url = q ? `${base}${q}` : "";
  const ipUrl = q && ipBase ? `${ipBase}${q}` : "";
  useEffect(() => {
    if (!url) return setQr("");
    QRCode.toDataURL(url, { margin: 1, width: 180 }).then(setQr).catch(() => setQr(""));
  }, [url]);
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-tally">Camera tally</h3>
        <HelpLink section="features" />
      </div>
      <p className="muted small">
        Turn an old phone or tablet into a tally light. Mounted on a camera, it goes red when that camera is on
        air and green when it's on Preview, using the switcher's own tally (keys and transitions included). If it
        loses ProDeck or the switcher it shows amber stripes and NO TALLY, never a dark screen that looks safe.
      </p>
      {!f.web_enabled ? (
        <p className="hint">Turn on <strong>Browser Access</strong> first. Tally screens connect through it.</p>
      ) : !token ? (
        <p className="hint">Set a <strong>member password</strong> in Browser Access. Tally links use it.</p>
      ) : !atem?.connected && sources.length === 0 ? (
        <p className="hint">Connect the switcher above first, so ProDeck knows its cameras.</p>
      ) : (
        <div className="kiosk-wrap">
          <div className="kiosk-side">
            <label className="field">
              <span>View</span>
              <select className="input" value={view} onChange={(e) => setView(e.target.value as TallyView)}>
                <option value="light">Tally light: one camera, the whole screen red or green</option>
                <option value="operator">Operator: one camera, plus what's live and next</option>
                <option value="board">All cameras: which one is live and which is next</option>
              </select>
            </label>
            {board && (
              <fieldset className="field tally-cams">
                <legend>Cameras on the board <span className="muted">(none ticked = every named input)</span></legend>
                {sources.map((s) => {
                  const on = boardCams ? boardCams.includes(s.id) : false;
                  return (
                    <label key={s.id} className="field check">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const cur = boardCams ?? [];
                          const next = on ? cur.filter((x) => x !== s.id) : [...cur, s.id];
                          setBoardCams(next.length ? next : null);
                        }}
                      />
                      <span>{s.name || s.short}</span>
                    </label>
                  );
                })}
              </fieldset>
            )}
            {!board && (
              <label className="field">
                <span>Camera</span>
                <select className="input" value={cam?.id ?? ""} onChange={(e) => setPick(Number(e.target.value))}>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>{s.name || s.short} ({s.id})</option>
                  ))}
                </select>
              </label>
            )}
            {!board && (
              <label className="field check">
                <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
                <span>Green when it's next (on Preview)</span>
              </label>
            )}
            {!board && (
              <label className="field check">
                <input type="checkbox" checked={dim} onChange={(e) => setDim(e.target.checked)} />
                <span>Black when off air, so the screen doesn't glow on stage</span>
              </label>
            )}
            <code className="kiosk-url">{url}</code>
            <div className="kiosk-actions">
              <button className="btn small" onClick={() => { navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            {ipUrl && (
              <p className="muted small">
                If a device can't find names ending in .local, use this address instead:{" "}
                <code className="kiosk-url">{ipUrl}</code>{" "}
                <button className="link-btn" onClick={() => navigator.clipboard.writeText(ipUrl).catch(() => {})}>Copy</button>
              </p>
            )}
            <ol className="kiosk-steps muted small">
              <li><strong>iPhone or iPad:</strong> scan the code, Share, Add to Home Screen, open it from there. In Settings set Auto-Lock to Never, and use Guided Access (Accessibility) to lock it to the tally.</li>
              <li><strong>Android:</strong> scan the code in Chrome, menu, Add to Home screen. Pin the screen (Security, App pinning) and set the screen timeout to the longest.</li>
              <li>Keep it on the church wifi and plugged in. It reconnects by itself and updates itself when ProDeck does. Tap the screen to see which camera it is or to change it.</li>
            </ol>
            {f.comms_enabled && !board && (
              <div className="muted small">
                <p style={{ margin: "8px 0 4px" }}>
                  <strong>Camera station with comms.</strong> With Comms on, this tally has a Join comms button and
                  shows up on comms as <strong>{cam?.name || cam?.short || "the camera"}</strong>, with Talk or Mute in
                  the corner. Whoever is on that camera this week uses it, no sign-in needed. Once joined, it rejoins
                  by itself (muted) whenever it reopens.
                </p>
                <ul style={{ margin: 0 }}>
                  <li>Plug a headset into the iPad (wired or Bluetooth) so the operator hears comms and the room doesn't.</li>
                  <li>Tap the tally once after setting it up and choose Join comms, then allow the microphone.</li>
                  {!secureBase(f) && (
                    <li>
                      <strong>Claim a secure local address first</strong> (Settings, Crew &amp; screens). This code opens
                      the plain local address, and iPads only allow the microphone on a secure (https) one.
                    </li>
                  )}
                </ul>
              </div>
            )}
            <p className="hint">The link carries the member password. Changing that password stops every tally link, so rescan them when you do.</p>
          </div>
          {qr && <img src={qr} alt={board ? "Tally board link" : `Tally link for ${cam?.name ?? "the camera"}`} className="kiosk-qr" />}
        </div>
      )}
    </section>
  );
}

/** Backup & restore: one file with everything, for a new Mac or a dead one. */
function BackupCard() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [needRestart, setNeedRestart] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const doExport = async () => {
    setBusy(true); setMsg("");
    try {
      const path = await backupExport();
      setMsg(`Saved ${path} — it's selected in Finder. Copy it somewhere that leaves the building.`);
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const ok = await askConfirm(
      `Restore from "${file.name}"? This replaces this Mac's settings, dashboards, crew, checklists and reports with the backup's. Current files are kept as .pre-restore copies. ProDeck restarts afterwards.`,
      "Restore",
    );
    if (!ok) return;
    setBusy(true); setMsg("");
    try {
      const text = await file.text();
      const r = await backupImport(text);
      // Relaunch immediately, not on an optional button.
      //
      // The confirm above PROMISES a restart, and the restore is only half
      // done without one: the running app still holds all its pre-restore
      // state in memory — the settings mutex, the crew roster, check-ins, the
      // tracking autosave that fires every four seconds — and the first thing
      // any of them writes puts the old data straight back over what was just
      // restored. Someone reading "Restored 13 files" and carrying on would
      // silently lose the restore, and a second attempt would then overwrite
      // the .pre-restore copies with the clobbered versions.
      setMsg(`Restored ${r.restored.length} files. Restarting…`);
      setNeedRestart(true);
      setTimeout(() => {
        relaunch().catch(() =>
          // Relaunch isn't possible on every platform (Windows says so
          // outright). Leave the button and say plainly that it matters.
          setMsg(
            `Restored ${r.restored.length} files. Quit and reopen ProDeck now — until you do, ` +
              `the running app will write its old data back over the restore.`,
          ),
        );
      }, 1200);
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
  };
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-backup">Backup &amp; restore</h3>
        <HelpLink section="care" />
      </div>
      <p className="muted small">
        One file holds everything ProDeck knows: settings, dashboards, crew accounts, checklists,
        schedules, reports. Use it to move to a new Mac or to recover this one.
      </p>
      <div className="rel-actions" style={{ justifyContent: "flex-start", gap: 8 }}>
        <button className="btn small primary" disabled={busy} onClick={doExport}>Back up now</button>
        <button className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>Restore from a backup…</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onFile} />
        {needRestart && (
          <button className="btn small primary" onClick={() => relaunch().catch(() => {})}>
            Restart ProDeck
          </button>
        )}
      </div>
      {msg && <p className="hint">{msg}</p>}
      <p className="hint"><strong>The backup contains your passwords and API keys</strong> (that's what makes it a full restore). Keep it like a password: a drive in a safe, or an encrypted cloud folder — not email.</p>
    </section>
  );
}

/**
 * Walk-in music: which app on this computer ProDeck controls, what Start
 * walk-in plays, and the automatic fade as each service starts.
 */
function WalkInCard({ form, set }: { form: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const mac = /Mac/.test(navigator.userAgent);
  const appName = form.music_app === "spotify" ? "Spotify" : form.music_app === "music" ? "Music" : "the music app";
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-music">Walk-in music</h3>
        <span className={`chip ${form.music_app ? "online" : ""}`}>{form.music_app ? appName : "off"}</span>
      </div>
      <p className="muted small">
        Control the music playing on this computer from any dashboard or crew phone, and fade it out by itself so it's
        silent as the service starts. Works with the Spotify app or Apple's Music app, signed in as usual; there's no
        Spotify account to connect. Add the Walk-in Music tile to a dashboard.
      </p>
      {!mac && <p className="error small">Walk-in music needs a Mac for now.</p>}
      <div className="settings-grid">
        <label className="field">
          <span>App</span>
          <select className="input" id="set-music-app" value={form.music_app ?? ""} onChange={(e) => set("music_app", e.target.value)}>
            <option value="">Off</option>
            <option value="spotify">Spotify</option>
            <option value="music">Music (Apple)</option>
          </select>
        </label>
        <label className="field wide">
          <span>{form.music_app === "music" ? "Playlist name for Start walk-in" : "Spotify link for Start walk-in"}</span>
          <input
            className="input"
            id="set-music-playlist"
            placeholder={form.music_app === "music" ? "Sunday walk-in" : "https://open.spotify.com/playlist/… (Share, Copy link)"}
            value={form.music_playlist ?? ""}
            onChange={(e) => set("music_playlist", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Walk-in volume (0 to 100)</span>
          <input
            className="input"
            id="set-music-volume"
            type="number"
            min={0}
            max={100}
            value={form.music_volume ?? 60}
            onChange={(e) => set("music_volume", Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
          />
        </label>
        <label className="field check">
          <input type="checkbox" id="set-music-autofade" checked={form.music_auto_fade !== false} onChange={(e) => set("music_auto_fade", e.target.checked)} />
          <span>Fade out by itself before each service starts</span>
        </label>
        <label className="field">
          <span>Fade length (seconds)</span>
          <input
            className="input"
            id="set-music-fade"
            type="number"
            min={3}
            max={120}
            value={form.music_fade_secs ?? 15}
            onChange={(e) => set("music_fade_secs", Math.max(3, Math.min(120, parseInt(e.target.value) || 15)))}
          />
        </label>
        <label className="field">
          <span>Silent this many minutes before the service</span>
          <input
            className="input"
            id="set-music-fade-lead"
            type="number"
            min={0}
            max={30}
            step={0.5}
            value={(form.music_fade_lead_secs ?? 0) / 60}
            onChange={(e) => set("music_fade_lead_secs", Math.round(Math.max(0, Math.min(30, parseFloat(e.target.value) || 0)) * 60))}
          />
        </label>
      </div>
      <p className="hint">
        The first time, macOS asks whether ProDeck may control {appName}: choose Allow. The fade follows the service
        times in Planning Center. If your countdown has its own audio near the end, set how many minutes before the
        service the music should already be silent. Playing music in church needs the right licence: Spotify's and Apple's own terms are
        for personal listening, so check your church's licensing before using them for walk-in music.
      </p>
    </section>
  );
}

/**
 * Church Online Platform: the church's ChOP address (for the live/next service)
 * and, optionally, webhooks through White Oak's relay for attendance, chat
 * activity, prayer requests and salvation responses (see lib/chop).
 */
function ChopCard({
  form,
  set,
  crew,
}: {
  form: Settings;
  set: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  crew: CrewUser[] | null;
}) {
  const chop = useChop();
  const [test, setTest] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const host = chopHost(form.chop_domain ?? "");
  const connected = !!form.chop_inbox && !!form.chop_inbox_token;

  // Saved straight away: the relay has made the inbox, so the booth must keep
  // its token even if nobody presses Save.
  const persist = async (patch: Partial<Settings>) => {
    const s = await getSettings();
    await updateSettings({ ...s, ...patch });
    for (const [k, v] of Object.entries(patch)) set(k as keyof Settings, v as never);
  };

  const check = async () => {
    setTest("Checking…");
    try {
      const svc = await fetchCurrentService(host);
      setTest(
        svc
          ? `Found it. ${svc.title}, ${new Date(svc.start).toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}.`
          : "Found it, but nothing is scheduled yet.",
      );
    } catch (e) {
      setTest(e instanceof Error ? e.message : String(e));
    }
  };

  const connect = async () => {
    setBusy(true);
    setMsg("");
    try {
      const { inbox, token } = await createInbox();
      await persist({ chop_inbox: inbox, chop_inbox_token: token, chop_domain: host });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const saveSecret = async () => {
    setBusy(true);
    setMsg("");
    try {
      await setInboxSecret(form.chop_inbox, form.chop_inbox_token, secret);
      setSecret("");
      setMsg("Saved. New activity will show within a few seconds of Church Online sending it.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!(await askConfirm("Disconnect Church Online webhooks? Delete the webhook in Church Online's admin too."))) return;
    setBusy(true);
    try {
      await deleteInbox(form.chop_inbox, form.chop_inbox_token).catch(() => {});
      await persist({ chop_inbox: "", chop_inbox_token: "" });
      setMsg("Disconnected.");
    } finally {
      setBusy(false);
    }
  };

  const hooks = chop?.webhooks;
  const ago = (ms: number) => {
    const m = Math.round((Date.now() - ms) / 60000);
    return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };
  const people = (crew ?? []).filter((u) => u.approved);
  const pageTo = form.chop_page_to ?? [];

  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-chop">Church Online</h3>
        <span className={`chip ${host ? "online" : ""}`}>{host ? (connected ? "service + webhooks" : "service") : "off"}</span>
      </div>
      <p className="muted small">
        Show your Church Online Platform service on the dashboards: when it starts, and whether it's live. Add the
        Church Online tile to a dashboard to see it.
      </p>
      <div className="settings-grid">
        <label className="field wide">
          <span>Your Church Online address</span>
          <div className="field-row">
            <input
              className="input"
              id="set-chop-domain"
              placeholder="yourchurch.online.church"
              value={form.chop_domain ?? ""}
              onChange={(e) => set("chop_domain", e.target.value)}
              onBlur={(e) => set("chop_domain", chopHost(e.target.value))}
            />
            <button className="btn small" disabled={!host} onClick={check}>Check</button>
          </div>
        </label>
      </div>
      {test && <p className="hint">{test}</p>}

      <h4 className="card-sub">Activity from Church Online (optional)</h4>
      <p className="muted small">
        With webhooks, the tile also counts who watched and chatted, and lists prayer requests and salvation responses
        as they happen, with names. Church Online doesn't share what people type, so chat and prayer text stay in
        Church Online. The activity passes through White Oak Media's relay, which keeps names (never email addresses)
        for three days.
      </p>
      {!connected ? (
        <button className="btn small primary" disabled={!host || busy} onClick={connect}>
          {busy ? "Setting up…" : "Set up webhooks"}
        </button>
      ) : (
        <>
          <ol className="guide-steps small">
            <li>
              In Church Online, open <strong>Admin, Integrations, Webhooks</strong> and press <strong>Add Webhook</strong>.
            </li>
            <li>
              Paste this as the URL:{" "}
              <code className="ob-join-url">{webhookUrl(form.chop_inbox)}</code>{" "}
              <button
                className="btn small"
                onClick={() => {
                  navigator.clipboard?.writeText(webhookUrl(form.chop_inbox)).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </li>
            <li>
              Tick <strong>attended</strong>, <strong>chatted</strong>, <strong>prayer requested</strong> and{" "}
              <strong>moment interacted</strong>, then save.
            </li>
            <li>
              Church Online shows the webhook's secret key. Paste it here so ProDeck can tell real activity from
              anything else:
              <div className="field-row" style={{ marginTop: 6 }}>
                <input
                  className="input"
                  id="set-chop-secret"
                  type="password"
                  autoComplete="off"
                  placeholder={hooks?.hasSecret ? "Saved. Paste a new one to replace it" : "Secret key"}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
                <button className="btn small primary" disabled={!secret.trim() || busy} onClick={saveSecret}>Save key</button>
              </div>
            </li>
          </ol>
          <p className="small">
            {hooks?.error ? (
              <span className="error">{hooks.error}</span>
            ) : hooks?.lastBadSignatureAt && hooks.lastBadSignatureAt > (hooks.lastEventAt || 0) ? (
              <span className="error">
                Church Online sent activity {ago(hooks.lastBadSignatureAt)}, but the secret key doesn't match. Paste the
                key again.
              </span>
            ) : hooks?.lastEventAt ? (
              <span>Last activity from Church Online {ago(hooks.lastEventAt)}.</span>
            ) : (
              <span className="muted">Waiting for the first activity from Church Online.</span>
            )}{" "}
            <button className="link-btn" disabled={busy} onClick={disconnect}>Disconnect</button>
          </p>

          <h4 className="card-sub">Page the prayer team</h4>
          <div className="settings-grid">
            <label className="field check">
              <input type="checkbox" id="set-chop-page-prayer" checked={form.chop_page_prayer !== false} onChange={(e) => set("chop_page_prayer", e.target.checked)} />
              <span>When someone asks for prayer</span>
            </label>
            <label className="field check">
              <input type="checkbox" id="set-chop-page-salvation" checked={form.chop_page_salvation !== false} onChange={(e) => set("chop_page_salvation", e.target.checked)} />
              <span>When someone responds to a salvation moment</span>
            </label>
          </div>
          {people.length === 0 ? (
            <p className="muted small">Pages go to crew phones. Approve some crew in Crew Members first.</p>
          ) : (
            <div className="chop-pick">
              {people.map((u) => (
                <label key={u.id} className="field check">
                  <input
                    type="checkbox"
                    id={`set-chop-to-${u.id}`}
                    checked={pageTo.includes(u.id)}
                    onChange={(e) => set("chop_page_to", e.target.checked ? [...pageTo, u.id] : pageTo.filter((x) => x !== u.id))}
                  />
                  <span>{u.nickname || u.name}{u.role ? <span className="muted"> · {u.role}</span> : null}</span>
                </label>
              ))}
            </div>
          )}
          <p className="muted small">Nobody ticked means no pages. Press Save to keep these.</p>
        </>
      )}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

/** Help & support: the guide, the private bug/feature form, diagnostics, crash reports. */
/** Settings, Help & support: a quiet way to say thanks (lib/tip.ts). */
function TipBox() {
  if (!showTips()) return null;
  return (
    <div className="tip-box">
      <div>
        <strong>Support ProDeck</strong>
        <p className="muted small" style={{ margin: "2px 0 0" }}>
          ProDeck is free for every church. If it saves your team time on Sundays, a donation helps White Oak Media keep
          building it.
        </p>
      </div>
      <button className="btn small" onClick={() => openExternal(tipUrl())}>
        Support ProDeck
      </button>
    </div>
  );
}

/** Settings, Help & support: White Oak Media's website builder, said once and quietly (lib/tip.ts). */
function StudioBox() {
  if (!showStudio()) return null;
  return (
    <div className="tip-box studio-box">
      <div>
        <strong>Church Studio, also from White Oak Media</strong>
        <p className="muted small" style={{ margin: "2px 0 0" }}>
          A new church website built from your current one in about two minutes, with visit planning, guest follow up and Planning Center built in. 14 days free.
        </p>
      </div>
      <button className="btn small" onClick={() => openExternal(studioUrl("settings"))}>
        Take a look
      </button>
    </div>
  );
}

function HelpCard() {
  const { subsystems } = useAlerts();
  const { settings, refreshSettings } = useProDeck();
  const [crashBusy, setCrashBusy] = useState(false);
  const [usageOn, setUsageOn] = useState(() => usageCountEnabled());
  const setCrash = async (on: boolean) => {
    setCrashBusy(true);
    try {
      const s = await getSettings();
      await updateSettings({ ...s, crash_reports: on });
      setCrashReportsEnabled(on);
      await refreshSettings();
    } catch (e) {
      setMsg(String(e));
    } finally {
      setCrashBusy(false);
    }
  };
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [log, setLog] = useState<string[] | null>(null);
  const client = () => ({
    lights: subsystems.map((s) => ({ key: s.key, state: s.state, detail: s.detail })),
    web: IS_WEB,
    url: IS_WEB ? location.origin : "desktop",
  });
  const copyBundle = async () => {
    setBusy(true); setMsg("");
    try {
      const b = await diagBundle(client());
      await navigator.clipboard.writeText(b);
      setMsg("Diagnostics copied (secrets redacted). Paste them into an email or a GitHub issue.");
      return b;
    } catch (e) { setMsg(String(e)); } finally { setBusy(false); }
    return "";
  };
  const report = async () => {
    const b = await copyBundle();
    if (!b) return;
    try {
      const j = JSON.parse(b);
      const sys = `ProDeck ${j?.prodeck?.version ?? "?"} · ${j?.system?.os ?? "Unknown OS"} ${j?.system?.version ?? "?"} (${j?.system?.arch ?? "?"})`;
      const title = summary.trim().split("\n")[0].slice(0, 80) || "Problem report";
      await diagOpenIssue(REPORT_REPO, title, summary.trim() || "(describe what happened)", sys);
      setMsg("A GitHub page opened with your report started. Paste the diagnostics (already on your clipboard) into the Diagnostics box, then Submit.");
    } catch (e) { setMsg(String(e)); }
  };
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-help">Help &amp; support</h3>
        <HelpLink section="honest" />
      </div>
      <TipBox />
      <StudioBox />
      <div className="rel-actions" style={{ justifyContent: "flex-start", gap: 8, marginBottom: 10 }}>
        <button className="btn small" onClick={() => helpOpen().catch(() => window.open(DOCS_URL, "_blank", "noopener"))}>Open the guide</button>
        <button className="btn small" onClick={openWhatsNew}>What's new</button>
        <button className="btn small" title="Fill every dashboard with a pretend Sunday. Writes nothing." onClick={() => setDemo(!IS_DEMO)}>
          {IS_DEMO ? "Exit demo mode" : "Try demo mode"}
        </button>
        <button className="btn small" onClick={() => window.open(`https://github.com/${REPORT_REPO}`, "_blank", "noopener")}>ProDeck on GitHub</button>
        <button className="btn small" disabled={busy} onClick={copyBundle}>Copy diagnostics</button>
        <button className="btn small ghost" onClick={() => (log ? setLog(null) : diagRecentLog(200).then(setLog).catch(() => setLog([])))}>{log ? "Hide log" : "Show recent log"}</button>
      </div>
      <div className="rel-actions" style={{ justifyContent: "flex-start", gap: 8 }}>
        <button className="btn small primary" onClick={() => openFeedback({ kind: "bug" })}>Report a bug</button>
        <button className="btn small primary" onClick={() => openFeedback({ kind: "feature" })}>Request a feature</button>
        <span className="muted small">Goes privately to White Oak Media, with diagnostics if you want (passwords and keys removed).</span>
      </div>
      {!IS_WEB && (
        <label className="field check" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            id="set-crash-reports"
            disabled={crashBusy || !settings}
            checked={settings?.crash_reports !== false}
            onChange={(e) => setCrash(e.target.checked)}
          />
          <span>
            Send crash reports. When something breaks, ProDeck tells White Oak Media what failed and where in the code,
            so it gets fixed. No names, plans, passwords or addresses are included.
          </span>
        </label>
      )}
      {!IS_WEB && (
        <label className="field check" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            id="set-usage-count"
            checked={usageOn}
            onChange={(e) => { setUsageCountEnabled(e.target.checked); setUsageOn(e.target.checked); }}
          />
          <span>
            Send an anonymous usage count. Once a day ProDeck tells White Oak Media that one copy is in use, with its
            version and whether it is a Mac or Windows. No church, names or addresses, so we know how many booths rely on it.
          </span>
        </label>
      )}
      <details className="muted small" style={{ marginTop: 10 }}>
        <summary>Rather post it publicly on GitHub?</summary>
        <label className="field wide" style={{ marginTop: 8 }}>
          <span>What happened?</span>
          <textarea className="input" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Live viewers shows 0 during the stream even though GA4 shows 40" />
        </label>
        <div className="rel-actions" style={{ justifyContent: "flex-start", gap: 8 }}>
          <button className="btn small" disabled={busy || !summary.trim()} onClick={report}>Report on GitHub</button>
          <span>Opens a pre-filled issue on GitHub, which anyone can read. Your diagnostics (passwords and keys removed) go on the clipboard to paste in, so check them first.</span>
        </div>
      </details>
      {msg && <p className="hint">{msg}</p>}
      {log && (
        <pre className="log-view">{log.length ? log.join("\n") : "(nothing logged yet this session)"}</pre>
      )}
    </section>
  );
}

/**
 * Stage feed (NDI). There was no settings card at all for this — the source is
 * chosen inside the Stage Feed widget's edit mode, which is discoverable only
 * if you already know it exists ("I don't see the settings to add the NDI
 * feed"). This card is where people look: it proves NDI is working by naming
 * what it can see, then points at the one place the choice is actually made.
 */
function NdiCard() {
  const [sources, setSources] = useState<NdiSource[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [err, setErr] = useState("");

  const scan = async () => {
    setScanning(true);
    setErr("");
    try {
      setSources(await ndiDiscover());
    } catch (e) {
      setErr(String(e));
      setSources([]);
    } finally {
      setScanning(false);
    }
  };
  useEffect(() => {
    scan();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-ndi">Stage feed (NDI)</h3>
        <HelpLink section="features" />
        <span className={`chip ${sources && sources.length > 0 ? "online" : ""}`}>
          {sources === null ? "looking…" : `${sources.length} source${sources.length === 1 ? "" : "s"}`}
        </span>
      </div>
      <p className="muted small">
        Puts a camera or stage-display feed on a dashboard. Any NDI sender on your
        network — a ProPresenter stage screen, an ATEM, an NDI camera — shows up here
        once it's running.
      </p>
      <NdiNotice />
      {err && <p className="error small">{err}</p>}
      {sources && sources.length > 0 ? (
        <ul className="ndi-list">
          {sources.map((s) => (
            <li key={s.name}>
              <span className="hl-dot ok" />
              <strong>{s.name}</strong>
              <span className="muted small">{s.url_address}</span>
            </li>
          ))}
        </ul>
      ) : (
        sources !== null && (
          <p className="hint">
            Nothing found yet. NDI senders only appear while they're running, and both
            machines have to be on the same network — NDI doesn't cross a VPN or a
            guest Wi-Fi.
          </p>
        )
      )}
      <div className="rel-actions" style={{ justifyContent: "flex-start", gap: 8, marginTop: 10 }}>
        <button className="btn small" disabled={scanning} onClick={scan}>
          {scanning ? "Scanning…" : "Scan again"}
        </button>
      </div>
      <p className="hint">
        <strong>To put one on a dashboard:</strong> go to a dashboard → <strong>Edit</strong> →{" "}
        <strong>Add Widget</strong> → <em>Stage Feed (NDI)</em>, then pick the source on the
        widget itself. Each dashboard can show a different feed, which is why the choice
        lives on the widget rather than here.
      </p>
    </section>
  );
}

function AutopilotCard({ form, set }: { form: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const { items } = usePco();
  const { log, spl, let_go } = useAutopilot();
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const n = parseFloat(e.target.value);
    if (Number.isFinite(n)) set(k, n as never);
  };
  const cfg = {
    lapelWords: parseWords(form.autopilot_lapel_words, DEFAULT_LAPEL_WORDS),
    mcWords: parseWords(form.autopilot_mc_words, DEFAULT_MC_WORDS),
  };
  const tagged = items.filter((i) => i.type !== "header").map((i) => ({ i, mic: micFor(i, cfg) }));
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-autopilot">Autopilot</h3>
        <span className={`chip ${form.autopilot_speech ? "online" : ""}`}>{form.autopilot_speech ? "speech mics on" : "speech mics off"}</span>
        {spl != null && <span className="chip">{spl.toFixed(1)} dB(A)</span>}
      </div>
      <p className="muted small">
        <strong>Only while Automix is armed</strong> — disarmed, nothing on the desk is touched. The speech mics
        follow the plan: the <strong>lapel</strong> opens when the message starts and{" "}
        <strong>8 MC</strong> for the moments of transition. A mic is closed only after its moment has ended and its
        own feed has been quiet for 8 s — with no feed routed it is never closed automatically; Autopilot tells you
        it's still open instead. Pressing that mute on the desk yourself hands the mic back to you until the next
        item. The lapel lives on its fader: opening brings it to its home level, and while he preaches it is ridden
        within ±6 dB — steady as he turns and leans, the room held in the message band — and pulled down 3 dB at the
        first sign of feedback. Touching the lapel fader yourself makes Autopilot let go of it. (The lead-vocal scene per song is
        the <em>Desk Scenes</em> toggle on the Planning Center page.)
      </p>
      {let_go.length > 0 && <p className="hint">Let go (you moved it): {let_go.join(", ")}</p>}
      <div className="settings-grid">
        <label className="field check">
          <input type="checkbox" checked={!!form.autopilot_speech} onChange={(e) => set("autopilot_speech", e.target.checked)} />
          <span>Speech mics follow the plan</span>
        </label>
        <label className="field">
          <span>Lapel desk channel</span>
          <input className="input" value={form.autopilot_lapel ?? "input:44"} onChange={(e) => set("autopilot_lapel", e.target.value)} />
        </label>
        <label className="field">
          <span>Lapel feed on audio input (0 = none)</span>
          <input className="input" type="number" min={0} max={128} value={form.autopilot_lapel_audio ?? 0}
            onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("autopilot_lapel_audio", n); }} />
        </label>
        <label className="field">
          <span>MC desk channel</span>
          <input className="input" value={form.autopilot_mc ?? "input:43"} onChange={(e) => set("autopilot_mc", e.target.value)} />
        </label>
        <label className="field">
          <span>MC feed on audio input (0 = none)</span>
          <input className="input" type="number" min={0} max={128} value={form.autopilot_mc_audio ?? 0}
            onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n) && n >= 0) set("autopilot_mc_audio", n); }} />
        </label>
        <label className="field">
          <span>Lapel home (dB)</span>
          <input className="input" type="number" step={0.5} value={form.autopilot_lapel_home_db ?? -5} onChange={num("autopilot_lapel_home_db")} />
        </label>
        <label className="field">
          <span>Message room band (dB(A))</span>
          <span className="controls-row">
            <input className="input" type="number" value={form.autopilot_message_min ?? 65} onChange={num("autopilot_message_min")} />
            <input className="input" type="number" value={form.autopilot_message_max ?? 70} onChange={num("autopilot_message_max")} />
          </span>
        </label>
        <label className="field wide">
          <span>Plan words that open the lapel</span>
          <input className="input" placeholder={DEFAULT_LAPEL_WORDS.join(", ")} value={form.autopilot_lapel_words ?? ""} onChange={(e) => set("autopilot_lapel_words", e.target.value)} />
        </label>
        <label className="field wide">
          <span>Plan words that open 8 MC</span>
          <input className="input" placeholder={DEFAULT_MC_WORDS.join(", ")} value={form.autopilot_mc_words ?? ""} onChange={(e) => set("autopilot_mc_words", e.target.value)} />
        </label>
      </div>
      {tagged.length > 0 && (
        <div className="ap-preview">
          <div className="muted small">This week's plan:</div>
          <ul>
            {tagged.map(({ i, mic }) => (
              <li key={i.id} className={mic ? "on" : ""}>
                <span>{i.title}</span>
                <span className="muted small">{mic === "lapel" ? "opens the lapel" : mic === "mc" ? "opens 8 MC" : i.type === "song" ? "song" : "—"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {log.length > 0 && (
        <ul className="ap-log small">
          {log.map((l) => (
            <li key={l.at + l.text}>
              <span className="mono muted">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Multitrack recording: where to, when, and what each input is called. */
function RecorderCard({ form, set }: { form: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const rec = useRecorder();
  const [vols, setVols] = useState<RecVolume[]>([]);
  const [namesText, setNamesText] = useState(() => formatNames(form.multitrack_names ?? {}));
  const refresh = () => multitrackVolumes().then(setVols).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);
  if (!rec) return null;
  const chosen = form.multitrack_volume ?? "";
  const missing = chosen !== "" && !vols.some((v) => v.path === chosen);
  // 64 mono tracks of 24-bit 48 kHz ≈ 33 GB an hour; silent ones are removed afterwards.
  const hours = (gb: number | null) => (gb == null ? "" : ` · ${gb.toFixed(0)} GB free ≈ ${(gb / 33).toFixed(0)} h of 64 tracks`);
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-recorder">Multitrack recording</h3>
        <span className={`chip ${rec.recording ? "bad" : ""}`}>{rec.recording ? `REC ${fmtClock(rec.live?.secs ?? 0)}` : "stopped"}</span>
        {!IS_WEB && (
          <button className="btn small" style={{ marginLeft: "auto" }} disabled={rec.recording} onClick={() => requestWizard("recording")}>
            Run setup
          </button>
        )}
      </div>
      <p className="muted small">
        Every input of the audio device (the Dante Virtual Soundcard: 64 channels) to its own 24-bit/48 kHz WAV, lined up
        from the first sample, with markers for every plan item, song and guide call. Each session gets a folder with the
        tracks, a Reaper project, <code>Markers.mid</code> (drag into Logic for the markers) and a marker list. Inputs
        that stayed silent are removed at the end.
      </p>
      <div className="controls-row">
        {rec.recording ? (
          <>
            <button className="btn danger" onClick={rec.stop}>
              Stop recording
            </button>
            <button className="btn" onClick={() => rec.marker()}>
              Add marker
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={rec.start}>
            Record now
          </button>
        )}
        <button className="btn ghost" onClick={rec.reveal}>
          Show in Finder
        </button>
      </div>
      {rec.error && <p className="error small">{rec.error}</p>}
      {rec.recording && rec.live && (
        <p className="muted small">
          {rec.live.withSignal ?? 0} of {rec.live.channels ?? 0} inputs have signal · {rec.live.freeGb} GB free (~{rec.live.hoursLeft} h) · {rec.live.dir}
          {rec.live.dropped ? ` · ${rec.live.dropped} audio blocks dropped (disk too slow?)` : ""}
        </p>
      )}
      {!rec.recording && rec.last && (
        <p className="muted small">
          Last: {rec.last.label}, {fmtClock(rec.last.secs)}, {rec.last.tracks} tracks ({rec.last.silentRemoved} silent removed), {rec.last.markers} markers
          {rec.last.note ? ` — ${rec.last.note}` : ""}
        </p>
      )}
      <label className="field">
        <span>Record to</span>
        <div className="controls-row">
          <select className="input" value={chosen} onChange={(e) => set("multitrack_volume", e.target.value)}>
            {vols.map((v) => (
              <option key={v.path} value={v.path}>
                {v.name}
                {hours(v.freeGb)}
              </option>
            ))}
            {missing && <option value={chosen}>{chosen.replace(/^\/Volumes\//, "")} — not connected</option>}
          </select>
          <button className="btn small ghost" onClick={refresh} title="Look for drives again">
            Refresh
          </button>
        </div>
      </label>
      <p className="muted small">
        Recordings go in a “ProDeck Recordings” folder on that drive. If the drive isn't plugged in when a recording starts,
        or drops out during one, recording carries on on this Mac so nothing is lost. Save settings to apply.
      </p>
      <label className="field check">
        <input type="checkbox" checked={form.multitrack_auto ?? false} onChange={(e) => set("multitrack_auto", e.target.checked)} />
        <span>Record every service and rehearsal — starts when Planning Center LIVE or Playback (clock, click or guide) starts, stops 20 minutes after both go quiet</span>
      </label>
      <label className="field check">
        <input type="checkbox" checked={form.multitrack_drop_silent ?? true} onChange={(e) => set("multitrack_drop_silent", e.target.checked)} />
        <span>Remove inputs that were silent the whole time</span>
      </label>
      <label className="field wide">
        <span>Track names (input: name, one per line — unnamed inputs are “In 09”)</span>
        <textarea
          className="input mono"
          rows={10}
          value={namesText}
          onChange={(e) => {
            setNamesText(e.target.value);
            set("multitrack_names", parseNames(e.target.value));
          }}
        />
      </label>
      <div className="controls-row">
        <button
          className="btn small ghost"
          onClick={() => {
            const merged = { ...namesFromSettings(form), ...parseNames(namesText) };
            setNamesText(formatNames(merged));
            set("multitrack_names", merged);
          }}
        >
          Fill in what ProDeck knows
        </button>
      </div>
    </section>
  );
}

const fmtDb = (d: number) => `${d > 0 ? "+" : ""}${d} dB`;

function AutomixCard({ form, set }: { form: Settings; set: <K extends keyof Settings>(k: K, v: Settings[K]) => void }) {
  const am = useAutomix();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  if (!am) return null;
  return (
    <section className="card">
      <div className="card-head">
        <h3 id="set-automix">Automix</h3>
        <span className={`chip ${am.armed ? "online" : ""}`}>{am.armed ? "armed" : "off"}</span>
        <span className="chip">{am.bpm ? `MIDI clock ${Math.round(am.bpm)} BPM` : "no clock"}</span>
        {!IS_WEB && (
          <button className="btn small" style={{ marginLeft: "auto" }} onClick={() => requestWizard("automix")}>
            Run setup
          </button>
        )}
      </div>
      <p className="muted small">
        Instrument moves at the right moments — never the main faders, never because it's loud. The guide calls the
        moment (Verse, Chorus, Bridge, Breakdown, Build, All in), the MIDI clock finds the downbeat, and your faders
        move by the amounts below <em>from your own positions</em>, fading so they land on the downbeat (Build ramps
        over four bars). A second and third Bridge or Chorus climb by the <code>repeat</code> line. Arm it with your
        chorus mix: that's home (and each song remembers your chorus levels). Touch any fader and it lets go of that
        one for the rest of the song; Hold freezes everything. The BGVs group tucks when no backing singer is singing,
        and the instrument feeds let it lift whoever carries an instrumental and trim one that digs in (never drums or
        bass). The FX DCA mutes when a song ends and unmutes when the next starts. Stream Deck: MIX page.
      </p>
      <div className="controls-row">
        {am.armed ? (
          <>
            <button className="btn danger" onClick={am.disarm}>
              Disarm
            </button>
            <button className={`btn ${am.held ? "primary" : ""}`} onClick={am.toggleHold}>
              {am.held ? "Release hold" : "Hold"}
            </button>
            <button className="btn" onClick={am.goHome}>
              Back to my positions
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={am.arm}>
            Arm — my positions now are home
          </button>
        )}
      </div>
      <ul className="ap-preview-list small">
        {am.dcas.map((d) => (
          <li key={d.id} className={d.letGo ? "muted" : ""}>
            <strong>{d.name}</strong> {d.now != null ? `${d.now.toFixed(1)} dB` : "position unknown — move it once"}
            {am.armed && d.home != null ? ` · home ${d.home.toFixed(1)}` : ""}
            {d.letGo ? " · you have it" : ""}
          </li>
        ))}
      </ul>
      <p className="muted small">
        {am.last ? `Last guide call: ${am.last}` : "No guide call heard yet."}
        {am.pending ? ` · ${am.pending.key} lands in ${Math.max(0, (am.pending.at - now) / 1000).toFixed(1)} s` : ""}
        {am.bgv.on ? ` · BGVs: ${am.bgv.lead ? (am.bgv.singing ? "singing" : "tucked") : "no leader scene yet"}` : ""}
        {am.nudges.length ? ` · nudges: ${am.nudges.join(", ")}` : ""}
      </p>
      {am.suggestions.length > 0 && (
        <div className="am-review">
          <h4>Learned from you</h4>
          <p className="muted small">Where you kept moving a fader somewhere else than the automix did, in the same part of the same song.</p>
          <ul className="ap-preview-list small">
            {am.suggestions.map((sg) => (
              <li key={`${sg.song}|${sg.key}|${sg.fader}`}>
                <strong>{sg.songName}</strong> · {sg.key} · {sg.fader}: {fmtDb(sg.current)} → <strong>{fmtDb(sg.suggested)}</strong>{" "}
                <span className="muted">({sg.n}×)</span>{" "}
                <button className="btn small primary" onClick={() => am.accept(sg)}>
                  Keep
                </button>{" "}
                <button className="btn small" onClick={() => am.dismiss(sg)}>
                  Dismiss
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="field">
        <span>FX to mute between songs (DCA name, empty = off)</span>
        <input className="input" value={form.automix_fx_mute ?? ""} placeholder="e.g. All FX (empty = off)" onChange={(e) => set("automix_fx_mute", e.target.value)} />
      </label>
      <label className="field wide">
        <span>Moves (one line per moment, dB from your positions — DCAs or groups by their desk names)</span>
        <textarea className="input mono" rows={10} value={form.automix_rules || DEFAULT_RULES} onChange={(e) => set("automix_rules", e.target.value)} />
      </label>
      <label className="field check">
        <input type="checkbox" checked={form.automix_bgv_ride ?? true} onChange={(e) => set("automix_bgv_ride", e.target.checked)} />
        <span>Ride the BGVs by who's singing (the leader comes from the desk scene)</span>
      </label>
      <div className="controls-row">
        <label className="field">
          <span>BGV group</span>
          <input className="input" value={form.automix_bgv_name || "BGVs"} onChange={(e) => set("automix_bgv_name", e.target.value)} />
        </label>
        <label className="field">
          <span>Tuck when nobody's singing (dB)</span>
          <input className="input" type="number" step={0.5} value={form.automix_bgv_tuck ?? -6} onChange={(e) => set("automix_bgv_tuck", Number(e.target.value))} />
        </label>
      </div>
      <label className="field check">
        <input type="checkbox" checked={form.automix_feeds_on ?? true} onChange={(e) => set("automix_feeds_on", e.target.checked)} />
        <span>Listen to the instruments (lift the instrumental's lead, trim one that digs in, skip silent ones)</span>
      </label>
      <label className="field wide">
        <span>Instrument feeds (fader: Dante input channels on this Mac)</span>
        <input className="input mono" value={form.automix_feeds ?? ""} placeholder="EGs: 17, 18; KEYs: 20; AGs: 19; Drums: 9, 10; ch 10: 16" onChange={(e) => set("automix_feeds", e.target.value)} />
      </label>
      {am.log.length > 0 && (
        <ul className="ap-log small">
          {am.log.map((l) => (
            <li key={l.at + l.text}>
              <span className="mono muted">{new Date(l.at).toLocaleTimeString()}</span> {l.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The Vista tile's buttons: add one, pick what it does, fill in its numbers.
// Pasting an address from Vista (Help, External I/O Reference) fills it in.
function VistaButtonEditor({
  list,
  onChange,
  onEx,
}: {
  list: VistaButton[];
  onChange: (next: VistaButton[]) => void;
  onEx: (ex: number) => void;
}) {
  const [paste, setPaste] = useState("");
  const [pasteErr, setPasteErr] = useState("");
  const edit = (i: number, patch: Partial<VistaButton>) => onChange(list.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const num = (v: string, max: number) => Math.min(max, Math.max(0, parseInt(v) || 0));
  const addPasted = () => {
    const got = parseVistaAddress(paste);
    if (!got) {
      setPasteErr("That doesn't look like a playback button, Action Grid or super playback address.");
      return;
    }
    if (got.ex) onEx(got.ex);
    onChange([...list, { ...newVistaButton(got.button.kind), ...got.button }]);
    setPaste("");
    setPasteErr("");
  };
  return (
    <div className="field wide vista-editor">
      <span>Buttons on the tile</span>
      {list.length === 0 && <p className="muted small">No buttons yet.</p>}
      {list.map((b, i) => {
        const info = kindInfo(b.kind);
        return (
          <div key={i} className="vista-row">
            <div className="field-row" style={{ alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <input className="input" style={{ flex: "1 1 140px" }} placeholder={vistaSummary(b)} value={b.label}
                aria-label="Button label" onChange={(e) => edit(i, { label: e.target.value })} />
              <select className="input" style={{ flex: "1 1 170px" }} value={b.kind} aria-label="What it does"
                onChange={(e) => edit(i, { kind: e.target.value as VistaKind })}>
                {VISTA_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>{k.label}</option>
                ))}
              </select>
              <select className="input" style={{ flex: "0 1 100px" }} value={b.color} aria-label="Colour"
                onChange={(e) => edit(i, { color: e.target.value })}>
                {VISTA_COLORS.map((c) => (
                  <option key={c} value={c}>{c ? c[0].toUpperCase() + c.slice(1) : "Plain"}</option>
                ))}
              </select>
              <button className="btn small ghost" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="btn small ghost" title="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button className="btn small ghost" title="Remove this button" onClick={() => onChange(list.filter((_, j) => j !== i))}>×</button>
            </div>
            {info.fields.length > 0 && (
              <div className="field-row" style={{ alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                {info.fields.includes("cue") && (
                  <label className="vista-num">{b.kind === "fire" ? "Snapshot" : "Cue"}
                    <input className="input" value={b.cue} placeholder={b.kind === "fire" ? "1" : "2.5"} onChange={(e) => edit(i, { cue: e.target.value.trim() })} />
                  </label>
                )}
                {info.fields.includes("list") && (
                  <label className="vista-num">Cuelist
                    <input className="input" value={b.list} placeholder="1" onChange={(e) => edit(i, { list: e.target.value.trim() })} />
                  </label>
                )}
                {info.fields.includes("grid") && (
                  <label className="vista-num">Grid
                    <input className="input" type="number" min={1} value={b.grid || 1} onChange={(e) => edit(i, { grid: Math.max(1, num(e.target.value, 999)) })} />
                  </label>
                )}
                {info.fields.includes("panel") && (
                  <label className="vista-num">Panel
                    <input className="input" type="number" min={0} max={1} value={b.panel} onChange={(e) => edit(i, { panel: num(e.target.value, 1) })} />
                  </label>
                )}
                {info.fields.includes("bank") && (
                  <label className="vista-num">Bank
                    <input className="input" type="number" min={0} max={1} value={b.bank} onChange={(e) => edit(i, { bank: num(e.target.value, 1) })} />
                  </label>
                )}
                {info.fields.includes("row") && (
                  <label className="vista-num">Row
                    <input className="input" type="number" min={0} value={b.row} onChange={(e) => edit(i, { row: num(e.target.value, b.kind === "grid" ? 99 : 9) })} />
                  </label>
                )}
                {info.fields.includes("col") && (
                  <label className="vista-num">Column
                    <input className="input" type="number" min={0} value={b.col} onChange={(e) => edit(i, { col: num(e.target.value, b.kind === "grid" ? 99 : 9) })} />
                  </label>
                )}
                {info.fields.includes("spb") && (
                  <select className="input" style={{ flex: "0 0 auto", width: "auto" }} value={b.spb} aria-label="Super playback button" onChange={(e) => edit(i, { spb: e.target.value })}>
                    {VISTA_SPB.map((x) => (
                      <option key={x.id} value={x.id}>{x.label}</option>
                    ))}
                  </select>
                )}
                {info.fields.includes("level") && (
                  <label className="vista-num">Level %
                    <input className="input" type="number" min={0} max={100} value={b.level} onChange={(e) => edit(i, { level: num(e.target.value, 100) })} />
                  </label>
                )}
                <span className="muted small">{info.via === "osc" ? "over OSC" : "over MIDI Show Control"}</span>
              </div>
            )}
          </div>
        );
      })}
      <div className="field-row" style={{ marginTop: 6, alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <button className="btn small" onClick={() => onChange([...list, newVistaButton("go")])}>Add a button</button>
        <input className="input" style={{ flex: "1 1 220px" }} placeholder="Or paste an address from Vista's External I/O Reference"
          value={paste} onChange={(e) => { setPaste(e.target.value); setPasteErr(""); }}
          onKeyDown={(e) => { if (e.key === "Enter" && paste.trim()) addPasted(); }} />
        <button className="btn small" disabled={!paste.trim()} onClick={addPasted}>Add from address</button>
      </div>
      {pasteErr && <p className="error small">{pasteErr}</p>}
    </div>
  );
}
