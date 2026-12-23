// Bring looks across from Lightkey: every cue in a project (and the presets
// no cue plays, like In the Round) becomes a look for this rig, with its
// fade, its effects and the MIDI note that played it. A Lightkey sequence
// becomes a look that plays its steps in turn and starts again.

import { useEffect, useRef, useState } from "react";
import { useLighting } from "../../lightingStore";
import { IS_WEB, lightingLightkeyProjects, lightingReadLightkey, type LightkeyFile } from "../../lib/tauri";
import { IS_DEMO } from "../../lib/demo";
import { describeMidi } from "../../lib/lighting/show";
import type { LightkeyLook } from "../../lib/lighting/lightkey";
import { where } from "./RoomEditor";
import { locale, tr } from "../../lib/i18n";

export function LightkeyLooks({ onClose }: { onClose: () => void }) {
  const L = useLighting();
  const file = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<LightkeyFile[] | null>(null);
  const [found, setFound] = useState<{ look: LightkeyLook; keep: boolean }[] | null>(null);
  const [msg, setMsg] = useState("");
  const names = new Set(L.show.looks.map((l) => l.name.trim().toLowerCase()));

  useEffect(() => {
    if (IS_WEB || IS_DEMO) return;
    lightingLightkeyProjects()
      .then((p) => setProjects(p ?? []))
      .catch(() => setProjects([]));
  }, []);

  const read = async (get: () => Promise<ArrayBuffer>) => {
    setMsg("");
    try {
      const buf = await get();
      if (!buf || buf.byteLength === 0) throw new Error(tr("That file came through empty."));
      const looks = L.readLightkeyLooks(buf);
      if (!looks.length) throw new Error(tr("No looks in that project use lights in this rig. Check the lights' names or addresses match Lightkey's."));
      // Ones with a name already here start unticked.
      setFound(looks.map((look) => ({ look, keep: !names.has(look.name.trim().toLowerCase()) })));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const kept = found?.filter((f) => f.keep) ?? [];
  const describe = (l: LightkeyLook) => {
    const lit = Object.values(l.values).filter((v) => (v.intensity ?? 0) > 0).length;
    const parts = [l.steps && l.steps.length > 1 ? tr`${l.steps.length} steps that repeat (${l.steps.map((s) => s.name).join(", ")})` : tr`${lit} of ${Object.keys(l.values).length} lights on`, tr`fade ${l.fade}s`];
    if (!lit && !l.steps && Object.values(l.values).some((v) => v.color)) parts[0] = tr("Colour only; in Lightkey it sat on top of another cue");
    else if (!lit && !l.steps && Object.values(l.values).some((v) => v.raw)) parts[0] = tr("The hazer");
    if (l.effects.length) parts.push(l.effects.length === 1 ? tr("1 effect") : tr`${l.effects.length} effects`);
    if (l.midi) parts.push(`MIDI ${describeMidi(l.midi)}`);
    if (l.missing) parts.push(tr`${l.missing} of its lights aren't in this rig`);
    return parts.join(" · ");
  };

  return (
    <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="lx-lk-title" onClick={onClose}>
      <div className="lx-modal-card lx-plandraft" onClick={(e) => e.stopPropagation()}>
        <div className="lx-h1" id="lx-lk-title">
          {tr("Bring in looks from Lightkey")}
        </div>
        {!found && (
          <>
            <span className="lx-muted">
              {tr("Every cue in the project comes across as a look, matched to your lights by name or address, with its fade, effects and MIDI note. Moving light positions come across too; check them in Build, since Lightkey measures them differently.")}
            </span>
            {projects?.length ? (
              <div className="lx-projects" role="group" aria-label={tr("Lightkey projects on this computer")}>
                {projects.map((p) => (
                  <button key={p.path} className="lx-project" onClick={() => void read(() => lightingReadLightkey(p.path))}>
                    <span className="lx-strong">{p.name}</span>
                    <span className="lx-muted">
                      {where(p.path)}{tr(" · saved ")}{new Date(p.modified * 1000).toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric" })}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              projects && <span className="lx-muted">{tr("No Lightkey projects found in iCloud Drive, Documents, Desktop or Downloads.")}</span>
            )}
            <button className="lx-link" onClick={() => file.current?.click()}>
              {tr("Choose a file")}
            </button>
            <input
              ref={file}
              type="file"
              accept=".lightkeyproj"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void read(() => f.arrayBuffer());
              }}
            />
          </>
        )}
        {found && (
          <>
            <span className="lx-muted">
              {found.length}{tr(" looks found. Untick any you don't want. Ones with a name you already use are unticked; ticked, they come in as a second copy.")}
            </span>
            <div className="lx-row">
              <button className="lx-link" onClick={() => setFound(found.map((f) => ({ ...f, keep: kept.length < found.length })))}>
                {kept.length < found.length ? tr("Tick all") : tr("Untick all")}
              </button>
            </div>
            <ul className="lx-drafts">
              {found.map((f, n) => (
                <li key={`${f.look.name}${n}`}>
                  <label className="lx-check">
                    <input type="checkbox" checked={f.keep} onChange={(e) => setFound(found.map((x, k) => (k === n ? { ...x, keep: e.target.checked } : x)))} />
                    <span>
                      <span className="lx-strong">
                        {f.look.name}
                        {names.has(f.look.name.trim().toLowerCase()) && <span className="lx-muted">{tr(" (you have one)")}</span>}
                      </span>
                      <span className="lx-muted">{describe(f.look)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        {msg && <span className="lx-err">{msg}</span>}
        <div className="lx-modal-btns">
          <button className="lx-btn" onClick={found ? () => setFound(null) : onClose}>
            {found ? tr("Back") : tr("Cancel")}
          </button>
          {found && (
            <button
              className="lx-btn primary"
              disabled={!kept.length}
              onClick={() => {
                L.addLightkeyLooks(kept.map((f) => f.look));
                onClose();
              }}
            >
              {tr("Add ")}{kept.length === 1 ? tr("this look") : tr`these ${kept.length} looks`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
