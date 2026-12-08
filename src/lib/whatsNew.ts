// "What's new in ProDeck": a full screen showcase of the features added since
// 0.9.109, shown once on the booth after the update that carries it, and
// reopened any time from Help or Settings, Help & support.
//
// It's keyed to an EDITION, not the app version: patch releases that don't
// change this list don't bring it back, and a new edition shows once more.
// The copy lives here so a test can hold it to the house rules (no dashes,
// at most one exclamation mark) and check every link goes somewhere real.

import type { GearId } from "./gear";
import { TIP_URL } from "./tip";

export const WHATS_NEW_EDITION = "2026-12-lighting";
export const SEEN_KEY = "prodeck.whatsNewSeen";
/** Window event that reopens the showcase from anywhere (Help, Settings). */
export const WHATS_NEW_EVENT = "prodeck:whats-new";

export function openWhatsNew() {
  window.dispatchEvent(new Event(WHATS_NEW_EVENT));
}

type Store = Pick<Storage, "getItem" | "setItem">;
const local = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export function readSeen(s: Store | null = local()): string | null {
  try {
    return s?.getItem(SEEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export function markSeen(s: Store | null = local(), edition = WHATS_NEW_EDITION) {
  try {
    s?.setItem(SEEN_KEY, edition);
  } catch {
    /* storage unavailable: it shows again next launch, which is harmless */
  }
}

export interface ShowContext {
  /** Phones, kiosks and other browsers never get it: the booth only. */
  isWeb: boolean;
  kiosk: boolean;
  /** Demo mode on a real machine is someone evaluating; leave it alone. */
  demo: boolean;
  /** null while settings are still loading. */
  freshInstall: boolean | null;
  /** A service is running by the clock: never cover the dashboard then. */
  inService: boolean;
  /** Another full screen thing is up (the startup service wizard). */
  otherOverlay: boolean;
}

/**
 * - "skip": not for this screen, or already seen. Do nothing.
 * - "mark": a brand new install. Everything is new, Setup is the right
 *   first screen, so record the edition as seen without showing it.
 * - "wait": not now; ask again when something changes.
 * - "show": open it (and mark it seen).
 */
export type Decision = "skip" | "mark" | "wait" | "show";

export function decide(seen: string | null, ctx: ShowContext, edition = WHATS_NEW_EDITION): Decision {
  if (ctx.isWeb || ctx.kiosk || ctx.demo) return "skip";
  if (seen === edition) return "skip";
  if (ctx.freshInstall === null) return "wait";
  if (ctx.freshInstall) return "mark";
  if (ctx.inService || ctx.otherOverlay) return "wait";
  return "show";
}

// ------------------------------------------------------------------ content

export type Art =
  | "app"
  | "page"
  | "comms"
  | "tally"
  | "lock"
  | "tv"
  | "poster"
  | "ipad"
  | "screens"
  | "lighting"
  | "vista"
  | "patch"
  | "follow";

export interface Feature {
  id: string;
  title: string;
  /** One short line under the title. */
  tagline: string;
  what: string;
  /** How to set it up, in order. */
  steps: string[];
  /** Settings card anchor for the "Set it up" button. */
  settings?: string;
  /** Used instead of `settings` when the ATEM isn't connected yet. */
  settingsWithoutAtem?: string;
  /** Label for the Settings button. */
  settingsLabel?: string;
  /** A page to open instead of Settings (App.tsx page ids). */
  page?: "lighting" | "website" | "dashboard";
  /** Label for the page button. */
  pageLabel?: string;
  /** For Lighting: open Setup on this part (the setup walk or the patch map). */
  lightingPart?: "walk" | "patch";
  /** Help topic id for "Read more". */
  help?: string;
  /** Big headline cards get an animated picture. */
  art?: Art;
  /** The Church Studio showcase: two columns on a wide screen, a try it box in place of the setup steps. */
  showcase?: boolean;
  /** Only for churches with this gear (lib/gear.ts); none = everyone. */
  needs?: GearId[];
  /** Small cards get an icon (components/Icon names). */
  icon?: string;
  /** The app's own colours (App.css tokens): accent, live, good, warn. */
  tone: "accent" | "live" | "good" | "warn";
}

/** Pages a card can open; the test holds `page` to these. */
export const TOUR_PAGES = ["lighting", "website", "dashboard"] as const;

export const HERO = {
  kicker: "Big update: Lighting",
  title: "What's new in ProDeck",
  sub: "A lighting console your volunteers can run, a setup walk that brings your rig in from Vista 3, and a new website for your church from the team behind ProDeck. Here's everything that's new, and where to find it.",
  footer: "You can open this again any time from Help.",
};

export const HEADLINERS: Feature[] = [
  {
    id: "lighting",
    art: "lighting",
    tone: "live",
    title: "Lighting, a console made for volunteers",
    tagline: "Tap a look, press GO, done.",
    what:
      "The new Lighting page runs your stage and house lights from the booth computer. Volunteers tap a look and press GO for the next one, ride the area sliders and hold for blackout, with the whole service laid out underneath. It works with a USB DMX box like an Enttec DMX USB Pro, or with lights on your network over sACN or ArtNet, up to eight universes.",
    steps: [
      "Plug in your USB DMX box, or have your lights on the network.",
      "Open Lighting in the sidebar and press Start setup.",
      "Set a lighting PIN so volunteers only get Run.",
    ],
    page: "lighting",
    pageLabel: "Open Lighting",
    help: "lighting-start",
  },
  {
    id: "vista",
    art: "vista",
    tone: "accent",
    title: "Bring your rig in from Vista 3",
    tagline: "Or a patch list, Lightkey, or 2,400 lights to pick from.",
    what:
      "The setup walk takes a new rig from nothing to looks, one step at a time. Pick your Vista 3 show file and every light comes across with its type, mode and address. A patch list from another lighting app works too, and lights ProDeck doesn't know are looked up in the free fixture libraries.",
    steps: [
      "Lighting, Setup, Setup walk.",
      "Bring in your lights: a .v3s show, a patch list, or search the library.",
      "Then check addresses, connect, test each light, lay out the room and add starter looks.",
    ],
    page: "lighting",
    lightingPart: "walk",
    pageLabel: "Start the setup walk",
    help: "lighting-setup",
  },
  {
    id: "patch",
    needs: ["lighting"],
    art: "patch",
    tone: "good",
    title: "A patch map you can drag",
    tagline: "Every address, every universe, at a glance.",
    what:
      "See every light's channels on one grid. Drag a light to move it, overlaps show red, and Tidy addresses spaces them all out in one go. Save an address sheet for whoever climbs the ladder, and open any light type to match its channels to the manual. The change stays with your church.",
    steps: [
      "Lighting, Setup, Patch.",
      "Drag a light, or tap an empty channel to add one there.",
      "Save address sheet, then set each light to match.",
    ],
    page: "lighting",
    lightingPart: "patch",
    pageLabel: "Open the patch map",
    help: "lighting-patch",
  },
  {
    id: "follow",
    needs: ["lighting"],
    art: "follow",
    tone: "warn",
    title: "Looks that follow the service",
    tagline: "ProPresenter slides, songs and the plan.",
    what:
      "Put a look on an exact ProPresenter slide or a Planning Center item, give each song its own colour, and the lights move on with the slides. Lights can take their colours from what's on the screens, effects keep to the band's tempo, and ProDeck can draft looks for this week's plan from a sentence.",
    steps: [
      "Lighting, Show: drop looks onto slides and plan items.",
      "Build: make your own looks, or start from the starter looks.",
      "Run follows along on Sunday.",
    ],
    page: "lighting",
    pageLabel: "Open Lighting",
    help: "lighting-show",
  },
  {
    id: "website",
    showcase: true,
    tone: "accent",
    title: "Your church's new website, ready in about two minutes",
    tagline: "Church Studio, from the team behind ProDeck.",
    what:
      "Church Studio builds your new site from the one you have, or from your church's name if you don't have one. Then it keeps working after you publish.",
    steps: [
      "Open Website in the sidebar.",
      "Type your church's website, or its name if it doesn't have one.",
      "Press See my new site.",
    ],
    page: "website",
    pageLabel: "More about Church Studio",
  },
];

export const ALSO_NEW: Feature[] = [
  {
    id: "lighting-keys",
    needs: ["lighting"],
    icon: "grid",
    tone: "accent",
    title: "Lights from a Stream Deck or MIDI",
    tagline: "Keys, faders and MIDI learn.",
    what: "Run looks, GO and blackout from Stream Deck keys, and ride levels on MIDI faders. Press MIDI learn and touch a key to link it.",
    steps: ["Lighting, Setup, Connections."],
    page: "lighting",
    help: "lighting-controls",
  },
  {
    id: "lighting-schedule",
    needs: ["lighting"],
    icon: "clock",
    tone: "good",
    title: "A schedule for the hazer and house lights",
    tagline: "On before doors, off after.",
    what: "The hazer, house lights and looks come on and go off by themselves on service days, with a warning when the hazer is low on fluid.",
    steps: ["Lighting, Setup, Schedule."],
    page: "lighting",
    help: "lighting-schedule",
  },
  {
    id: "lighting-widgets",
    needs: ["lighting"],
    icon: "dashboard",
    tone: "accent",
    title: "Lighting on your dashboards",
    tagline: "And Lights in Director on the phone.",
    what: "A full set of Lighting tiles and a ready made Lighting layout, and whoever runs Director can change looks from their phone.",
    steps: ["Add the Lighting tiles while editing a dashboard."],
    page: "dashboard",
    help: "lighting-run",
  },
  {
    id: "pro-steady",
    needs: ["propresenter"],
    icon: "slides",
    tone: "warn",
    title: "A steadier ProPresenter link",
    tagline: "One connection instead of nine.",
    what: "ProDeck now keeps one status connection to ProPresenter, and one slow answer no longer knocks it back, so busy ProPresenter computers stay steadier.",
    steps: ["Nothing to do."],
  },
];

/**
 * Supporting White Oak Media, who give ProDeck away. The same public page as
 * the sidebar's Support ProDeck link (lib/tip.ts); booth only, like the rest
 * of the showcase.
 */
export const SUPPORT = {
  /** Under the hero and in the top bar. */
  heroLine: "Free for every church, thanks to the people who support it.",
  kicker: "Keep ProDeck free",
  title: "Everything on this page is free. Help keep it that way.",
  text:
    "ProDeck is a gift from White Oak Media to every church, with no subscription. Donations from churches like yours pay for the time it takes to build what comes next.",
  points: [
    "Build the features churches ask for, like everything on this page.",
    "Keep ProDeck Crew on the App Store and Google Play.",
    "Keep ProDeck free for every church, big or small.",
  ],
  button: "Support ProDeck",
  url: TIP_URL,
};

/** Lighting reads this once when it opens and goes straight to Setup, that part. */
export const LIGHTING_OPEN_KEY = "lx-open-setup";

/** Where "Set it up" goes: tally settings only exist once an ATEM is on. */
export function settingsTarget(f: Feature, atemOn: boolean): string | undefined {
  if (!atemOn && f.settingsWithoutAtem) return f.settingsWithoutAtem;
  return f.settings;
}

/** Every string a viewer sees, for the copy rules test. */
/** The Church Studio card's own words: the road a guest takes, the try it box, and the pictures' labels. */
export const STUDIO_SHOWCASE = {
  road: ["Finds you on Google", "Plans a visit", "Gets a warm welcome", "In a seat Sunday"],
  roadLabel: "What your website does",
  boxLabel: "Your church's website, or its name if it doesn't have one",
  placeholder: "Your church's website or name",
  go: "See my new site",
  tooShort: "Type your church's website, or its full name.",
  perks: [
    ["Guest follow up", "A welcome right away, then friendly emails in your church's voice."],
    ["Sermons on autopilot", "Post to YouTube and your website gets the sermon page."],
    ["Planning Center built in", "Events and groups stay in sync, no double entry."],
  ] as [string, string][],
  fine: ["14 days free", "No card"],
  rating: "on Google",
  designs: ["Harbor", "Ink", "Beacon", "Voltage", "Sanctuary", "Evergreen"],
  guest: "Maria plans a visit Sunday",
  guestSub: "Welcome email sent",
};

export function allCopy(): string[] {
  const out = [HERO.kicker, HERO.title, HERO.sub, HERO.footer, SUPPORT.heroLine, SUPPORT.kicker, SUPPORT.title, SUPPORT.text, ...SUPPORT.points, SUPPORT.button];
  for (const f of [...HEADLINERS, ...ALSO_NEW]) {
    out.push(f.title, f.tagline, f.what, ...f.steps);
    if (f.settingsLabel) out.push(f.settingsLabel);
    if (f.pageLabel) out.push(f.pageLabel);
  }
  const S = STUDIO_SHOWCASE;
  out.push(...S.road, ...S.perks.flat(), S.roadLabel, S.boxLabel, S.placeholder, S.go, S.tooShort, ...S.fine, S.rating, ...S.designs, S.guest, S.guestSub);
  return out;
}
