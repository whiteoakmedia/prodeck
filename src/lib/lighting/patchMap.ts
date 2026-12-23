// The patch map: where every light sits in each universe's 512 channels,
// what overlaps, where a light can move, and a fresh set of addresses when
// a rig needs tidying. The Setup patch map and the setup walk draw from
// this. Pure, so it's tested without a rig.

import type { PatchedFixture } from "./types";
import { tr } from "../i18n";

/** How many channels a light takes (its mode's footprint). */
export type SizeOf = (f: PatchedFixture) => number;

export interface Block {
  id: string;
  name: string;
  universe: number;
  /** First and last channel, 1 to 512. */
  start: number;
  end: number;
}

export interface Clash {
  universe: number;
  channel: number;
  /** The lights sharing that channel, by id. */
  ids: string[];
}

const uni = (f: PatchedFixture) => f.universe || 1;

/** Every light as a run of channels, in channel order. */
export function blocks(fixtures: PatchedFixture[], sizeOf: SizeOf): Block[] {
  return fixtures
    .map((f) => ({ id: f.id, name: f.name, universe: uni(f), start: f.address, end: f.address + Math.max(1, sizeOf(f)) - 1 }))
    .sort((a, b) => a.universe - b.universe || a.start - b.start);
}

/** The universes in use, plus universe 1 always. */
export function universesOf(fixtures: PatchedFixture[]): number[] {
  return [...new Set([1, ...fixtures.map(uni)])].sort((a, b) => a - b);
}

/** Channels two or more lights both claim, first channel of each overlap only. */
export function clashes(fixtures: PatchedFixture[], sizeOf: SizeOf): Clash[] {
  const out: Clash[] = [];
  const by = new Map<number, Block[]>();
  for (const b of blocks(fixtures, sizeOf)) by.set(b.universe, [...(by.get(b.universe) ?? []), b]);
  for (const [universe, bs] of by) {
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length && bs[j].start <= bs[i].end; j++) {
        const channel = Math.max(bs[i].start, bs[j].start);
        const hit = out.find((c) => c.universe === universe && c.channel === channel);
        if (hit) {
          for (const id of [bs[i].id, bs[j].id]) if (!hit.ids.includes(id)) hit.ids.push(id);
        } else out.push({ universe, channel, ids: [bs[i].id, bs[j].id] });
      }
    }
  }
  return out;
}

/** Lights that run past channel 512. */
export function overruns(fixtures: PatchedFixture[], sizeOf: SizeOf): PatchedFixture[] {
  return fixtures.filter((f) => f.address < 1 || f.address + sizeOf(f) - 1 > 512);
}

/** Channels in use in a universe. */
export function usedIn(fixtures: PatchedFixture[], sizeOf: SizeOf, universe: number): number {
  const used = new Set<number>();
  for (const f of fixtures) if (uni(f) === universe) for (let c = f.address; c < f.address + sizeOf(f) && c <= 512; c++) used.add(c);
  return used.size;
}

/**
 * Can light `id` start at `address` in `universe`? Null when it can, or what
 * stops it, in plain words.
 */
export function placeProblem(fixtures: PatchedFixture[], sizeOf: SizeOf, id: string, universe: number, address: number): string | null {
  const f = fixtures.find((x) => x.id === id);
  if (!f) return tr("That light isn't in the rig.");
  const size = sizeOf(f);
  if (!Number.isInteger(address) || address < 1) return tr("Addresses start at 1.");
  const end = address + size - 1;
  if (end > 512) return tr`${f.name} takes ${size} channels, so it can start no later than ${513 - size}.`;
  const hit = fixtures.find((o) => o.id !== id && uni(o) === universe && o.address <= end && o.address + sizeOf(o) - 1 >= address);
  return hit ? tr`That overlaps ${hit.name} (channels ${hit.address} to ${hit.address + sizeOf(hit) - 1}).` : null;
}

/** The light (if any) on a channel. */
export function lightAt(fixtures: PatchedFixture[], sizeOf: SizeOf, universe: number, channel: number): PatchedFixture | undefined {
  return fixtures.find((f) => uni(f) === universe && f.address <= channel && f.address + sizeOf(f) - 1 >= channel);
}

/** How many free channels in a row start at `channel` (0 when it's taken). */
export function freeRun(fixtures: PatchedFixture[], sizeOf: SizeOf, universe: number, channel: number): number {
  let n = 0;
  for (let c = channel; c <= 512 && !lightAt(fixtures, sizeOf, universe, c); c++) n++;
  return n;
}

/**
 * Fresh addresses for every light: each universe packed from channel 1 in
 * the order the lights already sit, so the rig reads the same, with no gaps
 * or overlaps. `gap` leaves that many spare channels after each kind of
 * light, for adding one later. A universe that overflows spills into the
 * next one. Returns only the lights that move.
 */
export function tidyAddresses(fixtures: PatchedFixture[], sizeOf: SizeOf, kindKey: (f: PatchedFixture) => string, gap = 0): { id: string; universe: number; address: number }[] {
  const order = [...fixtures].sort((a, b) => uni(a) - uni(b) || a.address - b.address);
  const moves: { id: string; universe: number; address: number }[] = [];
  let universe = order.length ? uni(order[0]) : 1;
  let next = 1;
  let lastKind = "";
  let lastUniverse = universe;
  for (const f of order) {
    if (uni(f) !== lastUniverse) {
      // A new source universe starts a new universe, unless the last one spilled past it.
      if (uni(f) > universe) {
        universe = uni(f);
        next = 1;
      }
      lastUniverse = uni(f);
      lastKind = "";
    }
    const size = Math.max(1, sizeOf(f));
    const kind = kindKey(f);
    if (lastKind && kind !== lastKind) next += gap;
    if (next + size - 1 > 512) {
      universe += 1;
      next = 1;
    }
    if (f.address !== next || uni(f) !== universe) moves.push({ id: f.id, universe, address: next });
    next += size;
    lastKind = kind;
  }
  return moves;
}

/**
 * The address sheet: what to set on each light, in channel order, as rows a
 * spreadsheet opens (comma separated, quoted where needed). Hand it to whoever
 * climbs the ladder.
 */
export function addressSheet(fixtures: PatchedFixture[], sizeOf: SizeOf, describe: (f: PatchedFixture) => { maker: string; model: string; mode: string }): string {
  const q = (s: string | number) => {
    const t = String(s);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const rows = [["Universe", "Address", "Last channel", "Name", "Maker", "Model", "Mode", "Channels"]];
  for (const f of [...fixtures].sort((a, b) => uni(a) - uni(b) || a.address - b.address)) {
    const d = describe(f);
    const n = sizeOf(f);
    rows.push([String(uni(f)), String(f.address), String(f.address + n - 1), f.name, d.maker, d.model, d.mode, String(n)]);
  }
  return rows.map((r) => r.map(q).join(",")).join("\n") + "\n";
}

/** A light's DIP switch settings for its address (switch 1 is worth 1, switch 9 worth 256), for older lights without a display. */
export function dipSwitches(address: number): boolean[] {
  return Array.from({ length: 9 }, (_, i) => ((address >> i) & 1) === 1);
}
