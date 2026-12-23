import { useEffect, useState } from "react";
import {
  useChecklists,
  visibilityOf,
  DAY_NAMES,
  type Checklist,
  type Visibility,
} from "../checklistStore";
import { askConfirm, askText } from "../lib/dialogs";
import {
  STARTER_CHECKLISTS,
  addStarterChecklists,
  missingStarterChecklists,
} from "../lib/checklistTemplates";
import { identityList, on, type CrewUser } from "../lib/tauri";
import { usePco } from "../pcoStore";
import { useDragReorder } from "../lib/useDragReorder";
import { locale, tr } from "../lib/i18n";

function fmtDue(ts: number | null): string {
  if (ts == null) return tr("No due time");
  return new Date(ts).toLocaleString(locale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ChecklistsPage() {
  const cl = useChecklists();
  const [now, setNow] = useState(Date.now());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [draft, setDraft] = useState("");
  // Edit order: drag (or ↑/↓) to rearrange checklists and their steps. Ticking
  // is locked meanwhile so a drag can't check a step by accident.
  const [editing, setEditing] = useState(false);
  const dnd = useDragReorder((group, from, to) => {
    if (group === "lists") {
      const c = cl.checklists[from];
      if (c) cl.moveChecklist(c.id, to);
    } else {
      const c = cl.checklists.find((x) => x.id === group);
      const it = c?.items[from];
      if (c && it) cl.moveItem(c.id, it.id, to);
    }
  });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);

  // Approved crew, for per-item assignment. Items owned by someone appear on
  // that person's phone as "my checklist"; unassigned items stay team-wide.
  const [crew, setCrew] = useState<CrewUser[]>([]);
  const pco = usePco();
  useEffect(() => {
    let alive = true;
    const load = () =>
      identityList()
        .then((u) => alive && setCrew(u.filter((x) => x.approved)))
        .catch(() => {});
    load();
    const un = on("identity:changed", load);
    return () => {
      alive = false;
      un.then((f) => f());
    };
  }, []);

  const addChecklist = () => {
    const n = newName.trim();
    if (!n) return;
    cl.addChecklist(n);
    setNewName("");
  };

  // Starter lists: the save goes through the store's non-hook path, and the
  // provider adopts the result, so nothing here needs refreshing by hand.
  const [addingStarters, setAddingStarters] = useState(false);
  const startersMissing = missingStarterChecklists(cl.checklists).length > 0;
  const addStarters = async () => {
    if (addingStarters) return;
    setAddingStarters(true);
    try {
      await addStarterChecklists();
    } catch {
      /* booth refused or unreachable — the page simply stays as it was */
    } finally {
      setAddingStarters(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>{tr("Checklists")}</h1>
        <div className="cl-new">
          <input
            className="input"
            placeholder={tr("New checklist name…")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addChecklist()}
          />
          <button className="btn small primary" onClick={addChecklist}>
            {tr("Add checklist")}
          </button>
        </div>
        {cl.checklists.length > 1 || cl.checklists.some((c) => c.items.length > 1) ? (
          <button
            className={`btn small ${editing ? "primary" : "ghost"} cl-edit-toggle`}
            onClick={() => setEditing((v) => !v)}
            title={tr("Drag checklists and steps into a new order")}
          >
            {editing ? tr("Done") : tr("Edit order")}
          </button>
        ) : null}
        {cl.checklists.length > 0 && startersMissing && (
          <button
            className="btn small ghost cl-starter-link"
            onClick={addStarters}
            disabled={addingStarters}
            title={tr("Add the pre-built booth, audio, ProPresenter, camera, and shutdown lists you don't have yet")}
          >
            {tr("Add starter checklists")}
          </button>
        )}
      </header>

      {cl.checklists.length === 0 ? (
        <div className="cl-starter-empty">
          <h2>{tr("Start with the lists every booth needs")}</h2>
          <p className="muted">
            {tr("Five ready-made checklists — edit any step, change who sees each list, or delete what doesn't fit. Or create your own above.")}
          </p>
          <ul className="cl-starter-names">
            {STARTER_CHECKLISTS.map((s) => (
              <li key={s.name}>
                <span>{s.name}</span>
                <span className="muted small">
                  {s.visibility === "all"
                    ? tr("Everyone")
                    : s.visibility === "admin"
                      ? tr("Admins only")
                      : s.position}
                </span>
              </li>
            ))}
          </ul>
          <button className="btn primary" onClick={addStarters} disabled={addingStarters}>
            {addingStarters ? tr("Adding…") : tr("Add starter checklists")}
          </button>
        </div>
      ) : (
        <div className={`cl-page-body ${editing ? "editing" : ""}`}>
          {editing && (
            <p className="muted small cl-edit-hint">
              {tr("Drag the ⠿ handle, or use ↑ ↓, to reorder checklists. Open a checklist to reorder its steps. Press Done when finished.")}
            </p>
          )}
          {cl.checklists.map((c: Checklist, ci: number) => {
            const { done, total } = cl.progress(c);
            const overdue = cl.isOverdue(c, now);
            const complete = total > 0 && done === total;
            const isOpen = expanded === c.id;
            const recurring = c.schedule.length > 0;
            const due = cl.dueAt(c);
            const updateSlot = (i: number, day: number, time: string) =>
              cl.setSchedule(
                c.id,
                c.schedule.map((s, j) => (j === i ? { day, time } : s)),
              );
            return (
              <div
                key={c.id}
                className={`cl-card ${overdue ? "overdue" : ""} ${editing ? dnd.dropClass("lists", ci) : ""}`}
                {...(editing ? dnd.rowProps("lists", ci) : {})}
              >
                <div className="cl-card-head" onClick={() => setExpanded(isOpen ? null : c.id)}>
                  {editing && (
                    <MoveControls
                      label={c.name}
                      first={ci === 0}
                      last={ci === cl.checklists.length - 1}
                      onUp={() => cl.moveChecklist(c.id, ci - 1)}
                      onDown={() => cl.moveChecklist(c.id, ci + 1)}
                    />
                  )}
                  <span className={`cl-caret ${isOpen ? "open" : ""}`}>▸</span>
                  <span className="cl-card-name">{c.name}</span>
                  <span className={`cl-count ${complete ? "done" : ""}`}>
                    {done}/{total}
                  </span>
                  <span
                    className={`cl-due ${overdue ? "overdue" : ""}`}
                    title={
                      recurring
                        ? tr("This list unchecks itself on a schedule — next reset shown")
                        : tr("Due")
                    }
                  >
                    {overdue
                      ? tr("⚠ overdue")
                      : recurring
                        ? tr`resets ${fmtDue(due)}`
                        : due == null ? fmtDue(due) : tr`due ${fmtDue(due)}`}
                  </span>
                </div>

                {isOpen && (
                  <div className="cl-card-body">
                    <div className="cl-role-row">
                      <span className="muted small">{tr("Who sees this list on their phone")}</span>
                      <select
                        className="input cl-vis"
                        value={visibilityOf(c)}
                        onChange={(e) =>
                          cl.setVisibility(c.id, e.target.value as Visibility)
                        }
                      >
                        <option value="all">{tr("Everyone")}</option>
                        <option value="position">{tr("A position")}</option>
                        <option value="admin">{tr("Admins only")}</option>
                      </select>
                      {visibilityOf(c) === "position" && (
                        <input
                          className="input cl-role-input"
                          list="cl-roles"
                          placeholder={tr("Position from Planning Center")}
                          value={c.role ?? ""}
                          onChange={(e) => cl.setRole(c.id, e.target.value)}
                        />
                      )}
                      {/* Positions come from THIS WEEK'S plan — the same list
                          the gating matches against, so what you pick here is
                          exactly what PCO will compare. */}
                      <datalist id="cl-roles">
                        {[...new Set(pco.team.map((m) => m.position.trim()).filter(Boolean))]
                          .sort((a, b) => a.localeCompare(b))
                          .map((r) => (
                            <option key={r} value={r} />
                          ))}
                      </datalist>
                    </div>
                    {editing
                      ? c.items.map((it, ii) => (
                          <div
                            key={it.id}
                            className={`cl-item cl-item-edit ${it.header ? "cl-section" : ""} ${dnd.dropClass(c.id, ii)}`}
                            {...dnd.rowProps(c.id, ii)}
                          >
                            <MoveControls
                              label={it.text}
                              first={ii === 0}
                              last={ii === c.items.length - 1}
                              onUp={() => cl.moveItem(c.id, it.id, ii - 1)}
                              onDown={() => cl.moveItem(c.id, it.id, ii + 1)}
                            />
                            <span className={it.header ? "cl-section-text" : "cl-item-text"}>{it.text}</span>
                          </div>
                        ))
                      : c.items.map((it) =>
                      it.header ? (
                        <div key={it.id} className="cl-section">
                          <span className="cl-section-text">{it.text}</span>
                          <button
                            className="cl-item-x"
                            title={tr("Remove header")}
                            onClick={(e) => {
                              e.preventDefault();
                              cl.removeItem(c.id, it.id);
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                      <label key={it.id} className={`cl-item ${it.done ? "done" : ""}`}>
                        <input
                          type="checkbox"
                          checked={it.done}
                          onChange={() => cl.toggleItem(c.id, it.id)}
                        />
                        <span className="cl-item-text">{it.text}</span>
                        <select
                          className="input cl-item-owner"
                          value={it.owner ?? ""}
                          title={tr("Assign this step to a crew member")}
                          onClick={(e) => e.preventDefault()}
                          onChange={(e) => cl.setItemOwner(c.id, it.id, e.target.value)}
                        >
                          <option value="">{tr("Team")}</option>
                          {crew.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                          {/* Keep a stale assignment visible instead of silently
                              re-teaming it when someone leaves the roster. */}
                          {it.owner && !crew.some((u) => u.id === it.owner) && (
                            <option value={it.owner}>{tr("(removed member)")}</option>
                          )}
                        </select>
                        <button
                          className="cl-item-x"
                          title={tr("Remove step")}
                          onClick={(e) => {
                            e.preventDefault();
                            cl.removeItem(c.id, it.id);
                          }}
                        >
                          ×
                        </button>
                      </label>
                      ),
                    )}

                    {!editing && <div className="cl-additem">
                      <input
                        className="input"
                        placeholder={tr("Add a step… (paste a list for many; \"# Title\" or \"Title:\" makes a section header)")}
                        value={isOpen ? draft : ""}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && draft.trim()) {
                            cl.addItem(c.id, draft);
                            setDraft("");
                          }
                        }}
                        onPaste={(e) => {
                          // Pasting a multi-line list creates one step per
                          // line, with bullet markers (-, •, *, "1.") stripped.
                          const text = e.clipboardData.getData("text");
                          if (!text.includes("\n")) return; // single line: normal paste
                          e.preventDefault();
                          const lines = text
                            .split(/\r?\n/)
                            .map((l) => l.replace(/^\s*(?:[-–—•*▪◦]|\d+[.)])\s*/, "").trim())
                            .filter(Boolean);
                          for (const line of lines) cl.addItem(c.id, line);
                          setDraft("");
                        }}
                      />
                    </div>}

                    <div className="cl-sched">
                      <label className="cl-recur-toggle">
                        <input
                          type="checkbox"
                          checked={recurring}
                          onChange={(e) =>
                            cl.setSchedule(
                              c.id,
                              e.target.checked
                                ? c.schedule.length
                                  ? c.schedule
                                  : [{ day: 0, time: "08:00" }]
                                : [],
                            )
                          }
                        />
                        <span>{tr("Repeats weekly")}</span>
                      </label>

                      {recurring ? (
                        <div className="cl-slots">
                          {c.schedule.map((s, i) => (
                            <div key={i} className="cl-slot">
                              <select
                                className="input"
                                value={s.day}
                                onChange={(e) => updateSlot(i, parseInt(e.target.value), s.time)}
                              >
                                {DAY_NAMES.map((d, di) => (
                                  <option key={di} value={di}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                              <input
                                className="input"
                                type="time"
                                value={s.time}
                                onChange={(e) => updateSlot(i, s.day, e.target.value)}
                              />
                              <button
                                className="cl-slot-x"
                                title={tr("Remove time")}
                                onClick={() =>
                                  cl.setSchedule(
                                    c.id,
                                    c.schedule.filter((_, j) => j !== i),
                                  )
                                }
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          <button
                            className="btn small ghost"
                            onClick={() =>
                              cl.setSchedule(c.id, [...c.schedule, { day: 0, time: "08:00" }])
                            }
                          >
                            {tr("+ Add time")}
                          </button>
                        </div>
                      ) : (
                        <label className="cl-duefield">
                          <span>{tr("Due (one‑time)")}</span>
                          <input
                            className="input"
                            type="datetime-local"
                            value={c.due ?? ""}
                            onChange={(e) => cl.setDue(c.id, e.target.value || null)}
                          />
                        </label>
                      )}
                    </div>

                    <div className="cl-card-foot">
                      <span className="cl-next muted small">
                        {recurring && due ? tr`Next: ${fmtDue(due)}` : !recurring && !c.due ? tr("Unchecks itself the day after it's used") : ""}
                      </span>
                      <div className="cl-card-actions">
                        <button
                          className="btn small ghost"
                          onClick={() => cl.resetChecklist(c.id)}
                          title={tr("Uncheck all")}
                        >
                          {tr("Reset")}
                        </button>
                        <button
                          className="btn small ghost"
                          onClick={async () => {
                            const n = await askText(tr("Rename checklist"), c.name);
                            if (n?.trim()) cl.renameChecklist(c.id, n.trim());
                          }}
                        >
                          {tr("Rename")}
                        </button>
                        <button
                          className="btn small ghost danger"
                          onClick={async () => {
                            if (await askConfirm(tr`Delete "${c.name}"?`, tr("Delete")))
                              cl.deleteChecklist(c.id);
                          }}
                        >
                          {tr("Delete")}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The drag handle and ↑/↓ buttons in edit mode. Clicks don't reach the row
 *  underneath (the checklist header would open and close). */
function MoveControls({ label, first, last, onUp, onDown }: { label: string; first: boolean; last: boolean; onUp: () => void; onDown: () => void }) {
  const stop = (e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation();
    e.preventDefault();
  };
  return (
    <span className="cl-move" onClick={stop}>
      <span className="cl-grip" aria-hidden="true" title={tr("Drag to reorder")}>
        ⠿
      </span>
      <button className="cl-move-btn" disabled={first} aria-label={tr`Move ${label} up`} onClick={(e) => (stop(e), onUp())}>
        ↑
      </button>
      <button className="cl-move-btn" disabled={last} aria-label={tr`Move ${label} down`} onClick={(e) => (stop(e), onDown())}>
        ↓
      </button>
    </span>
  );
}
