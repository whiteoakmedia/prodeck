// Director: the lights from a phone. What's on stage, GO and back, the
// looks, and press-and-hold for anything the whole room sees at once
// (blackout, house up). The booth's Lighting page does the work; this
// just asks, like a Stream Deck key, and the booth checks the grant.

import { useEffect, useState } from "react";
import { lightingDeck, lightingDeckState, type LightingDeckState } from "../lib/tauri";
import { HoldButton } from "./CrewDirector";
import { tr } from "../lib/i18n";

export function DirectorLights({ onBack }: { onBack: () => void }) {
  const [st, setSt] = useState<LightingDeckState | null>(null);
  const [err, setErr] = useState("");
  const load = () =>
    lightingDeckState()
      .then((s) => {
        setSt(s ?? null);
        setErr("");
      })
      .catch((e) => setErr(String(e)));
  useEffect(() => {
    void load();
    const iv = setInterval(() => void load(), 2000);
    return () => clearInterval(iv);
  }, []);
  const press = (action: string, n = 0, text = "") =>
    lightingDeck(action, n, text)
      .then(() => setTimeout(() => void load(), 300))
      .catch((e) => setErr(String(e)));

  return (
    <div className="crew-page">
      <header className="crew-thread-head">
        <button className="crew-back" onClick={onBack} aria-label={tr("Back")}>
          ‹
        </button>
        <h1 className="crew-title">{tr("Lights")}</h1>
      </header>
      {!st ? (
        <p className="crew-hint">{err || tr("Waiting for the booth's lighting. It needs ProDeck's Lighting set up on the booth computer.")}</p>
      ) : (
        <>
          <section className="crew-card accent dir-lights-now">
            <span className="mono dir-dim">{tr("Now", "heading")}</span>
            <span className="dir-lights-look">{st.blackout ? "Blackout" : st.look || tr("Nothing playing", "lighting")}</span>
            <span className="mono-data dir-dim">{st.next ? tr`Next: ${st.next}` : tr("End of the list")}</span>
            <div className="dir-pair even">
              <button className="dir-btn" onClick={() => void press("back")}>
                {tr("Back")}
              </button>
              <button className="dir-btn primary" onClick={() => void press("go")}>
                GO
              </button>
            </div>
          </section>
          {st.looks.length > 0 && (
            <section className="crew-card">
              <span className="mono dir-dim">Looks</span>
              <div className="dir-lights-grid">
                {st.looks.map((name, i) => (
                  <button key={`${i}-${name}`} className={`dir-quick-btn${i + 1 === st.number && !st.blackout ? " hot" : ""}`} onClick={() => void press("look", i + 1)}>
                    {name}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="crew-card dir-lights-actions">
            {st.blackout ? (
              <button className="dir-btn primary" onClick={() => void press("blackout-off")}>
                {tr("Lights back on")}
              </button>
            ) : (
              <HoldButton label={tr("Hold for blackout")} holding="Keep holding" done="Blackout" onDone={() => void press("blackout-on")} />
            )}
            <HoldButton label={tr("Hold for house up, stage off")} holding="Keep holding" done="House up" onDone={() => void press("house")} />
            <div className="dir-pair even">
              <button className="dir-btn small" onClick={() => void press(st.haze ? "haze-off" : "haze-on")}>
                {st.haze ? tr("Haze off") : tr("Haze on")}
              </button>
              <button className="dir-btn small" onClick={() => void press("stop-effects")}>
                {tr("Stop effects")}
              </button>
            </div>
          </section>
          {err && <p className="dir-err">{err}</p>}
        </>
      )}
    </div>
  );
}
