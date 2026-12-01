// Bring a patch list in from a file, so nobody retypes a rig. Reads the
// tab separated patch lists lighting apps export (Universe, Address, Count,
// Manufacturer, Model, Mode, Channels, Short name, Comments), in any column
// order. ProDeck drives one universe today (one Enttec DMX USB Pro), so a
// fixture on another universe moves into the first gap in universe 1 big
// enough for it, and the import says what moved so the fixture can be
// re-addressed to match. Pure, so it's tested without a file.

import type { PatchedFixture } from "./types";

export interface PatchRow {
  universe: number;
  address: number;
  maker: string;
  model: string;
  mode: string;
  channels: number;
  name: string;
}

export interface ImportResult {
  fixtures: PatchedFixture[];
  /** Fixtures that moved universe or address, for the volunteer to re-address. */
  moved: { name: string; from: string; to: string }[];
  /** Rows that couldn't be placed or read, in plain words. */
  problems: string[];
}

/** Read the rows of a tab separated patch list. Headers decide the columns. */
export function parsePatchList(text: string): PatchRow[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = lines[0].split("\t").map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const c = {
    universe: col("universe", "univ"),
    address: col("address", "addr", "dmx address"),
    count: col("count", "qty", "quantity"),
    maker: col("manufacturer", "maker", "brand"),
    model: col("model", "fixture"),
    mode: col("mode", "personality"),
    channels: col("channels", "footprint", "ch"),
    name: col("short name", "name", "label"),
  };
  const rows: PatchRow[] = [];
  for (const line of lines.slice(1)) {
    const f = line.split("\t");
    const get = (i: number) => (i >= 0 ? (f[i] ?? "").trim() : "");
    const address = parseInt(get(c.address), 10);
    if (!address) continue;
    const count = Math.max(1, parseInt(get(c.count), 10) || 1);
    const channels = Math.max(1, parseInt(get(c.channels), 10) || 1);
    for (let n = 0; n < count; n++) {
      rows.push({
        universe: parseInt(get(c.universe), 10) || 1,
        address: address + n * channels,
        maker: get(c.maker),
        model: get(c.model),
        mode: get(c.mode),
        channels,
        name: get(c.name) + (count > 1 ? ` ${n + 1}` : ""),
      });
    }
  }
  return rows;
}

/** The first address in 1..512 where `size` channels are all free, or 0. */
export function firstGap(used: boolean[], size: number): number {
  let run = 0;
  for (let ch = 1; ch <= 512; ch++) {
    run = used[ch] ? 0 : run + 1;
    if (run === size) return ch - size + 1;
  }
  return 0;
}

/**
 * Turn rows into patched fixtures on universe 1. `nameFor` makes the name a
 * volunteer sees from the row ("Spot 65" for short name 65 on a spot).
 */
export function importPatch(rows: PatchRow[], nameFor: (r: PatchRow) => string = (r) => r.name || r.model): ImportResult {
  const used: boolean[] = new Array(513).fill(false);
  const fixtures: PatchedFixture[] = [];
  const moved: ImportResult["moved"] = [];
  const problems: string[] = [];
  const place = (r: PatchRow, address: number) => {
    for (let ch = address; ch < address + r.channels; ch++) used[ch] = true;
    fixtures.push({
      id: `f${fixtures.length + 1}`,
      name: nameFor(r),
      profileId: `${r.maker}/${r.model}`,
      mode: r.mode,
      universe: 1,
      address,
      x: 0,
      y: 0,
    });
  };
  // Universe 1 first, where it is: those addresses are real on the rig.
  for (const r of rows.filter((r) => r.universe === 1)) {
    if (r.address + r.channels - 1 > 512) {
      problems.push(`${nameFor(r)} at ${r.address} runs past channel 512.`);
      continue;
    }
    const clash = Array.from({ length: r.channels }, (_, i) => r.address + i).find((ch) => used[ch]);
    if (clash) problems.push(`${nameFor(r)} at ${r.address} overlaps another fixture at channel ${clash}.`);
    place(r, r.address);
  }
  // Then everything else, into the first gap that fits, in the order given,
  // keeping a group of identical fixtures together when they fit as a block.
  const others = rows.filter((r) => r.universe !== 1);
  for (let i = 0; i < others.length; ) {
    let j = i + 1;
    while (j < others.length && others[j].universe === others[i].universe && others[j].channels === others[i].channels && others[j].model === others[i].model && others[j].address === others[j - 1].address + others[j - 1].channels) j++;
    const block = others.slice(i, j);
    const size = block.reduce((n, r) => n + r.channels, 0);
    let at = firstGap(used, size);
    if (at) {
      for (const r of block) {
        moved.push({ name: nameFor(r), from: `${r.universe}.${r.address}`, to: `1.${at}` });
        place(r, at);
        at += r.channels;
      }
    } else {
      for (const r of block) {
        const one = firstGap(used, r.channels);
        if (!one) {
          problems.push(`No room left in universe 1 for ${nameFor(r)} (${r.channels} channels).`);
          continue;
        }
        moved.push({ name: nameFor(r), from: `${r.universe}.${r.address}`, to: `1.${one}` });
        place(r, one);
      }
    }
    i = j;
  }
  return { fixtures, moved, problems };
}
