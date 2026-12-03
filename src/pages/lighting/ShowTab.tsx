// Lighting, Show: ProPresenter's playlist, slide by slide, with the look
// each slide plays. Drag a look onto a slide (or tap a look, then tap
// slides) and that slide plays it. Song looks from the plan already play on
// their sections; what you drop here wins over them. slidePlan (show.ts)
// walks the slides the same way the live follow does, so what this shows is
// what happens on Sunday.

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { useLighting } from "../../lightingStore";
import { useProDeck } from "../../store";
import { IS_WEB, ppGet } from "../../lib/tauri";
import { activePresentation, currentSlideIndex } from "../../lib/status";
import { parseSlides, type Slide } from "../../lib/slideOrder";
import { SlideThumb } from "../../components/SlideThumb";
import { cueOnSlide, itemLook, sameSong, slidePlan, type Look, type SlideCue } from "../../lib/lighting/show";

interface PlNode {
  uuid: string;
  name: string;
}
interface Item {
  itemUuid: string;
  presUuid: string;
  plIndex: number;
  arrangementUuid: string;
  name: string;
  type: string;
}

const DRAG = "text/x-prodeck-look";

/** Leaf playlists, through any playlist folders. */
function flattenPlaylists(j: unknown): PlNode[] {
  const top = Array.isArray(j) ? j : Array.isArray((j as { playlists?: unknown })?.playlists) ? (j as { playlists: unknown[] }).playlists : [];
  const out: PlNode[] = [];
  const walk = (nodes: unknown[]) => {
    for (const n of nodes as { id?: { uuid?: string; name?: string }; field_type?: string; type?: string; children?: unknown[] }[]) {
      const kids = n?.children;
      const group = `${n?.field_type ?? n?.type ?? ""}`.toLowerCase().includes("group") || (Array.isArray(kids) && kids.length > 0);
      if (group) {
        if (Array.isArray(kids)) walk(kids);
      } else if (n?.id?.uuid) out.push({ uuid: n.id.uuid, name: n.id.name ?? "Playlist" });
    }
  };
  walk(top);
  return out;
}

/** A look's colours, for its chip. */
function swatch(l: Look): string {
  const cols = Object.values(l.values)
    .filter((v) => v.color && (v.intensity ?? 1) > 0.05)
    .map((v) => `rgb(${v.color!.r}, ${v.color!.g}, ${v.color!.b})`);
  const uniq = [...new Set(cols)].slice(0, 3);
  if (!uniq.length) return "#3a4656";
  return uniq.length === 1 ? uniq[0] : `linear-gradient(100deg, ${uniq.join(", ")})`;
}

export function ShowTab() {
  const L = useLighting();
  const { connected, status } = useProDeck();
  const [playlists, setPlaylists] = useState<PlNode[]>([]);
  const [plId, setPlId] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [itemId, setItemId] = useState("");
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const canEdit = !IS_WEB;
  const live = activePresentation(status);
  const liveSlide = currentSlideIndex(status);

  // Playlists, starting on the one ProPresenter is playing from.
  useEffect(() => {
    if (!connected) return;
    let on = true;
    Promise.all([ppGet("playlists").catch(() => []), ppGet("playlist/active").catch(() => null)]).then(([pls, act]) => {
      if (!on) return;
      const list = flattenPlaylists(pls);
      setPlaylists(list);
      const a = act as { presentation?: { playlist?: { uuid?: string } } } | null;
      const activeId = a?.presentation?.playlist?.uuid;
      setPlId((cur) => cur || (activeId && list.some((p) => p.uuid === activeId) ? activeId : list[0]?.uuid ?? ""));
    });
    return () => {
      on = false;
    };
  }, [connected]);

  // The playlist's items.
  useEffect(() => {
    if (!connected || !plId) return;
    let on = true;
    ppGet(`playlist/${encodeURIComponent(plId)}`)
      .then((j) => {
        if (!on) return;
        const raw = (j as { items?: unknown[]; playlist?: { items?: unknown[] } })?.items ?? (j as { playlist?: { items?: unknown[] } })?.playlist?.items ?? [];
        const its: Item[] = (raw as { id?: { uuid?: string; name?: string }; type?: string; presentation_info?: { presentation_uuid?: string; arrangement_uuid?: string } }[])
          .map((it, n) => ({
            itemUuid: it?.id?.uuid ?? "",
            presUuid: it?.presentation_info?.presentation_uuid ?? "",
            plIndex: n,
            arrangementUuid: it?.presentation_info?.arrangement_uuid ?? "",
            name: it?.id?.name ?? "Item",
            type: `${it?.type ?? "presentation"}`.toLowerCase(),
          }))
          .filter((it) => it.itemUuid);
        setItems(its);
        // Open the one on screen now, else the first with slides.
        setItemId((cur) => (its.some((i) => i.itemUuid === cur) ? cur : (its.find((i) => i.presUuid && i.presUuid === live.uuid) ?? its.find((i) => i.presUuid))?.itemUuid ?? ""));
      })
      .catch(() => on && setItems([]));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, plId]);

  const item = items.find((i) => i.itemUuid === itemId) ?? null;

  // That item's slides, in the arrangement the playlist uses.
  useEffect(() => {
    setSlides(null);
    if (!connected || !item?.presUuid) return;
    let on = true;
    ppGet(`presentation/${encodeURIComponent(item.presUuid)}`)
      .then((j) => on && setSlides(parseSlides(j, item.arrangementUuid || undefined)))
      .catch(() => on && setSlides([]));
    return () => {
      on = false;
    };
  }, [connected, item?.presUuid, item?.arrangementUuid]); // eslint-disable-line react-hooks/exhaustive-deps

  const looks = L.show.looks;
  const cues = L.show.slideCues;
  // The look the item's Planning Center link starts it with (a song's own
  // look, or one like Sermon), so the song's lights show from slide 1.
  const start = useMemo(() => (item ? itemLook(looks, item.name) : null), [looks, item]);
  const plan = useMemo(() => (item && slides ? slidePlan(looks, cues, item.name, item.presUuid, slides, start) : []), [looks, cues, item, slides, start]);
  const inFile = (c: SlideCue, it: Item) => (!!it.presUuid && c.presUuid === it.presUuid) || c.presentation.trim() === it.name.trim();
  const songLooks = item ? looks.filter((l) => l.song && sameSong(item.name, l.song)) : [];
  const palette = useMemo(() => {
    const words = q.trim().toLowerCase();
    const mine = new Set(songLooks.map((l) => l.id));
    return [...songLooks, ...looks.filter((l) => !mine.has(l.id))].filter((l) => !words || l.name.toLowerCase().includes(words));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looks, q, item?.name]);

  const place = (slide: number, lookId: string) => {
    if (!item || !slides || !canEdit) return;
    const text = slides[slide]?.text;
    L.updateShow(
      (s) => {
        const old = cueOnSlide(s.slideCues, item.name, item.presUuid, slide, slides);
        const cue: SlideCue = { id: `cue${Date.now()}${slide}`, presentation: item.name, ...(item.presUuid ? { presUuid: item.presUuid } : {}), slide, ...(text ? { text } : {}), lookId };
        return { ...s, slideCues: [...s.slideCues.filter((c) => c.id !== old?.id), cue] };
      },
      "placing a look on a slide",
      ["slideCues"],
    );
    // On the slide that's on screen now: play it, as moving onto it would.
    if (L.follow && item.presUuid && item.presUuid === live.uuid && liveSlide === slide) L.go(lookId);
  };
  const remove = (id: string) => L.updateShow((s) => ({ ...s, slideCues: s.slideCues.filter((c) => c.id !== id) }), "taking a look off a slide", ["slideCues"]);
  const clearSong = () => item && L.updateShow((s) => ({ ...s, slideCues: s.slideCues.filter((c) => !inFile(c, item)) }), `clearing ${item.name}'s slide looks`, ["slideCues"]);
  const drop = (e: DragEvent, slide: number) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData(DRAG);
    if (id) place(slide, id);
  };

  if (!connected) return <p className="lx-empty">ProPresenter isn't connected. Connect it on the Setup page, then its playlist shows here.</p>;

  const armedLook = armed ? looks.find((l) => l.id === armed) : null;
  const songCues = item ? cues.filter((c) => inFile(c, item)).length : 0;
  return (
    <div className="lx-show">
      <aside className="lx-panel lx-show-items">
        <select className="lx-select" aria-label="ProPresenter playlist" value={plId} onChange={(e) => setPlId(e.target.value)}>
          {playlists.map((p) => (
            <option key={p.uuid} value={p.uuid}>
              {p.name}
            </option>
          ))}
        </select>
        <div role="list" aria-label="Items in the playlist">
          {items.map((it) => {
            const n = cues.filter((c) => inFile(c, it)).length;
            return (
              <button
                key={it.itemUuid}
                role="listitem"
                className={`lx-show-item${it.itemUuid === itemId ? " on" : ""}${it.presUuid && it.presUuid === live.uuid ? " live" : ""}`}
                disabled={!it.presUuid}
                onClick={() => setItemId(it.itemUuid)}
              >
                <span className="lx-show-item-name">{it.name.trim() || "Untitled"}</span>
                {n > 0 && <span className="lx-count">{n}</span>}
              </button>
            );
          })}
          {!items.length && <span className="lx-muted">Nothing in this playlist.</span>}
        </div>
      </aside>
      <section className="lx-show-main">
        {canEdit && (
          <div className="lx-panel lx-show-palette">
            <div className="lx-row">
              <span className="lx-muted">{armedLook ? `Tap slides to play ${armedLook.name} on them.` : "Drag a look onto a slide, or tap a look and then tap slides."}</span>
              <span className="lx-spacer" />
              {armedLook && (
                <button className="lx-link" onClick={() => setArmed(null)}>
                  Done
                </button>
              )}
              <input className="lx-input lx-show-search" type="search" placeholder="Find a look" aria-label="Find a look" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="lx-show-looks">
              {palette.map((l) => (
                <button
                  key={l.id}
                  draggable
                  className={`lx-show-look${armed === l.id ? " on" : ""}${songLooks.some((m) => m.id === l.id) ? " mine" : ""}`}
                  aria-pressed={armed === l.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG, l.id);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onDragEnd={() => setOver(null)}
                  onClick={() => setArmed(armed === l.id ? null : l.id)}
                >
                  <span className="lx-show-dot" style={{ background: swatch(l) }} aria-hidden />
                  {l.name}
                </button>
              ))}
              {!palette.length && <span className="lx-muted">{looks.length ? "No look by that name." : "No looks yet. Make some in Build."}</span>}
            </div>
          </div>
        )}
        {item && (
          <div className="lx-row lx-show-head">
            <span className="lx-strong">{item.name.trim() || "Untitled"}</span>
            {slides && <span className="lx-muted">{slides.length === 1 ? "1 slide" : `${slides.length} slides`}</span>}
            <span className="lx-spacer" />
            {canEdit && songCues > 0 && (
              <button className="lx-link danger" onClick={clearSong}>
                Clear this one's slide looks
              </button>
            )}
          </div>
        )}
        {item && slides && slides.length > 0 && !plan.some((p) => p.look) && (
          <p className="lx-muted">No looks play in this one yet. Drop looks onto its slides, or for a song, draft its looks in Build with Draft looks from the plan.</p>
        )}
        {!slides && item && <p className="lx-muted">Loading slides...</p>}
        {slides && (
          <div className="lx-show-slides" role="list" aria-label="Slides">
            {slides.map((sl, i) => {
              const p = plan[i];
              const isLive = !!item && item.presUuid === live.uuid && liveSlide === i;
              return (
                <div
                  key={i}
                  role="listitem"
                  className={`lx-show-card${over === i ? " over" : ""}${isLive ? " live" : ""}${armed ? " armed" : ""}`}
                  onDragOver={
                    canEdit
                      ? (e) => {
                          if (!e.dataTransfer.types.includes(DRAG)) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "copy";
                          if (over !== i) setOver(i);
                        }
                      : undefined
                  }
                  onDragLeave={(e) => {
                    // Moving onto the card's own picture isn't leaving it.
                    if (over === i && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                  }}
                  onDrop={canEdit ? (e) => drop(e, i) : undefined}
                  onClick={() => armed && place(i, armed)}
                >
                  <div className="lx-show-thumb">
                    <SlideThumb uuid={item?.presUuid ?? null} index={i} playlistId={plId} itemIndex={item?.plIndex ?? null} label={sl.text} />
                    <span className="lx-show-num">{i + 1}</span>
                  </div>
                  <div className="lx-show-group" style={sl.color ? { borderColor: sl.color } : undefined}>
                    {sl.group.trim() || "No group"}
                  </div>
                  <div className="lx-show-plays">
                    {p?.why === "cue" && p.look && p.cue ? (
                      <span className="lx-show-cue">
                        <span className="lx-show-dot" style={{ background: swatch(p.look) }} aria-hidden />
                        {p.look.name}
                        {canEdit && (
                          <button
                            className="lx-show-x"
                            aria-label={`Take ${p.look.name} off slide ${i + 1}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              remove(p.cue!.id);
                            }}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ) : p?.why === "notes" && p.look ? (
                      <span className="lx-show-cue fixed" title="Set in this slide's notes in ProPresenter">
                        <span className="lx-show-dot" style={{ background: swatch(p.look) }} aria-hidden />
                        {p.look.name} <span className="lx-muted">· notes</span>
                      </span>
                    ) : p?.why === "link" && p.look ? (
                      <span className="lx-show-cue fixed" title="Linked to this slide in Build">
                        <span className="lx-show-dot" style={{ background: swatch(p.look) }} aria-hidden />
                        {p.look.name} <span className="lx-muted">· linked</span>
                      </span>
                    ) : p?.changes && p.look ? (
                      <span
                        className="lx-show-auto"
                        title={p.why === "song" ? "Starts when this item goes live in Planning Center" : "Starts with this section of the song"}
                      >
                        <span className="lx-show-dot" style={{ background: swatch(p.look) }} aria-hidden />
                        {p.look.name} <span className="lx-muted">· {p.why === "song" ? "item" : "section"}</span>
                      </span>
                    ) : p?.look ? (
                      <span className="lx-show-still" title="Still on from an earlier slide">
                        <span className="lx-show-dot" style={{ background: swatch(p.look) }} aria-hidden />
                        {p.look.name}
                      </span>
                    ) : i === 0 ? (
                      <span className="lx-muted">Keeps the look before</span>
                    ) : null}
                  </div>
                  {p?.missing && <div className="lx-show-warn">The notes ask for {p.missing}, and there's no look by that name.</div>}
                </div>
              );
            })}
          </div>
        )}
        {slides && !slides.length && <p className="lx-muted">This item has no slides.</p>}
      </section>
    </div>
  );
}
