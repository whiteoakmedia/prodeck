// Vista Lighting Desk tile: the buttons set up in Settings, Vista lighting
// desk. Each press goes through the booth (vista.rs), so a phone with the
// control grant presses the same buttons and nothing else.

import { useEffect, useRef, useState } from "react";
import { useProDeck } from "../store";
import { usePerms } from "../lib/perms";
import { vistaPress } from "../lib/tauri";
import { vistaLabel, vistaProblem, vistaSummary } from "../lib/vista";
import { NeedsVista } from "../components/NeedsConnection";
import "./vista.css";
import { tr } from "../lib/i18n";

type Flash = { i: number; ok: boolean; text: string };

export function VistaWidget() {
  const { settings } = useProDeck();
  const { can } = usePerms();
  const canControl = can("control");
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const buttons = settings?.vista_buttons ?? [];
  if (!settings?.vista_enabled) return <NeedsVista />;
  if (!buttons.length) return <NeedsVista hint={tr("Add buttons for your Vista desk in Settings")} action="Add buttons" />;

  const show = (f: Flash) => {
    setFlash(f);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFlash(null), f.ok ? 1500 : 5000);
  };
  const press = (i: number) => {
    setBusy(i);
    vistaPress(i)
      .then(() => show({ i, ok: true, text: tr("Sent") }))
      .catch((e) => show({ i, ok: false, text: String(e) }))
      .finally(() => setBusy(null));
  };

  return (
    <div className="w-vista">
      <div className="vx-grid">
        {buttons.map((b, i) => {
          const problem = vistaProblem(b, settings);
          const sent = flash?.i === i && flash.ok;
          return (
            <button
              key={i}
              className={`vx-btn ${b.color ? `vx-${b.color}` : ""} ${sent ? "sent" : ""} ${flash?.i === i && !flash.ok ? "failed" : ""}`}
              title={problem ?? vistaSummary(b)}
              disabled={!canControl || !!problem || busy === i}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => press(i)}
            >
              <span className="vx-label">{vistaLabel(b)}</span>
              {problem && <span className="vx-problem">{problem}</span>}
            </button>
          );
        })}
      </div>
      {flash && !flash.ok && <p className="error small vx-err">{flash.text}</p>}
      {!canControl && <p className="muted small vx-err">{tr("You can see these, but pressing them needs control.")}</p>}
    </div>
  );
}
