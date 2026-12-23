// Starter checklists — pre-built volunteer lists a new church can add with one
// click, so the Checklists page isn't empty on day one. Pure data plus two
// helpers; nothing here touches React.

import {
  loadChecklistsNow,
  saveChecklistsNow,
  uid,
  type Checklist,
  type ChItem,
  type Visibility,
} from "../checklistStore";
import { tr } from "./i18n";

export interface StarterItem {
  text: string;
  /** A gotcha worth a sentence. Folded into the step text on build — ChItem
   *  has no note field and the phone UI shows one line per step. */
  note?: string;
}

export interface StarterChecklist {
  name: string;
  visibility: Visibility;
  /** PCO position when visibility is "position"; matched loosely ("Audio"
   *  covers "Audio A2"). */
  position?: string;
  items: StarterItem[];
}

export const STARTER_CHECKLISTS: StarterChecklist[] = [
  {
    name: tr("Booth Startup"),
    visibility: "all",
    items: [
      {
        text: tr("Power up in order: console and stage boxes, then processing, amps last"),
        note: tr("Amps first means every later power-on thumps through the house."),
      },
      { text: tr("Wake the booth Mac, open ProPresenter, confirm it is on the production network") },
      { text: tr("Stage displays on and showing ProPresenter's stage output, not the desktop") },
      { text: tr("Confidence monitor readable from the platform — lyrics, clock, and messages") },
      { text: tr("Stream encoder on and seeing program video with audio") },
      { text: tr("ProDeck connection lights green: ProPresenter, Planning Center, console") },
      { text: tr("Fresh batteries in every wireless mic and pack; used ones out of the drawer") },
      { text: tr("Load today's playlist in ProPresenter and clear to logo") },
    ],
  },
  {
    name: tr("Audio Engineer"),
    visibility: "position",
    position: "Audio",
    items: [
      {
        text: tr("Recall the Sunday base scene before anyone touches a fader"),
        note: tr("Never build on whatever Wednesday night left behind."),
      },
      { text: tr("Line check in order: drums, bass, keys, guitars, vocals, then speaking mics") },
      { text: tr("RF scan, then confirm every receiver shows lock and clean RF") },
      { text: tr("Set monitor mixes with the musicians on stage, one at a time") },
      {
        text: tr("Test the pastor's mic with the person actually speaking, at their volume"),
        note: tr("A tech at conversational level tells you nothing about a preacher."),
      },
      { text: tr("Confirm the stream and record feed is getting a mix, not just the house send") },
      { text: tr("Arm the recording and confirm it is actually writing") },
      { text: tr("Save the scene under today's date — do not overwrite the base") },
      { text: tr("Mute all speaking mics; unmute only on cue") },
    ],
  },
  {
    name: tr("ProPresenter Operator"),
    visibility: "position",
    position: "ProPresenter",
    items: [
      { text: tr("Import today's plan from Planning Center; every song is in the playlist") },
      {
        text: tr("Proof lyrics against the arrangement the band is actually playing — verse order, repeats, tag"),
        note: tr("Ask the worship leader. The PCO arrangement is not always what they rehearsed."),
      },
      { text: tr("Every song has the right theme and background; no leftover placeholder slides") },
      { text: tr("Lower thirds: names and titles spelled correctly for everyone speaking today") },
      { text: tr("Announcement loop built, timed, and set to play pre-service") },
      { text: tr("Stage display layout shows lyrics plus clock; confidence monitor is not the audience feed") },
      { text: tr("Sermon slides loaded and scripture checked against the translation being read") },
      { text: tr("Run the first two songs with the band to catch slide-order surprises") },
      { text: tr("Clear to logo after the last cue — never leave the final slide up") },
    ],
  },
  {
    name: tr("Camera / Switcher"),
    visibility: "position",
    position: "Camera",
    items: [
      { text: tr("Cameras on, lens caps off, every input showing signal on the switcher") },
      {
        text: tr("White balance all cameras to the same card under service lighting"),
        note: tr("Do it with stage lights at show level, not house lights."),
      },
      { text: tr("Focus and frame every shot; set a safe wide as the fallback") },
      { text: tr("Tally lights working on every camera") },
      { text: tr("Program and preview inputs labeled correctly on the switcher") },
      { text: tr("Stream output shows the switcher's program with audio, not a test pattern") },
      { text: tr("Lower-thirds bus keyed and tested on preview") },
      { text: tr("Start the program recording and confirm it is writing") },
      { text: tr("Comms check with every camera operator") },
    ],
  },
  {
    name: tr("Production Lead — Shutdown"),
    visibility: "admin",
    items: [
      {
        text: tr("Stop the recording; confirm the file is saved and plays back"),
        note: tr("Check the length before you power anything down."),
      },
      { text: tr("End the stream on the platform, not just the encoder") },
      { text: tr("All wireless batteries on charge; dead ones in the charger, not the drawer") },
      { text: tr("Save the console show file under today's date, then power down without recalling") },
      { text: tr("Power down in reverse: amps first, then processing, then console and stage boxes") },
      { text: tr("ProPresenter cleared to logo and closed; Mac to sleep, not shut down mid-update") },
      { text: tr("Cameras off, lens caps on, PTZ cameras homed") },
      { text: tr("Stage and house lights to the lock-up preset") },
      { text: tr("Doors locked and booth secured") },
    ],
  },
];

const norm = (s: string) => s.trim().toLowerCase();

/** Starters not yet present, by name (case-insensitive). */
export function missingStarterChecklists(existing: Checklist[]): StarterChecklist[] {
  const have = new Set(existing.map((c) => norm(c.name)));
  return STARTER_CHECKLISTS.filter((s) => !have.has(norm(s.name)));
}

function toItem(it: StarterItem): ChItem {
  return {
    id: uid(),
    text: it.note ? `${it.text}. ${it.note}` : it.text,
    done: false,
  };
}

/** The Checklist objects to ADD for `existing`. Pure: fresh ids every call,
 *  items unchecked, starters whose name already exists are skipped. */
export function buildStarterChecklists(existing: Checklist[]): Checklist[] {
  return missingStarterChecklists(existing).map((s) => ({
    id: uid(),
    name: s.name,
    items: s.items.map(toItem),
    due: null,
    schedule: [],
    activeDue: null,
    visibility: s.visibility,
    role: s.visibility === "position" ? s.position : undefined,
  }));
}

/** Load, append the missing starters, save. Resolves to how many were added
 *  (0 when nothing was missing — no write in that case). Callable from
 *  outside React; a mounted ChecklistProvider picks the new lists up itself. */
export async function addStarterChecklists(): Promise<number> {
  const { data } = await loadChecklistsNow();
  const added = buildStarterChecklists(data);
  if (added.length === 0) return 0;
  await saveChecklistsNow([...data, ...added]);
  return added.length;
}
