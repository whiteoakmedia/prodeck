// Bringing a rig in from a file: a patch list most lighting apps export, or
// a Vista 3 show. Shared by the setup walk and Setup, Lights. Kinds of light
// ProDeck doesn't know are looked up in the free fixture libraries.

import { useRef, useState } from "react";
import { useLighting, type UnknownType } from "../../lightingStore";
import { candidatesFor, fetchProfile, fixtureIndex, matchMode, type IndexEntry } from "../../lib/lighting/fixtureSources";
import { readRigFile, RIG_FILE_TYPES } from "../../lib/lighting/rigFile";
import { askConfirm } from "../../lib/dialogs";
import { tr } from "../../lib/i18n";

export interface Brought {
  problems: string[];
  unknown: UnknownType[];
  note: string;
}

/** A file button that replaces the rig with what the file lists. */
export function ImportRig({ onDone, primary, label = tr("Import a file") }: { onDone: (r: Brought) => void; primary?: boolean; label?: string }) {
  const L = useLighting();
  const file = useRef<HTMLInputElement>(null);
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button className={`lx-btn${primary ? " primary" : ""}`} disabled={busy} onClick={() => file.current?.click()}>
        {busy ? tr("Reading...") : label}
      </button>
      <label className="lx-check lx-keepu" title={tr("For rigs whose other universes go out over Art-Net or sACN")}>
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{tr(" Keep each light's universe")}
      </label>
      <input
        ref={file}
        type="file"
        accept={RIG_FILE_TYPES}
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          try {
            const got = await readRigFile(f.name, new Uint8Array(await f.arrayBuffer()));
            if (!got.rows.length) {
              onDone({ problems: got.problems, unknown: [], note: tr`No lights found in ${f.name}.` });
              return;
            }
            if (L.show.fixtures.length && !(await askConfirm(tr`Replace the rig with the ${got.rows.length} lights in ${f.name}? Looks keep the lights that are still in it.`, tr("Replace the rig")))) return;
            const r = L.importRows(got.rows, keep, got.from);
            onDone({
              problems: [...got.problems, ...r.problems],
              unknown: r.unknown,
              note: tr`Brought in ${r.fixtures.length === 1 ? tr("1 light") : tr`${r.fixtures.length} lights`} from ${got.from}.`,
            });
          } catch (err) {
            onDone({ problems: [], unknown: [], note: err instanceof Error ? err.message : String(err) });
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

/**
 * Kinds of light a file named that ProDeck didn't know: look each up in the
 * fixture libraries and use the best match with the same mode.
 */
export function UnknownNotice({ unknown, setUnknown, onNote }: { unknown: UnknownType[]; setUnknown: (u: UnknownType[]) => void; onNote: (s: string) => void }) {
  const L = useLighting();
  const [finding, setFinding] = useState(false);
  if (!unknown.length) return null;
  const find = async () => {
    setFinding(true);
    const entries = await fixtureIndex().catch(() => [] as IndexEntry[]);
    const found: string[] = [];
    const missed: UnknownType[] = [];
    for (const t of unknown) {
      let done = false;
      for (const e of candidatesFor(entries, t.maker, t.model).slice(0, 3)) {
        try {
          const p = await fetchProfile(e);
          const m = matchMode(p, t.mode, t.channels || undefined);
          if (!m) continue;
          L.adoptProfile(t.ids, p, m.name);
          found.push(`${t.model} (${m.name})`);
          done = true;
          break;
        } catch {
          /* try the next match */
        }
      }
      if (!done) missed.push(t);
    }
    setUnknown(missed);
    onNote(
      [
        found.length ? tr`Found ${found.join(", ")}.` : "",
        missed.length
          ? tr`Couldn't find ${missed.map((t) => `${t.maker} ${t.model} (${t.mode})`).join(", ")}. Pick ${missed.length === 1 ? tr("it", "missed") : tr("them", "missed")} from the library by hand, or make ${missed.length === 1 ? tr("it", "missed") : tr("them", "missed")} from the manual.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setFinding(false);
  };
  return (
    <div className="lx-notice">
      <span>
        {unknown.length === 1 ? tr("1 kind of light") : tr`${unknown.length} kinds of light`}{tr(" in that file ")}{unknown.length === 1 ? tr("isn't") : tr("aren't")}{tr(" built into ProDeck:")}{" "}
        {unknown.map((t) => `${t.maker} ${t.model}`.trim()).join(", ")}{tr(". ProDeck can look ")}{unknown.length === 1 ? tr("it") : tr("them")}{tr(" up in the free fixture libraries.")}
      </span>
      <button className="lx-btn primary" disabled={finding} onClick={() => void find()}>
        {finding ? tr("Looking...") : tr("Find them")}
      </button>
    </div>
  );
}
