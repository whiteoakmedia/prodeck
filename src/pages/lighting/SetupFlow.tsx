// The setup walk: one step at a time from an empty rig to looks a volunteer
// can run. Bring the lights in (a Vista 3 show, a patch list, or the
// library), check the addresses on the patch map, connect, test each light,
// lay out the room, start some looks, lock it. Every step can be left and
// picked up again; where you got to is kept on this computer.

import { useEffect, useState } from "react";
import { modeOf, profileOf, useLighting, type UnknownType } from "../../lightingStore";
import { clashes, overruns } from "../../lib/lighting/patchMap";
import type { PatchedFixture } from "../../lib/lighting/types";
import { openHelp } from "../../help/nav";
import { AddLights } from "./AddLights";
import { ImportRig, UnknownNotice } from "./BringIn";
import { OutputsPanel, outputLive } from "./OutputsPanel";
import { PatchMap } from "./PatchMap";
import { RoomEditor } from "./RoomEditor";
import { StarterLooks } from "./Extras";
import { TestLights } from "./TestLights";
import { tr, trn } from "../../lib/i18n";

const STEPS = [
  { id: "lights", name: tr("Bring in your lights") },
  { id: "patch", name: tr("Check the addresses") },
  { id: "connect", name: tr("Connect", "setup page") },
  { id: "test", name: tr("Test each light") },
  { id: "room", name: tr("Lay out the room") },
  { id: "looks", name: tr("Starter looks") },
  { id: "finish", name: tr("Lock and finish") },
] as const;
type Step = (typeof STEPS)[number]["id"];

const STEP_KEY = "lx-setup-step";
export const SETUP_DONE_KEY = "lx-setup-done";
const sizeOf = (f: PatchedFixture) => Math.max(1, modeOf(f)?.channels.length ?? 1);

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private window */
  }
};

/** Whether this computer has finished the walk once. */
export const setupDone = () => read(SETUP_DONE_KEY) === "1";

export function SetupFlow({ onFinish }: { onFinish: () => void }) {
  const L = useLighting();
  const { show, snapshot } = L;
  const [step, setStep] = useState<Step>(() => {
    const s = read(STEP_KEY) as Step | null;
    return s && STEPS.some((x) => x.id === s) ? s : "lights";
  });
  useEffect(() => write(STEP_KEY, step), [step]);
  const at = STEPS.findIndex((s) => s.id === step);
  const go = (d: number) => setStep(STEPS[Math.max(0, Math.min(STEPS.length - 1, at + d))].id);

  const n = show.fixtures.length;
  const bad = clashes(show.fixtures, sizeOf).length + overruns(show.fixtures, sizeOf).length;
  const live = outputLive(snapshot?.status);
  const placed = show.fixtures.filter((f) => f.plan).length;
  /** What each step shows in the list beside it. */
  const status: Record<Step, { ok: boolean; text: string }> = {
    lights: { ok: n > 0, text: n ? trn(n, "{0} light", "{0} lights") : tr("None yet") },
    patch: { ok: n > 0 && !bad, text: !n ? "" : bad ? tr`${bad} to fix` : tr("No overlaps") },
    connect: { ok: live, text: live ? tr("Connected") : tr("Not yet") },
    test: { ok: false, text: "" },
    room: { ok: n > 0 && placed === n, text: n ? tr`${placed} of ${n} placed` : "" },
    looks: { ok: show.looks.length > 0, text: show.looks.length ? tr`${show.looks.length} looks` : tr("None yet") },
    finish: { ok: !!show.lockPin, text: show.lockPin ? tr("PIN set") : "" },
  };
  const blocked = step === "lights" && !n ? tr("Bring in at least one light first.") : null;

  return (
    <div className="lx-walk">
      <nav className="lx-walk-steps" aria-label={tr("Setup steps")}>
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.id}>
              <button className={`${s.id === step ? "on" : ""}${status[s.id].ok ? " ok" : ""}`} aria-current={s.id === step ? "step" : undefined} disabled={!n && i > 0} onClick={() => setStep(s.id)}>
                <span className="lx-walk-n" aria-hidden>
                  {status[s.id].ok && s.id !== step ? "✓" : i + 1}
                </span>
                <span className="lx-walk-name">
                  <span>{s.name}</span>
                  {status[s.id].text && <span className="lx-muted">{status[s.id].text}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <button className="lx-link" onClick={() => openHelp("lighting-setup")}>
          {tr("How setup works")}
        </button>
      </nav>
      <div className="lx-walk-body">
        {step === "lights" && <LightsStep />}
        {step === "patch" && <PatchStep bad={bad} />}
        {step === "connect" && <ConnectStep live={live} />}
        {step === "test" && <TestStep />}
        {step === "room" && <RoomStep />}
        {step === "looks" && <LooksStep />}
        {step === "finish" && <FinishStep />}
        <div className="lx-walk-foot">
          {at > 0 && (
            <button className="lx-btn" onClick={() => go(-1)}>
              {tr("Back")}
            </button>
          )}
          <span className="lx-spacer" />
          {blocked && <span className="lx-muted">{blocked}</span>}
          {step === "room" && (
            <button className="lx-link" onClick={() => go(1)}>
              {tr("Skip for now")}
            </button>
          )}
          {at < STEPS.length - 1 ? (
            <button className="lx-btn primary" disabled={!!blocked} onClick={() => go(1)}>
              {tr("Next: ")}{STEPS[at + 1].name}
            </button>
          ) : (
            <button
              className="lx-btn primary"
              onClick={() => {
                write(SETUP_DONE_KEY, "1");
                write(STEP_KEY, "lights");
                onFinish();
              }}
            >
              {tr("Finish setup")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function StepHead({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="lx-walk-head">
      <div className="lx-h1">{title}</div>
      <p className="lx-muted">{children}</p>
    </div>
  );
}

function LightsStep() {
  const L = useLighting();
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [unknown, setUnknown] = useState<UnknownType[]>([]);
  const n = L.show.fixtures.length;
  return (
    <section className="lx-panel lx-walk-panel">
      <StepHead title={tr("Bring in your lights")}>
        {tr("Start from what you already have. A Vista 3 show file or a patch list brings every light in with its address. No file? Search the library of about 2,400 lights by maker and model.")}
      </StepHead>
      <div className="lx-walk-choices">
        <div className="lx-walk-choice">
          <span className="lx-strong">{tr("From a file")}</span>
          <span className="lx-muted">{tr("A Vista 3 show (.v3s), or a patch list from another lighting app (tab or comma separated).")}</span>
          <div className="lx-row lx-wrap">
            <ImportRig
              primary={!n}
              onDone={(r) => {
                setNote(r.note);
                setProblems(r.problems);
                setUnknown(r.unknown);
              }}
            />
          </div>
        </div>
        <div className="lx-walk-choice">
          <span className="lx-strong">{tr("From the library")}</span>
          <span className="lx-muted">{tr("Pick each kind of light, say how many, and ProDeck gives them addresses in a row.")}</span>
          <div className="lx-row">
            <button className={`lx-btn${adding ? " primary" : ""}`} aria-pressed={adding} onClick={() => setAdding(!adding)}>
              {adding ? tr("Done adding") : tr("Search the library")}
            </button>
          </div>
        </div>
      </div>
      {adding && (
        <AddLights
          onCancel={() => setAdding(false)}
          onDone={(m) => {
            setNote(m);
            setAdding(false);
          }}
        />
      )}
      {note && (
        <div className="lx-notice">
          <span>{note}</span>
          <button className="lx-link" onClick={() => setNote("")}>
            {tr("Done")}
          </button>
        </div>
      )}
      <UnknownNotice unknown={unknown} setUnknown={setUnknown} onNote={setNote} />
      {problems.length > 0 && (
        <ul className="lx-problems">
          {problems.slice(0, 12).map((p) => (
            <li key={p}>{p}</li>
          ))}
          {problems.length > 12 && <li>{tr("And ")}{problems.length - 12}{tr(" more.")}</li>}
        </ul>
      )}
      {n > 0 && <RigSummary />}
    </section>
  );
}

/** The kinds of light in the rig, a line each. */
function RigSummary() {
  const L = useLighting();
  const types = new Map<string, { model: string; mode: string; count: number }>();
  for (const f of L.show.fixtures) {
    const k = `${f.profileId}|${f.mode}`;
    const p = profileOf(f);
    const t = types.get(k) ?? { model: p ? `${p.maker} ${p.model}` : f.profileId, mode: f.mode, count: 0 };
    t.count++;
    types.set(k, t);
  }
  return (
    <ul className="lx-walk-rig">
      {[...types.values()]
        .sort((a, b) => b.count - a.count)
        .map((t) => (
          <li key={t.model + t.mode}>
            <span className="lx-num">{t.count}</span>
            <span>{t.model}</span>
            <span className="lx-muted">{t.mode}</span>
          </li>
        ))}
    </ul>
  );
}

function PatchStep({ bad }: { bad: number }) {
  return (
    <>
      <section className="lx-panel lx-walk-panel">
        <StepHead title={tr("Check the addresses")}>
          {tr("Each light listens on its own run of channels, set on the light itself. Overlaps show red: drag a light to a free spot, or use Tidy addresses to space them all out. Then save the address sheet and set each light to match.")}
        </StepHead>
        {bad > 0 && <div className="lx-notice">{bad === 1 ? tr("1 light needs") : tr`${bad} lights need`}{tr(" a new address before every light will work.")}</div>}
      </section>
      <PatchMap compact />
    </>
  );
}

function ConnectStep({ live }: { live: boolean }) {
  return (
    <>
      <section className="lx-panel lx-walk-panel">
        <StepHead title={tr("Connect", "setup page")}>
          {tr("Plug a USB DMX box (like an Enttec DMX USB Pro) into this computer, or send Art-Net or sACN to lights or a node on the network. The light at the top of the page turns green once ProDeck reaches them.")}
        </StepHead>
        <span className={`lx-status ${live ? "good" : "warn"}`}>
          <span className="lx-dot" />
          {live ? tr("Connected") : tr("Not connected yet")}
        </span>
      </section>
      <OutputsPanel />
    </>
  );
}

function TestStep() {
  return (
    <>
      <section className="lx-panel lx-walk-panel">
        <StepHead title={tr("Test each light")}>
          {tr("Turn each light on by itself and check the right one answers. If the wrong light comes on, its address is off: fix it on the light, or move it on the patch map. If colours come out wrong, its mode doesn't match the light's menu.")}
        </StepHead>
      </section>
      <TestLights />
    </>
  );
}

function RoomStep() {
  return (
    <section className="lx-panel lx-walk-panel lx-room-panel">
      <StepHead title={tr("Lay out the room")}>
        {tr("Put each light where it hangs, so the stage on screen looks like your room and volunteers can tap the light they mean. You can skip this and come back to it in Setup, Room plan.")}
      </StepHead>
      <RoomEditor />
    </section>
  );
}

function LooksStep() {
  const L = useLighting();
  return (
    <section className="lx-panel lx-walk-panel">
      <StepHead title={tr("Starter looks")}>
        {L.show.looks.length
          ? tr`You have ${L.show.looks.length} looks. Add a starter set for your season, or build your own in Build.`
          : tr("A set of looks made for your rig gets volunteers going on Sunday: worship, a warm sermon wash, house lights and more. Change any of them later in Build.")}
      </StepHead>
      <StarterLooks big={!L.show.looks.length} />
    </section>
  );
}

/** The lighting PIN: Build and Setup ask for it, Run never does. */
export function LockPanel() {
  const L = useLighting();
  const [pin, setPin] = useState("");
  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Lock", "lighting")}</span>
      <span className="lx-muted">{L.show.lockPin ? tr("Build and Setup ask for the lighting PIN.") : tr("Anyone can open Build and Setup. Set a PIN so volunteers only get Run.")}</span>
      <div className="lx-row">
        <input className="lx-input" inputMode="numeric" placeholder={tr("New PIN, 4 to 8 digits")} aria-label={tr("New lighting PIN")} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
        <button
          className="lx-btn"
          disabled={pin.length < 4}
          onClick={() => {
            L.updateShow((s) => ({ ...s, lockPin: pin }));
            setPin("");
          }}
        >
          {tr("Set")}
        </button>
      </div>
      {L.show.lockPin && (
        <button className="lx-link" onClick={() => L.updateShow((s) => ({ ...s, lockPin: "" }))}>
          {tr("Remove the PIN")}
        </button>
      )}
    </section>
  );
}

function FinishStep() {
  return (
    <>
      <section className="lx-panel lx-walk-panel">
        <StepHead title={tr("Lock and finish")}>
          {tr("Last step. Set a PIN so volunteers get Run and nothing else. Everything here can be changed later in Setup, and the setup walk is there to run again.")}
        </StepHead>
      </section>
      <LockPanel />
    </>
  );
}
