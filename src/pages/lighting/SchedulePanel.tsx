// Setup: the lighting schedule. One list for the hazer, lights at a level,
// looks and all off; each entry reads as a sentence and opens into one
// editor that only shows what that entry needs.

import { useState } from "react";
import { kindOf, modeOf, useLighting } from "../../lightingStore";
import { switchesOnly } from "../../lib/lighting/haze";
import { usePco } from "../../pcoStore";
import { DAY_SHORT, describeService, describeWhen, isStretch, nextStart, serviceOfDay, type ScheduleItem, type ScheduleWhat, type ScheduleWhen, type WeeklyService } from "../../lib/lighting/schedule";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
import type { Show } from "../../lib/lighting/show";
import { askConfirm } from "../../lib/dialogs";

/** "House lights at 60%", "Hazer", "Play Walk-in", "All lights off". */
export function describeWhat(w: ScheduleWhat, show: Show): string {
  if (w.kind === "haze") return "Hazer";
  if (w.kind === "off") return "All lights off";
  if (w.kind === "look") return `Play ${show.looks.find((l) => l.id === w.lookId)?.name ?? "a look that's been deleted"}`;
  const [kind, id] = w.target.split(":");
  const name = (kind === "area" ? show.areas : show.groups).find((x) => x.id === id)?.name ?? "Lights that are gone";
  return `${name} at ${Math.round(w.level * 100)}%`;
}

export function whenNext(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ${time}`;
}

function blank(show: Show): ScheduleItem {
  const house = show.areas.find((a) => a.id === "house");
  return {
    id: `s${Date.now().toString(36)}`,
    on: true,
    what: house ? { kind: "level", target: "area:house", level: 0.6 } : { kind: "haze" },
    when: { kind: "weekly", days: [0], from: "09:00", to: "12:30" },
    skipIfBusy: true,
  };
}

export function SchedulePanel() {
  const L = useLighting();
  const { show } = L;
  const [editing, setEditing] = useState<ScheduleItem | null>(null);
  const [isNew, setIsNew] = useState(false);
  const services = L.services;
  const now = Date.now();
  const save = (item: ScheduleItem) => {
    L.updateShow((s) => ({ ...s, schedule: s.schedule.some((x) => x.id === item.id) ? s.schedule.map((x) => (x.id === item.id ? item : x)) : [...s.schedule, item] }), "changing the schedule", ["schedule"]);
    setEditing(null);
  };
  const running = new Set(L.scheduleNow.running.map((r) => r.item.id));

  return (
    <>
    <ServiceTimes />
    <section className="lx-panel">
      <div className="lx-row">
        <span className="lx-cap">Schedule</span>
        {!editing && (
          <button
            className="lx-link"
            onClick={() => {
              setEditing(blank(show));
              setIsNew(true);
            }}
          >
            Add
          </button>
        )}
      </div>
      {show.schedule.length === 0 && !editing && <span className="lx-muted">House lights before church, the hazer around each service, everything off at night. Add one and ProDeck runs it on this computer, whichever page is open.</span>}
      {show.schedule.map((item) =>
        editing?.id === item.id ? (
          <ScheduleEditor key={item.id} item={editing} onChange={setEditing} onSave={save} onCancel={() => setEditing(null)} isNew={false} />
        ) : (
          <div key={item.id} className={`lx-sched${item.on ? "" : " off"}`}>
            <button className="lx-sched-main" onClick={() => (setEditing(item), setIsNew(false))} aria-label={`Change ${describeWhat(item.what, show)}`}>
              <span className="lx-strong">
                {describeWhat(item.what, show)}
                {running.has(item.id) && <span className="lx-sched-now">On now</span>}
              </span>
              <span className="lx-muted">{describeWhen(item)}</span>
              {item.on && (() => {
                const n = nextStart(item, services, now);
                return <span className="lx-muted">{n ? `Next ${whenNext(n)}` : item.when.kind === "service" ? "No services coming up. Add your service times above." : "Not coming up again"}</span>;
              })()}
            </button>
            <button
              role="switch"
              aria-checked={item.on}
              aria-label={`${describeWhat(item.what, show)} on the schedule`}
              className={`lx-switch small${item.on ? " on" : ""}`}
              onClick={() => L.updateShow((s) => ({ ...s, schedule: s.schedule.map((x) => (x.id === item.id ? { ...x, on: !x.on } : x)) }), "switching a schedule entry", ["schedule"])}
            >
              <span />
            </button>
          </div>
        ),
      )}
      {editing && isNew && <ScheduleEditor item={editing} onChange={setEditing} onSave={save} onCancel={() => setEditing(null)} isNew />}
      {editing && !isNew && (
        <button
          className="lx-link danger"
          onClick={async () => {
            if (await askConfirm(`Take "${describeWhat(editing.what, show)}" off the schedule?`, "Remove")) {
              L.updateShow((s) => ({ ...s, schedule: s.schedule.filter((x) => x.id !== editing.id) }), "deleting a schedule entry", ["schedule"]);
              setEditing(null);
            }
          }}
        >
          Remove from the schedule
        </button>
      )}
      <div className="lx-row">
        <label htmlFor="lx-hl">Hazer output</label>
        <input id="lx-hl" type="range" min={5} max={100} value={Math.round(show.haze.level * 100)} onChange={(e) => L.updateShow((s) => ({ ...s, haze: { ...s.haze, level: Number(e.target.value) / 100 } }))} />
      </div>
      {(() => {
        const chans = show.fixtures
          .filter((f) => kindOf(f) === "haze")
          .flatMap((f) => modeOf(f)?.channels.filter((c) => c.attr === "haze") ?? []);
        return chans.length > 0 && chans.every(switchesOnly) ? <span className="lx-muted">Your hazer only switches fully on or off, so it always runs at full when it's on.</span> : null;
      })()}
      <span className="lx-muted">Turned on by hand, the hazer goes off by itself after 45 minutes. Turned off by hand, it stays off until its next scheduled time.</span>
    </section>
    </>
  );
}

/** The services the schedule works around: Planning Center's for the plan
 *  that's loaded, and the church's own weekly times for every other week. */
function ServiceTimes() {
  const L = useLighting();
  const pco = usePco();
  const { show } = L;
  const [adding, setAdding] = useState<WeeklyService | null>(null);
  const fromPlan = pco.serviceTimes.filter((t) => t.ts);
  const save = (list: WeeklyService[], label: string) => L.updateShow((s) => ({ ...s, serviceTimes: list }), label, ["serviceTimes"]);
  const upcoming = L.services.filter((x) => x.end > Date.now()).slice(0, 6);
  return (
    <section className="lx-panel">
      <div className="lx-row">
        <span className="lx-cap">Service times</span>
        {!adding && (
          <button className="lx-link" onClick={() => setAdding({ id: `svc${Date.now().toString(36)}`, days: [0], at: show.serviceTimes.length ? "11:00" : "09:00", minutes: 75 })}>
            Add
          </button>
        )}
      </div>
      <span className="lx-muted">
        {fromPlan.length
          ? `From Planning Center for this plan: ${fromPlan.map((t) => new Date(t.ts).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })).join(", ")}. `
          : "Planning Center has no service times for the plan that's loaded. "}
        Add your usual times so the schedule works every week, plan or no plan.
      </span>
      {show.serviceTimes.map((w) => (
        <div key={w.id} className="lx-row">
          <span>{describeService(w)}</span>
          <button className="lx-link danger" onClick={() => save(show.serviceTimes.filter((x) => x.id !== w.id), "removing a service time")}>
            Remove
          </button>
        </div>
      ))}
      {adding && (
        <div className="lx-sched-edit">
          <div className="lx-days" role="group" aria-label="Days">
            {DAY_SHORT.map((d, i) => {
              const on = adding.days.includes(i);
              return (
                <button key={i} className={on ? "on" : ""} aria-pressed={on} aria-label={DAY_NAMES[i]} onClick={() => setAdding({ ...adding, days: on ? adding.days.filter((x) => x !== i) : [...adding.days, i].sort() })}>
                  {d}
                </button>
              );
            })}
          </div>
          <div className="lx-sched-fields">
            <label>
              <span className="lx-muted">Starts</span>
              <input className="lx-input" type="time" value={adding.at} onChange={(e) => setAdding({ ...adding, at: e.target.value })} />
            </label>
            <label>
              <span className="lx-muted">Runs</span>
              <input className="lx-input tiny" type="number" min={10} max={300} value={adding.minutes} onChange={(e) => setAdding({ ...adding, minutes: Math.max(10, Math.min(300, Number(e.target.value) || 75)) })} />
              <span className="lx-muted">minutes</span>
            </label>
          </div>
          <div className="lx-row">
            <button className="lx-btn" onClick={() => setAdding(null)}>
              Cancel
            </button>
            <button
              className="lx-btn primary"
              disabled={!adding.days.length || !adding.at}
              onClick={() => {
                save([...show.serviceTimes, adding], "adding a service time");
                setAdding(null);
              }}
            >
              Add service time
            </button>
          </div>
        </div>
      )}
      {upcoming.length > 0 && (
        <span className="lx-muted">
          Coming up: {upcoming.map((x) => whenNext(x.start)).join(", ")}
        </span>
      )}
    </section>
  );
}

function ScheduleEditor({ item, onChange, onSave, onCancel, isNew }: { item: ScheduleItem; onChange: (i: ScheduleItem) => void; onSave: (i: ScheduleItem) => void; onCancel: () => void; isNew: boolean }) {
  const L = useLighting();
  const { show } = L;
  const stretch = isStretch(item.what);
  const setWhat = (what: ScheduleWhat) => onChange({ ...item, what });
  const setWhen = (when: ScheduleWhen) => onChange({ ...item, when });
  const targets = [...show.areas.map((a) => ({ id: `area:${a.id}`, name: a.name })), ...show.groups.filter((g) => !show.areas.some((a) => a.name === g.name)).map((g) => ({ id: `group:${g.id}`, name: g.name }))];
  const w = item.when;
  // The most services any one day has, so Third shows when there are three.
  const perDay = Math.max(0, ...L.services.map((x) => serviceOfDay(L.services, x)));
  const problem =
    item.what.kind === "look" && !show.looks.some((l) => l.id === (item.what as { lookId: string }).lookId)
      ? "Pick a look."
      : item.what.kind === "level" && !targets.some((t) => t.id === (item.what as { target: string }).target)
        ? "Pick which lights."
        : w.kind === "weekly" && !w.days.length
          ? "Pick at least one day."
          : stretch && (w.kind === "weekly" || w.kind === "once") && !w.to
            ? "Say when it ends."
            : stretch && (w.kind === "weekly" || w.kind === "once") && w.to === w.from
              ? "It ends when it starts. Change one of the times."
              : w.kind === "once" && !w.date
                ? "Pick a date."
                : "";

  const kinds: { kind: ScheduleWhat["kind"]; name: string }[] = [
    { kind: "level", name: "Lights at a level" },
    { kind: "haze", name: "Hazer" },
    { kind: "look", name: "Play a look" },
    { kind: "off", name: "All lights off" },
  ];
  const whens: { kind: ScheduleWhen["kind"]; name: string }[] = [
    { kind: "weekly", name: "Every week" },
    { kind: "service", name: "Around each service" },
    { kind: "once", name: "One day" },
  ];

  return (
    <div className="lx-sched-edit">
      <span className="lx-cap">What</span>
      <div className="lx-seg small wrap" role="group" aria-label="What happens">
        {kinds.map((k) => (
          <button
            key={k.kind}
            className={item.what.kind === k.kind ? "on" : ""}
            aria-pressed={item.what.kind === k.kind}
            onClick={() =>
              setWhat(
                k.kind === "level"
                  ? { kind: "level", target: targets[0]?.id ?? "", level: 0.6 }
                  : k.kind === "look"
                    ? { kind: "look", lookId: show.looks[0]?.id ?? "" }
                    : { kind: k.kind },
              )
            }
          >
            {k.name}
          </button>
        ))}
      </div>
      {item.what.kind === "level" && (
        <div className="lx-sched-fields">
          <select className="lx-select" aria-label="Which lights" value={item.what.target} onChange={(e) => setWhat({ ...(item.what as { kind: "level"; level: number }), kind: "level", target: e.target.value })}>
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <input type="range" min={5} max={100} aria-label="How bright" value={Math.round(item.what.level * 100)} onChange={(e) => setWhat({ ...(item.what as { kind: "level"; target: string }), kind: "level", level: Number(e.target.value) / 100 })} />
          <span className="lx-num">{Math.round(item.what.level * 100)}%</span>
        </div>
      )}
      {item.what.kind === "level" && <span className="lx-muted">Holds them at least this bright while it runs. A look can make them brighter, not darker.</span>}
      {item.what.kind === "look" &&
        (show.looks.length ? (
          <select className="lx-select" aria-label="Which look" value={item.what.lookId} onChange={(e) => setWhat({ kind: "look", lookId: e.target.value })}>
            {show.looks.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="lx-muted">Make a look in Build first.</span>
        ))}
      {item.what.kind === "haze" && <span className="lx-muted">The hazer runs for the whole stretch, at the output set below.</span>}

      <span className="lx-cap">When</span>
      <div className="lx-seg small wrap" role="group" aria-label="When it happens">
        {whens.map((k) => (
          <button
            key={k.kind}
            className={w.kind === k.kind ? "on" : ""}
            aria-pressed={w.kind === k.kind}
            onClick={() =>
              setWhen(
                k.kind === "weekly"
                  ? { kind: "weekly", days: [0], from: "09:00", to: stretch ? "12:30" : undefined }
                  : k.kind === "service"
                    ? { kind: "service", before: 15, after: stretch ? 15 : undefined }
                    : { kind: "once", date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), from: "09:00", to: stretch ? "12:00" : undefined },
              )
            }
          >
            {k.name}
          </button>
        ))}
      </div>
      {w.kind === "weekly" && (
        <div className="lx-days" role="group" aria-label="Days">
          {DAY_SHORT.map((d, i) => {
            const on = w.days.includes(i);
            return (
              <button key={i} className={on ? "on" : ""} aria-pressed={on} aria-label={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]} onClick={() => setWhen({ ...w, days: on ? w.days.filter((x) => x !== i) : [...w.days, i].sort() })}>
                {d}
              </button>
            );
          })}
        </div>
      )}
      {w.kind === "once" && <input className="lx-input" type="date" aria-label="Date" value={w.date} onChange={(e) => setWhen({ ...w, date: e.target.value })} />}
      {(w.kind === "weekly" || w.kind === "once") && (
        <div className="lx-sched-fields">
          <label>
            <span className="lx-muted">{stretch ? "From" : "At"}</span>
            <input className="lx-input" type="time" value={w.from} onChange={(e) => setWhen({ ...w, from: e.target.value })} />
          </label>
          {stretch && (
            <label>
              <span className="lx-muted">To</span>
              <input className="lx-input" type="time" value={w.to ?? ""} onChange={(e) => setWhen({ ...w, to: e.target.value })} />
            </label>
          )}
        </div>
      )}
      {w.kind === "service" && (
        <div className="lx-sched-fields">
          <label>
            <span className="lx-muted">Start</span>
            <input className="lx-input tiny" type="number" min={0} max={240} value={w.before} onChange={(e) => setWhen({ ...w, before: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })} />
            <span className="lx-muted">minutes before it starts</span>
          </label>
          {stretch && (
            <label>
              <span className="lx-muted">until</span>
              <input className="lx-input tiny" type="number" min={0} max={240} value={w.after ?? 0} onChange={(e) => setWhen({ ...w, after: Math.max(0, Math.min(240, Number(e.target.value) || 0)) })} />
              <span className="lx-muted">minutes after it ends</span>
            </label>
          )}
        </div>
      )}
      {w.kind === "service" && (
        <div className="lx-seg small wrap" role="group" aria-label="Which services">
          <button className={!w.which?.length ? "on" : ""} aria-pressed={!w.which?.length} onClick={() => setWhen({ ...w, which: undefined })}>
            Every service
          </button>
          {[1, 2, 3].slice(0, Math.max(2, perDay)).map((n) => {
            const on = !!w.which?.includes(n);
            return (
              <button
                key={n}
                className={on ? "on" : ""}
                aria-pressed={on}
                onClick={() => {
                  const next = on ? (w.which ?? []).filter((x) => x !== n) : [...(w.which ?? []), n].sort();
                  setWhen({ ...w, which: next.length ? next : undefined });
                }}
              >
                {["First", "Second", "Third"][n - 1]}
              </button>
            );
          })}
        </div>
      )}
      {w.kind === "service" && <span className="lx-muted">Uses the service times above: Planning Center's and your own.{w.which?.length ? " First means the first service of that day." : ""}</span>}
      {!stretch && (
        <label className="lx-check">
          <input type="checkbox" checked={!!item.skipIfBusy} onChange={(e) => onChange({ ...item, skipIfBusy: e.target.checked })} /> Skip it if someone has run the lights by hand in the last 15 minutes
        </label>
      )}
      {problem && <span className="lx-err">{problem}</span>}
      <div className="lx-row">
        <button className="lx-btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="lx-btn primary" disabled={!!problem} onClick={() => onSave(stretch ? item : { ...item, when: "to" in item.when ? { ...item.when, to: undefined } : item.when.kind === "service" ? { ...item.when, after: undefined } : item.when })}>
          {isNew ? "Add to the schedule" : "Save"}
        </button>
      </div>
    </div>
  );
}
