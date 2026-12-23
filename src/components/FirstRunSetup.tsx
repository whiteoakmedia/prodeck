import { useEffect, useRef, useState } from "react";
import { ReleaseNotesOptIn } from "./ReleaseNotesOptIn";
import { PcoConnect } from "./PcoConnect";
import { useProDeck } from "../store";
import { usePco } from "../pcoStore";
import { configuredGear, pickedGear, templateShows, type GearId } from "../lib/gear";
import { GearPicker } from "./GearPicker";
import {
  getSettings,
  updateSettings,
  pcoTest,
  webStart,
  webStop,
  avantisState,
  on,
  IS_WEB,
  PUBLIC_URL,
  type Settings,
  pcoOauthStatus,
} from "../lib/tauri";
import {
  DASHBOARD_TEMPLATES,
  loadDashboards,
  saveDashboards,
  newId,
  type Dashboard as Dash,
} from "../lib/dashboards";
import { requestSettingsJump } from "../lib/settingsJump";
import { STARTER_CHECKLISTS, addStarterChecklists } from "../lib/checklistTemplates";
import { keepaliveStatus, keepaliveInstall, setDemo, crewJoinOpen, crewJoinState, openPrintHtml, lanAddress, type KeepaliveStatus } from "../lib/tauri";
import { joinPosterHtml } from "../lib/joinPoster";
import { crewJoinUrl } from "../lib/crewCloud";
import { lanBaseUrl, secureBase } from "../lib/lanUrl";
import { openHelp } from "../help/nav";
import { isFreshInstall, readSetupDone, writeSetupDone, ONBOARDING_EVENT } from "../lib/onboarding";
import { ConnectCard } from "./ConnectCard";
import { Icon } from "./Icon";
import { CONSOLES, OTHER_CONSOLE, consoleInfo, consoleLabel, isNrpnConsole, setupChoiceFromSettings, setupFields, type SetupChoice } from "../lib/consoles";
import { tr, trn } from "../lib/i18n";

/**
 * First-run onboarding — a full-screen, staged setup for a fresh install.
 *
 * Every stage does the real work (not a tour of where to click later) and
 * shows live proof it worked: ProPresenter found, Planning Center verified,
 * the gateway actually serving, the console actually connected, a join QR
 * the team can scan right now, starter dashboards created. Progress persists
 * across relaunches; every step is skippable; nothing is a one-shot decision.
 *
 * Self-gating: desktop only, only when nothing is configured yet. Dismissed
 * once and never returns (prodeck.setupDone). Re-openable from Setup via
 * requestOnboarding(), which fires ONBOARDING_EVENT.
 */

type Stage =
  | "welcome"
  | "tools"
  | "propresenter"
  | "pco"
  | "web"
  | "console"
  | "team"
  | "taplink"
  | "dashboards"
  | "done";

const STAGES: { id: Stage; label: string }[] = [
  { id: "welcome", label: tr("Welcome") },
  { id: "tools", label: tr("What you have") },
  { id: "propresenter", label: "ProPresenter" },
  { id: "pco", label: "Planning Center" },
  { id: "web", label: tr("Phones & kiosks") },
  { id: "console", label: tr("Sound console") },
  { id: "team", label: tr("Your team") },
  { id: "taplink", label: tr("Lobby tap discs") },
  { id: "dashboards", label: tr("Dashboards") },
  { id: "done", label: tr("Done") },
];
const STAGE_KEY = "prodeck.setupStage";

// The setup steps that belong to one kind of gear: skipped when the church
// picked its gear and that isn't on the list.
const STAGE_GEAR: Partial<Record<Stage, GearId>> = { propresenter: "propresenter", pco: "pco", console: "desk", taplink: "taplink" };
function skipStage(st: Stage, have: Set<GearId> | null): boolean {
  const g = STAGE_GEAR[st];
  return !!g && !!have && !have.has(g);
}

// Optional connections the Done screen hands off to Settings, with the exact
// card each one lives in.
const ADDONS: { name: string; what: string; page: string; anchor: string }[] = [
  { name: tr("Audio & SPL"), what: tr("Pick the input ProDeck listens to; calibrate the meter."), page: "settings", anchor: "set-audio" },
  { name: tr("Song-key MIDI"), what: tr("Send the live key to Waves / plugin scenes."), page: "settings", anchor: "set-songkey" },
  { name: tr("Live viewers"), what: tr("Connect Google Analytics for a realtime count."), page: "settings", anchor: "set-ga4" },
  { name: tr("TapLink discs"), what: tr("Point NFC discs at links that follow the service."), page: "settings", anchor: "set-taplink" },
  { name: tr("Your own domain"), what: tr("Public URL, crew phones anywhere, booth-off fallback."), page: "settings", anchor: "set-web" },
  { name: tr("Desk watchdog"), what: tr("Page one person when the console's setup changes."), page: "settings", anchor: "set-avantis" },
];

function readStage(): Stage {
  try {
    const v = localStorage.getItem(STAGE_KEY) as Stage | null;
    if (v && STAGES.some((s) => s.id === v) && v !== "done") return v;
  } catch {
    /* storage unavailable */
  }
  return "welcome";
}
function writeStage(s: Stage) {
  try {
    localStorage.setItem(STAGE_KEY, s);
  } catch {
    /* storage unavailable */
  }
}
function randomToken(bytes = 12): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
/** Where phones on the church network reach this Mac. */
async function lanBase(s: Settings): Promise<string> {
  const pub = secureBase(s as any);
  if (pub) return pub.replace(/\/+$/, "");
  if (PUBLIC_URL) return PUBLIC_URL.replace(/\/+$/, "");
  const lan = await lanAddress().catch(() => null);
  return lanBaseUrl("", lan, (s as any).device_name || "", (s as any).web_port || 8088);
}

export function FirstRunSetup({ onNavigate }: { onNavigate?: (p: string) => void }) {
  const { settings, connected, refreshSettings } = useProDeck();
  const pco = usePco();
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>("welcome");

  // What the church has (lib/gear.ts): picked on the "What you have" step,
  // and the steps for gear it didn't pick are skipped.
  const [gearPick, setGearPick] = useState<GearId[]>([]);
  const gearRef = useRef<GearId[]>([]);
  gearRef.current = gearPick;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    if (!open || !settings) return;
    setGearPick(settings.gear_set ? ((settings.gear ?? []) as GearId[]) : configuredGear(settings));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // PCO
  const [pcoMsg, setPcoMsg] = useState("");
  const [pcoDone, setPcoDone] = useState(false);

  // Web
  const [webOn, setWebOn] = useState(true);
  const [adminPw, setAdminPw] = useState("");
  const [memberPw, setMemberPw] = useState("");
  const [webMsg, setWebMsg] = useState("");
  const [webBusy, setWebBusy] = useState(false);

  // Console
  // Nothing preselected: a Yamaha owner shouldn't land on Avantis fields.
  const [deskModel, setDeskModel] = useState<SetupChoice>("");
  const [deskHost, setDeskHost] = useState("");
  const [deskPort, setDeskPort] = useState(51325);
  const [deskBase, setDeskBase] = useState(1);
  const [deskBusy, setDeskBusy] = useState(false);
  const [deskMsg, setDeskMsg] = useState("");
  const [deskSaved, setDeskSaved] = useState(false);
  const [deskUp, setDeskUp] = useState(false);

  // Team
  const [joinUrl, setJoinUrl] = useState("");
  const [joinQr, setJoinQr] = useState("");
  const [joinMsg, setJoinMsg] = useState("");
  const [copied, setCopied] = useState(false);

  // Dashboards
  const [existing, setExisting] = useState<Dash[] | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [dashMsg, setDashMsg] = useState("");
  const [dashBusy, setDashBusy] = useState(false);
  const createdRef = useRef(0);
  const [withChecklists, setWithChecklists] = useState(true);
  const [checklistsAdded, setChecklistsAdded] = useState(0);

  // Reliability nudge on the Done screen
  const [keep, setKeep] = useState<KeepaliveStatus | null>(null);
  const [keepBusy, setKeepBusy] = useState(false);
  const [keepMsg, setKeepMsg] = useState("");

  // ---- gating -----------------------------------------------------------
  useEffect(() => {
    if (IS_WEB || settings === null) return;
    if (readSetupDone()) return;
    void pcoOauthStatus()
      .then((o) => o.connected)
      .catch(() => false)
      .then((pco) => {
        if (!isFreshInstall(settings, pco)) return;
        setStage(readStage()); // resume where they left off
        setOpen(true);
      });
  }, [settings === null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (IS_WEB) return;
    const reopen = () => {
      setStage("welcome");
      setOpen(true);
    };
    window.addEventListener(ONBOARDING_EVENT, reopen);
    return () => window.removeEventListener(ONBOARDING_EVENT, reopen);
  }, []);

  useEffect(() => {
    if (open) writeStage(stage);
  }, [stage, open]);

  // Console stage: seed the form from settings, then watch the mirror.
  useEffect(() => {
    if (!open || stage !== "console") return;
    if (settings) {
      const s = settings as any;
      if (s.avantis_host) setDeskHost(s.avantis_host);
      // Only a desk that was really set up; the default model is not a choice.
      const was = setupChoiceFromSettings(s);
      if (was) setDeskModel(was);
      if (s.avantis_port) setDeskPort(s.avantis_port);
      if (s.avantis_midi_base) setDeskBase(s.avantis_midi_base);
      if (s.avantis_enabled && s.avantis_host) setDeskSaved(true);
    }
    let alive = true;
    const poll = () =>
      avantisState()
        .then((snap) => alive && setDeskUp(!!(snap as any).connected))
        .catch(() => {});
    poll();
    const iv = setInterval(poll, 1500);
    const un = on<{ connected: boolean }>("avantis:status", (s) => alive && setDeskUp(!!s.connected));
    return () => {
      alive = false;
      clearInterval(iv);
      un.then((f) => f());
    };
  }, [open, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Team stage: make sure a join token exists, then render the QR.
  useEffect(() => {
    if (!open || stage !== "team") return;
    let alive = true;
    (async () => {
      try {
        const s = (await getSettings()) as Settings;
        if (!(s as any).web_enabled) {
          setJoinMsg(tr("Phones & kiosks is off — turn it on in the previous step and this QR appears."));
          setJoinUrl("");
          return;
        }
        let token = (s as any).web_invite_token as string;
        if (!token) {
          token = randomToken();
          await updateSettings({ ...s, web_invite_token: token } as unknown as Settings);
          await refreshSettings();
        }
        // The crew address when it's on (iPhones then get the app): crewJoinUrl.
        const url = crewJoinUrl(s, await lanBase(s));
        if (!alive) return;
        setJoinUrl(url);
        setJoinMsg("");
        const Q = await import("qrcode");
        const png = await Q.toDataURL(url, { margin: 1, width: 260 });
        if (alive) setJoinQr(png);
      } catch (e) {
        if (alive) setJoinMsg(tr`Couldn't prepare the join code (${String(e)}). You can always get it later from Settings → Browser Access.`);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || stage !== "done") return;
    keepaliveStatus().then(setKeep).catch(() => {});
  }, [open, stage]);

  // Dashboards stage: load what exists and pre-pick sensible starters.
  useEffect(() => {
    if (!open || stage !== "dashboards") return;
    let alive = true;
    // Recommend by what they connected: the console/audio-flavoured layout
    // only when there is a desk; the worship layout when PCO is there to fill
    // it. Runs whether or not the existing list could be read.
    const recommend = (list: Dash[]) => {
      const have = new Set(list.map((d) => d.name));
      const s = settings as any;
      const want: Record<string, boolean> = {};
      for (const t of DASHBOARD_TEMPLATES) {
        if (have.has(t.name)) continue;
        want[t.key] =
          t.key === "foh" ? !!s?.avantis_enabled || !!s?.audio_input :
          t.key === "worship" ? !!s?.pco_app_id :
          true;
      }
      setPicked(want);
    };
    loadDashboards()
      .then((ds) => {
        if (!alive) return;
        const list = (ds ?? []) as Dash[];
        setExisting(list);
        recommend(list);
      })
      .catch(() => {
        if (!alive) return;
        setExisting([]);
        recommend([]);
      });
    return () => {
      alive = false;
    };
  }, [open, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // /join only answers while joining is open. This step SHOWS the join QR, so
  // it has to open the window itself — otherwise a volunteer scanning the code
  // on screen during setup was told "joining is closed", which is absurd.
  // An hour covers a volunteer meeting; it closes by itself.
  //
  // MUST stay above the `if (!open)` return below. These two hooks sat under it
  // and broke every fresh install: closed, this component ran 8 hooks; the
  // moment onboarding opened it ran 10, and React tore the tree down with
  // error #310 ("rendered more hooks than during the previous render"). It only
  // showed on a first run, which is the one path an existing booth never takes.
  const [joinLeft, setJoinLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!open || stage !== "team") return;
    let alive = true;
    crewJoinOpen(60).catch(() => {});
    const tick = () =>
      crewJoinState()
        .then((st) => alive && setJoinLeft(st.open ? st.secondsLeft : 0))
        .catch(() => {});
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open, stage]);

  if (!open) return null;

  const idx = STAGES.findIndex((s) => s.id === stage);
  const go = (s: Stage) => setStage(s);
  // Functional updates: a delayed `next` must step from wherever the user IS.
  // Steps for gear the church didn't pick are stepped over.
  const step = (delta: number) =>
    setStage((cur) => {
      let i = STAGES.findIndex((x) => x.id === cur);
      do i = Math.max(0, Math.min(i + delta, STAGES.length - 1));
      while (i > 0 && i < STAGES.length - 1 && skipStage(STAGES[i].id, pickedGear(gearRef.current, settingsRef.current)));
      return STAGES[i].id;
    });
  async function saveGear() {
    // Nothing ticked: leave it unpicked, so everything shows.
    if (!gearPick.length) return;
    try {
      const cur = (await getSettings()) as Settings;
      await updateSettings({ ...cur, gear: gearPick, gear_set: true });
      await refreshSettings();
    } catch {
      /* the list can be picked later in Settings */
    }
  }
  const next = () => step(1);
  const back = () => step(-1);
  const finish = () => {
    writeSetupDone(true);
    try {
      localStorage.removeItem(STAGE_KEY);
    } catch {
      /* ignore */
    }
    setOpen(false);
  };

  const s = (settings ?? {}) as any;
  const state = {
    pro: connected,
    pco: pcoDone || !!s.pco_app_id,
    web: webMsg.startsWith("✓") || !!s.web_enabled,
    console: deskUp,
    team: !!s.web_invite_token && !!s.web_enabled,
    dashboards: createdRef.current > 0 || (existing?.length ?? 0) > 0,
  };
  // A stage counts as "done" (checkmark in the rail) once its thing is set.
  const doneState = (st: Stage): boolean => {
    switch (st) {
      case "propresenter": return state.pro;
      case "pco": return state.pco;
      case "web": return state.web;
      case "console": return state.console;
      case "team": return state.team;
      case "dashboards": return createdRef.current > 0;
      default: return idx > STAGES.findIndex((x) => x.id === st);
    }
  };

  // PcoConnect handles both routes in and reports success; all this step adds
  // is the walkthrough's own "that worked, move on" behaviour. It still tests
  // the connection itself rather than trusting the callback — advancing past a
  // sign-in that can't actually read a plan just moves the failure later.
  async function pcoConnected() {
    setPcoMsg("");
    try {
      await pcoTest();
      await pco.reconnect();
      setPcoMsg(tr("✓ Connected to Planning Center"));
      setPcoDone(true);
      setTimeout(next, 800);
    } catch (e) {
      setPcoMsg(tr`Connected, but Planning Center wouldn't answer: ${String(e)}`);
    }
  }

  async function saveWeb() {
    setWebBusy(true);
    setWebMsg("");
    try {
      const cur = (await getSettings()) as Settings;
      const nextS = {
        ...cur,
        web_enabled: webOn,
        web_password: adminPw || (cur as any).web_password,
        web_member_password: memberPw || (cur as any).web_member_password,
      } as unknown as Settings;
      await updateSettings(nextS);
      // Saving only persists the setting; the gateway itself is started by
      // web_start — without it phones get "connection refused" until relaunch.
      if (webOn && (nextS as any).web_password) {
        await webStart((nextS as any).web_port ?? 8088);
      } else {
        await webStop().catch(() => {});
      }
      await refreshSettings();
      setWebMsg(webOn ? tr("✓ Phones and kiosks can connect now") : tr("✓ Saved"));
      setTimeout(next, 600);
    } catch (e) {
      setWebMsg(String(e));
    } finally {
      setWebBusy(false);
    }
  }

  async function saveConsole() {
    setDeskBusy(true);
    setDeskMsg("");
    try {
      const cur = (await getSettings()) as Settings;
      const model = consoleInfo(deskModel);
      if (!model) return; // nothing picked, or a desk ProDeck can't mirror
      await updateSettings({
        ...cur,
        avantis_enabled: true,
        avantis_model: model.id,
        avantis_host: deskHost.trim(),
        avantis_port: deskPort || model.port,
        // Desks without a MIDI channel keep whatever was saved before.
        avantis_midi_base: model.midi ? Math.min(model.maxBase, Math.max(1, deskBase)) : ((cur as any).avantis_midi_base ?? 1),
      } as unknown as Settings);
      await refreshSettings();
      setDeskSaved(true);
      setDeskMsg(tr("Saved. ProDeck is connecting to the desk…"));
    } catch (e) {
      setDeskMsg(String(e));
    } finally {
      setDeskBusy(false);
    }
  }

  async function createDashboards() {
    setDashBusy(true);
    setDashMsg("");
    try {
      const list = ((await loadDashboards()) ?? []) as Dash[];
      const have = new Set(list.map((d) => d.name));
      const add: Dash[] = [];
      for (const t of DASHBOARD_TEMPLATES) {
        if (!picked[t.key] || have.has(t.name)) continue;
        if (!templateShows(t.build().map((w) => w.type), pickedGear(gearRef.current, settings))) continue;
        add.push({ id: newId(), name: t.name, widgets: t.build() } as Dash);
      }
      if (add.length === 0) {
        if (withChecklists) {
          const n = await addStarterChecklists().catch(() => 0);
          setChecklistsAdded(n);
          setDashMsg(n > 0 ? trn(n, "✓ Added {0} starter checklist.", "✓ Added {0} starter checklists.") : tr("Nothing selected that you don't already have."));
          if (n > 0) createdRef.current += 1;
        } else {
          setDashMsg(tr("Nothing selected that you don't already have."));
        }
        return;
      }
      await saveDashboards([...list, ...add]);
      createdRef.current += add.length;
      setExisting([...list, ...add]);
      setPicked({});
      let extra = "";
      if (withChecklists) {
        try {
          const n = await addStarterChecklists();
          setChecklistsAdded(n);
          if (n > 0) extra = trn(n, " and {0} starter checklist", " and {0} starter checklists");
        } catch {
          /* checklists are a bonus — never fail the step over them */
        }
      }
      setDashMsg(trn(add.length, "✓ Created {0} dashboard{1} — Dashboard → Edit to make them yours.", "✓ Created {0} dashboards{1} — Dashboard → Edit to make them yours.", extra));
    } catch (e) {
      setDashMsg(String(e));
    } finally {
      setDashBusy(false);
    }
  }

  const openAddon = (a: (typeof ADDONS)[number]) => {
    requestSettingsJump(a.anchor);
    finish();
    onNavigate?.(a.page);
  };
  const copyJoin = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the link is visible to copy by hand */
    }
  };
  // Same poster as Settings → Crew Members, printed the same way: a standalone
  // document in a real browser (Report.tsx doPrint does likewise). Printing the
  // WebView page itself is routed by Tauri through a plugin command the app
  // doesn't grant, so the old "Print this page" button failed silently.
  function printJoinPoster() {
    if (!joinQr) return;
    const html = joinPosterHtml(joinQr);
    if (IS_WEB) {
      const w = window.open("", "_blank");
      if (w) {
        w.document.write(html);
        w.document.close();
      }
    } else {
      openPrintHtml(html).catch(() => {});
    }
  }

  const consoleMeta = consoleInfo(deskModel);
  const deskFields = setupFields(deskModel);
  // Only templates for the gear picked on the "What you have" step.
  const templatesToShow = DASHBOARD_TEMPLATES.filter((t) => templateShows(t.build().map((w) => w.type), pickedGear(gearPick, settings)));

  return (
    <div className="ob-root">
      {/* progress rail */}
      <aside className="ob-rail">
        <div className="ob-brand">
          <span className="ob-mark" />
          <span>ProDeck</span>
        </div>
        <ol className="ob-steps">
          {STAGES.filter((st) => !skipStage(st.id, pickedGear(gearPick, settings))).map((st, n) => {
            const i = STAGES.indexOf(st);
            const cls = st.id === stage ? "on" : doneState(st.id) ? "done" : i < idx ? "seen" : "";
            return (
              <li
                key={st.id}
                className={`ob-step ${cls}`}
                onClick={() => (i <= idx || doneState(st.id) ? go(st.id) : null)}
              >
                <span className="ob-step-dot">{cls === "done" ? "✓" : n + 1}</span>
                {st.label}
              </li>
            );
          })}
        </ol>
        <div className="ob-rail-foot">
          <span className="muted small">{tr("Progress is saved — close and come back anytime.")}</span>
          <button className="ob-skip" onClick={finish}>
            {tr("Skip & explore on my own")}
          </button>
        </div>
      </aside>

      {/* content */}
      <main className="ob-main">
        {stage === "welcome" && (
          <div className="ob-stage ob-welcome">
            <span className="ob-eyebrow">{tr("Welcome")}</span>
            <h1>{tr("Your production booth, in one app.")}</h1>
            <p className="ob-lead">
              {tr("ProDeck runs on a computer in your booth and ties the room together — ProPresenter, Planning Center, your sound console, crew phones, and the livestream — then shows it all as live dashboards anyone on your team can open. Free, open source, no account.")}
            </p>
            <div className="ob-how">
              <div className="ob-how-item">
                <Icon name="dashboard" size={20} />
                <strong>{tr("One hub")}</strong>
                <span>{tr("This computer connects to your tools and reads their live state.")}</span>
              </div>
              <div className="ob-how-item">
                <Icon name="grid" size={20} />
                <strong>{tr("Dashboards everywhere")}</strong>
                <span>{tr("The same view on the booth screen, phones, and kiosks.")}</span>
              </div>
              <div className="ob-how-item">
                <Icon name="checklist" size={20} />
                <strong>{tr("Pick what you use")}</strong>
                <span>{tr("Every connection is optional — ignore what you don't need.")}</span>
              </div>
            </div>
            <p className="muted small ob-note">{tr("About 10 minutes with everything in the room turned on. Each step shows you it worked before you move on.")}</p>
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setDemo(true)}>
                {tr("Explore with sample data")}
              </button>
              <button className="btn primary lg" onClick={next}>
                {tr("Let's set it up →")}
              </button>
            </div>
            <p className="muted small ob-note">
              {tr("Not ready to connect anything? ")}<strong>{tr("Explore with sample data")}</strong>{tr(" fills every dashboard with a pretend Sunday so you can see what ProDeck does. It writes nothing and you can leave it at any time.")}
            </p>
          </div>
        )}

        {stage === "tools" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("What you have")}</span>
            <h1>{tr("Tick what your church uses.")}</h1>
            <p className="ob-lead">
              {tr("ProDeck connects to a lot. It shows you the pages, settings and tiles for what you tick, and skips the setup steps for the rest. Change it any time in Settings, or tick nothing to see everything.")}
            </p>
            <GearPicker value={gearPick} locked={configuredGear(settings)} onChange={setGearPick} />
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <button className="btn primary lg" onClick={() => void saveGear().then(next)}>{tr("Let's connect →")}</button>
            </div>
          </div>
        )}

        {stage === "propresenter" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 1 · Essential")}</span>
            <h1>{tr("Connect ProPresenter.")}</h1>
            <p className="ob-lead">
              {tr("On the ProPresenter computer, open ")}<strong>{tr("Preferences → Network")}</strong>{" "}
              {tr("and turn on ")}<strong>{tr("Enable Network")}</strong>{tr(". Then press")}{" "}
              <strong>{tr("Find")}</strong>{tr(" — ProDeck discovers the address and port for you. Typing them by hand is the fallback; ProPresenter's Network screen shows the exact port.")}
            </p>
            <div className="ob-embed">
              <ConnectCard />
            </div>
            <StatusLine ok={connected} okText={tr("Connected — slides and the rundown are live.")} waitText={tr("Waiting for ProPresenter…")} />
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <div className="ob-actions-r">
                <button className="btn ghost" onClick={next}>{tr("Skip for now")}</button>
                <button className="btn primary lg" disabled={!connected} onClick={next}>
                  {connected ? tr("Next →") : tr("Waiting for connection…")}
                </button>
              </div>
            </div>
          </div>
        )}

        {stage === "pco" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 2 · Essential")}</span>
            <h1>{tr("Connect Planning Center.")}</h1>
            <p className="ob-lead">
              {tr("ProDeck reads this week's plan, the running order and who's serving. You'll approve it on Planning Center's own page — no password is typed into ProDeck.")}
            </p>
            <div className="ob-form">
              <PcoConnect compact onConnected={pcoConnected} />
              {pcoMsg && <p className={pcoMsg.startsWith("✓") ? "ob-ok" : "error small"}>{pcoMsg}</p>}
              {!pcoMsg && state.pco && <StatusLine ok okText={tr("Planning Center is connected.")} waitText="" />}
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <div className="ob-actions-r">
                <button className="btn ghost" onClick={next}>{tr("Skip for now")}</button>
                <button className="btn primary lg" disabled={!state.pco} onClick={next}>
                  {state.pco ? tr("Next →") : tr("Waiting for Planning Center…")}
                </button>
              </div>
            </div>
          </div>
        )}

        {stage === "web" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 3 · Recommended")}</span>
            <h1>{tr("Open it to phones & kiosks.")}</h1>
            <p className="ob-lead">
              {tr("Serves these dashboards to any device on your network — and it's what your team's phones connect to. The ")}<strong>{tr("admin")}</strong>{" "}
              {tr("password unlocks everything; the ")}<strong>{tr("member")}</strong>{tr(" password is view + chat only, for the team.")}
            </p>
            <div className="ob-form">
              <label className="field check">
                <input type="checkbox" checked={webOn} onChange={(e) => setWebOn(e.target.checked)} />
                <span>{tr("Enable phones & kiosks (port 8088)")}</span>
              </label>
              <label className="field">
                <span>{tr("Admin password")}</span>
                <input className="input" type="password" autoComplete="new-password" value={adminPw} onChange={(e) => setAdminPw(e.target.value)} />
              </label>
              <label className="field">
                <span>{tr("Member password ")}<span className="muted">{tr("(the team)")}</span></span>
                <input className="input" type="password" autoComplete="new-password" value={memberPw} onChange={(e) => setMemberPw(e.target.value)} />
              </label>
              {webMsg && <p className={webMsg.startsWith("✓") ? "ob-ok" : "error small"}>{webMsg}</p>}
              {!webMsg && state.web && <StatusLine ok okText={tr("Phones and kiosks can connect.")} waitText="" />}
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <div className="ob-actions-r">
                <button className="btn ghost" onClick={next}>{tr("Skip for now")}</button>
                <button className="btn primary lg" disabled={webBusy || (webOn && !adminPw && !s.web_password)} onClick={saveWeb}>
                  {webBusy ? tr("Starting…") : tr("Save & start →")}
                </button>
              </div>
            </div>
          </div>
        )}

        {stage === "console" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 4 · Optional")}</span>
            <h1>{tr("Mirror your sound console.")}</h1>
            <p className="ob-lead">
              {tr("Digital desks talk over the network. Pick yours, give ProDeck its IP, and mutes, faders, scenes and channel names show up live on every dashboard. Control stays admin-only.")}
            </p>
            <div className="ob-consoles">
              {CONSOLES.map((c) => (
                <button
                  key={c.id}
                  className={`ob-console ${deskModel === c.id ? "on" : ""}`}
                  onClick={() => {
                    setDeskModel(c.id);
                    setDeskPort(c.port);
                    setDeskBase((b) => Math.min(b, c.maxBase));
                  }}
                >
                  <strong>{c.name}</strong>
                  <span>{c.hint}</span>
                </button>
              ))}
              <button
                className={`ob-console ${deskModel === OTHER_CONSOLE.id ? "on" : ""}`}
                onClick={() => setDeskModel(OTHER_CONSOLE.id)}
              >
                <strong>{OTHER_CONSOLE.name}</strong>
                <span>{OTHER_CONSOLE.hint}</span>
              </button>
            </div>
            {deskModel === "" && (
              <p className="muted small ob-note">{tr("Pick your desk to see what ProDeck needs. No console, or not now? Skip this step.")}</p>
            )}
            {deskFields.unsupported && <p className="ob-note">{OTHER_CONSOLE.explain}</p>}
            {deskFields.form && consoleMeta && (
              <>
                <div className="ob-form ob-form-row">
                  <label className="field">
                    <span>{tr("Console IP address")}</span>
                    <input className="input" placeholder="192.168.1.20" value={deskHost} onChange={(e) => setDeskHost(e.target.value)} />
                  </label>
                  {deskFields.midi && (
                    <label className="field narrow">
                      <span>{isNrpnConsole(deskModel) ? tr("MIDI channel") : tr("Base MIDI ch.")}</span>
                      <input className="input" type="number" min={1} max={consoleMeta.maxBase} value={deskBase}
                        onChange={(e) => { const n = parseInt(e.target.value); if (Number.isFinite(n)) setDeskBase(Math.min(consoleMeta.maxBase, Math.max(1, n))); }} />
                    </label>
                  )}
                </div>
                {/* The port is the desk's own default and almost never changes,
                    so it sits folded away instead of asking a question. */}
                <details className="ob-note">
                  <summary className="muted small">{tr("Port ")}{deskPort || consoleMeta.port}{tr(" (rarely needs a change)")}</summary>
                  <label className="field narrow">
                    <span>{tr("Port")}</span>
                    <input className="input" type="number" value={deskPort} onChange={(e) => setDeskPort(parseInt(e.target.value) || consoleMeta.port)} />
                  </label>
                </details>
                <p className="muted small ob-note">
                  {deskModel === "x32"
                    ? tr("Nothing to set on the console itself. ProDeck subscribes over OSC. ")
                    : deskModel === "wing"
                      ? tr("Nothing to set on the console itself, as long as Remote Lock for OSC is off under Setup, Remote. ")
                    : deskModel === "yamaha"
                      ? tr("Nothing to set on the console itself. ProDeck reads it over Yamaha's remote control protocol and only watches for now: it can't change anything on a Yamaha desk yet. ")
                      : tr`Set the desk's MIDI channel under ${isNrpnConsole(deskModel) ? tr("Utility → General → MIDI") : tr("Utility → Control → MIDI")} and enter the same number here. `}
                  {tr("Give the desk a fixed IP (or a DHCP reservation) so this keeps working after a router restart.")}
                </p>
              </>
            )}
            {deskMsg && <p className={deskMsg === tr("Saved. ProDeck is connecting to the desk…") ? "ob-ok" : "error small"}>{deskMsg}</p>}
            {deskSaved && consoleMeta && (
              <StatusLine
                ok={deskUp}
                okText={tr`Connected to the ${consoleMeta.label}. The mirror is live.`}
                waitText={tr`Reaching the desk (a few seconds). Not connecting? Check the IP and that the desk is on the same network${consoleMeta.midi ? tr(", and that MIDI over TCP is enabled on it") : ""}.`}
              />
            )}
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <div className="ob-actions-r">
                {deskFields.unsupported ? (
                  <button className="btn primary lg" onClick={next}>{tr("Continue →")}</button>
                ) : (
                  <>
                    <button className="btn ghost" onClick={next}>{deskSaved ? tr("Next →") : tr("No console / later")}</button>
                    {deskFields.form && (
                      <button className="btn primary lg" disabled={deskBusy || !deskHost.trim()} onClick={saveConsole}>
                        {deskBusy ? tr("Saving…") : deskSaved ? tr("Save again") : tr("Connect the desk")}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {stage === "team" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 5 · Your team")}</span>
            <h1>{tr("Get your crew on their phones.")}</h1>
            <p className="ob-lead">
              {tr("Anyone who scans this joins with their name and a PIN; you approve them once (a badge appears on Settings). Installed to the home screen, their phone gets pages and chat even when the app is closed. Print it and hang it in the booth — the code never changes.")}
            </p>
            <p className="muted small">
              {joinLeft === null
                ? tr("Opening joining…")
                : joinLeft > 0
                  ? tr`Joining is open for the next ${Math.ceil(joinLeft / 60)} min — long enough for a volunteer meeting. After that, open it again from Settings → Crew Members whenever you're signing people up.`
                  : tr("Joining is closed. Open it from Settings → Crew Members when you're ready to sign people up.")}
              {" "}
              <button className="link-btn" onClick={() => openHelp("crew-joining")}>{tr("How joining works")}</button>
            </p>
            {joinMsg && <p className="error small">{joinMsg}</p>}
            {joinUrl && (
              <div className="ob-join">
                {joinQr ? <img src={joinQr} alt={tr("Join ProDeck Crew")} className="ob-join-qr" /> : <div className="ob-join-qr ob-join-ph" />}
                <div className="ob-join-side">
                  <span className="ob-join-h">{tr("Join link")}</span>
                  <code className="ob-join-url">{joinUrl}</code>
                  <div className="ob-join-actions">
                    <button className="btn small" onClick={copyJoin}>{copied ? tr("Copied ✓") : tr("Copy link")}</button>
                    <button className="btn small ghost" onClick={printJoinPoster} disabled={!joinQr}>
                      {tr("Print poster…")}
                    </button>
                  </div>
                  <p className="muted small">
                    {tr("Works on the church Wi-Fi now. Add your own domain later (Settings → Browser Access → Public URL) and the same code works from anywhere.")}
                  </p>
                </div>
              </div>
            )}
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <button className="btn primary lg" onClick={next}>{tr("Next →")}</button>
            </div>
          </div>
        )}

        {stage === "taplink" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 6 · Optional")}</span>
            <h1>{tr("Lobby tap discs that follow the service.")}</h1>
            <p className="ob-lead">
              {tr("TapLink is NFC discs in your lobby that all open ")}<strong>{tr("one")}</strong>{tr(" link — and that link points at giving while the giving slide is up, at sermon notes during the message, and at your connect card the rest of the time. You tag slides in ProPresenter; the discs do the rest.")}
            </p>
            <div className="ob-tools">
              <div className="ob-tool">
                <strong>{tr("You'll need")}</strong>
                <span>{tr("A free Cloudflare account, a computer with Node.js to deploy from once, and NFC discs (NTAG213 or better, a few dollars each).")}</span>
              </div>
              <div className="ob-tool">
                <strong>{tr("Setting it up takes about 20 minutes")}</strong>
                <span>{tr("Settings → TapLink walks you through it with copyable commands, then you set your own links and write the discs.")}</span>
              </div>
            </div>
            <p className="muted small">
              {tr("This is optional and can wait until everything else is running. Nothing else depends on it.")}
            </p>
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <button className="btn" onClick={() => { requestSettingsJump("set-taplink"); onNavigate?.("settings"); }}>{tr("Set it up now")}</button>
              <button className="btn primary lg" onClick={next}>{tr("Skip for now →")}</button>
            </div>
          </div>
        )}

        {stage === "dashboards" && (
          <div className="ob-stage">
            <span className="ob-eyebrow">{tr("Step 7 · Dashboards")}</span>
            <h1>{tr("Start with layouts that already work.")}</h1>
            <p className="ob-lead">
              {tr("Each one is a real dashboard built from what you connected — open it, press ")}<strong>{tr("Edit")}</strong>{tr(", and drag things around. We pre-selected the ones that fit your setup.")}
            </p>
            <div className="ob-tpls">
              {templatesToShow.map((t) => {
                const have = existing?.some((d) => d.name === t.name);
                return (
                  <label key={t.key} className={`ob-tpl ${have ? "have" : picked[t.key] ? "on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={!!have}
                      checked={!!have || !!picked[t.key]}
                      onChange={(e) => setPicked((p) => ({ ...p, [t.key]: e.target.checked }))}
                    />
                    <div>
                      <strong>{t.name}</strong>
                      <span>{t.blurb}</span>
                      {have && <em>{tr("Already in your dashboards")}</em>}
                    </div>
                  </label>
                );
              })}
            </div>
            <label className={`ob-tpl ob-tpl-wide ${withChecklists ? "on" : ""}`}>
              <input type="checkbox" checked={withChecklists} onChange={(e) => setWithChecklists(e.target.checked)} disabled={checklistsAdded > 0} />
              <div>
                <strong>{tr("Also add starter volunteer checklists")}</strong>
                <span>
                  {STARTER_CHECKLISTS.map((c) => c.name).join(" · ")}{tr(" — written by someone who has run a booth; edit anything.")}
                </span>
                {checklistsAdded > 0 && <em>{tr("Added — see the Checklists page")}</em>}
              </div>
            </label>
            {dashMsg && <p className={dashMsg.startsWith("✓") ? "ob-ok" : "muted small"}>{dashMsg}</p>}
            <div className="ob-actions">
              <button className="btn ghost" onClick={back}>{tr("← Back")}</button>
              <div className="ob-actions-r">
                <button className="btn ghost" onClick={next}>{tr("Skip")}</button>
                <button className="btn primary lg" disabled={dashBusy || (!Object.values(picked).some(Boolean) && !(withChecklists && checklistsAdded === 0))} onClick={createDashboards}>
                  {dashBusy ? tr("Creating…") : trn(Object.values(picked).filter(Boolean).length, "Create {1} dashboard", "Create {1} dashboards", Object.values(picked).filter(Boolean).length || "")}
                </button>
                {createdRef.current > 0 && <button className="btn primary lg" onClick={next}>{tr("Next →")}</button>}
              </div>
            </div>
          </div>
        )}

        {stage === "done" && (
          <div className="ob-stage ob-done">
            <div className="ob-done-badge"><span>✓</span></div>
            <h1>{tr("You're set up.")}</h1>
            <p className="ob-lead">{tr("Here's where you landed — anything grey is one click away later.")}</p>
            {keep && !(keep.installed && keep.matchesCurrent) && (
              <div className="ob-keep">
                <div>
                  {/* Both strings come from the backend's own answer. Hardcoding
                      the macOS wording here promised Windows users a
                      crash-relaunch that a Run key cannot deliver, and told
                      them to use an Applications folder they don't have. */}
                  <strong>
                    {keep.supervises === false ? tr("Start ProDeck at login") : tr("Keep ProDeck running")}
                  </strong>
                  <span>
                    {!keep.inApplications
                      ? (keep.installHint ??
                        tr("Move ProDeck to your Applications folder, then turn this on from Settings → Reliability."))
                      : keep.supervises === false
                        ? tr("Open ProDeck automatically whenever you sign in, so a restart doesn't leave the booth dark. Recommended for a booth computer.")
                        : tr("Start at login and relaunch within seconds of any crash — so a Sunday-morning hiccup never leaves the booth dark. Recommended for a booth computer.")}
                  </span>
                  {keepMsg && <em>{keepMsg}</em>}
                </div>
                <button
                  className="btn primary"
                  disabled={keepBusy || !keep.inApplications}
                  onClick={async () => {
                    setKeepBusy(true);
                    setKeepMsg("");
                    try {
                      setKeep(await keepaliveInstall());
                      setKeepMsg(tr("✓ On — ProDeck will come back on its own."));
                    } catch (e) {
                      setKeepMsg(String(e));
                    } finally {
                      setKeepBusy(false);
                    }
                  }}
                >
                  {keepBusy ? tr("Turning on…") : tr("Turn on")}
                </button>
              </div>
            )}
            {keep && keep.installed && keep.matchesCurrent && (
              <p className="ob-ok"><span className="ob-check">✓</span> {keep.supervises === false ? tr("Start at login is on.") : tr("Keep ProDeck running is on — it starts at login and relaunches after a crash.")}</p>
            )}
            <ul className="ob-summary">
              <SummaryRow ok={state.pro} label="ProPresenter" okText={tr("connected")} offText={tr("not connected — ProPresenter page")} />
              <SummaryRow ok={state.pco} label="Planning Center" okText="connected" offText="not connected — open the Planning Center page" />
              <SummaryRow ok={state.web} label={tr("Phones & kiosks")} okText={tr("serving")} offText={tr("off — Settings → Browser Access")} />
              <SummaryRow ok={state.console} label={tr("Sound console")} okText={tr`${consoleLabel(s.avantis_model)} mirrored`} offText={s.avantis_enabled ? tr("configured, not reachable yet") : tr("none yet, Settings → Sound Console")} />
              <SummaryRow ok={state.team} label={tr("Team join code")} okText={tr("ready to scan")} offText={tr("needs Phones & kiosks on")} />
              <SummaryRow ok={state.dashboards} label={tr("Dashboards")} okText={tr`${existing?.length ?? tr("your")} ready — Dashboard → Edit`} offText={tr("use Dashboard → New")} />
            </ul>
            <ReleaseNotesOptIn />
            <p className="muted small">
              {tr("When something breaks, ProDeck sends White Oak Media a crash report so it gets fixed. It never includes names, plans or passwords. Turn it off in Settings → Help & support.")}
            </p>
            <h3 className="ob-h3">{tr("Also available — set up anytime")}</h3>
            <div className="ob-addons">
              {ADDONS.map((a) => (
                <button key={a.name} className="ob-addon" onClick={() => openAddon(a)}>
                  <div>
                    <strong>{a.name}</strong>
                    <span>{a.what}</span>
                  </div>
                  <span className="ob-addon-go">{tr("Open →")}</span>
                </button>
              ))}
            </div>
            <p className="muted small ob-note">
              {tr("The ", "setup page")}<strong>{tr("Setup")}</strong>{tr(" page keeps this checklist alive with plain-English fixes whenever something goes red. You can re-run this guide from there.")}
            </p>
            <div className="ob-actions">
              <span />
              <button className="btn primary lg" onClick={finish}>{tr("Open ProDeck →")}</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatusLine({ ok, okText, waitText }: { ok: boolean; okText: string; waitText: string }) {
  if (ok) {
    return (
      <p className="ob-ok">
        <span className="ob-check">✓</span> {okText}
      </p>
    );
  }
  if (!waitText) return null;
  return (
    <p className="ob-wait">
      <span className="ob-spin" /> {waitText}
    </p>
  );
}

function SummaryRow({ ok, label, okText, offText }: { ok: boolean; label: string; okText: string; offText: string }) {
  return (
    <li className={`ob-sum ${ok ? "ok" : ""}`}>
      <span className={`hl-dot ${ok ? "ok" : "idle"}`} />
      <strong>{label}</strong>
      <span>{ok ? okText : offText}</span>
    </li>
  );
}
