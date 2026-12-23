// Rehearse the service on screen: every plan item and every part of every
// song, in order, showing what the lights will do there. Nothing goes to
// the stage, so it's safe any time, even during a service.

import { useEffect, useMemo, useState } from "react";
import { useLighting } from "../../lightingStore";
import { usePco } from "../../pcoStore";
import { rehearsal } from "../../lib/lighting/rehearse";
import { frontLights } from "../../lib/lighting/show";
import { EFFECTS } from "../../lib/lighting/effects";
import { PlanView } from "./PlanView";
import { StageView } from "./StageView";
import { tr } from "../../lib/i18n";

export function Rehearse({ onClose }: { onClose: () => void }) {
  const L = useLighting();
  const pco = usePco();
  const steps = useMemo(() => rehearsal(pco.items, L.show.looks, frontLights(L.show)), [pco.items, L.show]);
  const [at, setAt] = useState(0);
  const step = steps[Math.min(at, steps.length - 1)];
  const showing = step?.look ?? step?.stays ?? null;
  const frame = useMemo(() => L.frameOf(showing?.values ?? {}), [showing]); // eslint-disable-line react-hooks/exhaustive-deps
  const problems = steps.filter((s) => s.warnings.length).length;
  const plan = pco.plans.find((p) => p.id === pco.selectedPlanId)?.title;

  useEffect(() => {
    // Caught before Run's Space-is-GO, so rehearsing never touches the stage.
    const k = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      e.stopPropagation();
      if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.code === "Space") {
        e.preventDefault();
        setAt((n) => Math.min(steps.length - 1, n + 1));
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        setAt((n) => Math.max(0, n - 1));
      } else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [steps.length, onClose]);
  useEffect(() => {
    document.getElementById(`lx-rh-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  return (
    <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="lx-rehearse-title" onClick={onClose}>
      <div className="lx-modal-card lx-rehearse" onClick={(e) => e.stopPropagation()}>
        <div className="lx-row">
          <span className="lx-h1" id="lx-rehearse-title">
            {tr("Rehearse")}{plan ? `: ${plan}` : ""}
          </span>
          <span className="lx-muted">{tr("On screen only. The stage doesn't change.")}</span>
        </div>
        {!steps.length ? (
          <span className="lx-muted">{tr("No plan is loaded from Planning Center yet.")}</span>
        ) : (
          <div className="lx-rehearse-body">
            <ol className="lx-rehearse-steps" aria-label={tr("The service, step by step")}>
              {steps.map((s, i) => (
                <li key={s.key} id={`lx-rh-${i}`}>
                  <button className={`${s.part ? "part" : ""}${i === at ? " on" : ""}`} aria-current={i === at} onClick={() => setAt(i)}>
                    <span className="lx-strong">{s.part ?? s.item}</span>
                    <span className="lx-muted">{s.look ? s.look.name : s.stays ? tr`${s.stays.name} stays on` : tr("Nothing on yet")}</span>
                    {s.warnings.length > 0 && <span className="lx-rh-warn">{s.warnings[0]}</span>}
                  </button>
                </li>
              ))}
            </ol>
            <div className="lx-rehearse-view">
              <div className="lx-stage-card">{L.view === "room" ? <PlanView mode="watch" names={false} frame={frame} /> : <StageView mode="run" height={420} frame={frame} />}</div>
              {step && (
                <div className="lx-rehearse-now">
                  <span className="lx-cap">
                    {step.item}
                    {step.part ? `, ${step.part}` : ""}
                  </span>
                  <span className="lx-strong">{showing ? showing.name : tr("Nothing on")}</span>
                  <span className="lx-muted">
                    {step.how}
                    {step.look ? tr` · fades in over ${step.look.fade}s` : ""}
                    {showing?.effects.length ? tr` · ${[...new Set(showing.effects.map((e) => EFFECTS.find((x) => x.kind === e.kind)?.name ?? e.kind))].join(", ")} (not moving here)` : ""}
                  </span>
                  {step.warnings.map((w) => (
                    <span key={w} className="lx-rh-warn">
                      {w}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="lx-modal-btns">
          <span className="lx-muted lx-push">{problems ? tr`${problems} ${problems === 1 ? tr("step needs") : tr("steps need")} a look` : steps.length ? tr("Nothing to fix") : ""}</span>
          <button className="lx-btn" onClick={() => setAt((n) => Math.max(0, n - 1))} disabled={at === 0}>
            {tr("Back")}
          </button>
          <button className="lx-btn primary" onClick={() => setAt((n) => Math.min(steps.length - 1, n + 1))} disabled={at >= steps.length - 1}>
            {tr("Next")}
          </button>
          <button className="lx-btn" onClick={onClose}>
            {tr("Done")}
          </button>
        </div>
      </div>
    </div>
  );
}
