// Rehearse: the service, step by step, as the lights will play it. Each plan
// item, and inside each song each part in its arrangement order, with the
// look that plays there and anything worth a second look (faces left dark,
// nothing lit, a song with no looks). Shown on screen only, so it can be run
// any time without touching the stage. Pure, so it's tested without a plan.

import { groupKey, lookForGroup, sameSong, songLooks, type Look } from "./show";
import type { FixtureValues } from "./dmx";
import { tr } from "../i18n";

export interface RehearseItem {
  id: string;
  title: string;
  type: string;
  sections?: string[];
}

export interface RehearseStep {
  key: string;
  /** The plan item this belongs to. */
  item: string;
  /** For a song's part: its name in the arrangement ("Chorus 2"). */
  part?: string;
  /** The look that plays here; null when nothing new plays. */
  look: Look | null;
  /** What stays on when nothing new plays. */
  stays: Look | null;
  /** How it comes on, in a few words. */
  how: string;
  warnings: string[];
}

const lit = (v: FixtureValues | undefined) => (v?.intensity ?? 0) > 0.02 || (!!v?.color && v.intensity === undefined && Math.max(v.color.r, v.color.g, v.color.b) > 10);
const MEANT_DARK = /black|dark|off|prayer|silence|candle/i;

/** What's worth checking in a look. `front` is the front light's lights. */
export function lookWarnings(look: Look, front: string[]): string[] {
  const out: string[] = [];
  const vals = Object.values(look.values);
  const anyLit = vals.some(lit) || vals.some((v) => v.raw && Object.values(v.raw).some((x) => x > 0));
  if (!anyLit && !look.effects.length) out.push(tr("Nothing is lit"));
  else if (front.length && !front.some((id) => lit(look.values[id])) && !MEANT_DARK.test(look.name)) out.push(tr("Faces are dark: no front light"));
  return out;
}

/** The service as the lights will play it. */
export function rehearsal(items: RehearseItem[], looks: Look[], front: string[]): RehearseStep[] {
  const steps: RehearseStep[] = [];
  let on: Look | null = null;
  const push = (s: Omit<RehearseStep, "stays" | "warnings">) => {
    const warnings = s.look ? lookWarnings(s.look, front) : [];
    steps.push({ ...s, stays: s.look ? null : on, warnings });
    if (s.look) on = s.look;
  };
  for (const it of items) {
    if (it.type === "header") continue;
    const song = /song/i.test(it.type);
    const mine = songLooks(looks, it.title);
    const byPlan = looks.find((l) => l.trigger.kind === "pco" && l.trigger.title.trim().toLowerCase() === it.title.trim().toLowerCase());
    const own = byPlan ?? mine.find((l) => !l.section) ?? null;
    const how = own ? (own.trigger.kind === "pco" ? tr("Plays when the plan reaches it") : tr("Its look: tap it on Run, or GO")) : "";
    push({ key: it.id, item: it.title, look: own, how: own ? how : tr("Nothing new plays") });
    if (!own && song && !mine.length) steps[steps.length - 1].warnings.push(tr("No looks for this song yet"));
    // A song's look carried into a moment that isn't that song (the sermon
    // in the last chorus's colours) is usually a missing look.
    const held = steps[steps.length - 1].stays;
    if (!own && !song && held?.song && !sameSong(it.title, held.song)) steps[steps.length - 1].warnings.push(tr`Still in ${held.song}'s look`);
    if (!song) continue;
    // Its parts, in arrangement order when the plan has one. A part plays
    // when its slides come up; the song's own part wins over an every-song one.
    const partLook = (name: string) =>
      looks.find((l) => l.trigger.kind === "group" && l.trigger.song && sameSong(it.title, l.trigger.song) && groupKey(l.trigger.name) === groupKey(name)) ??
      mine.find((l) => l.section && groupKey(l.section) === groupKey(name)) ??
      looks.find((l) => l.trigger.kind === "group" && !l.trigger.song && groupKey(l.trigger.name) === groupKey(name)) ??
      lookForGroup(looks, it.title, name);
    const order = it.sections?.length ? it.sections : mine.filter((l) => l.section).map((l) => l.section!);
    order.forEach((name, n) => {
      const look = partLook(name);
      // A part whose look is already on (Chorus, Chorus) changes nothing.
      if (look && on?.id === look.id) return;
      push({ key: `${it.id}:${n}`, item: it.title, part: name, look, how: look ? tr`On the ${name} slides` : tr("Nothing new plays") });
    });
  }
  return steps;
}
