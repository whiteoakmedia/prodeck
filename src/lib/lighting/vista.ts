// Read the patch out of a Vista 3 show file (.v3s), so a church moving from
// Vista doesn't retype its rig. Pure: give it the file's bytes, get back every
// patched fixture (number, type, universe, address, footprint) plus plain
// words about anything it couldn't place. It never invents an address.
//
// What a .v3s file is (worked out from real shows saved by Vista 3.4,
// archive 171, and 2024 builds, archive 169):
//
//   u32 0xab   (the file format; 0xa9 in 2024 builds)
//   QString   "Saved on … archive version 171, software history: …"
//   16 bytes  (u32 3, u32 5, u32 build, u32 0)
//   one zlib stream to the end of the file (a few MB once inflated)
//
// Inside, everything is Qt QDataStream, big endian. A QString is a u32 byte
// length (0xffffffff for a null string) then UTF-16BE text. Objects are
// written behind pointers: u32 id, u8 flag. Flag 1 means the object follows
// right there (its class name as a QString, then its fields); flag 0 means it
// was written earlier and this is only a reference to that id.
//
// The show's fixtures live in a map near the start: u32 count, then for each
// entry the fixture id as the key and a pointer to the Fixture as the value
// (so the id shows up twice in a row). Fixtures written anywhere else (inside
// groups, after the map) are spares or deleted lights that aren't patched,
// even though they still carry old addresses; they're skipped and counted.
// The cells of a multi element light are fixtures in the map too, with the
// same number as their parent; they're folded into the parent. A Fixture record:
//
//   QString "Fixture", u32 id, u32 version (6)
//   QString name, QString, QString     (usually null; a label when the
//                                        operator named the fixture)
//   u16 fixture number                 (the number the operator types)
//   u32 6, u8, 12 bytes, u8, colour, colour, u8
//                                       (a colour is u8 "default", then 4 bytes
//                                        of colour when that byte is 0; files
//                                        from 2024, archive 169, have no
//                                        colours here, just the two u8s)
//   u32 child count, child pointers    (a multi element light such as a moving
//                                        head with two cell elements points at
//                                        one Fixture per element)
//   pointer to its FixtureType          (the full definition rides inline the
//                                        first time a type is used; later
//                                        fixtures of that type only reference it)
//   colour, colour
//   124 small lists: u32 count, then count items of (u32 id, u8 flag). An item
//                    with flag 1 and a real id carries an inline object; the
//                    only one seen is a "FixtureTransform" (21 bytes of
//                    fields in archive 171, 22 in archive 169).
//   the patch: one entry per parameter, each u32 c then c lists of
//              u32 n then n × (u32 universe index, u32 slot, u32 byte order).
//              Universe and slot are 0 based; a 16 bit parameter lists both
//              of its slots. Entries with c = 0 are unpatched or virtual.
//   zero padding, then u32 count and count × (QString type name, 3 × u32)
//
// The address is the lowest slot + 1 on the fixture's universe. The footprint
// comes from the type's parameter names, which start with the 1 based
// channels they use: "1:Red", "2,3:Intensity#1", "9,10:Pan".
//
// The hard part is a fixture that carries its type inline: the definition is
// long and varied, so rather than decode all of it we look for the first spot
// after it where the rest of the record (colours, the 124 lists, the patch,
// the padding and a closing list naming this very type) reads cleanly.

import type { PatchRow } from "./patchImport";
import { tr, trn } from "../i18n";

export interface VistaFixture {
  /** The fixture number in Vista (what the operator types). */
  number: number;
  /** Vista's name for the fixture type, mode included ("Spot 300 16 Channel"). */
  typeName: string;
  maker: string;
  /** The type name with an obvious mode suffix taken off. */
  model: string;
  /** The mode, when the type name ends in one we can spot ("16 Channel", "Basic"), else "". */
  mode: string;
  /** 1 based. */
  universe: number;
  /** 1 based DMX start address. */
  address: number;
  /** DMX footprint in channels. */
  channels: number;
  /** The fixture's own label in Vista, when it has one. */
  label?: string;
}

export interface VistaShow {
  fixtures: VistaFixture[];
  /** Things that couldn't be placed or read, in plain words. */
  problems: string[];
  /** Vista's "Saved on …" line from the top of the file, when present. */
  savedWith?: string;
}

// ── bytes ────────────────────────────────────────────────────────────────

/** Thrown when bytes don't read as expected. One shared instance: the search
 *  for an inline type's end throws thousands of times, and building a fresh
 *  Error (stack trace and all) each time is most of the cost. */
class OutOfData extends Error {}
const MISREAD = new OutOfData("misread");

/** A big endian reader over the inflated body. Every read checks bounds. */
class Bytes {
  readonly d: Uint8Array;
  constructor(d: Uint8Array) {
    this.d = d;
  }
  get length() {
    return this.d.length;
  }
  u8(p: number): number {
    if (p < 0 || p >= this.d.length) throw MISREAD;
    return this.d[p];
  }
  u16(p: number): number {
    if (p < 0 || p + 2 > this.d.length) throw MISREAD;
    return (this.d[p] << 8) | this.d[p + 1];
  }
  u32(p: number): number {
    if (p < 0 || p + 4 > this.d.length) throw MISREAD;
    return ((this.d[p] << 24) >>> 0) + (this.d[p + 1] << 16) + (this.d[p + 2] << 8) + this.d[p + 3];
  }
  /** A QString at p: its text (null for a null string) and where it ends. */
  qstring(p: number, maxBytes = 1 << 20): { text: string | null; end: number } {
    const n = this.u32(p);
    if (n === 0xffffffff) return { text: null, end: p + 4 };
    if (n % 2 || n > maxBytes || p + 4 + n > this.d.length) throw MISREAD;
    let s = "";
    for (let i = p + 4; i < p + 4 + n; i += 2) s += String.fromCharCode((this.d[i] << 8) | this.d[i + 1]);
    return { text: s, end: p + 4 + n };
  }
  /** A short QString of plain printable text at p, or null if there isn't one. */
  plainString(p: number, maxBytes = 400): string | null {
    if (p + 4 > this.d.length) return null;
    const n = this.u32(p);
    if (n === 0 || n % 2 || n > maxBytes || p + 4 + n > this.d.length) return null;
    let s = "";
    for (let i = p + 4; i < p + 4 + n; i += 2) {
      const c = (this.d[i] << 8) | this.d[i + 1];
      if (c < 32 && c !== 9 && c !== 10) return null;
      if (c > 0x7e && c < 0xa0) return null;
      if (c >= 0xd800 && c < 0xe000) return null;
      s += String.fromCharCode(c);
    }
    return s;
  }
  /** Every place the encoded class tag (u32 length + UTF-16BE name) starts. */
  findAll(needle: Uint8Array, from = 0, to = this.d.length): number[] {
    const out: number[] = [];
    const first = needle[0];
    const last = to - needle.length;
    outer: for (let i = from; i <= last; i++) {
      if (this.d[i] !== first) continue;
      for (let j = 1; j < needle.length; j++) if (this.d[i + j] !== needle[j]) continue outer;
      out.push(i);
    }
    return out;
  }
}

/** The bytes Qt writes for a QString: u32 byte length then UTF-16BE. */
export function encodeQString(text: string): Uint8Array {
  const out = new Uint8Array(4 + text.length * 2);
  new DataView(out.buffer).setUint32(0, text.length * 2);
  for (let i = 0; i < text.length; i++) {
    out[4 + i * 2] = text.charCodeAt(i) >> 8;
    out[5 + i * 2] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

const FIXTURE_TAG = encodeQString("Fixture");
const TYPE_TAG = encodeQString("FixtureType");

// Limits that keep a misread from wandering: real shows sit far inside these.
const MAX_CHILDREN = 64;
const MAX_SMALL_LIST = 64;
const SMALL_LISTS = 124;
const MAX_PATCH_LISTS = 16;
const MAX_SLOTS_PER_LIST = 8;
const MAX_UNIVERSE_INDEX = 4095;
const MAX_PADDING = 8192;
/** How far past a type's start to look for the end of an inline definition. */
const MAX_TYPE_BYTES = 256 * 1024;
/** Inline objects seen inside the 124 lists, and the sizes their fields take
 *  after the class name, most likely first: 21 bytes in archive 171 files, 22
 *  in archive 169. The rest of the record decides which one fits. */
const KNOWN_INLINE: Record<string, number[]> = { FixtureTransform: [21, 22, 20, 23, 19, 24, 25] };

// ── fixture types ────────────────────────────────────────────────────────

interface TypeInfo {
  maker: string;
  name: string;
  /** Highest channel any parameter uses, 0 when none were found. */
  channels: number;
}

/** Maker, name and footprint from a FixtureType definition starting at its class tag. */
function readTypeInfo(b: Bytes, tagAt: number, end: number): TypeInfo {
  let p = tagAt + TYPE_TAG.length + 8; // class tag, object id, one more u32
  const maker = b.qstring(p, 2000);
  p = maker.end;
  const name = b.qstring(p, 2000);
  // Parameter names lead with the channels they use: "1:Red", "2,3:Intensity#1".
  let channels = 0;
  const stop = Math.min(end, b.length - 4);
  for (let q = name.end; q < stop; q++) {
    // Cheap first: a QString this short has three zero bytes up front.
    if (b.d[q] !== 0 || b.d[q + 1] !== 0) continue;
    const s = b.plainString(q, 200);
    if (!s) continue;
    const m = /^(\d+(?:,\d+)*):\S/.exec(s);
    if (m) for (const n of m[1].split(",")) channels = Math.max(channels, parseInt(n, 10));
    q += 3 + s.length * 2;
  }
  return { maker: maker.text ?? "", name: name.text ?? "", channels };
}

// ── fixture records ──────────────────────────────────────────────────────

interface Slot {
  universe: number; // 0 based
  slot: number; // 0 based
}

interface FixtureRecord {
  id: number;
  number: number;
  label: string | null;
  childIds: number[];
  typeId: number;
  slots: Slot[];
  end: number;
}

/** A colour field: u8 "default", then 4 bytes of colour when it isn't. */
function skipColour(b: Bytes, p: number): number {
  const isDefault = b.u8(p);
  if (isDefault > 1) throw MISREAD;
  return p + 1 + (isDefault ? 0 : 4);
}

/** After the type pointer: two colours, the 124 small lists, the patch,
 *  padding and the closing list. Throws if it doesn't read cleanly; checks the
 *  closing list names `typeName` when given. */
function readTail(b: Bytes, p: number, typeName: string | null): { slots: Slot[]; end: number } {
  p = skipColour(b, p);
  p = skipColour(b, p);
  return readSmallLists(b, p, 0, typeName);
}

/** The 124 small lists from list `i` on, then the patch. An inline object
 *  whose size isn't certain is tried at each likely size in turn. */
function readSmallLists(b: Bytes, p: number, i: number, typeName: string | null): { slots: Slot[]; end: number } {
  for (; i < SMALL_LISTS; i++) {
    const count = b.u32(p);
    if (count > MAX_SMALL_LIST) throw MISREAD;
    let q = p + 4;
    for (let k = 0; k < count; k++) {
      const id = b.u32(q);
      const flag = b.u8(q + 4);
      if (flag > 1) throw MISREAD;
      q += 5;
      if (flag === 1 && id !== 0) {
        const cls = b.plainString(q, 120);
        if (!cls || !(cls in KNOWN_INLINE)) throw MISREAD;
        const fields = q + 4 + cls.length * 2;
        // Carry on after the object at each size; the first that reads to the
        // end of the record wins. `p` stays on this list's count so the
        // recursion can pick up at item k + 1.
        for (const size of KNOWN_INLINE[cls]) {
          try {
            return readSmallListsFrom(b, p, i, k + 1, fields + size, typeName);
          } catch {
            /* next size */
          }
        }
        throw MISREAD;
      }
    }
    p = q;
  }
  return readPatch(b, p, typeName);
}

/** Resume list `i` at item `k`, whose bytes start at `q` (after an inline object). */
function readSmallListsFrom(b: Bytes, listAt: number, i: number, k: number, q: number, typeName: string | null): { slots: Slot[]; end: number } {
  const count = b.u32(listAt);
  for (; k < count; k++) {
    const id = b.u32(q);
    const flag = b.u8(q + 4);
    if (flag > 1) throw MISREAD;
    if (flag === 1 && id !== 0) throw MISREAD; // two inline objects in one list: not seen, not guessed
    q += 5;
  }
  return readSmallLists(b, q, i + 1, typeName);
}

/** The patch entries, the padding and the closing list naming the type. */
function readPatch(b: Bytes, p: number, typeName: string | null): { slots: Slot[]; end: number } {
  // The patch: entries until something that isn't one.
  const slots: Slot[] = [];
  let lastEnd = p;
  for (;;) {
    if (p + 4 > b.length) throw MISREAD;
    const c = b.u32(p);
    if (c === 0) {
      p += 4;
      continue;
    }
    if (c > MAX_PATCH_LISTS) break;
    const got = readPatchLists(b, p + 4, c);
    if (!got) break;
    slots.push(...got.slots);
    p = got.end;
    lastEnd = p;
  }
  // Zero padding, then the closing list. Its leading zero bytes may have been
  // eaten as empty entries above, so find the first non zero byte and back up.
  let z = lastEnd;
  while (z < b.length && b.d[z] === 0 && z - lastEnd <= MAX_PADDING) z++;
  const t = z - 3;
  if (t < lastEnd) throw MISREAD;
  const count = b.u32(t);
  if (count < 1 || count > MAX_SMALL_LIST) throw MISREAD;
  let q = t + 4;
  for (let i = 0; i < count; i++) {
    const s = b.qstring(q, 2000);
    if (i === 0 && typeName !== null && s.text !== typeName) throw MISREAD;
    q = s.end + 12;
  }
  if (q > b.length) throw MISREAD;
  return { slots, end: q };
}

/** `c` patch lists at p, or null if they don't look like patch lists. */
function readPatchLists(b: Bytes, p: number, c: number): { slots: Slot[]; end: number } | null {
  const slots: Slot[] = [];
  for (let l = 0; l < c; l++) {
    if (p + 4 > b.length) return null;
    const n = b.u32(p);
    if (n > MAX_SLOTS_PER_LIST) return null;
    p += 4;
    for (let k = 0; k < n; k++) {
      if (p + 12 > b.length) return null;
      const universe = b.u32(p);
      const slot = b.u32(p + 4);
      const order = b.u32(p + 8);
      if (universe > MAX_UNIVERSE_INDEX || slot > 511 || order > 255) return null;
      slots.push({ universe, slot });
      p += 12;
    }
  }
  return { slots, end: p };
}

/**
 * Two layouts of the bytes between the fixture number and the child list:
 * archive 171 (Vista 3.4 and later) has a u8, two colours and a u8; archive
 * 169 (2024 builds) has just the two u8s. Everything else matches.
 */
type Layout = "colours" | "plain";
const LAYOUTS: Layout[] = ["colours", "plain"];

/** Parse the Fixture record whose class tag starts at `tagAt`. Inline types
 *  found along the way go into `types`. */
function readFixture(b: Bytes, tagAt: number, types: Map<number, TypeInfo>, layout: Layout, depth = 0): FixtureRecord {
  if (depth > 4) throw MISREAD;
  let p = tagAt + FIXTURE_TAG.length;
  const id = b.u32(p);
  p += 8; // id, version
  const label = b.qstring(p, 2000);
  p = b.qstring(b.qstring(label.end, 2000).end, 2000).end;
  const number = b.u16(p);
  p += 2 + 4 + 1 + 12 + 1;
  if (layout === "colours") {
    p = skipColour(b, p);
    p = skipColour(b, p);
  }
  p += 1;
  const childCount = b.u32(p);
  if (childCount > MAX_CHILDREN) throw MISREAD;
  p += 4;
  const childIds: number[] = [];
  for (let i = 0; i < childCount; i++) {
    childIds.push(b.u32(p));
    const flag = b.u8(p + 4);
    p += 5;
    if (flag === 1) {
      // An element written inline inside its parent.
      if (!startsWith(b, p, FIXTURE_TAG)) throw MISREAD;
      p = readFixture(b, p, types, layout, depth + 1).end;
    } else if (flag !== 0) throw MISREAD;
  }
  const typeId = b.u32(p);
  const flag = b.u8(p + 4);
  p += 5;
  if (flag === 0) {
    const tail = readTail(b, p, types.get(typeId)?.name ?? null);
    return { id, number, label: label.text, childIds, typeId, slots: tail.slots, end: tail.end };
  }
  if (flag !== 1 || !startsWith(b, p, TYPE_TAG)) throw MISREAD;
  // The type rides inline. Its name is near the top; then find where the rest
  // of the record starts by trying each spot until one reads cleanly.
  const typeAt = p;
  const head = readTypeInfo(b, typeAt, typeAt); // maker and name only
  const limit = Math.min(b.length, typeAt + MAX_TYPE_BYTES);
  for (let q = typeAt + TYPE_TAG.length + 8; q < limit; q++) {
    // A colour starts with 0 or 1; skip anything else without trying.
    if (b.d[q] > 1) continue;
    let tail: { slots: Slot[]; end: number };
    try {
      tail = readTail(b, q, head.name);
    } catch {
      continue;
    }
    types.set(typeId, readTypeInfo(b, typeAt, q));
    return { id, number, label: label.text, childIds, typeId, slots: tail.slots, end: tail.end };
  }
  throw MISREAD;
}

function startsWith(b: Bytes, p: number, tag: Uint8Array): boolean {
  if (p + tag.length > b.length) return false;
  for (let i = 0; i < tag.length; i++) if (b.d[p + i] !== tag[i]) return false;
  return true;
}

// ── the show ─────────────────────────────────────────────────────────────

/** Split an obvious mode off the end of a Vista type name. */
export function splitMode(typeName: string): { model: string; mode: string } {
  // Only endings that are clearly a mode: "16 Channel", "Ch.05", "Mode 1",
  // "8 bit", "Basic". Anything else stays whole ("Wash 7 Tour RGBW+S").
  const m = /^(.*?\S)[\s-]+(\d+\s*(?:ch|chan|channel|channels)|ch\.?\s*\d+|mode\s*\d+|\d+\s*bit|basic|standard|extended)$/i.exec(typeName);
  return m ? { model: m[1].replace(/[\s-]+$/, ""), mode: m[2] } : { model: typeName, mode: "" };
}

/** Parse an already inflated show body. Exposed for tests; most callers want
 *  parseVistaShow. */
export function parseVistaBody(body: Uint8Array): VistaShow {
  const b = new Bytes(body);
  const problems: string[] = [];
  const types = new Map<number, TypeInfo>();

  // Types first, from every inline definition in the file, so a fixture that
  // references a type defined somewhere other than a fixture still has a name.
  // Fixture records below refine these with the exact end of the definition.
  const typeTags = b.findAll(TYPE_TAG);
  const fixtureTags = b.findAll(FIXTURE_TAG).filter((t) => {
    // A real record: flag 1 just before, and the same id before the flag and after the tag.
    if (t < 5 || b.d[t - 1] !== 1) return false;
    const after = t + FIXTURE_TAG.length;
    return after + 4 <= b.length && b.u32(t - 5) === b.u32(after);
  });
  const tagStops = [...typeTags, ...fixtureTags].sort((x, y) => x - y);
  for (const t of typeTags) {
    if (t < 5 || b.d[t - 1] !== 1) continue;
    const id = b.u32(t - 5);
    const next = tagStops.find((x) => x > t) ?? b.length;
    try {
      types.set(id, readTypeInfo(b, t, Math.min(next, t + MAX_TYPE_BYTES)));
    } catch {
      /* not a type after all */
    }
  }

  // Try the layout that worked last first; a wrong layout fails its checks.
  const records: FixtureRecord[] = [];
  let unreadable = 0;
  let layouts = LAYOUTS;
  for (const t of fixtureTags) {
    let rec: FixtureRecord | null = null;
    for (const layout of layouts) {
      try {
        rec = readFixture(b, t, types, layout);
        if (layout !== layouts[0]) layouts = [layout, ...LAYOUTS.filter((l) => l !== layout)];
        break;
      } catch {
        /* try the other layout */
      }
    }
    if (rec) records.push(rec);
    else unreadable++;
  }
  if (unreadable) problems.push(trn(unreadable, "{0} fixture record in the file couldn't be read, so it was left out.", "{0} fixture records in the file couldn't be read, so they were left out."));

  // Which fixtures are in the show's fixture map: the id written twice (map
  // key, then pointer) right before the pointer's flag.
  const byId = new Map(records.map((r) => [r.id, r]));
  const inMap = new Set<number>();
  for (let i = 0; i + 9 <= b.length; i++) {
    if (b.d[i] !== b.d[i + 4] || b.d[i + 1] !== b.d[i + 5] || b.d[i + 2] !== b.d[i + 6] || b.d[i + 3] !== b.d[i + 7]) continue;
    if (b.d[i + 8] > 1) continue;
    const id = b.u32(i);
    if (byId.has(id)) inMap.add(id);
  }
  // A file laid out some other way: fall back to every record.
  const useMap = inMap.size > 0;

  // Elements belong to their parent light: fold them in, don't list them.
  const childOf = new Map<number, number>();
  for (const r of records) for (const c of r.childIds) childOf.set(c, r.id);

  const fixtures: VistaFixture[] = [];
  let outside = 0;
  for (const r of records) {
    if (childOf.has(r.id)) continue;
    const type = types.get(r.typeId);
    // Vista's own "Global Values" stand in, not a light.
    if (r.number === 0xffff || type?.name === "Global FixtureType") continue;
    if (useMap && !inMap.has(r.id)) {
      outside++;
      continue;
    }
    const typeName = type?.name || tr("Unknown type");
    const who = tr`Fixture ${r.number} (${typeName})`;
    const slots = [...r.slots];
    let channels = type?.channels ?? 0;
    for (const c of r.childIds) {
      const kid = byId.get(c);
      if (!kid) continue;
      slots.push(...kid.slots);
      channels = Math.max(channels, types.get(kid.typeId)?.channels ?? 0);
    }
    if (!slots.length) {
      problems.push(tr`${who} has no DMX address in the show, so it was left out.`);
      continue;
    }
    const universe = Math.min(...slots.map((s) => s.universe));
    const mine = slots.filter((s) => s.universe === universe).map((s) => s.slot);
    const lo = Math.min(...mine);
    const hi = Math.max(...mine);
    if (slots.some((s) => s.universe !== universe)) problems.push(tr`${who} is split across universes; it was placed on universe ${universe + 1} only.`);
    if (!channels) channels = hi - lo + 1;
    else if (hi - lo + 1 > channels) {
      problems.push(tr`${who} uses ${hi - lo + 1} channels in the show but its type lists ${channels}; check its footprint.`);
      channels = hi - lo + 1;
    }
    const { model, mode } = splitMode(typeName);
    fixtures.push({
      number: r.number,
      typeName,
      maker: type?.maker ?? "",
      model,
      mode,
      universe: universe + 1,
      address: lo + 1,
      channels,
      ...(r.label ? { label: r.label } : {}),
    });
  }
  if (outside) problems.push(trn(outside, "{0} fixture saved in the file isn't in the show's patch (spare or deleted lights), so it was skipped.", "{0} fixtures saved in the file aren't in the show's patch (spare or deleted lights), so they were skipped."));

  // The same number twice: keep both, the volunteer decides.
  const seen = new Map<number, number>();
  for (const f of fixtures) seen.set(f.number, (seen.get(f.number) ?? 0) + 1);
  for (const [n, k] of seen) if (k > 1) problems.push(tr`Fixture number ${n} is used ${k} times in the show.`);

  fixtures.sort((x, y) => x.number - y.number || x.universe - y.universe || x.address - y.address);
  return { fixtures, problems };
}

// ── the file ─────────────────────────────────────────────────────────────

/** Inflate a zlib stream with the platform's DecompressionStream (WKWebView,
 *  browsers, Node 18 and up). */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  // Don't await the write: the reader below has to drain as it goes.
  writer.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } catch (e) {
    // Some engines object to bytes after the end of the stream. Keep what came
    // out if there was plenty; otherwise the file really is damaged.
    if (total < 1024) throw e;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Read a .v3s file's patch. Never throws for a damaged or foreign file: the
 *  reason comes back in `problems` with no fixtures. */
export async function parseVistaShow(bytes: Uint8Array): Promise<VistaShow> {
  const fail = (why: string): VistaShow => ({ fixtures: [], problems: [why] });
  const b = new Bytes(bytes);
  // The first u32 is the file format: 0xab (171) from current Vista 3, 0xa9
  // (169) from 2024 builds. Take any sensible value; the header text decides.
  const format = bytes.length >= 32 ? b.u32(0) : 0;
  if (format < 100 || format > 0xffff) return fail(tr("This doesn't look like a Vista 3 show file (.v3s)."));
  let savedWith: string | undefined;
  let p = 4;
  try {
    const s = b.qstring(4, 64 * 1024);
    savedWith = s.text ?? undefined;
    p = s.end + 16;
  } catch {
    return fail(tr("This Vista show file is cut short or damaged."));
  }
  // The zlib stream starts right after the header: 0x78 then a byte that makes
  // the pair a multiple of 31. Look a little either side in case a build
  // writes one field more or less.
  let z = -1;
  for (let q = Math.max(4, p - 16); q < Math.min(bytes.length - 2, p + 64); q++) {
    if (bytes[q] === 0x78 && ((bytes[q] << 8) | bytes[q + 1]) % 31 === 0) {
      z = q;
      break;
    }
  }
  if (z < 0) return fail(tr("This Vista show file isn't in a form ProDeck can read (no compressed show data found)."));
  let body: Uint8Array;
  try {
    body = await inflate(bytes.subarray(z));
  } catch {
    return fail(tr("This Vista show file is damaged: its show data won't unpack."));
  }
  const show = parseVistaBody(body);
  if (!show.fixtures.length && !show.problems.length) show.problems.push(tr("No patched fixtures were found in this Vista show."));
  return { ...show, savedWith };
}

// ── into ProDeck ─────────────────────────────────────────────────────────

/** Rows for the patch import in patchImport.ts (importPatch). The row name is
 *  the Vista fixture number, the way the rig is labelled in Vista. */
export function vistaPatchRows(show: VistaShow): PatchRow[] {
  return show.fixtures.map((f) => ({
    universe: f.universe,
    address: f.address,
    maker: f.maker,
    model: f.model,
    mode: f.mode,
    channels: f.channels,
    name: String(f.number),
  }));
}

/** The same rows as a tab separated patch list, for the Setup import that
 *  takes text (parsePatchList reads it back exactly). */
export function vistaPatchList(show: VistaShow): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();
  const head = ["Universe", "Address", "Manufacturer", "Model", "Mode", "Channels", "Short name"];
  const lines = vistaPatchRows(show).map((r) => [r.universe, r.address, clean(r.maker), clean(r.model), clean(r.mode), r.channels, clean(r.name)].join("\t"));
  return [head.join("\t"), ...lines].join("\n") + "\n";
}
