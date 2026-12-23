import { tr } from "../i18n";

// Reads Apple binary property lists ("bplist00"), and the keyed archives
// macOS apps save inside them, so a lighting app's project file can be
// opened in the browser. Read only. Format: Apple's CFBinaryPList.c.

export class Uid {
  constructor(public readonly n: number) {}
}

export type PlistValue = null | boolean | number | string | Uint8Array | Date | Uid | PlistValue[] | { [k: string]: PlistValue };

const latin1 = new TextDecoder("latin1");
const utf16 = new TextDecoder("utf-16be");

export function parseBplist(buf: ArrayBuffer | Uint8Array): PlistValue {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 40 || String.fromCharCode(...b.slice(0, 8)) !== "bplist00") throw new Error(tr("Not a binary property list"));
  const t = b.length - 32;
  const offSize = b[t + 6], refSize = b[t + 7];
  const count = uint(dv, t + 8, 8), top = uint(dv, t + 16, 8), table = uint(dv, t + 24, 8);
  if (count > 5_000_000 || table + count * offSize > b.length) throw new Error(tr("This file is damaged"));
  const offsetOf = (i: number) => uint(dv, table + i * offSize, offSize);
  const cache = new Map<number, PlistValue>();
  const seen = new Set<number>();

  const read = (i: number): PlistValue => {
    if (cache.has(i)) return cache.get(i)!;
    if (seen.has(i)) throw new Error(tr("This file is damaged"));
    seen.add(i);
    const v = decode(offsetOf(i));
    seen.delete(i);
    cache.set(i, v);
    return v;
  };
  const lengthAt = (pos: number, info: number): [number, number] => {
    if (info !== 0xf) return [info, pos + 1];
    const m = b[pos + 1];
    if (m >> 4 !== 1) throw new Error(tr("This file is damaged"));
    const n = 1 << (m & 0xf);
    return [uint(dv, pos + 2, n), pos + 2 + n];
  };
  const decode = (pos: number): PlistValue => {
    const marker = b[pos];
    const kind = marker >> 4, info = marker & 0xf;
    switch (kind) {
      case 0x0:
        return info === 0x8 ? false : info === 0x9 ? true : null;
      case 0x1: {
        const n = 1 << info;
        if (n === 8) return Number(dv.getBigInt64(pos + 1));
        if (n === 16) return Number(dv.getBigInt64(pos + 9));
        return uint(dv, pos + 1, n);
      }
      case 0x2:
        return info === 2 ? dv.getFloat32(pos + 1) : dv.getFloat64(pos + 1);
      case 0x3:
        return new Date((978307200 + dv.getFloat64(pos + 1)) * 1000);
      case 0x4: {
        const [n, at] = lengthAt(pos, info);
        return b.slice(at, at + n);
      }
      case 0x5: {
        const [n, at] = lengthAt(pos, info);
        return latin1.decode(b.subarray(at, at + n));
      }
      case 0x6: {
        const [n, at] = lengthAt(pos, info);
        return utf16.decode(b.subarray(at, at + n * 2));
      }
      case 0x8:
        return new Uid(uint(dv, pos + 1, info + 1));
      case 0xa:
      case 0xc: {
        const [n, at] = lengthAt(pos, info);
        return Array.from({ length: n }, (_, k) => read(uint(dv, at + k * refSize, refSize)));
      }
      case 0xd: {
        const [n, at] = lengthAt(pos, info);
        const o: { [k: string]: PlistValue } = {};
        for (let k = 0; k < n; k++) {
          const key = read(uint(dv, at + k * refSize, refSize));
          o[String(key)] = read(uint(dv, at + (n + k) * refSize, refSize));
        }
        return o;
      }
      default:
        throw new Error(tr("This file is damaged"));
    }
  };
  return read(top);
}

function uint(dv: DataView, at: number, n: number): number {
  let v = 0;
  for (let k = 0; k < n; k++) v = v * 256 + dv.getUint8(at + k);
  return v;
}

/** A keyed archive's objects, with a way to follow references and ask an
 *  object's class name. */
export function unarchive(root: PlistValue) {
  const r = root as { $objects?: PlistValue[]; $top?: { [k: string]: PlistValue } };
  if (!r || !Array.isArray(r.$objects)) throw new Error(tr("Not a keyed archive"));
  const objects = r.$objects;
  const deref = (v: PlistValue | undefined): PlistValue | undefined => (v instanceof Uid ? objects[v.n] : v);
  const obj = (v: PlistValue | undefined) => {
    const o = deref(v);
    return o && typeof o === "object" && !(o instanceof Uint8Array) && !(o instanceof Date) && !Array.isArray(o) && !(o instanceof Uid) ? (o as { [k: string]: PlistValue }) : null;
  };
  const className = (v: PlistValue | undefined): string | null => {
    const o = obj(v);
    const c = o && obj(o.$class);
    return c && typeof c.$classname === "string" ? c.$classname : null;
  };
  /** NSArray or NSSet contents. */
  const list = (v: PlistValue | undefined): PlistValue[] => {
    const o = obj(v);
    const items = o?.["NS.objects"];
    return Array.isArray(items) ? items : [];
  };
  /** NSString, NSMutableString or a plain string. */
  const str = (v: PlistValue | undefined): string | null => {
    const o = deref(v);
    if (typeof o === "string") return o;
    const d = obj(o);
    if (d && typeof d["NS.string"] === "string") return d["NS.string"] as string;
    if (d && d.NSString !== undefined) return str(d.NSString);
    return null;
  };
  return { objects, deref, obj, className, list, str };
}
