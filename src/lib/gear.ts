// What a church has. ProDeck connects to a lot; a church on OpenLP with an
// SQ and no lights shouldn't wade through ProPresenter, Routing and Lighting
// to find its own things. One list, picked in first-run setup or in
// Settings, decides which pages, Settings cards, tiles, help topics and tour
// cards show. Three rules keep anything from going missing:
//   1. Anything set up always shows, ticked or not (configuredGear).
//   2. Never picked (gear_set false) shows everything; App fills the list in
//      once from what's set up (inferGear) and says so.
//   3. "Show everything" (gear_all) turns the whole thing off.

import type { Settings } from "./tauri";
import { tr } from "./i18n";

export type GearId =
  | "propresenter"
  | "openlp"
  | "pco"
  | "chop"
  | "ga4"
  | "desk"
  | "recording"
  | "waves"
  | "music"
  | "obs"
  | "atem"
  | "ndi"
  | "tv"
  | "lighting"
  | "vista"
  | "taplink";

export interface GearItem {
  id: GearId;
  label: string;
  what: string;
}

export const GEAR_GROUPS: { group: string; items: GearItem[] }[] = [
  {
    group: tr("Slides"),
    items: [
      { id: "propresenter", label: "ProPresenter", what: tr("Live slides, timers, stage messages, macros") },
      { id: "openlp", label: "OpenLP", what: tr("Live slides and the service order") },
    ],
  },
  {
    group: tr("Planning and online"),
    items: [
      { id: "pco", label: "Planning Center Services", what: tr("Plans, teams, call times, mics") },
      { id: "chop", label: "Church Online Platform", what: tr("Viewers, prayer requests, salvations") },
      { id: "ga4", label: "Google Analytics", what: tr("Live viewers on your stream page") },
    ],
  },
  {
    group: tr("Sound"),
    items: [
      { id: "desk", label: tr("A digital sound desk"), what: tr("Allen & Heath, Behringer, Midas or Yamaha") },
      { id: "recording", label: tr("Multitrack recording"), what: tr("Dante Virtual Soundcard or a USB desk") },
      { id: "waves", label: tr("Tracks or vocal tuning that change key"), what: tr("Waves or a tracks rig, over MIDI or OSC") },
      { id: "music", label: tr("Walk-in music"), what: tr("Spotify or Apple Music on this computer") },
    ],
  },
  {
    group: tr("Video and screens"),
    items: [
      { id: "obs", label: "OBS Studio", what: tr("Your stream and recording") },
      { id: "atem", label: "Blackmagic ATEM", what: tr("Video switcher and camera tally") },
      { id: "ndi", label: tr("NDI cameras"), what: tr("A stage feed on a dashboard") },
      { id: "tv", label: tr("TVs around the building"), what: tr("Fire TV sticks showing slides or dashboards") },
    ],
  },
  {
    group: tr("Lights and giving"),
    items: [
      { id: "lighting", label: tr("Lights run by ProDeck"), what: tr("USB DMX box, Art-Net or sACN") },
      { id: "vista", label: tr("A Chroma-Q Vista desk"), what: tr("Buttons that fire its cues") },
      { id: "taplink", label: tr("TapLink giving discs"), what: tr("NFC discs in the lobby") },
    ],
  },
];

export const ALL_GEAR: GearId[] = GEAR_GROUPS.flatMap((g) => g.items.map((i) => i.id));
export const GEAR_LABEL = Object.fromEntries(GEAR_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<GearId, string>;

type S = Partial<Settings> | null | undefined;

/** Gear this booth has already set up, read from settings alone. */
export function configuredGear(s: S): GearId[] {
  if (!s) return [];
  const on: [GearId, unknown][] = [
    ["propresenter", s.pp_host?.trim()],
    ["openlp", s.openlp_enabled],
    ["pco", s.pco_app_id?.trim() || s.pco_client_id?.trim()],
    ["chop", s.chop_domain?.trim()],
    ["ga4", s.ga4_property_id?.trim()],
    ["desk", s.avantis_enabled],
    // A recorder set up by channel (names or sources) counts, not just a
    // chosen device: Cornerstone's has no device picked (2026-12-08).
    ["recording", s.multitrack_device?.trim() || Object.keys(s.multitrack_names ?? {}).length || Object.keys(s.multitrack_sources ?? {}).length],
    ["waves", s.keysend_enabled],
    ["music", s.music_app?.trim()],
    ["obs", s.obs_enabled],
    ["atem", s.atem_enabled],
    ["vista", s.vista_enabled],
    ["taplink", s.tap_enabled],
  ];
  return on.filter(([, v]) => !!v).map(([id]) => id);
}

/**
 * The gear to show, or null for everything (never picked, or Show
 * everything). `inUse` is gear the booth knows is in use beyond settings:
 * lights patched, TVs paired.
 */
export function shownGear(s: S, inUse: GearId[] = []): Set<GearId> | null {
  if (!s || s.gear_all || !s.gear_set) return null;
  const picked = (s.gear ?? []).filter((g): g is GearId => (ALL_GEAR as string[]).includes(g));
  return new Set([...picked, ...configuredGear(s), ...inUse]);
}

/** Does something that needs any of `needs` show? No needs = always. */
export function shows(needs: readonly GearId[] | undefined, shown: Set<GearId> | null): boolean {
  return shown === null || !needs?.length || needs.some((g) => shown.has(g));
}

/* ------------------------------------------------- what needs what */

/** Sidebar pages (App.tsx ids). Pages not listed always show. */
export const PAGE_GEAR: Record<string, GearId[]> = {
  propresenter: ["propresenter"],
  captions: ["propresenter"],
  planning: ["pco"],
  routing: ["desk", "recording"],
  lighting: ["lighting"],
  recording: ["recording"],
};

/** Settings cards (set-… anchors). Cards not listed always show. */
export const CARD_GEAR: Record<string, GearId[]> = {
  "set-pp": ["propresenter"],
  "set-gemini": ["propresenter"],
  "set-openlp": ["openlp"],
  "set-avantis": ["desk"],
  "set-automix": ["desk"],
  "set-autopilot": ["desk"],
  "set-recorder": ["recording"],
  "set-songkey": ["waves"],
  "set-music": ["music"],
  "set-obs": ["obs"],
  "set-atem": ["atem"],
  "set-tally": ["atem"],
  "set-ndi": ["ndi"],
  "set-tv": ["tv"],
  "set-vista": ["vista"],
  "set-chop": ["chop"],
  "set-ga4": ["ga4"],
  "set-taplink": ["taplink"],
};

/** Dashboard tiles by type. Every tile is listed; [] = always. */
export const WIDGET_GEAR: Record<string, GearId[]> = {
  health_strip: [],
  run_order: [],
  service_timeline: [],
  service_clock: [],
  service_tracking: [],
  readiness: [],
  crew_qr: [],
  clock: [],
  checklist: [],
  audio_meter: [],
  listen: [],
  stream_monitor: [],
  openlp: ["openlp"],
  slide_preview: ["propresenter"],
  slide_grid: ["propresenter"],
  timer: ["propresenter"],
  lobby_tv: ["propresenter"],
  stage_message: ["propresenter"],
  child_call: ["propresenter"],
  confidence: ["propresenter"],
  pro_macros: ["propresenter"],
  tap_link: ["taplink"],
  live_viewers: ["ga4"],
  show_flow: ["pco"],
  plan_item: ["pco"],
  people: ["pco"],
  song_leaders: ["pco"],
  mic_assignment: ["pco"],
  stage_call: ["pco"],
  avantis: ["desk"],
  automix: ["desk"],
  key_change: ["waves"],
  recorder: ["recording"],
  walk_in_music: ["music"],
  obs: ["obs"],
  atem: ["atem"],
  "atem-macros": ["atem"],
  switcher_cues: ["atem"],
  video_input: ["ndi"],
  church_online: ["chop"],
  lx_go: ["lighting"],
  lx_looks: ["lighting"],
  lx_stage: ["lighting"],
  lx_levels: ["lighting"],
  lx_room: ["lighting"],
  lx_atmos: ["lighting"],
  lx_service: ["lighting"],
  lx_status: ["lighting"],
  vista: ["vista"],
};

/** Help groups that belong to one kind of gear. */
const HELP_GROUP_GEAR: Record<string, GearId[]> = {
  ProPresenter: ["propresenter"],
  "Planning Center": ["pco"],
  "Sound console": ["desk"],
  Lighting: ["lighting"],
  TapLink: ["taplink"],
};

/**
 * Does a dashboard template show? Not when every tile in it that needs gear
 * needs gear the church doesn't have (the Lighting dashboard without lights).
 */
export function templateShows(widgetTypes: string[], shown: Set<GearId> | null): boolean {
  const geared = widgetTypes.filter((t) => (WIDGET_GEAR[t] ?? []).length > 0);
  return !geared.length || geared.some((t) => shows(WIDGET_GEAR[t], shown));
}

/** The gear first-run setup works from: what's ticked plus what's set up. Nothing ticked = everything. */
export function pickedGear(picked: GearId[], s: S): Set<GearId> | null {
  return picked.length ? new Set([...picked, ...configuredGear(s)]) : null;
}

/** What a help topic is about: its Settings card first, then its group. */
export function topicGear(t: { group: string; settings?: string }): GearId[] {
  return (t.settings && CARD_GEAR[t.settings]) || HELP_GROUP_GEAR[t.group] || [];
}

/* ------------------------------------------------- filling it in */

/**
 * The list for a booth that has never picked: what's set up, plus tiles on
 * its dashboards, lights patched, TVs paired and a Planning Center sign-in.
 */
export function inferGear(
  s: S,
  extra: { widgetTypes?: string[]; lights?: number; tvs?: number; pcoSignedIn?: boolean } = {},
): GearId[] {
  const got = new Set<GearId>(configuredGear(s));
  for (const t of extra.widgetTypes ?? []) for (const g of WIDGET_GEAR[t] ?? []) got.add(g);
  if ((extra.lights ?? 0) > 0) got.add("lighting");
  if ((extra.tvs ?? 0) > 0) got.add("tv");
  if (extra.pcoSignedIn) got.add("pco");
  return ALL_GEAR.filter((g) => got.has(g));
}

/** The names of the gear behind cards a section is hiding, for one line. */
export function hiddenGearNames(cards: string[], shown: Set<GearId> | null): string[] {
  if (!shown) return [];
  const names: string[] = [];
  for (const c of cards) {
    const needs = CARD_GEAR[c];
    if (!needs || shows(needs, shown)) continue;
    for (const g of needs) if (!names.includes(GEAR_LABEL[g])) names.push(GEAR_LABEL[g]);
  }
  return names;
}
