// Test each light: one at a time, from black, it flashes white (a moving
// light points straight down) and its name shows, so a volunteer can walk
// the rig after a move, a lamp change or a re-patch and note what didn't
// answer. Nothing else is on while it runs.

import { useEffect, useMemo, useState } from "react";
import { kindOf, modeOf, useLighting } from "../../lightingStore";
import { universeOf } from "../../lib/lighting/dmx";
import { hoursText } from "../../lib/lighting/usage";
import { askConfirm } from "../../lib/dialogs";

export function TestLights() {
  const L = useLighting();
  const lights = useMemo(
    () => L.show.fixtures.filter((f) => kindOf(f) !== "haze" && kindOf(f) !== "fog").sort((a, b) => universeOf(a) - universeOf(b) || a.address - b.address),
    [L.show.fixtures],
  );
  const [at, setAt] = useState<number | null>(null);
  const [auto, setAuto] = useState(false);
  const [dead, setDead] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState(true);
  const cur = at !== null ? lights[at] : null;

  // On for most of a second, off for a moment: easy to spot in a lit room.
  useEffect(() => {
    if (!cur) return;
    const iv = setInterval(() => setFlash((f) => !f), 500);
    return () => clearInterval(iv);
  }, [cur]);
  useEffect(() => {
    if (cur) L.testLight(cur.id, flash ? 1 : 0.15);
  }, [cur, flash]); // eslint-disable-line react-hooks/exhaustive-deps
  // Walking by itself: the next light every 3 seconds.
  useEffect(() => {
    if (!auto || at === null) return;
    const t = setTimeout(() => (at + 1 < lights.length ? setAt(at + 1) : (setAuto(false), stop())), 3000);
    return () => clearTimeout(t);
  }, [auto, at]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving Setup ends the test and gives the stage back.
  useEffect(() => () => L.testLight(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = () => {
    setAt(null);
    setAuto(false);
    L.testLight(null);
  };
  const start = async () => {
    if (L.inService && !(await askConfirm("A service is on or about to start. Testing turns every other light off. Test anyway?", "Test now"))) return;
    setDead(new Set());
    setAt(0);
  };
  const mark = (id: string, works: boolean) =>
    setDead((d) => {
      const n = new Set(d);
      if (works) n.delete(id);
      else n.add(id);
      return n;
    });
  const step = (by: number) => setAt((n) => (n === null ? 0 : Math.max(0, Math.min(lights.length - 1, n + by))));

  return (
    <section className="lx-panel lx-testlights">
      <div className="lx-row">
        <span>
          <span className="lx-strong">Test each light</span>
          <span className="lx-muted">One at a time, everything else off. Each flashes white; moving lights point straight down. Haze machines are left out.</span>
        </span>
        {cur ? (
          <button className="lx-btn" onClick={stop}>
            Stop
          </button>
        ) : (
          <button className="lx-btn primary" onClick={() => void start()} disabled={!lights.length}>
            Start
          </button>
        )}
      </div>
      {cur && (
        <div className="lx-test-now" role="status">
          <span className="lx-cap">
            Light {at! + 1} of {lights.length}
          </span>
          <span className="lx-test-name">{cur.name}</span>
          <span className="lx-muted lx-num">
            Universe {universeOf(cur)}, address {cur.address} · {((n) => (n === undefined ? "? channels" : n === 1 ? "1 channel" : `${n} channels`))(modeOf(cur)?.channels.length)}
            {(L.usage.lights[cur.id] ?? 0) >= 60 && <> · on for {hoursText(L.usage.lights[cur.id])} so far</>}
          </span>
          <div className="lx-row">
            <button className="lx-btn" onClick={() => step(-1)} disabled={at === 0}>
              Back
            </button>
            <button className={`lx-btn${dead.has(cur.id) ? " danger" : ""}`} aria-pressed={dead.has(cur.id)} onClick={() => mark(cur.id, dead.has(cur.id))}>
              {dead.has(cur.id) ? "Marked: didn't light" : "It didn't light"}
            </button>
            <button className="lx-btn primary" onClick={() => (at! + 1 < lights.length ? step(1) : stop())}>
              {at! + 1 < lights.length ? "Next" : "Finish"}
            </button>
            <label className="lx-check">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Go on by itself
            </label>
          </div>
        </div>
      )}
      {dead.size > 0 && (
        <div className="lx-test-dead">
          <span className="lx-strong">Didn't light: </span>
          {lights
            .filter((f) => dead.has(f.id))
            .map((f) => `${f.name} (universe ${universeOf(f)}, address ${f.address})`)
            .join(", ")}
          <span className="lx-muted"> Check its power, its DMX cable, and that its address on the light matches.</span>
        </div>
      )}
    </section>
  );
}
