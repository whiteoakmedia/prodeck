import { Uid } from "../lib/lighting/bplist";

// A small binary property list writer, just enough to make test files.
export type V = null | boolean | number | string | Uint8Array | Uid | V[] | { [k: string]: V };
export function bplist(root: V): Uint8Array {
  const objs: V[] = [];
  const refs: number[][] = [];
  const add = (v: V): number => {
    const i = objs.length;
    objs.push(v);
    refs.push([]);
    if (Array.isArray(v)) refs[i] = v.map(add);
    else if (v && typeof v === "object" && !(v instanceof Uid) && !(v instanceof Uint8Array)) {
      const ks = Object.keys(v);
      refs[i] = [...ks.map((k) => add(k)), ...ks.map((k) => add(v[k]))];
    }
    return i;
  };
  add(root);
  const out: number[] = [..."bplist00"].map((c) => c.charCodeAt(0));
  const offsets: number[] = [];
  const count = (marker: number, n: number) => (n < 15 ? out.push(marker | n) : out.push(marker | 0xf, 0x11, n >> 8, n & 0xff));
  objs.forEach((v, i) => {
    offsets.push(out.length);
    if (v === null) out.push(0x00);
    else if (typeof v === "boolean") out.push(v ? 0x09 : 0x08);
    else if (typeof v === "number" && Number.isInteger(v)) {
      const b = new DataView(new ArrayBuffer(8));
      b.setBigInt64(0, BigInt(v));
      out.push(0x13, ...new Uint8Array(b.buffer));
    } else if (typeof v === "number") {
      const b = new DataView(new ArrayBuffer(8));
      b.setFloat64(0, v);
      out.push(0x23, ...new Uint8Array(b.buffer));
    } else if (typeof v === "string") {
      count(0x50, v.length);
      out.push(...[...v].map((c) => c.charCodeAt(0)));
    } else if (v instanceof Uint8Array) {
      count(0x40, v.length);
      out.push(...v);
    } else if (v instanceof Uid) out.push(0x80, v.n);
    else if (Array.isArray(v)) {
      count(0xa0, v.length);
      refs[i].forEach((r) => out.push(r >> 8, r & 0xff));
    } else {
      count(0xd0, Object.keys(v).length);
      refs[i].forEach((r) => out.push(r >> 8, r & 0xff));
    }
  });
  const table = out.length;
  offsets.forEach((o) => out.push((o >> 24) & 0xff, (o >> 16) & 0xff, (o >> 8) & 0xff, o & 0xff));
  const u64 = (n: number) => [0, 0, 0, 0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  out.push(0, 0, 0, 0, 0, 0, 4, 2, ...u64(objs.length), ...u64(0), ...u64(table));
  return new Uint8Array(out);
}

