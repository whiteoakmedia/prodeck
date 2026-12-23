// Which kind of rig file was picked, read into patch rows: a Vista 3 show
// (.v3s) or a patch list (tab or comma separated text).

import { parsePatchList, type PatchRow } from "./patchImport";
import { tr } from "../i18n";

/** For the file picker. */
export const RIG_FILE_TYPES = ".v3s,.tsv,.txt,.csv,text/tab-separated-values,text/csv,text/plain";

export interface RigFile {
  rows: PatchRow[];
  /** Where the rows came from, in plain words, for notes and undo. */
  from: string;
  problems: string[];
}

/** True when the bytes look like a Vista 3 show: a Qt archive whose first number is its format version (0xa9 in 2024, 0xab now). */
export function isVistaShow(bytes: Uint8Array): boolean {
  return bytes.length > 8 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] >= 0xa0 && bytes[3] <= 0xbf;
}

/** A picked file's name and bytes, read into patch rows. */
export async function readRigFile(name: string, bytes: Uint8Array): Promise<RigFile> {
  if (/\.v3s$/i.test(name) || isVistaShow(bytes)) return readVista(bytes);
  const rows = parsePatchList(new TextDecoder().decode(bytes));
  return {
    rows,
    from: tr("the patch list"),
    problems: rows.length ? [] : [tr("That file has no rows ProDeck can read. It needs a header row naming Universe, Address, Model and Mode, then one light per row.")],
  };
}

async function readVista(bytes: Uint8Array): Promise<RigFile> {
  const { parseVistaShow, vistaPatchRows } = await import("./vista");
  const show = await parseVistaShow(bytes);
  return { rows: vistaPatchRows(show), from: tr("the Vista show"), problems: show.problems };
}
