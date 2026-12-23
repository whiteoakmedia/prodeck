// Put looks in a colour theme: a season (Christmas, Advent, Easter) or one
// the church makes. Each look keeps which lights are on and how bright;
// only its colours change, main colour to the theme's first. Faces and
// whites stay as they are. Undo takes it back.

import { useMemo, useState } from "react";
import { useLighting } from "../../lightingStore";
import { SEASONS, fromHex, hexOf, lookColours, recolourLook, type RGB, type Theme } from "../../lib/lighting/themes";
import { frontLights, type Look } from "../../lib/lighting/show";
import { tr } from "../../lib/i18n";

const swatch = (l: Look) => {
  const cs = lookColours(l.values).slice(0, 3).map((g) => l.values[g.ids[0]].color!);
  if (!cs.length) return "linear-gradient(90deg, #fff3e0, #ffe0b8)";
  return `linear-gradient(90deg, ${cs.map((c, i) => `${hexOf(c)} ${Math.round((i / cs.length) * 100)}%, ${hexOf(c)} ${Math.round(((i + 1) / cs.length) * 100)}%`).join(", ")})`;
};

export function ThemePick({ ids, onClose }: { ids: string[]; onClose: (done: string | null) => void }) {
  const L = useLighting();
  const themes = [...SEASONS, ...L.show.themes];
  const [pick, setPick] = useState<Theme | null>(null);
  const [making, setMaking] = useState<{ name: string; colours: string[] } | null>(null);
  const front = useMemo(() => new Set(frontLights(L.show)), [L.show]);
  const looks = L.show.looks.filter((l) => ids.includes(l.id));
  const after = pick ? looks.map((l) => ({ before: l, after: recolourLook(l, pick, (id) => front.has(id)) })) : [];
  const changes = after.filter((a) => a.after.changed).length;

  const saveMine = () => {
    if (!making) return;
    const colours = making.colours.map(fromHex).filter((c): c is RGB => !!c);
    const name = making.name.trim();
    if (!name || !colours.length) return;
    const t: Theme = { id: `theme${Date.now().toString(36)}`, name, colours };
    L.updateShow((s) => ({ ...s, themes: [...s.themes, t] }), tr`making the ${name} theme`, ["themes"]);
    setMaking(null);
    setPick(t);
  };

  return (
    <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="lx-theme-title" onClick={() => onClose(null)}>
      <div className="lx-modal-card lx-plandraft" onClick={(e) => e.stopPropagation()}>
        <div className="lx-h1" id="lx-theme-title">
          {tr("Colours for ")}{looks.length === 1 ? looks[0].name : tr`${looks.length} looks`}
        </div>
        <span className="lx-muted">{tr("Each look keeps which lights are on and how bright. Its main colour becomes the theme's first, its second colour the theme's second. Faces and whites stay as they are.")}</span>
        <div className="lx-themes" role="radiogroup" aria-label={tr("Colour themes")}>
          {themes.map((t) => (
            <span key={t.id} className="lx-theme-wrap">
              <button role="radio" aria-checked={pick?.id === t.id} className={`lx-theme${pick?.id === t.id ? " on" : ""}`} onClick={() => setPick(t)}>
                <span className="lx-theme-sw" aria-hidden>
                  {t.colours.map((c, i) => (
                    <span key={i} style={{ background: hexOf(c) }} />
                  ))}
                </span>
                <span>{t.name}</span>
              </button>
              {L.show.themes.some((x) => x.id === t.id) && (
                <button
                  className="lx-x small"
                  aria-label={tr`Delete the ${t.name} theme`}
                  onClick={() => {
                    if (pick?.id === t.id) setPick(null);
                    L.updateShow((s) => ({ ...s, themes: s.themes.filter((x) => x.id !== t.id) }), tr`deleting the ${t.name} theme`, ["themes"]);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          ))}
          {!making && (
            <button className="lx-theme add" onClick={() => setMaking({ name: "", colours: ["#2040ff", "#ff9020"] })}>
              {tr("Make your own")}
            </button>
          )}
        </div>
        {making && (
          <div className="lx-theme-make">
            <input className="lx-input" placeholder={tr("Name, like Summer series")} aria-label={tr("Theme name")} value={making.name} onChange={(e) => setMaking({ ...making, name: e.target.value })} autoFocus />
            {making.colours.map((c, i) => (
              <span key={i} className="lx-theme-colour">
                <input type="color" aria-label={i === 0 ? tr("Main colour") : tr`Colour ${i + 1}`} value={c} onChange={(e) => setMaking({ ...making, colours: making.colours.map((x, k) => (k === i ? e.target.value : x)) })} />
                {making.colours.length > 1 && (
                  <button className="lx-x small" aria-label={tr`Remove colour ${i + 1}`} onClick={() => setMaking({ ...making, colours: making.colours.filter((_, k) => k !== i) })}>
                    ×
                  </button>
                )}
              </span>
            ))}
            {making.colours.length < 4 && (
              <button className="lx-chip" onClick={() => setMaking({ ...making, colours: [...making.colours, "#ffffff"] })}>
                {tr("Add a colour")}
              </button>
            )}
            <button className="lx-btn" disabled={!making.name.trim()} onClick={saveMine}>
              {tr("Save theme")}
            </button>
            <button className="lx-link" onClick={() => setMaking(null)}>
              {tr("Cancel")}
            </button>
          </div>
        )}
        {pick && (
          <ul className="lx-theme-preview" aria-label={tr("Before and after")}>
            {after.slice(0, 12).map(({ before, after: a }) => (
              <li key={before.id}>
                <span className="lx-sw wide" style={{ background: swatch(before) }} />
                <span aria-hidden>→</span>
                <span className="lx-sw wide" style={{ background: swatch(a.look) }} />
                <span>{before.section ? `${before.song}: ${before.section}` : before.name}</span>
                {!a.changed && <span className="lx-muted">{tr("no colours to change")}</span>}
              </li>
            ))}
            {after.length > 12 && <li className="lx-muted">{tr`and ${after.length - 12} more`}</li>}
          </ul>
        )}
        <div className="lx-modal-btns">
          <button className="lx-btn" onClick={() => onClose(null)}>
            {tr("Cancel")}
          </button>
          <button
            className="lx-btn primary"
            disabled={!pick || !changes}
            onClick={() => {
              const n = L.recolour(ids, pick!);
              onClose(tr`${n === 1 ? tr("1 look is") : tr`${n} looks are`} in the ${pick!.name} colours now. Undo takes it back.`);
            }}
          >
            {pick ? tr`Use ${pick.name}${changes ? tr` on ${changes === 1 ? tr("1 look") : tr`${changes} looks`}` : ""}` : tr("Pick a theme")}
          </button>
        </div>
      </div>
    </div>
  );
}
