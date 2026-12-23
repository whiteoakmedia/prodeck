import { sseRetryDelay, sseStalled, SSE_RESUME_MS } from "./sseRetry";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import { IS_DEMO, IS_SHOTS, demoInvoke, demoOn } from "./demo";
import { LAYOUT_KEY } from "./layout";
import { CREW_URL_KEY, cleanCrewUrl, edgeBases, readHandoff } from "./crewCloud";
import { tr } from "./i18n";

export { IS_DEMO, IS_SHOTS, SHOT_LAB, SHOT_PAGE, SHOT_DASH, SHOT_PHONE, SHOT_TAB, SHOT_CHAT, setDemo } from "./demo";

// ---------------------------------------------------------------------------
// Runtime mode: native Tauri (desktop) vs. plain browser (LAN web gateway).
// In the browser we route invoke() over HTTP POST /api/cmd and on() over a
// Server-Sent Events stream from the host app, so the rest of the frontend is
// unchanged.
// ---------------------------------------------------------------------------
export const IS_WEB =
  typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window) && !IS_SHOTS;

// Base URL for the host's MJPEG (NDI) servers. In the desktop app the feeds are
// on loopback; in a browser they live on the host this page was served from.
export const mjpegBase = (): string =>
  IS_WEB && typeof location !== "undefined"
    ? `http://${location.hostname}`
    : "http://127.0.0.1";

// Full URL for one MJPEG feed. The camera ports authenticate every non-loopback
// client with the web token (they bind the LAN), so browser viewers must sign
// the URL; the desktop app rides the loopback exemption.
export const mjpegUrl = (port: number): string =>
  IS_WEB
    ? `${mjpegBase()}:${port}/?token=${encodeURIComponent(getWebToken())}`
    : `${mjpegBase()}:${port}/`;

const TOKEN_KEY = "prodeck.webToken";
/** Personal invite token stashed by an ?invite= link until the claim screen
 *  consumes it. */
export const INVITE_KEY = "prodeck.inviteToken";

// Invite links sign the browser in without a typed password: ?join=<crew
// token> or ?invite=<personal token> become the gateway token, and the URL is
// scrubbed immediately so shares and history don't carry credentials. Runs at
// module init, before anything renders or connects.
/** The poster was scanned while joining was closed. Read by the gate screen. */
export let JOIN_CLOSED = false;

// Moved here from the booth's own address (lib/crewCloud.ts handoffHash): the
// sign in comes along in the #fragment, which no server ever sees.
if (IS_WEB && typeof localStorage !== "undefined") {
  try {
    const { handoff, rest } = readHandoff(window.location.hash);
    if (handoff) {
      localStorage.setItem(TOKEN_KEY, handoff.token);
      if (handoff.session) localStorage.setItem("prodeck.crewSession", handoff.session);
      if (handoff.name) localStorage.setItem("prodeck.crewName", handoff.name);
      if (handoff.role) localStorage.setItem("prodeck.crewRole", handoff.role);
      if (handoff.id) localStorage.setItem("prodeck.crewId", handoff.id);
      window.history.replaceState(null, "", window.location.pathname + window.location.search + rest);
    }
  } catch {
    /* storage or history unavailable: sign in by hand */
  }
}

if (IS_WEB && typeof localStorage !== "undefined") {
  try {
    const q = new URLSearchParams(window.location.search);
    const join = q.get("join");
    const invite = q.get("invite");
    // The Home Screen copy's start address (/app.webmanifest, set by
    // lib/homeScreen.ts) carries the sign-in it was added with, because on
    // an iPhone it doesn't share Safari's storage. Only on its FIRST launch:
    // every later launch has a token already, and the one in the address may
    // be out of date by then.
    const hs = q.get("hs");
    const hsi = q.get("hsi");
    const fresh = !localStorage.getItem(TOKEN_KEY);
    if (join || invite || hs) {
      if (join || invite) {
        localStorage.setItem(TOKEN_KEY, (invite ?? join)!);
        if (invite) localStorage.setItem(INVITE_KEY, invite);
      } else if (fresh && hs) {
        localStorage.setItem(TOKEN_KEY, hs);
        if (hsi) localStorage.setItem(INVITE_KEY, hsi);
      }
      // Arriving from the poster, an invite or the Home Screen means crew,
      // so a wide screen (an iPad) opens in the crew layout unless this
      // device already chose (lib/layout.ts).
      if (!localStorage.getItem(LAYOUT_KEY) && window.matchMedia?.("(min-width: 761px)").matches)
        localStorage.setItem(LAYOUT_KEY, "crew");
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    }
    // /join redirects here when the booth has not opened a joining window.
    // Scanning the poster otherwise lands on a bare password prompt, which
    // reads as "the app is broken" rather than "you're a few minutes early".
    if (q.get("joinclosed") === "1") {
      JOIN_CLOSED = true;
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    }
  } catch {
    /* malformed URL — fall through to the normal login */
  }
}
export const getWebToken = (): string =>
  (typeof localStorage !== "undefined" && localStorage.getItem(TOKEN_KEY)) || "";
export function setWebToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t);
  reconnectSse();
}
export function clearWebToken() {
  localStorage.removeItem(TOKEN_KEY);
}

let gatewayOnline = true;
let downTimer: ReturnType<typeof setTimeout> | null = null;
const gatewayWatchers = new Set<(up: boolean) => void>();
// EventSource fires onerror on every ordinary reconnect, so reporting "down"
// immediately would blank the whole app to the offline screen on a one-second
// Wi-Fi blip. Coming back up is reported instantly; going down has to persist.
const DOWN_GRACE_MS = 6000;
function setGatewayOnline(up: boolean) {
  if (up) {
    if (downTimer) {
      clearTimeout(downTimer);
      downTimer = null;
    }
    if (!gatewayOnline) {
      gatewayOnline = true;
      gatewayWatchers.forEach((f) => f(true));
    }
    return;
  }
  if (!gatewayOnline || downTimer) return;
  downTimer = setTimeout(() => {
    downTimer = null;
    gatewayOnline = false;
    gatewayWatchers.forEach((f) => f(false));
  }, DOWN_GRACE_MS);
}
/** Subscribe to booth reachability from a browser client. Always true on desktop. */
export function onGatewayState(cb: (up: boolean) => void): () => void {
  if (!IS_WEB) return () => {};
  gatewayWatchers.add(cb);
  cb(gatewayOnline);
  return () => gatewayWatchers.delete(cb);
}

type WebHandler = (payload: unknown) => void;
const webHandlers = new Map<string, Set<WebHandler>>();
let sse: EventSource | null = null;

// The live stream from the booth has to come back by itself, whatever broke
// it. EventSource only retries on its own after a plain network error: if a
// reconnect is answered with anything but the stream (Cloudflare's "can't
// reach the booth" page while the booth's internet blips, a 429 from the
// password throttle, a booth mid restart behind the secure address) it closes
// for good, and the phone sat on "booth offline" until someone reloaded it. A
// phone that sleeps or changes network can also keep a stream that is dead
// without ever erroring. So: reopen a closed stream with a growing wait, treat
// a stream with no frames for too long as dead (the booth sends a heartbeat
// frame every 15 seconds), and reopen straight away when the phone comes back
// online or back to the screen. Rules in lib/sseRetry.ts.
let sseRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sseFailures = 0;
let sseLastFrame = 0;

function scheduleSseRetry() {
  if (sseRetryTimer) return;
  sseRetryTimer = setTimeout(() => {
    sseRetryTimer = null;
    reconnectSse();
  }, sseRetryDelay(sseFailures++));
}

function reconnectSse() {
  if (!IS_WEB) return;
  if (sseRetryTimer) {
    clearTimeout(sseRetryTimer);
    sseRetryTimer = null;
  }
  try {
    sse?.close();
  } catch {
    /* ignore */
  }
  sse = null;
  const t = getWebToken();
  if (!t) return;
  const es = new EventSource(`/api/events?token=${encodeURIComponent(t)}`);
  sse = es;
  sseLastFrame = Date.now();
  // Whether this browser can actually reach the booth. NOT the same as
  // ProDeck's `connected`, which is the booth's link to ProPresenter — a phone
  // must not be told "Command Center offline" just because Pro dropped.
  es.onopen = () => {
    sseFailures = 0;
    sseLastFrame = Date.now();
    setGatewayOnline(true);
  };
  es.onerror = () => {
    setGatewayOnline(false);
    // CONNECTING: the browser is already retrying. CLOSED: it gave up, so we
    // take over.
    if (es.readyState === EventSource.CLOSED && sse === es) scheduleSseRetry();
  };
  es.onmessage = (e) => {
    sseLastFrame = Date.now();
    try {
      const msg = JSON.parse(e.data) as { event: string; payload: unknown };
      const set = webHandlers.get(msg.event);
      if (set) set.forEach((h) => h(msg.payload));
    } catch {
      /* ignore malformed frame */
    }
  };
}

if (IS_WEB && typeof window !== "undefined") {
  // A stream that stopped delivering, even the heartbeat, is dead.
  setInterval(() => {
    if (sse && sseStalled(sseLastFrame, Date.now())) reconnectSse();
  }, 5_000);
  const revive = () => {
    if (!getWebToken()) return;
    if (!sse || sse.readyState === EventSource.CLOSED || sseStalled(sseLastFrame, Date.now(), SSE_RESUME_MS)) {
      sseFailures = 0;
      reconnectSse();
    }
  };
  window.addEventListener("online", revive);
  window.addEventListener("pageshow", revive);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") revive();
  });
}
// Kiosk bootstrap (?kiosk=<dashboard name>&token=<access password>): the
// bookmark carries auth so an unattended screen (office Mac mini, no
// keyboard) never has to type the password. Token is stored before the SSE
// connects; the kiosk name is read by App to swap the shell for KioskPage.
const bootParams =
  typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
const bootToken = bootParams?.get("token");
if (IS_WEB && bootToken && typeof localStorage !== "undefined") {
  localStorage.setItem(TOKEN_KEY, bootToken);
}
// Demo mode too, so a kiosk layout can be checked without a booth.
export const KIOSK_DASH: string | null = IS_WEB || IS_DEMO ? bootParams?.get("kiosk") ?? null : null;
/**
 * Camera tally screen (?tally=<camera>&token=…): a phone or tablet on a
 * camera that goes red when it's on air. "" = not chosen yet (it asks).
 * Demo mode too, so it can be tried without a switcher.
 */
export const TALLY_PARAM: string | null =
  IS_WEB || IS_DEMO ? bootParams?.get("tally") ?? null : null;
export const TALLY_OPTS = {
  /** light | operator | board (see lib/tally.ts). */
  view: bootParams?.get("view") ?? null,
  /** The board's cameras (?cams=1,2,13), in order. */
  cams: (bootParams?.get("cams") ?? "")
    .split(",")
    .map((x) => parseInt(x, 10))
    .filter((n) => Number.isFinite(n)),
  /** Green on preview (default on). */
  preview: bootParams?.get("preview") !== "0",
  /** Black, not dark grey, when off air: no glow on stage. */
  dim: bootParams?.get("dim") === "1",
  /** An M/E (1-based in the link); default = the switcher's default M/E. */
  me: (() => {
    const n = parseInt(bootParams?.get("me") ?? "", 10);
    return Number.isFinite(n) && n >= 1 ? n - 1 : undefined;
  })(),
};

// Demo mode has no booth to stream from — its events come from the ticker.
if (IS_WEB && !IS_DEMO) reconnectSse();
// First touch unlocks WebAudio so chimes and page tones can play on iOS.
if (IS_WEB && typeof window !== "undefined") {
  import("./sound").then((s) => s.primeAudio()).catch(() => {});
}

// PWA: register the service worker (installability now, Web Push in P2).
// Browsers only allow this in secure contexts — today that means localhost;
// it lights up everywhere once the HTTPS tunnel hostname exists. No-op inert
// on plain LAN HTTP, by design.
// Android fires this once, early — stash it so the onboarding screen can offer
// a real Install button instead of a dead one.
if (IS_WEB && typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    (window as unknown as { __pdInstallPrompt?: Event }).__pdInstallPrompt = e;
  });
}

if (IS_WEB && "serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* SW is progressive enhancement — the app is fully functional without it */
  });
}

/** Where the phone keeps its crew session. chatStore re-exports this. */
export const CREW_SESSION_KEY = "prodeck.crewSession";
function crewSession(): string {
  try {
    return localStorage.getItem(CREW_SESSION_KEY) ?? "";
  } catch {
    return "";
  }
}

async function webInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/cmd", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // The crew session rides on EVERY request. It's what lets the booth treat
    // a member-tier phone as a specific person and apply that person's grants,
    // rather than only "someone who knows the crew password".
    body: JSON.stringify({ cmd, args: args ?? {}, token: getWebToken(), session: crewSession() }),
  });
  if (res.status === 401) {
    clearWebToken();
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event("prodeck-web-unauthorized"));
    throw new Error("unauthorized");
  }
  const j = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (j && j.error) throw new Error(j.error);
  return (j ? j.result : null) as T;
}

// Drop-in replacement for Tauri's invoke that switches on runtime mode.
/** The real backend, bypassing demo mode. Only demo.ts should need this. */
export function realInvoke<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return IS_WEB ? webInvoke<T>(cmd, args) : tauriInvoke<T>(cmd, args as never);
}

export function invoke<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  // Demo mode answers everything from sample data and writes nothing.
  if (IS_DEMO) return demoInvoke<T>(cmd, args);
  return realInvoke<T>(cmd, args);
}

// Surface a failed ProPresenter control action to the operator. Control calls
// used to silently swallow errors (so a dead trigger looked like nothing
// happened); wrapping them here pops a transient toast and never rejects.
function ctrl(p: Promise<void>): Promise<void> {
  return p.catch((e) => {
    if (typeof window !== "undefined")
      window.dispatchEvent(
        new CustomEvent("prodeck-control-error", { detail: String(e) }),
      );
  });
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProPresenterConfig {
  host: string;
  port: number;
}

export interface DiscoveredService {
  kind: "propresenter" | "stage" | "ndi" | "other";
  name: string;
  host: string;
  port: number;
  addresses: string[];
}

export interface NdiSource {
  name: string;
  url_address: string;
}

export interface Settings {
  pp_host: string;
  pp_port: number;
  pp_auto_connect: boolean;
  /** ProDeck reads ProPresenter and never changes it (enforced in propresenter.rs). */
  pp_view_only: boolean;
  /** Crew comms on phones, iPads and tally stations (off by default). */
  comms_enabled: boolean;
  /** Secure local address (localhttps.rs): claimed name, address override, and what it serves. */
  local_name: string;
  local_ip: string;
  local_url: string;
  /** Crew address (crewcloud.rs): on/off, the name claimed just for it, and https://<name>-crew.prodeck.live. */
  crew_cloud: boolean;
  crew_name: string;
  crew_url: string;
  audio_input: string | null;
  whisper_bin: string | null;
  whisper_model: string | null;
  captions_enabled: boolean;
  osc_port: number;
  midi_port: string | null;
  relay_url: string;
  device_name: string;
  theme: string;
  pco_app_id: string | null;
  pco_secret: string | null;
  pco_client_id: string | null;
  /** Vocal-mic watch: mic number -> 1-based audio input channel. */
  audio_mic_channels: Record<string, number>;
  spl_calibration: number;
  /** Sound-level-meter time weighting for SPL: "slow" (1 s) or "fast" (125 ms). */
  spl_time_weighting: string;
  /** Frequency weighting for SPL: "a", "c" or "z". */
  spl_freq_weighting: string;
  web_enabled: boolean;
  web_port: number;
  web_password: string;
  web_member_password: string;
  web_invite_token: string;
  /** Epoch-ms until which /join hands out the crew token; 0 = closed. */
  crew_join_until_ms: number;
  /** Role suggestions offered wherever a role is typed by hand. */
  crew_roles: string[];
  edge_admin_token: string;
  gemini_api_key: string | null;
  assist_api_key: string | null;
  assist_model: string;
  assist_workspace_id: string;
  assist_members: boolean;
  assist_monthly_cap: number;
  ga4_property_id: string;
  ga4_key_path: string;
  ga4_page_filter: string;
  avantis_watch_user: string;
  avantis_watch_armed: boolean;
  public_url: string;
  gemini_match_enabled: boolean;
  follow_model: string;
  follow_monthly_cap: number;
  whisper_audio_ctx: number;
  caption_channels: number[];
  follow_click_channel: number;
  /** The kick drum's channel on the audio input, for Lighting's tempo (0 = none). */
  lighting_kick_channel?: number;
  follow_guide_channel: number;
  follow_midi_port: string | null;
  autopilot_speech: boolean;
  autopilot_lapel: string;
  autopilot_mc: string;
  autopilot_lapel_audio: number;
  autopilot_mc_audio: number;
  autopilot_lapel_words: string;
  autopilot_mc_words: string;
  autopilot_lapel_home_db: number;
  autopilot_room: boolean;
  autopilot_room_fader: string;
  autopilot_room_home_db: number;
  autopilot_worship_min: number;
  autopilot_worship_max: number;
  autopilot_message_min: number;
  autopilot_message_max: number;
  automix_rules: string;
  automix_fx_mute: string;
  automix_bgv_ride: boolean;
  automix_bgv_name: string;
  automix_bgv_tuck: number;
  automix_feeds_on: boolean;
  automix_feeds: string;
  /** Part → this desk's fader name, from the Automix setup wizard ("-" = not on this desk). */
  automix_roles: Record<string, string>;
  stream_report_on: boolean;
  stream_report_channels: number[];
  stream_report_offset_db: number;
  multitrack_volume: string;
  multitrack_names: Record<string, string>;
  multitrack_sources: Record<string, string>;
  multitrack_auto: boolean;
  multitrack_drop_silent: boolean;
  multitrack_device: string | null;
  audio_measure_channels: number[];
  audio_overflow_channels: number[];
  keysend_enabled: boolean;
  keysend_osc_host: string;
  keysend_osc_port: number;
  keysend_midi_port: string | null;
  keysend_midi_channel: number;
  keysend_cc: number;
  tap_enabled: boolean;
  tap_edge_url: string;
  tap_token: string;
  /** OBS Studio over obs-websocket 5 — what's actually going out. */
  obs_enabled: boolean;
  obs_host: string;
  obs_port: number;
  obs_password: string;
  /** OpenLP's Remote (port 4316). The password only when OpenLP asks for one. */
  openlp_enabled?: boolean;
  openlp_host?: string;
  openlp_port?: number;
  openlp_user?: string;
  openlp_password?: string;
  /** What the church has (lib/gear.ts). */
  gear?: string[];
  gear_set?: boolean;
  gear_all?: boolean;
  vista_enabled?: boolean;
  vista_host?: string;
  vista_port?: number;
  vista_ex?: number;
  vista_midi_out?: string;
  vista_msc_device?: number;
  vista_buttons?: VistaButton[];
  /** Blackmagic ATEM switcher (atem.rs). Off until switched on with an address. */
  atem_enabled: boolean;
  atem_host: string;
  /** Which M/E to show and drive, 0-based. */
  atem_me: number;
  /** Sleep guard while ProDeck runs (Settings → Reliability). */
  keep_awake: boolean;
  avantis_enabled: boolean;
  avantis_host: string;
  /** Which console: "avantis" | "dlive" | "sq" | "qu" | "x32" | "wing" | "yamaha". */
  avantis_model: string;
  /** TCP port — 51325 for Avantis / dLive MixRack / SQ, 51328 for a dLive Surface. */
  avantis_port: number;
  avantis_midi_base: number;
  avantis_scene_labels: Record<string, string>;
  avantis_waves_on_scene: number;
  avantis_waves_off_scene: number;
  avantis_softkeys: AvantisSoftkey[];
  /** Lobby TVs auto-restore: booth watchdog re-triggers this playlist item
   *  whenever the announcements layer is empty. Empty playlist = off. */
  lobby_auto_playlist: string;
  lobby_auto_index: number;
  lobby_auto_name: string;
  /** Auto check-in geolocation fence: building coordinates + radius (m).
   *  Blank coordinates = geo path off; the wifi/IP path is always on. */
  church_lat: string;
  church_lng: string;
  checkin_radius_m: number;
  checkin_nudge: boolean;
  /** Send crash and error reports to White Oak Media. Default on. */
  crash_reports: boolean;
  /** Church Online Platform address ("yourchurch.online.church"); "" = off. */
  chop_domain: string;
  /** Webhook inbox on White Oak's relay, and its token. */
  chop_inbox: string;
  chop_inbox_token: string;
  /** Crew to page about online prayer requests and salvation responses. */
  chop_page_to: string[];
  chop_page_prayer: boolean;
  chop_page_salvation: boolean;
  /** Walk-in music app: "spotify", "music" or "" (off). Mac only. */
  music_app: string;
  /** What Start walk-in plays: a Spotify link, or a Music playlist name. */
  music_playlist: string;
  /** App volume (0-100) walk-in music fades up to. */
  music_volume: number;
  /** Fade out so the music is silent as each service starts. */
  music_auto_fade: boolean;
  music_fade_secs: number;
  music_fade_lead_secs?: number;
}

export interface MusicState {
  /** "spotify" | "music" | "" (off). */
  app: string;
  state: "playing" | "paused" | "stopped" | "not_running" | "unavailable" | "off" | string;
  volume: number;
  track: string;
  artist: string;
  album: string;
  duration_ms: number;
  position_ms: number;
  artwork: string;
  fading: boolean;
  error: string;
}
export type MusicAction = "play" | "pause" | "toggle" | "next" | "previous" | "volume" | "fade_out" | "start";
export const musicState = () => invoke<MusicState>("music_state");
export const musicControl = (action: MusicAction, value?: number) =>
  invoke<{ ok: boolean }>("music_control", { action, value: value ?? null });

export interface LanAddress {
  /** e.g. "Booth-Mac.local" */
  host: string;
  ips: string[];
}
export const lanAddress = () => invoke<LanAddress>("lan_address");

export const chopSetState = (state: unknown) => invoke<void>("chop_set_state", { state });
export const chopGetState = () => invoke<unknown>("chop_get_state");

// A desk softkey (custom MIDI note) mapped to a crew page.
export interface AvantisSoftkey {
  midi_channel: number; // 1-based
  note: number;
  body: string;
  recipients: string[]; // crew user ids; empty = everyone approved
}

// Avantis console mirror (read-only). Keys are "kind:index", e.g. "input:5".
export interface AvantisSnapshot {
  /** "avantis" | "dlive" | "sq" | "qu" | "x32" | "wing" | "yamaha": which protocol the mirror is speaking. */
  model?: string;
  /** False on desks ProDeck only watches (Yamaha, for now). */
  controlSupported?: boolean;
  /** The current scene's name, from desks that report one (Yamaha). */
  sceneName?: string | null;
  /** False on SQ: its MIDI protocol has no channel-name messages. */
  namesSupported?: boolean;
  maxScene?: number;
  connected: boolean;
  scene: number | null;
  /** Epoch ms of the last scene recall the desk announced. */
  sceneAt?: number | null;
  mutes: Record<string, boolean>;
  /** Epoch ms the DESK last reported each mute. Older than connectedAt =
   *  remembered from the cache, not confirmed this connection. */
  muteSeen?: Record<string, number>;
  /** When the desk (or ProDeck) last set each fader; older than connectedAt = cached. */
  faderSeen?: Record<string, number>;
  connectedAt?: number | null;
  /** Why the last attempt to reach the desk failed; null once connected. */
  lastError?: string | null;
  faders: Record<string, number>;
  names: Record<string, string>;
  colors: Record<string, number>;
}
export interface Ga4Snapshot {
  configured: boolean;
  viewers: number | null;
  updated: number | null;
  error: string | null;
  history: { at: number; viewers: number }[];
}
/** Live viewer count for the Church Online watch page, from GA4 realtime. */
export const ga4State = () => invoke<Ga4Snapshot>("ga4_state");
export const avantisState = () => invoke<AvantisSnapshot>("avantis_state");
/** Drop the desk link and dial again with current settings; the mirror
 *  reports the result on avantis:status within ~2 s. */
export const avantisReconnect = () => invoke<void>("avantis_reconnect");
/** Close the OBS WebSocket and reconnect; obs:state reports the outcome. */
export const obsReconnect = () => invoke<void>("obs_reconnect");
// Desk control — admin tier only (member web clients are rejected server-side).
export const avantisSetMute = (id: string, muted: boolean) =>
  invoke<void>("avantis_set_mute", { id, muted });
export const avantisRecallScene = (scene: number) =>
  invoke<void>("avantis_recall_scene", { scene });
export const avantisSetFader = (id: string, value: number) =>
  invoke<void>("avantis_set_fader", { id, value });
export const avantisSetName = (id: string, name: string) =>
  invoke<void>("avantis_set_name", { id, name });

export interface TranscriptionConfig {
  configured: boolean;
  whisper_bin: string | null;
  whisper_model: string | null;
}

export interface RelayStatus {
  mode: "off" | "host" | "client";
  running: boolean;
  port: number;
  clients: number;
}

export type Json = Record<string, any>;

// ---------------------------------------------------------------------------
// ProPresenter
// ---------------------------------------------------------------------------

export const ppConnect = (config: ProPresenterConfig) =>
  invoke<Json>("pp_connect", { config });
export const ppDisconnect = () => invoke<void>("pp_disconnect");
export const ppIsConnected = () => invoke<boolean>("pp_is_connected");
export const ppGet = (path: string) => invoke<Json>("pp_get", { path });
export const ppPut = (path: string, body?: unknown) =>
  invoke<void>("pp_put", { path, body });
// Messages carry token values (a child call's number), so showing one sends
// them along: POST per Pro's API, with a PUT fallback on the booth side.
// Routed through the control-failure toast.
export const ppTriggerMessage = (id: string, tokens: { name: string; text: { text: string } }[] = []) =>
  ctrl(invoke<void>("pp_trigger_message", { id, tokens }));
export const ppClearMessage = (id: string) => ctrl(invoke<void>("pp_clear_message", { id }));
// Make a new message in ProPresenter (the Child Call tile's one-time setup).
export const ppCreateMessage = (body: unknown) => invoke<Json>("pp_create_message", { body });
// ProPresenter trigger/clear actions are GET (a PUT 404s). Use this for every
// "do it now" action (slide trigger, prop/clear, next/previous, …).
export const ppAction = (path: string) => ctrl(invoke<void>("pp_action", { path }));
// Trigger a slide the way an operator's click does — so the slide's attached
// ACTIONS fire too (audience Look, macros, clears). The bare
// presentation/{uuid}/{index}/trigger puts up the slide but, depending on how the
// action is attached, may not fire it; focusing the presentation first and then
// triggering the FOCUSED cue mirrors a UI click and reliably fires the actions
// (this is what ProDeck does). Falls back to a bare trigger if focus fails so a
// slide always at least goes live. `index` is in ProPresenter's cue space
// (current arrangement, else stored order) — the same addrIndex the grid computes.
const ppGetRaw = (path: string) => invoke<void>("pp_action", { path });
export const ppFocusTrigger = (uuid: string, index: number) => {
  const u = encodeURIComponent(uuid);
  return ctrl(
    ppGetRaw(`presentation/${u}/focus`).then(
      () => ppGetRaw(`presentation/focused/${index}/trigger`),
      // focus unsupported/failed → trigger by uuid directly (don't fire "focused",
      // which could be a different presentation).
      () => ppGetRaw(`presentation/${u}/${index}/trigger`),
    ),
  );
};
/**
 * Go straight to one cue of one playlist item. One request.
 *
 * ProDeck used to do this in three: focus the playlist, trigger the item, then
 * trigger the cue. Every click therefore restarted the item at its first slide
 * and jumped from there to the one you asked for — visible as the deck
 * skipping around, and a race besides, since the item's own first cue fires
 * its actions on the way past.
 *
 * `playlist/{playlist}/{item}/{cue}/trigger` does the whole thing in one go,
 * verified against a live ProPresenter: it activates the item with its own
 * arrangement and destination and lands on the cue, with nothing fired in
 * between. Some items answer 404 to a cue-level trigger (a presentation with
 * no addressable cues), so those fall back to triggering the item itself
 * rather than failing the click.
 */
/**
 * Trigger a cue of whatever is LIVE, by its cue index — used by the slide grid,
 * which shows the active presentation rather than a playlist item.
 *
 * `.../trigger` is the important part: ProPresenter treats a cue trigger as
 * "play this cue", so whatever the slide carries fires with it. Verified live
 * across a whole 117-cue arrangement, landing on every index and never leaving
 * the presentation.
 */
/** macOS Local Network diagnosis — see src-tauri/src/lan.rs. */
export type LocalNetworkReport = {
  internet_ok: boolean;
  lan: { label: string; addr: string; reachable: boolean }[];
  lan_ok: boolean;
  /** Internet fine, every configured LAN address unreachable. */
  likely_blocked: boolean;
  gated_platform: boolean;
};
export const diagLocalNetwork = () => invoke<LocalNetworkReport>("diag_local_network");
export const openLocalNetworkSettings = () => invoke<void>("open_local_network_settings");

export const ppTriggerActiveCue = (cueIndex: number) =>
  ctrl(ppGetRaw(`presentation/active/${cueIndex}/trigger`));

export const ppPlaylistTrigger = (
  playlistId: string,
  itemIndex: number,
  cueIndex: number,
  _alreadyActive?: boolean,
) => {
  const pl = encodeURIComponent(playlistId);
  return ctrl(
    ppGetRaw(`playlist/${pl}/${itemIndex}/${cueIndex}/trigger`).catch(() =>
      ppGetRaw(`playlist/${pl}/${itemIndex}/trigger`),
    ),
  );
};
export const ppDelete = (path: string) => invoke<void>("pp_delete", { path });
export const ppNext = () => ctrl(invoke<void>("pp_trigger_next"));
export const ppPrevious = () => ctrl(invoke<void>("pp_trigger_previous"));
export const ppClearLayer = (layer: string) =>
  ctrl(invoke<void>("pp_clear_layer", { layer }));
export const ppTriggerMacro = (id: string) =>
  ctrl(invoke<void>("pp_trigger_macro", { id }));
export const ppTriggerLook = (id: string) =>
  ctrl(invoke<void>("pp_trigger_look", { id }));
export const ppTimerOp = (id: string, op: "start" | "stop" | "reset") =>
  ctrl(invoke<void>("pp_timer_op", { id, op }));
export const ppSetStageMessage = (message: string) =>
  ctrl(invoke<void>("pp_set_stage_message", { message }));
export const ppClearStageMessage = () => ctrl(invoke<void>("pp_clear_stage_message"));
export const ppThumbnail = (uuid: string, index: number, quality = 400) =>
  invoke<string>("pp_thumbnail", { uuid, index, quality });
// Thumbnail for a slide of a PLAYLIST ITEM. cueIndex is the display position in
// the item's arrangement; the image always matches the slide we show, regardless
// of ProPresenter's current_arrangement state.
export const ppPlaylistThumbnail = (
  playlistId: string,
  itemIndex: number,
  cueIndex: number,
  quality = 400,
) => invoke<string>("pp_playlist_thumbnail", { playlistId, itemIndex, cueIndex, quality });

// Open a printable HTML document in the default browser (where print / save-as-PDF
// works reliably — the in-app WebView's window.print() does not on macOS).
export const openPrintHtml = (html: string) =>
  invoke<void>("open_print_html", { html });

// ---------------------------------------------------------------------------
// Discovery / NDI / Relay
// ---------------------------------------------------------------------------

export const discoverServices = (secs = 4) =>
  invoke<DiscoveredService[]>("discover_services", { secs });
export const ndiDiscover = () => invoke<NdiSource[]>("ndi_discover_sources");
export const ndiStart = (sourceName: string) =>
  invoke<number>("ndi_start_receiver", { sourceName });
export const ndiStop = (sourceName?: string) =>
  invoke<void>("ndi_stop_receiver", { sourceName: sourceName ?? null });

export const relayStartHost = (port: number) =>
  invoke<void>("relay_start_host", { port });
export const relayBroadcast = (payload: Json) =>
  invoke<void>("relay_broadcast", { payload });
export const relayConnectClient = (url: string) =>
  invoke<void>("relay_connect_client", { url });
export const relayStop = () => invoke<void>("relay_stop");
export const relayStatus = () => invoke<RelayStatus>("get_relay_status");

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const getSettings = () => invoke<Settings>("get_settings");
export const updateSettings = (settings: Settings) =>
  invoke<void>("update_settings", { settings });

// ---------------------------------------------------------------------------
// Audio + Transcription
// ---------------------------------------------------------------------------

export const listAudioInputs = () => invoke<string[]>("list_audio_inputs");
export const defaultAudioInput = () =>
  invoke<string | null>("default_audio_input");
export const audioInputChannels = (device?: string | null) =>
  invoke<number>("audio_input_channels", { device: device ?? null });
export const startAudioCapture = (device?: string | null) =>
  invoke<void>("start_audio_capture", { device: device ?? null });
export const stopAudioCapture = () => invoke<void>("stop_audio_capture");
export const transcriptionStatus = () =>
  invoke<TranscriptionConfig>("transcription_status");
export const injectCaption = (text: string) =>
  invoke<void>("inject_caption", { text });
export const startTranscription = () => invoke<void>("start_transcription");
export const stopTranscription = () => invoke<void>("stop_transcription");
/** The lyrics Follow expects — Whisper's decoder prompt. */
export const transcriptionSetPrompt = (text: string) => invoke<void>("transcription_set_prompt", { text });

// ---- Auto-Follow v2 (design/AUTOFOLLOW.md) -----------------------------------
export interface FollowStatus {
  modelReady: boolean;
  model: string;
  usedThisMonth: number;
  monthlyCap: number;
}
export const followStatus = () => invoke<FollowStatus>("follow_status");
/** One Messages call on Follow's own budget (same key as the troubleshooter). */
export const followComplete = (body: unknown) => invoke<any>("follow_complete", { body });
export const followTimingLoad = () => invoke<Record<string, any>>("follow_timing_load");
export const followTimingSave = (timing: unknown) => invoke<void>("follow_timing_save", { timing });
/** One line in <data>/follow-debug/events.jsonl (armed / Pro moved / Follow moved or would have). */
export const automixStoreLoad = () => invoke<any>("automix_store_load");
export const automixStoreSave = (store: unknown) => invoke<void>("automix_store_save", { store });
export const automixSetState = (state: unknown) => invoke<void>("automix_set_state", { state });
export interface RecVolume {
  path: string;
  name: string;
  internal: boolean;
  folder: string;
  freeGb: number | null;
  totalGb: number | null;
}
export interface RecLive {
  recording: boolean;
  id?: string;
  dir?: string;
  secs?: number;
  channels?: number;
  withSignal?: number;
  freeGb?: number;
  hoursLeft?: number;
  dropped?: number;
  levels?: number[];
  error?: string | null;
}
export interface RecLast {
  recording: false;
  id: string;
  label: string;
  dir: string;
  folders: string[];
  secs: number;
  tracks: number;
  silentRemoved: number;
  markers: number;
  dropped: number;
  note: string | null;
}
export const multitrackStart = (label: string) => invoke<{ dir: string; channels: number; note: string | null }>("multitrack_start", { label });
export const multitrackStop = () => invoke<unknown>("multitrack_stop");
export const multitrackMarker = (text: string) => invoke<number>("multitrack_marker", { text });
export const multitrackStatus = () => invoke<{ recording: boolean; live: RecLive | null; last: RecLast | null }>("multitrack_status");
export const multitrackVolumes = () => invoke<RecVolume[]>("multitrack_volumes");
export const multitrackReveal = () => invoke<void>("multitrack_reveal");
export interface RecSession {
  dir: string;
  folder: string;
  label: string;
  start: number;
  seconds: number;
  tracks: number;
  markers: number;
  note: string | null;
}
export const multitrackSessions = () => invoke<RecSession[]>("multitrack_sessions");
export const multitrackOpen = (dir: string) => invoke<void>("multitrack_open", { dir });
/** Listen to a device for a moment: each channel's peak in dBFS (−120 = nothing). Records nothing. */
export const multitrackProbe = (device: string, ms?: number) =>
  invoke<{ sampleRate: number; channels: number; peaks: number[] }>("multitrack_probe", { device, ms: ms ?? null });
export interface DanteRx {
  ch: number;
  name: string;
  txChannel: string | null;
  txDevice: string | null;
  status: string;
  ok: boolean;
}
export interface DanteDevice {
  name: string;
  ip: string;
  model?: string | null;
  rxCount?: number;
  txCount?: number;
  rx: DanteRx[];
  tx: { ch: number; name: string }[];
  error?: string | null;
}
export interface DanteSnapshot {
  at: number;
  localName?: string | null;
  devices: DanteDevice[];
  changes: { at: number; text: string }[];
}
export const danteSnapshot = () => invoke<DanteSnapshot | null>("dante_snapshot");
export interface AvantisPatch {
  file: string;
  exportedAt: number;
  inputs: { ch: number; port: number; socket: number | null; text: string }[];
  danteOut?: { out: number; code: number; index: number; text: string }[];
  changes: string[];
  /** Read live from the desk (X32/M32) rather than a show file. */
  live?: boolean;
  unverified?: boolean;
}
export const avantisPatchGet = () => invoke<AvantisPatch | null>("avantis_patch_get");

// Soundcheck playback (playback.rs): a recorded service played back out of
// an audio device, each track on its own output channel.
export interface PlaybackSession {
  dir: string;
  label: string;
  sampleRate: number;
  seconds: number;
  tracks: { n: number; name: string }[];
  markers: { t: number; text: string }[];
  /** What this Mac's Dante inputs were subscribed to when it was recorded (null before 0.9.98). */
  routing: { device: string | null; localName: string; danteRx: DanteRx[] | null; sources: Record<string, string> } | null;
}
export interface PlaybackStatus {
  playing: boolean;
  secs?: number | null;
  dir?: string;
  device?: string;
  /** Peak per output channel since the last update, dBFS. */
  levels?: number[];
  error?: string | null;
}
export const playbackSession = (dir: string) => invoke<PlaybackSession>("playback_session", { dir });
export const loadSoundcheckLayout = () => invoke<unknown>("load_soundcheck_layout");
export const saveSoundcheckLayout = (data: unknown) => invoke<void>("save_soundcheck_layout", { data });
export const playbackOutputs = () => invoke<{ name: string; channels: number }[]>("playback_outputs");
/** routes: track number → output channel (1-based). */
export const playbackStart = (dir: string, device: string, routes: Record<string, number>, from: number) =>
  invoke<{ playing: boolean; outputs: number }>("playback_start", { dir, device, routes, from });
export const playbackStop = () => invoke<PlaybackStatus>("playback_stop");
export const playbackStatus = () => invoke<PlaybackStatus>("playback_status");
export const streamReportsList = () => invoke<import("./streamReport").StreamReportMeta[]>("stream_reports_list");
export const streamReportGet = (id: string) => invoke<import("./streamReport").StreamReportData>("stream_report_get", { id });
export const followDebugLog = (line: Record<string, unknown>) => invoke<void>("follow_debug_log", { line });

// ---------------------------------------------------------------------------
// Gemini smart matching (Auto-Follow)
// ---------------------------------------------------------------------------

export interface GeminiCandidate {
  song: string;
  section: string;
  text: string;
}
export interface GeminiMatch {
  choice: number; // index into the candidates array, or -1
  confidence: number; // 0..1
}
export const geminiPickSlide = (
  transcript: string,
  candidates: GeminiCandidate[],
) => invoke<GeminiMatch>("gemini_pick_slide", { transcript, candidates });
export const geminiTest = () => invoke<string>("gemini_test");

// ---- "Ask ProDeck" troubleshooter (design/TROUBLESHOOTER.md) ----------------
export interface AssistStatus {
  configured: boolean;
  model: string;
  members: boolean;
  usedThisMonth: number;
  monthlyCap: number;
  knowledgeFiles: string[];
  knowledgeDir: string;
}
export const assistStatus = () => invoke<AssistStatus>("assist_status");
/** One Messages API call, proxied through the booth (the key stays there). */
export const assistComplete = (body: Json) => invoke<Json>("assist_complete", { body });
export const loadKnowledge = () => invoke<{ name: string; text: string }[]>("load_knowledge");
export const assistLogTail = (n = 50) => invoke<Json[]>("assist_log_tail", { n });
export const assistKnowledgeDir = () => invoke<string>("assist_knowledge_dir");

// ---------------------------------------------------------------------------
// MIDI + OSC
// ---------------------------------------------------------------------------

export const listMidiInputs = () => invoke<string[]>("list_midi_inputs");
export const connectMidi = (portName: string) =>
  invoke<void>("connect_midi", { portName });
export const disconnectMidi = () => invoke<void>("disconnect_midi");
export const startOsc = (port: number) => invoke<void>("start_osc", { port });
export const stopOsc = () => invoke<void>("stop_osc");

// MIDI output + OSC send — used to push the live song's key to a rig.
export const listMidiOutputs = () => invoke<string[]>("list_midi_outputs");
export const connectMidiOut = (portName: string) =>
  invoke<void>("connect_midi_out", { portName });
export const disconnectMidiOut = () => invoke<void>("disconnect_midi_out");
export const midiSendKey = (channel: number, value: number, ccNum: number) =>
  invoke<void>("midi_send_key", { channel, value, ccNum });

/** What the booth's key-send loop last did — published for every screen. */
export interface KeySendState {
  enabled: boolean;
  midiPort: string | null;
  midiConnected: boolean;
  oscHost: string;
  /** The live song and its effective key, as the loop sees them. */
  liveSong: string | null;
  liveKey: string | null;
  /** Last key actually sent ("G", "off"), its program number, and when. */
  lastKey: string | null;
  lastProgram: number | null;
  lastAt: number | null;
  lastBy: string | null;
  /** The booth's rtpMIDI session keeper (Network MIDI ports only). */
  rtp?: { session: string; connected?: boolean; peers?: { name: string; state: string }[]; remembered?: string[]; repairs?: number; lastRepairAt?: number | null; error?: string } | null;
}
export const keysendState = () => invoke<KeySendState | null>("keysend_state");
export const keysendSetState = (state: KeySendState) => invoke<void>("keysend_set_state", { state });
/** Ask the booth to send a key now (Control on the web). */
export const keysendRequest = (key: string) => invoke<void>("keysend_request", { key });
export const oscSendKey = (host: string, port: number, name: string, pc: number) =>
  invoke<void>("osc_send_key", { host, port, name, pc });

// ---------------------------------------------------------------------------
// Planning Center
// ---------------------------------------------------------------------------

/// A failed Planning Center read, with the HTTP status kept separately from the
/// message. Callers must branch on `.status` — the old code matched the error
/// *text* for "PCO 404", which silently stopped working the moment that text was
/// rewritten to be readable, pinning the live item forever and making "Take
/// control" report an error for the perfectly normal nobody-is-controlling case.
/// `toString()` is the clean message so the many `setStatus(String(e))` callers
/// keep showing exactly what they showed before.
export class PcoError extends Error {
  readonly status: number;
  constructor(raw: unknown) {
    const text = String((raw as { message?: unknown })?.message ?? raw ?? "");
    const m = /^PCO\/(\d{1,3}) ([\s\S]*)$/.exec(text);
    super(m ? m[2] : text);
    this.name = "PcoError";
    this.status = m ? Number(m[1]) : 0;
  }
  toString() {
    return this.message;
  }
}

export const pcoGet = (path: string) =>
  invoke<Json>("pco_get", { path }).catch((e) => {
    throw new PcoError(e);
  });

/**
 * `pcoGet` that follows Planning Center's `links.next` to the end.
 *
 * Every list read used to be a single request asking for `per_page=200` —
 * above PCO's cap of 100, which it silently honours as 100 — so the tail of a
 * long collection was dropped with no error and no indication anywhere.
 */
export async function pcoGetAll(path: string): Promise<Json> {
  let merged: Json | null = null;
  let next: string | null = path;
  for (let i = 0; i < 20 && next; i++) {
    const page: Json = await pcoGet(next);
    next = (page as { links?: { next?: string } })?.links?.next ?? null;
    if (!merged) {
      merged = page;
      continue;
    }
    for (const key of ["data", "included"] as const) {
      const rows = (page as Record<string, unknown>)[key];
      const dst = (merged as Record<string, unknown>)[key];
      // Copy first, and append one at a time rather than spreading: a spread
      // of a very large page can exceed the argument limit, and if a page ever
      // aliases the accumulator (a caching layer handing back the same object)
      // `push(...rows)` grows it without bound instead of terminating.
      if (Array.isArray(rows) && Array.isArray(dst) && rows !== dst) {
        for (const row of rows.slice()) dst.push(row);
      }
    }
  }
  return merged ?? ({} as Json);
}
export const pcoTest = () => invoke<Json>("pco_test");

/** Planning Center sign-in (OAuth). Desktop only — the flow needs a loopback
 * listener on the booth, so a phone or kiosk can't start one. */
export type PcoOauthStatus = {
  connected: boolean;
  who: string;
  scope: string;
  /** False until an OAuth application is configured; the Connect button is
   *  meaningless before then and the UI shows the registration steps instead. */
  configured: boolean;
  /** The client id came from this church's own settings, not ProDeck's. */
  own_app: boolean;
  /** Exactly what to paste into the application's redirect-URI field. */
  redirect_uris: string[];
};
export const pcoOauthStatus = () => invoke<PcoOauthStatus>("pco_oauth_status");
export const pcoOauthBegin = () => invoke<{ url: string }>("pco_oauth_begin");
export const pcoOauthDisconnect = () => invoke<void>("pco_oauth_disconnect");
export const pcoStartSync = (serviceTypeId: string, planId: string) =>
  invoke<void>("pco_start_sync", { serviceTypeId, planId });
export const pcoStopSync = () => invoke<void>("pco_stop_sync");
export const pcoSetLiveInterval = (ms: number) =>
  invoke<void>("pco_set_live_interval", { ms });

// Web gateway (LAN browser access)
export const webStart = (port: number) => invoke<void>("web_start", { port });
export const webStop = () => invoke<void>("web_stop");
export const webStatus = () =>
  invoke<{ running: boolean; port: number; error?: string }>("web_status");

/** The window during which /join will hand out the crew token. */
export const crewJoinState = () =>
  invoke<{ open: boolean; until: number; secondsLeft: number }>("crew_join_state");
export const crewJoinOpen = (minutes: number) =>
  invoke<{ until: number }>("crew_join_open", { minutes });

/** Ask the built-in help assistant. `context` is the relevant help text. */
export const helpAsk = (question: string, context: string) =>
  invoke<string>("help_ask", { question, context });
export type PcoLiveAction =
  | "go_to_next_item"
  | "go_to_previous_item"
  | "toggle_control";
export const pcoLiveAction = (
  serviceTypeId: string,
  planId: string,
  action: PcoLiveAction,
) => invoke<Json | null>("pco_live_action", { serviceTypeId, planId, action });
// Who holds the PCO Live controller. `controllerId` is null when nobody has
// taken control — the state in which go_to_next_item silently does nothing.
export interface PcoController {
  controllerId: string | null;
  controllerName: string | null;
  meId: string | null;
}
/** PCO Live from a phone: the booth checks who holds the controller first,
 *  takes it only when nobody does, then steps (web.rs pco_live_step). */
export const pcoLiveStep = (serviceTypeId: string, planId: string, action: "next" | "previous") =>
  invoke<Json | null>("pco_live_step", { serviceTypeId, planId, action });
/** What phones did to the room, newest first (web.rs director_log). */
export interface DirectorLogEntry {
  ts: number;
  who: string;
  what: string;
}
export const directorLog = () => invoke<DirectorLogEntry[]>("director_log");
export const pcoLiveController = (serviceTypeId: string, planId: string) =>
  invoke<PcoController>("pco_live_controller", { serviceTypeId, planId });
export const loadPcoData = () => invoke<Json | null>("load_pco_data");
export const savePcoData = (data: Json) => invoke<void>("save_pco_data", { data });
export const loadTracking = () => invoke<Json | null>("load_tracking");
export const saveTracking = (data: Json) => invoke<void>("save_tracking", { data });
export const loadChecklists = () => invoke<Json | null>("load_checklists");
export const saveChecklists = (data: Json) => invoke<void>("save_checklists", { data });
// Phones can't write the whole file (last-writer-wins would clobber the booth),
// but ticking one item is legitimate — the booth applies it and broadcasts.
export const checklistToggle = (listId: string, itemId: string) =>
  invoke<{ done: boolean }>("checklist_toggle", { listId, itemId });

// Saved service reports. Their own file, so nothing in the live tracking flow
// (Reset, a bucket switch, an unreadable tracking.json) can take them with it.
// Both reject rather than returning null when the file exists but is unusable.
export const loadReports = () => invoke<Json | null>("load_reports");
export const saveReports = (data: Json) => invoke<void>("save_reports", { data });
export const loadSchedules = () => invoke<Json | null>("load_schedules");
export const saveSchedules = (data: Json) => invoke<void>("save_schedules", { data });

// ---------------------------------------------------------------------------
// Team messaging (crew intercom; browsers are full participants)
// ---------------------------------------------------------------------------

export interface ChatMsg {
  id: number;
  from: string;
  text: string;
  target: "team" | "confidence" | "stage" | "screen";
  /** "team" or "role:<Role Name>". Filing, not privacy — see chat.rs. */
  channel: string;
  ts: number;
}
// Desktop signs messages with its device name; web clients authenticate with a
// crew session token and the gateway derives the verified name server-side.
export const chatSend = (
  from: string,
  text: string,
  target: ChatMsg["target"],
  channel = "team",
) => invoke<ChatMsg>("chat_send", { from, text, target, channel });
export const chatSendAs = (
  session: string,
  text: string,
  target: ChatMsg["target"],
  channel = "team",
) => invoke<ChatMsg>("chat_send", { session, text, target, channel });

// ---------------------------------------------------------------------------
// Pages — the priority channel. Receipts are recorded booth-side from an ack
// that actually arrived, so a confirm that never landed never shows as read.
// ---------------------------------------------------------------------------
export interface PageRecipient {
  id: string;
  name: string;
}
export interface PageReceipt {
  user_id: string;
  name: string;
  read_ms: number;
}
export interface CrewPage {
  id: number;
  from: string;
  body: string;
  recipients: PageRecipient[];
  buzz: boolean;
  sent_ms: number;
  receipts: PageReceipt[];
}
// `recipients` empty = everyone; the booth resolves it to a concrete list.
// Same split as chat: the desktop signs with its device name, a browser sends
// its crew session and the gateway derives the verified name server-side.
export const pageSend = (
  from: string,
  body: string,
  recipients: string[],
  buzz: boolean,
) => invoke<CrewPage>("page_send", { from, body, recipients, buzz });
export const pageSendAs = (
  session: string,
  body: string,
  recipients: string[],
  buzz: boolean,
) => invoke<CrewPage>("page_send", { session, body, recipients, buzz });
/** Delete the signed-in volunteer's own crew account at the booth. */
export const identityDeleteSelf = (session: string) => invoke<unknown>("identity_delete_self", { session });
export const pageAck = (session: string, pageId: number) =>
  invoke<PageReceipt>("page_ack", { session, pageId });

// Intercom (src-tauri/src/intercom.rs, src/lib/intercom.ts). Every call acts
// as the session's own person; the booth only keeps the roster and relays
// connection set-up between phones. Audio never passes through it.
export interface IntercomMember {
  id: string;
  name: string;
  listen: string[];
  talk: string | null;
}
export interface IntercomRoster {
  channels: string[];
  members: IntercomMember[];
}
// Secure local address (src-tauri/src/localhttps.rs). Booth only.
export interface LocalHttpsStatus {
  /** off | claimed | addressing | certifying | serving | error */
  phase: string;
  name: string;
  host: string;
  url: string;
  ip: string;
  ips: string[];
  port: number;
  expires_ms: number;
  error: string;
  detail: string;
}
export const localHttpsStatus = () => invoke<LocalHttpsStatus>("local_https_status");
export const localHttpsCheck = (name: string) =>
  invoke<{ ok?: boolean; available?: boolean; problem?: string; error?: string }>("local_https_check", { name });
export const localHttpsClaim = (name: string) => invoke<LocalHttpsStatus>("local_https_claim", { name });
export const localHttpsRetry = () => invoke<LocalHttpsStatus>("local_https_retry");
export const localHttpsSetIp = (ip: string) => invoke<LocalHttpsStatus>("local_https_set_ip", { ip });
export const localHttpsRelease = () => invoke<LocalHttpsStatus>("local_https_release");

// Crew address (src-tauri/src/crewcloud.rs, design/CREW_ADDRESS.md). Booth only.
export interface CrewCloudStatus {
  /** off | starting | ready | error */
  phase: string;
  name: string;
  url: string;
  /** Phones away from church reach the live booth. */
  linked: boolean;
  last_sync_ms: number;
  error: string;
}
export const crewCloudStatus = () => invoke<CrewCloudStatus>("crew_cloud_status");
export const crewCloudSetPlan = (plan: unknown) => invoke<void>("crew_cloud_set_plan", { plan });
export const crewCloudRetry = () => invoke<CrewCloudStatus>("crew_cloud_retry");
export const crewCloudRename = (name: string) => invoke<CrewCloudStatus>("crew_cloud_rename", { name });

/** A crew device ({session}) or a camera station on a tally link ({station, stationName}). */
export interface CommsWho {
  session?: string;
  station?: string;
  stationName?: string;
}
export const intercomJoin = (who: CommsWho, listen: string[]) =>
  invoke<{ me: string; roster: IntercomRoster }>("intercom_join", { ...who, listen });
export const intercomLeave = (who: CommsWho) => invoke<unknown>("intercom_leave", { ...who });
export const intercomTalk = (who: CommsWho, channel: string | null) =>
  invoke<unknown>("intercom_talk", { ...who, channel });
export const intercomSignal = (who: CommsWho, to: string, data: unknown) =>
  invoke<unknown>("intercom_signal", { ...who, to, data });
export const pageRebuzz = (pageId: number) =>
  invoke<{ buzzed: number }>("page_rebuzz", { pageId });
export const pageList = () => invoke<CrewPage[]>("page_list");

// Position files — reference material (diagrams, cheat sheets) attached to a
// PCO position. Read by anyone signed in; only the booth can add or remove.
export interface PosFile {
  id: string;
  position: string;
  name: string;
  mime: string;
  size: number;
  added_ms: number;
}
export const posfileList = () => invoke<PosFile[]>("posfile_list");
export const posfileAdd = (position: string, name: string, mime: string, data: string) =>
  invoke<PosFile>("posfile_add", { position, name, mime, data });
export const posfileRemove = (id: string) => invoke<void>("posfile_remove", { id });
/** Where a phone or the booth fetches the bytes. Token-gated on the gateway,
 *  so a browser needs its access token in the query string. */
export const posfileUrl = (id: string) =>
  IS_WEB ? `/api/file/${id}?token=${encodeURIComponent(getWebToken())}` : "";

// Web push registration. The booth binds a subscription to the crew user behind
// the session, so a phone can only ever register itself.
export const pushPublicKey = () => invoke<{ key: string }>("push_public_key");
export const pushSubscribe = (
  session: string,
  endpoint: string,
  p256dh: string,
  auth: string,
) => invoke<{ ok: boolean }>("push_subscribe", { session, endpoint, p256dh, auth });
export const pushUnsubscribe = (session: string) =>
  invoke<{ ok: boolean }>("push_unsubscribe", { session });
/** The ProDeck Crew app's own push token (lib/crewApp.ts appPush). */
export const pushAppSubscribe = (session: string, platform: string, token: string) =>
  invoke<{ ok: boolean }>("push_app_subscribe", { session, platform, token });
export const pushAppUnsubscribe = (session: string, token: string) =>
  invoke<{ ok: boolean }>("push_app_unsubscribe", { session, token });

// Crew check-in. Idempotent booth-side: the first arrival time wins, and a new
// service clears last week's arrivals.
export const checkinSet = (session: string, serviceKey: string) =>
  invoke<{ at: number }>("checkin_set", { session, serviceKey });
// Auto check-in (web only — the gateway inspects the request's own network
// evidence, so there is no desktop equivalent). `geo` in the response says
// whether the booth has coordinates configured, i.e. whether asking the
// browser for location is worth the prompt.
export const checkinAuto = (session: string, serviceKey: string) =>
  invoke<{ checkedIn: boolean; at?: number; geo: boolean }>("checkin_auto", {
    session,
    serviceKey,
  });
export const checkinGeo = (session: string, serviceKey: string, lat: number, lng: number) =>
  invoke<{ checkedIn: boolean; at?: number; reason?: string }>("checkin_geo", {
    session,
    serviceKey,
    lat,
    lng,
  });
export const checkinList = (session: string) =>
  invoke<{
    at: Record<string, number>;
    serviceKey: string;
    mine: number | null;
    sessionValid: boolean;
  }>("checkin_list", { session });

// Crew identity (PIN accounts; register/login are open to both web tiers)
export interface CrewUser {
  id: string;
  name: string;
  approved: boolean;
  created_ms: number;
  last_seen_ms: number;
  /** Sunday role ("Camera 1"). Free text, admin-set; "" until assigned. */
  role: string;
  /** Planning Center spelling this account is linked to; "" until linked. */
  pco_name?: string;
  /** What people call them ("Zach"). Display + login alias; "" = none. */
  nickname?: string;
  /** Grants on top of the viewer baseline; see PERMS. */
  perms?: string[];
  /** True when an admin set pco_name by hand — the weekly heal won't touch it. */
  pco_pinned?: boolean;  /** A page reaches their locked phone (notifications on). Absent from older booths. */
  notify?: boolean;
}
/** Admin edit of a crew profile. Omitted fields are left unchanged; pco_name
 *  "" unlinks (and un-pins), any other value links AND pins. */
export const identityUpdateProfile = (
  id: string,
  patch: { name?: string; nickname?: string; pco_name?: string },
) => invoke<CrewUser>("identity_update_profile", { id, ...patch });
export const identitySetRole = (id: string, role: string) =>
  invoke<void>("identity_set_role", { id, role });
/** Admin only — never reachable through a "manage" grant. */
export const identitySetPerms = (id: string, perms: string[]) =>
  invoke<void>("identity_set_perms", { id, perms });
export const identityRegister = (name: string, pin: string, role = "", invite = "") =>
  invoke<{
    status: string;
    name: string;
    session?: string;
    id?: string;
    role?: string;
    web_token?: string;
  }>("identity_register", { name, pin, role, invite });

// Personal one-time onboarding invites (admin-tier manage; info is open so
// the claiming phone can greet by name).
export interface Invite {
  token: string;
  name: string;
  role: string;
  expires_ms: number;
  used: boolean;
  expired?: boolean;
}
export const inviteCreate = (name: string, role = "") =>
  invoke<Invite>("invite_create", { name, role });
export const inviteList = () => invoke<Invite[]>("invite_list");
export const inviteRevoke = (token: string) => invoke<void>("invite_revoke", { token });
export const inviteInfo = (token: string) =>
  invoke<{ name: string; role: string }>("invite_info", { token });

/** Resolve a PCO attachment (chord chart etc.) to its short-lived download
 *  URL. Works for members — worship phones open their own charts. */
export const pcoAttachmentOpen = async (id: string): Promise<string> => {
  const j = (await invoke<Json>("pco_attachment_open", { id })) as any;
  const url = j?.data?.attributes?.attachment_url ?? j?.attributes?.attachment_url;
  if (!url) throw new Error("Planning Center didn't return a link for this file");
  return String(url);
};

/** Public origin volunteers use from anywhere (your tunnel/domain).
 *  Comes from Settings → Browser Access → Public URL. Web clients default to
 *  their own origin — a phone already on the public domain needs no config —
 *  and the desktop app has no origin, so it stays empty until configured. */
export let PUBLIC_URL = IS_WEB && typeof location !== "undefined" ? location.origin : "";
export const setPublicUrl = (v: string) => {
  const t = (v ?? "").trim().replace(/\/+$/, "");
  if (t) PUBLIC_URL = t;
};

/** The church's crew address, remembered on this phone (lib/crewCloud.ts). */
export function crewUrl(): string {
  try {
    return cleanCrewUrl(localStorage.getItem(CREW_URL_KEY));
  } catch {
    return "";
  }
}
/** Remember the crew address the booth reports, for when the booth stops answering. */
export function rememberCrewUrl(v: string | null | undefined) {
  try {
    const u = cleanCrewUrl(v);
    if (u) localStorage.setItem(CREW_URL_KEY, u);
    else if (v === "") localStorage.removeItem(CREW_URL_KEY);
  } catch {
    /* private storage */
  }
}

/** Reach the cloud copy (/edge/*): crew-edge on the church's own domain, or
 *  the crew address (crew-cloud). Same-origin when the page is already there;
 *  from the booth's address on the church network, the crew address first,
 *  since the booth's own origin is the one that stopped answering. */
export const edgeFetch = async (path: string, init?: RequestInit): Promise<Response> => {
  const origin = typeof location !== "undefined" ? location.origin : "";
  const bases = edgeBases(origin, crewUrl(), PUBLIC_URL);
  let last: unknown = new Error("no address to ask");
  for (const b of bases) {
    try {
      const r = await fetch(`${b}/edge${path}`, init);
      // The booth's own gateway answers /edge/* with its app page, not data.
      if ((r.headers.get("content-type") ?? "").includes("json")) return r;
      last = new Error(`not the cloud copy at ${b}`);
    } catch (e) {
      last = e;
    }
  }
  throw last;
};
/**
 * The booth is off: is `token` a password the crew address knows (the copy
 * the booth last sent)? true = yes, false = wrong, throws when unreachable.
 */
export async function cloudPasswordOk(token: string): Promise<boolean> {
  const r = await edgeFetch(`/plan?token=${encodeURIComponent(token)}`);
  if (r.status === 200 || r.status === 404) return true;
  if (r.status === 401) return false;
  throw new Error(`HTTP ${r.status}`);
}
export const identityLogin = (name: string, pin: string) =>
  invoke<{ status: string; session?: string; name: string; id?: string; role?: string }>(
    "identity_login",
    { name, pin },
  );
// Session → this device's own identity (id matches checklist-item owners).
// pcoName is the healed Planning Center spelling ("" until linked) — phones
// adopt it as their matching name so arrival/position lookups use PCO's own
// spelling even when the person typed a nickname at signup.
export const identityWhoami = (session: string) =>
  invoke<{ id: string; name: string; role: string; pcoName?: string }>("identity_whoami", {
    session,
  });
// Booth-only: link typed signup names to their PCO roster person (and adopt
// the scheduled position as the role when none is set).
export const identityHealPco = (team: { name: string; position: string }[]) =>
  invoke<{ linked: number; rolesFilled: number }>("identity_heal_pco", { team });
// Routing map (signal chains + troubleshooting) — readable by every tier,
// saved only from the booth.
export const loadRouting = () => invoke<Json>("load_routing");
export const saveRouting = (data: Json) => invoke<void>("save_routing", { data });

export const identityList = () => invoke<CrewUser[]>("identity_list");
/** Distinct roles in use (member-safe — no names/ids). Drives channel lists. */
export const identityRoles = () => invoke<string[]>("identity_roles");
export const identityApprove = (id: string, approved: boolean) =>
  invoke<void>("identity_approve", { id, approved });
export const identityRemove = (id: string) => invoke<void>("identity_remove", { id });
export const chatHistory = () => invoke<ChatMsg[]>("chat_history");
export const chatClearConfidence = () => invoke<void>("chat_clear_confidence");
/** Take a message off the screens: "all" or a dashboard name. */
export const chatClearScreens = (which: string) => invoke<void>("chat_clear_screens", { which });
// Access tier of this client's token. Desktop is always admin; web clients ask
// the gateway (member tokens get team-chat-only, no control surfaces).
/** The grantable capabilities, in display order. Mirrors identity::PERMS. */
export const PERMS = [
  { id: "page", label: tr("Page", "permission"), blurb: tr("Send pages and re-buzz them") },
  { id: "stage", label: tr("Stage"), blurb: tr("Put text on the stage displays and confidence screens") },
  { id: "control", label: "Control", blurb: tr("Drive ProPresenter, the console, OBS scenes and Planning Center LIVE") },
  { id: "tap", label: tr("Tap discs"), blurb: tr("Override where the lobby NFC discs point") },
  { id: "manage", label: tr("Manage crew"), blurb: tr("Approve, edit and remove crew; invites; open joining") },
  { id: "director", label: "Director", blurb: tr("The Director tab on their phone: pages, run of show, screens and video. Includes Page, Stage and Control") },
] as const;
export type Perm = (typeof PERMS)[number]["id"];

export interface WhoAmI {
  tier: "admin" | "member";
  /** Admin = every permission. A member's power is exactly their grants. */
  perms: string[];
  name?: string | null;
}
export const webWhoami = (): Promise<WhoAmI> =>
  IS_WEB
    ? invoke<WhoAmI>("web_whoami")
    : Promise.resolve({ tier: "admin", perms: PERMS.map((p) => p.id), name: null });

// ---------------------------------------------------------------------------
// TapLink (NFC destination sync). Watching and overriding work from the web
// gateway too; configuration (token, arm switch, mappings) stays booth-only.
// ---------------------------------------------------------------------------

// Push a state now, or null to revert to the edge's default.
export const tapOverride = (state: string | null) =>
  invoke<void>("tap_override", { state });
export interface TapEdgeState {
  state: string | null;
  source: "auto" | "override" | null;
  setAt: number | null;
  expiresAt: number | null;
  destination: string;
  lastHeartbeat: number | null;
  version: string;
}
export const tapEdgeState = () => invoke<TapEdgeState>("tap_edge_state");
export const tapTest = (edgeUrl: string, token: string) =>
  invoke<string>("tap_test", { edgeUrl, token });

// Mapping config (keyword → destination). A keyword's value is either a bare
// URL string or {url, ttl_minutes} when it overrides the global TTL.
export type TapKeywordValue = string | { url: string; ttl_minutes?: number };
export interface TapMappings {
  default: string;
  ttl_minutes: number;
  keywords: Record<string, TapKeywordValue>;
}
// Booth-only (not in the gateway whitelist): editing where the discs can point
// is configuration, like the token and the arm switch.
export const tapMappings = () => invoke<TapMappings>("tap_mappings");
export const tapSaveMappings = (config: TapMappings) =>
  invoke<{ ok: boolean; keywords: string[] }>("tap_save_mappings", { config });

// Tap counts straight from the edge's log. Read-only, so this one works on web.
export interface TapStatRow {
  day: string; // YYYY-MM-DD, edge-side UTC
  state: string; // keyword, or "default" for taps outside a tagged moment
  taps: number;
}
export const tapStats = () => invoke<{ days: TapStatRow[] }>("tap_stats");

// Taps inside one service window. Day buckets can't answer this — two services
// share a UTC day, and an evening service can straddle UTC midnight.
export interface TapWindow {
  from: number;
  to: number;
  total: number;
  keywords: { state: string; taps: number }[];
}
export const tapStatsRange = (from: number, to: number) =>
  invoke<TapWindow>("tap_stats_range", { from, to });

// Link health. `status` is the HTTP code, or null when the request never got
// that far (then `error` says why). Booth-only.
export interface TapLinkCheck {
  url: string;
  status: number | null;
  error: string | null;
}
export const tapCheckLinks = (urls: string[]) =>
  invoke<TapLinkCheck[]>("tap_check_links", { urls });

// ---------------------------------------------------------------------------
// Event helper
// ---------------------------------------------------------------------------

export function on<T = unknown>(
  event: string,
  cb: (payload: T) => void,
): Promise<UnlistenFn> {
  if (IS_DEMO) {
    return Promise.resolve(demoOn(event, cb as (p: unknown) => void) as UnlistenFn);
  }
  if (IS_WEB) {
    let set = webHandlers.get(event);
    if (!set) {
      set = new Set();
      webHandlers.set(event, set);
    }
    const h = cb as WebHandler;
    set.add(h);
    return Promise.resolve((() => set!.delete(h)) as UnlistenFn);
  }
  // Tauri's unlisten first runs the webview's unregisterListener script, which
  // reads listeners[eventId].handlerId and throws when that entry isn't there:
  // the same unlisten called twice, or a quick mount and unmount that unlistens
  // before the webview defined the entry. It's async, so the throw surfaced as an
  // unhandled rejection (Sentry) and the Rust side unlisten was skipped, leaking
  // the listener. So: unlisten at most once, never reject, retry once a moment
  // later, and stop calling `cb` as soon as unlisten is asked for.
  let live = true;
  return tauriListen<T>(event, (e) => {
    if (live) cb(e.payload);
  }).then((real): UnlistenFn => {
    let done = false;
    const attempt = (): Promise<boolean> => {
      try {
        return Promise.resolve(real() as unknown).then(
          () => true,
          () => false,
        );
      } catch {
        return Promise.resolve(false);
      }
    };
    return () => {
      if (done) return;
      done = true;
      live = false;
      void attempt().then((ok) => {
        if (!ok) setTimeout(() => void attempt(), UNLISTEN_RETRY_MS);
      });
    };
  });
}

/** Wait before the one retry of a Tauri unlisten that failed. */
export const UNLISTEN_RETRY_MS = 100;

// ---- Reliability / diagnostics / backup / help (desktop only) ----
export interface KeepaliveStatus {
  installed: boolean;
  program: string | null;
  matchesCurrent: boolean;
  underLaunchd: boolean;
  inApplications: boolean;
  exe: string;
  keepAwake: boolean;
  /** Whether this platform can relaunch after a CRASH, or only start at login.
   *  macOS can (launchd); a Windows Run key cannot. */
  supervises?: boolean;
  /** Platform-specific "where the app must live" sentence, from the backend. */
  installHint?: string;
}
export const keepaliveStatus = () => invoke<KeepaliveStatus>("keepalive_status");
export const keepaliveInstall = () => invoke<KeepaliveStatus>("keepalive_install");
export const keepaliveUninstall = () => invoke<KeepaliveStatus>("keepalive_uninstall");
export const keepaliveRelaunch = () => invoke<void>("keepalive_relaunch");
export const keepAwakeSet = (on: boolean) => invoke<KeepaliveStatus>("keep_awake_set", { on });
/** Redacted support bundle (JSON text). `client` = what the UI knows; keep it non-secret. */
export const diagBundle = (client: Json) => invoke<string>("diag_bundle", { client });
export const diagOpenIssue = (repo: string, title: string, summary: string, systemLine: string) =>
  invoke<void>("diag_open_issue", { repo, title, summary, systemLine });
export const diagRecentLog = (n = 200) => invoke<string[]>("diag_recent_log", { n });
/** Open the bundled Adopter's Guide (offline) at a section id. */
export const helpOpen = (section?: string) => invoke<void>("help_open", { section });
export const backupExport = () => invoke<string>("backup_export");
export const backupImport = (text: string) => invoke<{ restored: string[] }>("backup_import", { text });
/** Where problems get reported — adopters running a fork change this once. */
export const REPORT_REPO = "whiteoakmedia/prodeck";
export const DOCS_URL = "https://whiteoakmedia.github.io/prodeck/ADOPTERS_GUIDE.html";

/** OBS Studio state, from obs-websocket 5. */
export interface ObsSnapshot {
  connected: boolean;
  version: string;
  scene: string;
  scenes: string[];
  streaming: boolean;
  recording: boolean;
  streamMs: number;
  recordMs: number;
  /** 0–1. null when OBS cannot reach the streaming service at all. */
  congestion: number | null;
  skippedFrames: number;
  totalFrames: number;
  droppedPct: number;
  error: string | null;
}
export const obsState = () => invoke<ObsSnapshot>("obs_state");

/** OpenLP's live item, its slides and the service order (openlp.rs). */
export interface OpenLpSnapshot {
  connected: boolean;
  item: { id: string; title: string; plugin: string } | null;
  /** 0 based. */
  slide: number;
  slides: { tag: string; text: string }[];
  items: { id: string; title: string; plugin: string }[];
  blank: boolean;
  theme: boolean;
  desktop: boolean;
  error: string | null;
}
export type OpenLpAction = "next_slide" | "prev_slide" | "next_item" | "prev_item" | "blank" | "theme" | "desktop" | "show";
export const openlpState = () => invoke<OpenLpSnapshot>("openlp_state");
export const openlpAction = (action: OpenLpAction) => invoke<void>("openlp_action", { action });
export const openlpGoItem = (id: string) => invoke<void>("openlp_go_item", { id });
export const openlpGoSlide = (index: number) => invoke<void>("openlp_go_slide", { index });
export const openlpReconnect = () => invoke<void>("openlp_reconnect");

/** One Vista lighting button on the dashboard (vista.rs); see lib/vista.ts. */
export interface VistaButton {
  label: string;
  color: string;
  kind: VistaKind;
  cue: string;
  list: string;
  panel: number;
  bank: number;
  row: number;
  col: number;
  grid: number;
  spb: string;
  level: number;
}
export type VistaKind = "go" | "release" | "fire" | "release_all" | "blackout" | "restore" | "playback" | "grid" | "spb" | "gm";
/** Press the booth's Vista button by its place in Settings. */
export const vistaPress = (index: number) => invoke<void>("vista_press", { index });
/** Admin tier only — this changes what the world sees. */
export const obsSetScene = (scene: string) => invoke<void>("obs_set_scene", { scene });

/** One source the switcher can put on this M/E, with the name the switcher uses. */
export interface AtemInput {
  id: number;
  name: string;
  short: string;
  /** A camera or other external input (not black, bars or a media player). */
  camera: boolean;
  /** Bit n set = it can go to M/E n (0-based). */
  meMask?: number;
}
/** Blackmagic ATEM state (atem.rs). Program and Preview are source ids. */
export interface AtemSnapshot {
  connected: boolean;
  /** The switcher finished sending its state. */
  ready: boolean;
  product: string;
  me: number;
  mes: number;
  program: number | null;
  preview: number | null;
  inTransition: boolean;
  /** Every M/E's tally, by 0-based index. Program/Preview above are the default M/E's. */
  buses?: { program: number | null; preview: number | null; inTransition: boolean }[];
  inputs: AtemInput[];
  error: string | null;
  /** Downstream keyers, by index (0-based). */
  dsks?: { index: number; onAir: boolean; inTransition: boolean; tie: boolean; fill: number | null; key: number | null }[];
  /** Used macro slots (0-based index). */
  macros?: { index: number; name: string; description: string }[];
  macroRunning?: number | null;
  macroWaiting?: boolean;
  /** Fade to Black, by M/E. */
  ftb?: { black: boolean; inTransition: boolean }[];
  /** The switcher's own tally by source id: 1 on air, 2 preview, 3 both. Only lit sources. */
  tally?: Record<string, number>;
  /** Link health: this session's start and the switcher's last packet (epoch ms), drops since ProDeck started. */
  linkSince?: number | null;
  lastHeard?: number | null;
  drops?: number;
}
/** A TV screen waiting to be paired (tv.rs). */
export interface TvPending {
  code: string;
  name: string;
  ip: string;
  waitingSecs: number;
}
export const tvPending = () => invoke<TvPending[]>("tv_pending");
/** `target`: a dashboard name, or "tally:all" for the camera tally board. */
export const tvApprove = (code: string, target: string, safe = false) => invoke<void>("tv_approve", { code, target, safe });
export const tvDismiss = (code: string) => invoke<void>("tv_dismiss", { code });
/** TVs that have checked in, newest version information first. */
export const tvScreens = () => invoke<import("./tvScreens").TvScreen[]>("tv_screens");
/** Ask one TV (its id) or "all" outdated TVs to update their app. Returns how many were asked. */
export const tvUpdate = (id: string) => invoke<number>("tv_update", { id });
/** Change what a TV shows: a dashboard name or "tally:all". */
export const tvShow = (id: string, target: string, safe = false) => invoke<void>("tv_show", { id, target, safe });
export const atemState = () => invoke<AtemSnapshot>("atem_state");
export const atemReconnect = () => invoke<void>("atem_reconnect");
/** Admin, or a member with the control grant: these change what the room and the stream see. */
/** `me` 0-based; absent = the M/E chosen in Settings. */
export const atemCut = (me?: number) => invoke<void>("atem_cut", { me: me ?? null });
export const atemAuto = (me?: number) => invoke<void>("atem_auto", { me: me ?? null });
/** Downstream key `index` (0-based) on or off at once; `on` absent = toggle. */
export const atemDskOnAir = (index: number, on?: boolean) => invoke<void>("atem_dsk_on_air", { index, on: on ?? null });
/** Downstream key on or off with its own transition. */
export const atemDskAuto = (index: number) => invoke<void>("atem_dsk_auto", { index });
export const atemMacroRun = (index: number) => invoke<void>("atem_macro_run", { index });
export const atemMacroStop = () => invoke<void>("atem_macro_stop");
export const atemMacroContinue = () => invoke<void>("atem_macro_continue");
/** Fade to Black, or back from it. */
export const atemFtb = (me?: number) => invoke<void>("atem_ftb", { me: me ?? null });
export const atemSetPreview = (source: number, me?: number) => invoke<void>("atem_set_preview", { source, me: me ?? null });

// ---------------------------------------------------------------- Lighting
// ProDeck Lighting (src-tauri/src/lighting.rs): the screens send channel
// values; the booth mixes and sends DMX to the Enttec 40 times a second.
export interface LightingStatus {
  connected: boolean;
  port: string | null;
  error: string | null;
  framesSent: number;
  /** Whether ProDeck uses the USB box at all. */
  usbOn?: boolean;
  /** Each network output, by id. */
  net?: NetState[];
}
/** Lighting over the network (Setup): Art-Net or sACN, one universe each. */
export interface NetOutput {
  id: string;
  kind: "artnet" | "sacn";
  /** Art-Net port-address from 0; sACN universe from 1. */
  universe: number;
  /** A node's address, or empty for everyone on the network. */
  target: string;
  on: boolean;
  /** Which of ProDeck's universes it carries; 1 when missing. */
  source?: number;
}
export interface NetState {
  id: string;
  ok: boolean;
  error: string | null;
  packets: number;
  to: string;
}
export interface LightingSnapshot {
  status: LightingStatus;
  /** The 512 channels going out right now. */
  frame: number[];
  grandMaster: number;
  blackout: boolean;
}
export const loadLighting = () => invoke<unknown>("load_lighting");
export const saveLighting = (data: unknown) => invoke<void>("save_lighting", { data });
export const lightingSetPatch = (patch: { defaults: number[]; intensity: number[]; snap?: number[] }) =>
  invoke<void>("lighting_set_patch", { patch });
export const lightingSetProgrammer = (values: [number, number][]) => invoke<void>("lighting_set_programmer", { values });
export const lightingSetPlayback = (id: string, level: number, values?: [number, number][]) =>
  invoke<void>("lighting_set_playback", { id, level, values: values ?? null });
export const lightingRemovePlayback = (id: string) => invoke<void>("lighting_remove_playback", { id });
export const lightingSetMaster = (grandMaster: number, blackout: boolean) =>
  invoke<void>("lighting_set_master", { grandMaster, blackout });
/** Lighting from a phone (Director): what's on stage, and a button press. */
export interface LightingDeckState {
  look: string;
  number: number;
  next: string;
  blackout: boolean;
  haze: boolean;
  follow: boolean;
  looks: string[];
}
export const lightingDeckState = () => invoke<LightingDeckState | null>("lighting_deck_state");
export const lightingDeck = (action: string, n = 0, text = "") => invoke<void>("lighting_deck", { action, n, text });
/** What's on stage, for Stream Deck key feedback (deck-state's "lighting"). */
export const lightingSetDeckState = (state: Json) => invoke<void>("lighting_set_deck_state", { state });
/** Save the lighting setup to the Desktop; returns where it went. */
export const lightingExport = (text: string) => invoke<string>("lighting_export", { text });
/** Build's Live mode: only the look being built goes out, from black. */
export const lightingSetSolo = (on: boolean) => invoke<void>("lighting_set_solo", { on });
/** Where the universe goes: the USB box and network outputs. */
export const lightingSetOutputs = (usb: boolean, net: NetOutput[]) => invoke<void>("lighting_set_outputs", { usb, net });
/** What the lights do when ProDeck quits: go dark, or stay as they are. */
export const lightingSetQuit = (dark: boolean) => invoke<void>("lighting_set_quit", { dark });
export interface LightkeyFile {
  path: string;
  name: string;
  /** Seconds since 1970. */
  modified: number;
}
/** Lightkey projects on the booth computer, newest first. */
export const lightingLightkeyProjects = () => invoke<LightkeyFile[]>("lighting_lightkey_projects");
/** A Lightkey project's bytes, read by the booth rather than the page. */
export const lightingReadLightkey = (path: string) => invoke<ArrayBuffer>("lighting_read_lightkey", { path });
export interface LightingCopy {
  name: string;
  /** Seconds since 1970. */
  at: number;
  label: string;
}
/** Keep a copy of the lighting setup before a big change. */
export const lightingCopySave = (label: string, text: string) => invoke<void>("lighting_copy_save", { label, text });
/** The kept copies, newest first. */
export const lightingCopies = () => invoke<LightingCopy[]>("lighting_copies");
export const lightingCopyRead = (name: string) => invoke<string>("lighting_copy_read", { name });
export const lightingState = () => invoke<LightingSnapshot>("lighting_state");
/** Fade the stage to a look over `fadeSecs`. */
export const lightingGo = (values: [number, number][], fadeSecs: number) => invoke<void>("lighting_go", { values, fadeSecs });
/** Start, change or stop a set of effects ("look:" on stage, "edit:" in Build). */
export const lightingSetEffects = (group: string, effects: import("./lighting/effects").EngineEffect[]) =>
  invoke<void>("lighting_set_effects", { group, effects });
/** Area sliders: [channel, 0 to 1] for each intensity channel in an area. */
export const lightingSetScale = (scale: [number, number][]) => invoke<void>("lighting_set_scale", { scale });
export const lightingPorts = () => invoke<string[]>("lighting_ports");
