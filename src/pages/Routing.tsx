import { IS_SHOTS, SHOT_TAB } from "../lib/tauri";
import { LiveRouting } from "../components/LiveRouting";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { IS_DEMO, IS_WEB } from "../lib/tauri";
import { askConfirm } from "../lib/dialogs";
import { useRouting, useRoutingLive } from "../routingStore";
import { WalkPicker, WalkView } from "../components/RoutingWalk";
import { StagePockets } from "../components/StagePockets";
import {
  ageText,
  applyRow,
  channelRows,
  deskKeyFor,
  DOOR_LABELS,
  edgesInto,
  node,
  parsePatchList,
  removeChannel,
  setSocketDead,
  slug,
  STALE_AFTER_MS,
  stepsFor,
  toPatchList,
  type ChannelRow,
  type RoutingMap,
  type Transport,
} from "../lib/routing";
import type { GraphFilter } from "../lib/routingLayout";
import { tr, trn } from "../lib/i18n";

// The node view pulls in React Flow + dagre (~200 KB). Only the booth's
// Routing page ever needs it, so it is a separate chunk fetched on the first
// visit to the Map tab — phones and the web viewer never download it.
const RoutingGraph = lazy(() => import("../components/RoutingGraph"));

// Routing — the building's signal map, as the table every sound tech already
// has (CH · NAME · PORT · SOCKET · UPSTREAM) and as the walk a volunteer uses
// when a mic is dead. Spec: design/ROUTING.md. Numbers are the key; names
// arrive live from the desk and are only ever an override here.
//
// Booth edits a draft and saves it; phones read. Nothing is written until the
// file has been read successfully once — a map a church typed in is not ours
// to replace with a seed.

type Tab = "channels" | "stage" | "map" | "walk" | "live";

const PORT_OPTIONS: { value: Transport | ""; label: string }[] = [
  { value: "", label: tr("— not patched") },
  { value: "slink", label: tr("SLink / stage box") },
  { value: "dante", label: "I/O Port 1 (Dante)" },
  { value: "local", label: tr("Local (rack XLR)") },
  { value: "me", label: "ME" },
  { value: "analog", label: tr("Analog") },
  { value: "other", label: tr("Other") },
];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
/** Editing is booth-only — except in demo mode, where trying the table with
 *  sample data is the point and nothing is written anywhere. */
const CAN_EDIT = !IS_WEB || IS_DEMO;

export function RoutingPage() {
  const routing = useRouting();
  const live = useRoutingLive();
  const [tab, setTab] = useState<Tab>((IS_SHOTS && (SHOT_TAB as Tab)) || "channels");
  const [draft, setDraft] = useState<RoutingMap | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [walkTarget, setWalkTarget] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<GraphFilter>("all");

  const map = draft ?? routing.map;
  const editing = draft !== null;
  const rows = useMemo(() => (map ? channelRows(map) : []), [map]);
  const now = live.now;

  // A migrated map is shown as a draft straight away: it is theirs to keep.
  useEffect(() => {
    if (routing.migrated && routing.map && !draft && CAN_EDIT) setDraft(clone(routing.map));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routing.migrated, routing.map]);

  function mutate(fn: (m: RoutingMap) => void) {
    setDraft((d) => {
      const m = clone(d ?? routing.map!);
      fn(m);
      return m;
    });
  }

  async function save() {
    if (!draft) return;
    await routing.save(draft);
    setDraft(null);
    setOpen(null);
  }

  async function cancel() {
    if (routing.migrated) {
      const ok = await askConfirm(tr("Discard the converted map? The old file stays as it was until you save."), tr("Discard"));
      if (!ok) return;
    }
    setDraft(null);
    setOpen(null);
  }

  function verifyAll() {
    mutate((m) => {
      const at = Date.now();
      m.nodes.forEach((n) => (n.verified = at));
      m.edges.forEach((e) => (e.verified = at));
      m.verified = { at, by: "booth" };
    });
  }

  function applyPaste() {
    const p = parsePatchList(pasteText);
    if (p.rows.length === 0) return;
    mutate((m) => {
      for (const r of p.rows) applyRow(m, r);
      m.example = false;
    });
    setPasteText("");
    setPasteOpen(false);
  }

  async function copyText() {
    if (!map) return;
    try {
      await navigator.clipboard.writeText(toPatchList(map));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard denied — the text is still visible in the paste panel */
    }
  }

  if (!map) {
    return (
      <div className="page routing-page">
        <header className="page-head">
          <h1>{tr("Routing")}</h1>
        </header>
        {routing.loadErr ? (
          <div className="banner">
            {tr("routing.json is there but can't be read: ")}{routing.loadErr}{tr(". Nothing will be written over it. Fix or remove the file, then reopen this page.")}
          </div>
        ) : (
          <p className="muted small">{tr("Loading the map…")}</p>
        )}
      </div>
    );
  }

  const staleAt = map.verified?.at;
  const stale = !staleAt || now - staleAt > STALE_AFTER_MS;
  const pasted = pasteOpen ? parsePatchList(pasteText) : null;

  return (
    <div className={`page routing-page ${tab === "map" ? "map-tab" : ""}`}>
      <header className="page-head">
        <h1>{tr("Routing")}</h1>
        <div className="rt-tabs" role="tablist">
          <button className={tab === "channels" ? "on" : ""} onClick={() => setTab("channels")}>
            {tr("Channels")}
          </button>
          <button className={tab === "stage" ? "on" : ""} onClick={() => setTab("stage")}>
            {tr("Stage")}
          </button>
          <button className={tab === "map" ? "on" : ""} onClick={() => setTab("map")}>
            {tr("Map")}
          </button>
          <button className={tab === "walk" ? "on" : ""} onClick={() => setTab("walk")}>
            {tr("No sound?")}
          </button>
          <button className={tab === "live" ? "on" : ""} onClick={() => setTab("live")}>
            {tr("Live")}
          </button>
        </div>
        <span style={{ flex: 1 }} />
        {tab !== "walk" && CAN_EDIT && !editing && (
          <button className="btn small ghost" onClick={() => setDraft(clone(map))}>
            {tr("Edit")}
          </button>
        )}
        {tab !== "walk" && editing && (
          <>
            <button className="btn small ghost" onClick={cancel}>
              {tr("Cancel")}
            </button>
            <button className="btn small primary" onClick={save}>
              {tr("Save")}
            </button>
          </>
        )}
      </header>

      {routing.saveErr && <div className="banner">{tr("Couldn't save: ")}{routing.saveErr}</div>}
      {routing.migrated && editing && (
        <div className="banner rt-note">
          {tr("Converted from the old Routing chains. Every hop and its steps are here as nodes with guessed kinds — look it over, then ")}<strong>{tr("Save")}</strong>{tr(" to keep it.")}
        </div>
      )}
      {map.example && !IS_SHOTS && (
        <div className="banner rt-note">
          <strong>{tr("This is the example map")}</strong>{tr(" that ships with ProDeck — a sixteen-channel church that isn't yours. Press Edit, then ")}<strong>{tr("Paste patch list")}</strong>{tr(" with your own channels, and it is replaced.")}
        </div>
      )}

      {tab === "stage" && (
        <>
          <p className="muted small routing-intro">
            {tr("The wall, pocket by pocket: every socket, what SLink input it reaches and which console channel that is, with the desk's live state. Dashed sockets are free; struck ones are marked dead. Click a socket to walk its channel.")}
          </p>
          <StagePockets
            map={map}
            live={live}
            editing={editing}
            onWalk={(id) => {
              setWalkTarget(id);
              setTab("walk");
            }}
            onDead={(port, n, dead) => mutate((m) => setSocketDead(m, port, n, dead))}
            onPanels={(panels) => mutate((m) => void (m.panels = panels))}
          />
        </>
      )}

      {tab === "map" && (
        <Suspense fallback={<p className="muted small">{tr("Loading the map view…")}</p>}>
          <RoutingGraph
            map={map}
            live={live}
            editing={editing}
            filter={filter}
            onFilter={setFilter}
            onMove={(id, pos) =>
              mutate((m) => {
                const n = node(m, id);
                if (n) n.pos = { x: Math.round(pos.x), y: Math.round(pos.y) };
              })
            }
            onConnect={(from, to, at) =>
              mutate((m) => {
                const a = node(m, from);
                const b = node(m, to);
                if (!a || !b) return;
                const transport = a.kind === "door" ? a.transport : b.kind === "door" ? b.transport : b.kind === "output" ? b.transport : a.kind === "output" ? a.transport : undefined;
                const id = `e:${from}>${to}${at ? "@" + at : ""}`;
                if (m.edges.some((e) => e.id === id)) return;
                m.edges.push({ id, from, to, at, transport });
                m.example = false;
              })
            }
            onDeleteEdges={(ids) => mutate((m) => void (m.edges = m.edges.filter((e) => !ids.includes(e.id))))}
            onDeleteNodes={(ids) =>
              mutate((m) => {
                for (const id of ids) {
                  const n = node(m, id);
                  if (!n) continue;
                  if (n.kind === "channel") removeChannel(m, id);
                  else {
                    m.edges = m.edges.filter((e) => e.from !== id && e.to !== id);
                    m.nodes = m.nodes.filter((x) => x.id !== id);
                  }
                }
              })
            }
            onAddNode={(kind, label) =>
              mutate((m) => {
                // No `pos`: an unpinned node lands in its column by layout,
                // whichever filter is showing when it is added.
                if (kind === "channel") {
                  applyRow(m, { ch: label, name: "" });
                  return;
                }
                const base = `${kind === "source" ? "src" : kind === "destination" ? "dest" : kind === "output" ? "out" : kind}:${slug(label)}`;
                let id = base;
                for (let i = 2; node(m, id); i++) id = `${base}-${i}`;
                m.nodes.push({ id, kind, label, sourceKind: kind === "source" ? "other" : undefined, transport: kind === "door" ? "other" : undefined });
                m.example = false;
              })
            }
            onWalk={(id) => {
              const n = node(map, id);
              if (!n) return;
              setWalkTarget(n.kind === "door" || n.kind === "bus" ? (edgesInto(map, id)[0]?.from ?? id) : id);
              setTab("walk");
            }}
          />
        </Suspense>
      )}

      {tab === "live" && <LiveRouting />}

      {tab === "walk" && (
        <div className="card rt-walk-card">
          {!walkTarget && (
            <p className="muted small routing-intro">
              {tr("Pick a person, a channel or a place. ProDeck checks what it can see from here — the desk, its own inputs — then lists what is left to walk to, most likely first.")}
            </p>
          )}
          {!walkTarget && <WalkPicker map={map} live={live} onPick={setWalkTarget} />}
          {walkTarget && <WalkView map={map} live={live} targetId={walkTarget} onBack={() => setWalkTarget(null)} onPick={setWalkTarget} />}
        </div>
      )}

      {tab === "channels" && (
        <>
          <p className="muted small routing-intro">
            {tr("Every console channel, the door it comes in through, the socket on that door, and what is upstream of the socket. Names fill in from the desk; typing one here only overrides it.")}
          </p>

          <div className="rt-toolbar">
            <span className={`rt-age ${stale ? "stale" : ""}`}>{tr("Map ")}{ageText(staleAt, now)}</span>
            {editing && (
              <>
                <button className="btn small ghost" onClick={() => setPasteOpen((v) => !v)}>
                  {tr("Paste patch list")}
                </button>
                <button className="btn small ghost" onClick={verifyAll} title={tr("Stamp every row as checked today")}>
                  {tr("Mark all verified")}
                </button>
              </>
            )}
            <button className="btn small ghost" onClick={copyText}>
              {copied ? tr("Copied") : tr("Copy as text")}
            </button>
          </div>

          {pasteOpen && editing && (
            <div className="card rt-paste">
              <p className="muted small">
                {tr("One channel per line: ")}<span className="mono">{tr("CH · NAME · PORT · SOCKET · UPSTREAM")}</span>{tr(", separated by tabs (straight from a spreadsheet) or commas. A header row is fine. Existing channels with the same number are updated; their steps and notes are kept.")}
              </p>
              <textarea
                id="rt-paste"
                className="input rt-paste-text"
                rows={8}
                placeholder={"39\tvox 3\tI/O Port 1\t43\tULXD4Q-5-8 07\n1\tKick IN\tSLink\t1\tstage 1"}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
              <div className="rt-paste-foot">
                <span className="muted small">
                  {pasted && pasted.rows.length > 0 ? trn(pasted.rows.length, "{0} channel ready", "{0} channels ready") : tr("Nothing recognised yet")}
                  {pasted && pasted.skipped.length > 0 ? trn(pasted.skipped.length, " · {0} line skipped", " · {0} lines skipped") : ""}
                </span>
                <button className="btn small primary" disabled={!pasted || pasted.rows.length === 0} onClick={applyPaste}>
                  {tr("Apply")}
                </button>
              </div>
            </div>
          )}

          <div className="card rt-table-card">
            <table className="rt-table">
              <thead>
                <tr>
                  <th className="n">{tr("CH")}</th>
                  <th>{tr("Name")}</th>
                  <th>{tr("Port")}</th>
                  <th className="n">{tr("Socket")}</th>
                  <th>{tr("Upstream")}</th>
                  <th>{tr("Live")}</th>
                  <th className="n">{tr("Checked")}</th>
                  {editing && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <RowView
                    key={r.nodeId}
                    r={r}
                    map={map}
                    live={live}
                    editing={editing}
                    open={open === r.nodeId}
                    onToggle={() => setOpen(open === r.nodeId ? null : r.nodeId)}
                    onChange={(patch) => mutate((m) => void applyRow(m, { ch: r.ch, name: r.name, port: r.doorLabel, socket: r.socket, upstream: r.upstream, ...patch }))}
                    onRemove={() => mutate((m) => removeChannel(m, r.nodeId))}
                    onVerify={() =>
                      mutate((m) => {
                        const at = Date.now();
                        const n = node(m, r.nodeId);
                        if (n) n.verified = at;
                        for (const e of edgesInto(m, r.nodeId)) {
                          e.verified = at;
                          const d = node(m, e.from);
                          if (d) d.verified = at;
                          for (const up of edgesInto(m, e.from).filter((x) => x.at === e.at)) {
                            up.verified = at;
                            const s = node(m, up.from);
                            if (s) s.verified = at;
                          }
                        }
                      })
                    }
                    onSteps={(nodeId, steps) =>
                      mutate((m) => {
                        const n = node(m, nodeId);
                        if (n) n.steps = steps.length ? steps : undefined;
                      })
                    }
                    onDead={(nodeId, dead) =>
                      mutate((m) => {
                        const n = node(m, nodeId);
                        if (n) n.dead = dead || undefined;
                      })
                    }
                    onWalk={() => {
                      setWalkTarget(r.nodeId);
                      setTab("walk");
                    }}
                  />
                ))}
                {editing && <AddRow onAdd={(ch) => mutate((m) => void applyRow(m, { ch, name: "" }))} taken={rows.map((r) => r.ch)} />}
              </tbody>
            </table>
            {rows.length === 0 && <p className="muted small" style={{ marginTop: 10 }}>{tr("No channels yet. Press Edit, then Paste patch list.")}</p>}
          </div>

          {map.watchlist.length > 0 && (
            <div className="card">
              <div className="card-head">
                <h3>{tr("Things to watch")}</h3>
              </div>
              <ul className="rt-watchlist">
                {map.watchlist.map((w) => (
                  <li key={w.id} className={w.severity}>
                    <span className="mono rt-watch-sev">{w.severity === "fix" ? tr("worth fixing") : tr("deliberate")}</span>
                    <div>
                      <strong>{w.symptom}</strong>
                      <div className="muted small">{w.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ rows */

function RowView({
  r,
  map,
  live,
  editing,
  open,
  onToggle,
  onChange,
  onRemove,
  onVerify,
  onSteps,
  onDead,
  onWalk,
}: {
  r: ChannelRow;
  map: RoutingMap;
  live: ReturnType<typeof useRoutingLive>;
  editing: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: { name?: string; port?: string; socket?: string; upstream?: string }) => void;
  onRemove: () => void;
  onVerify: () => void;
  onSteps: (nodeId: string, steps: string[]) => void;
  onDead: (nodeId: string, dead: boolean) => void;
  onWalk: () => void;
}) {
  const n = node(map, r.nodeId)!;
  const key = deskKeyFor(n);
  const desk = live.desk?.connected ? live.desk : null;
  const deskName = key && desk ? (desk.names[key] ?? "").trim() : "";
  const muted = key && desk ? desk.mutes[key] === true : false;
  const fader = key && desk ? desk.faders[key] : undefined;
  const src = r.upstreamId ? node(map, r.upstreamId) : undefined;
  const stale = !r.verified || live.now - r.verified > STALE_AFTER_MS;
  const doorT = (r.door ? node(map, r.door)?.transport : "") ?? "";

  return (
    <>
      <tr className={`rt-row ${open ? "open" : ""} ${src?.dead ? "dead" : ""}`} onClick={editing ? undefined : onToggle}>
        <td className="n mono">{r.ch}</td>
        <td>
          {editing ? (
            <input className="input rt-cell" value={r.name} placeholder={deskName || tr("name")} onChange={(e) => onChange({ name: e.target.value })} />
          ) : (
            <span className={r.name ? "" : "muted"}>{r.name || deskName || "—"}</span>
          )}
          {!editing && r.name && deskName && deskName !== r.name && <span className="rt-deskname muted small"> “{deskName}{tr("” on the desk")}</span>}
        </td>
        <td>
          {editing ? (
            <select className="input rt-cell" value={doorT} onChange={(e) => onChange({ port: e.target.value ? DOOR_LABELS[e.target.value as Transport] : "" })}>
              {PORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : r.doorLabel ? (
            <span className={`rt-port ${doorT}`}>{r.doorLabel}</span>
          ) : (
            <span className="muted">{tr("not patched")}</span>
          )}
        </td>
        <td className="n mono">
          {editing ? <input className="input rt-cell rt-cell-n" value={r.socket} onChange={(e) => onChange({ socket: e.target.value })} /> : r.socket || "—"}
          {!editing && r.twins.length > 0 && <span className="rt-twin" title={tr`Shares this socket — and its gain — with channel ${r.twins.join(", ")}`}>+{r.twins.join(",")}</span>}
        </td>
        <td>
          {editing ? (
            <input className="input rt-cell" value={r.upstream} placeholder="stage 41 · ULXD4Q-5-8 07 · MacBook 05" onChange={(e) => onChange({ upstream: e.target.value })} />
          ) : (
            <span className={r.upstream ? "" : "muted"}>
              {r.upstream || "—"}
              {src?.dead && <span className="rt-dead">{tr(" dead socket")}</span>}
            </span>
          )}
        </td>
        <td>
          {key && desk ? (
            muted ? (
              <span className="rt-live bad">{tr("muted")}</span>
            ) : (
              <span className="rt-live ok">{tr("open")}{typeof fader === "number" && fader > -Infinity ? ` ${fader >= 0 ? "+" : "−"}${Math.abs(Math.round(fader))}` : ""}</span>
            )
          ) : (
            <span className="muted">—</span>
          )}
        </td>
        <td className={`n small ${stale ? "muted" : ""}`}>
          {r.verified ? ageText(r.verified, live.now).replace(tr("verified "), "") : "—"}
          {editing && (
            <button className="btn small ghost rt-verify" onClick={onVerify} title={tr("I checked this row today")}>
              ✓
            </button>
          )}
        </td>
        {editing && (
          <td className="n">
            <button className="rt-icon" onClick={onToggle} title={tr("Steps for this channel")}>
              …
            </button>
            <button className="rt-icon" onClick={onRemove} title={tr("Remove channel")}>
              ×
            </button>
          </td>
        )}
      </tr>
      {open && (
        <tr className="rt-detail">
          <td colSpan={editing ? 8 : 7}>
            <div className="rt-detail-grid">
              {src && (
                <StepsBox
                  title={tr`When ${src.label} is the suspect`}
                  steps={stepsFor(map, src)}
                  own={!!src.steps?.length}
                  editing={editing}
                  onSave={(s) => onSteps(src.id, s)}
                  extra={
                    editing ? (
                      <label className="rt-deadbox small">
                        <input type="checkbox" checked={!!src.dead} onChange={(e) => onDead(src.id, e.target.checked)} />{tr(" Dead — looks normal, goes nowhere")}
                      </label>
                    ) : null
                  }
                />
              )}
              <StepsBox title={tr`When channel ${r.ch} is the suspect`} steps={stepsFor(map, n)} own={!!n.steps?.length} editing={editing} onSave={(s) => onSteps(n.id, s)} />
              {!editing && (
                <div className="rt-detail-actions">
                  <button className="btn small primary" onClick={onWalk}>
                    {tr("Walk this channel")}
                  </button>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function StepsBox({
  title,
  steps,
  own,
  editing,
  onSave,
  extra,
}: {
  title: string;
  steps: string[];
  own: boolean;
  editing: boolean;
  onSave: (steps: string[]) => void;
  extra?: React.ReactNode;
}) {
  const [text, setText] = useState(steps.join("\n"));
  useEffect(() => setText(steps.join("\n")), [steps]);
  return (
    <div className="rt-stepsbox">
      <div className="rt-stepsbox-head">
        <strong>{title}</strong>
        {!own && <span className="muted small">{tr(" · template for this kind")}{editing ? tr(" — edit to make it yours") : ""}</span>}
      </div>
      {editing ? (
        <>
          <textarea
            className="input routing-steps-edit"
            rows={Math.max(3, steps.length + 1)}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => onSave(text.split("\n").map((s) => s.trim()).filter(Boolean))}
          />
          {extra}
        </>
      ) : (
        <ol>
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

function AddRow({ onAdd, taken }: { onAdd: (ch: string) => void; taken: string[] }) {
  const [ch, setCh] = useState("");
  const ok = /^\d+(\s*[-+–]\s*\d+)?$/.test(ch.trim()) && !taken.includes(ch.trim());
  return (
    <tr className="rt-add">
      <td className="n">
        <input className="input rt-cell rt-cell-n" placeholder={tr("CH")} value={ch} onChange={(e) => setCh(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ok && (onAdd(ch.trim()), setCh(""))} />
      </td>
      <td colSpan={7}>
        <button
          className="btn small ghost"
          disabled={!ok}
          onClick={() => {
            onAdd(ch.trim());
            setCh("");
          }}
        >
          {tr("Add channel")}
        </button>
        <span className="muted small">{tr(" — a number, or a stereo range like 11-12")}</span>
      </td>
    </tr>
  );
}
