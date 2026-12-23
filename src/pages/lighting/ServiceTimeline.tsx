// Lighting, Run: the whole service as a strip under the stage. ProPresenter's
// playlist item by item, each item's slides coloured by the looks they play
// (the same walk the live follow does), with a playhead that moves as Pro
// goes. While a timed sequence plays (Pre-Service, a countdown) its cues
// show on a ruler with their own playhead.

import { useEffect, useMemo, useRef, useState } from "react";
import { useLighting } from "../../lightingStore";
import { useProDeck } from "../../store";
import { ppGet } from "../../lib/tauri";
import { activePresentation, currentSlideIndex } from "../../lib/status";
import { parseSlides, type Slide } from "../../lib/slideOrder";
import { cueAt, itemLook, showTime, slidePlan } from "../../lib/lighting/show";
import { cueRuler, flattenPlaylists, lookRuns, lookSwatch, playlistItems, slidePos, type PlItem, type Run } from "../../lib/lighting/timeline";
import { tr } from "../../lib/i18n";

/** Slides already read, by presentation and arrangement, so coming back to
 *  Run doesn't ask Pro for every file again. */
const slideCache = new Map<string, Slide[]>();
const cacheKey = (it: PlItem) => `${it.presUuid}|${it.arrangementUuid}`;

const PX_PER_SLIDE = 11;
const MIN_W = 84;
const MAX_W = 520;

export function ServiceTimeline() {
  const L = useLighting();
  const { connected, status } = useProDeck();
  const live = activePresentation(status);
  const liveSlide = currentSlideIndex(status);
  const [pl, setPl] = useState<{ id: string; name: string } | null>(null);
  const [items, setItems] = useState<PlItem[] | null>(null);
  const [, setLoaded] = useState(0);

  // The playlist ProPresenter is playing from, checked again whenever a
  // new presentation goes live (the operator may have moved playlists).
  useEffect(() => {
    if (!connected) return;
    let on = true;
    ppGet("playlist/active")
      .catch(() => null)
      .then(async (act) => {
        const a = act as { presentation?: { playlist?: { uuid?: string; name?: string } } } | null;
        let next = a?.presentation?.playlist?.uuid ? { id: a.presentation.playlist.uuid, name: a.presentation.playlist.name ?? "Playlist" } : null;
        if (!next) {
          const first = flattenPlaylists(await ppGet("playlists").catch(() => []))[0];
          next = first ? { id: first.uuid, name: first.name } : null;
        }
        if (on) setPl((cur) => (!next || cur?.id === next.id ? cur : next));
      });
    return () => {
      on = false;
    };
  }, [connected, live.uuid]);

  // Its items, then each one's slides, two at a time so Pro isn't flooded.
  // What's cached shows meanwhile.
  useEffect(() => {
    if (!connected || !pl) return;
    let on = true;
    ppGet(`playlist/${encodeURIComponent(pl.id)}`)
      .then((j) => {
        if (!on) return;
        const its = playlistItems(j);
        setItems(its);
        // Ones not read yet first; then the rest again, in case they changed.
        const withSlides = its.filter((it) => it.presUuid);
        const todo = [...withSlides.filter((it) => !slideCache.has(cacheKey(it))), ...withSlides.filter((it) => slideCache.has(cacheKey(it)))];
        const worker = async () => {
          for (let it = todo.shift(); it && on; it = todo.shift()) {
            const sl = await ppGet(`presentation/${encodeURIComponent(it.presUuid)}`)
              .then((p) => parseSlides(p, it.arrangementUuid || undefined))
              .catch(() => [] as Slide[]);
            slideCache.set(cacheKey(it), sl);
            if (on) setLoaded((n) => n + 1);
          }
        };
        void Promise.all([worker(), worker()]);
      })
      .catch(() => on && setItems([]));
    return () => {
      on = false;
    };
  }, [connected, pl]);

  const looks = L.show.looks;
  const cues = L.show.slideCues;
  const rows = (items ?? []).map((it) => {
    const header = it.type === "header";
    if (header) return { it, header, n: 0, runs: [] as Run[], loading: false };
    if (!it.presUuid) {
      // Media and placeholders: the look their Planning Center item plays.
      const l = itemLook(looks, it.name);
      return { it, header, n: 1, runs: l ? [{ from: 0, to: 1, look: l, starts: true }] : [], loading: false };
    }
    const sl = slideCache.get(cacheKey(it));
    if (!sl) return { it, header, n: 0, runs: [] as Run[], loading: true };
    const plan = slidePlan(looks, cues, it.name, it.presUuid, sl, itemLook(looks, it.name));
    return { it, header, n: sl.length, runs: lookRuns(plan), loading: false };
  });
  const liveAt = rows.findIndex((r) => r.it.presUuid && r.it.presUuid === live.uuid);

  // Keep the playhead in view, unless someone has just scrolled the strip.
  const scroller = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const livePos = liveAt >= 0 ? slidePos(liveSlide, rows[liveAt].n) : 0;
  useEffect(() => {
    const box = scroller.current;
    const el = liveRef.current;
    if (!box || !el || Date.now() - touched.current < 8000) return;
    const x = el.offsetLeft + livePos * el.offsetWidth;
    box.scrollTo({ left: Math.max(0, x - box.clientWidth * 0.35), behavior: "smooth" });
  }, [liveAt, livePos]);

  if (!connected) {
    return (
      <section className="lx-tl" aria-label={tr("Service timeline")}>
        <div className="lx-tl-head">
          <span className="lx-cap">{tr("Service")}</span>
          <span className="lx-muted">{tr("ProPresenter isn't connected, so the service can't show here.")}</span>
        </div>
        <SequenceRuler />
      </section>
    );
  }

  return (
    <section className="lx-tl" aria-label={tr("Service timeline")}>
      <div className="lx-tl-head">
        <span className="lx-cap">{tr("Service")}</span>
        {pl && <span className="lx-tl-pl">{pl.name}</span>}
        <span className="lx-spacer" />
        {liveAt < 0 && live.name && <span className="lx-muted">{tr("On screen: ")}{live.name}{tr(", not in this playlist")}</span>}
      </div>
      <div
        className="lx-tl-scroll"
        ref={scroller}
        onWheel={() => (touched.current = Date.now())}
        onPointerDown={() => (touched.current = Date.now())}
      >
        <div className="lx-tl-strip" role="list">
          {items === null && <span className="lx-muted">{tr("Reading the playlist...")}</span>}
          {items?.length === 0 && <span className="lx-muted">{tr("Nothing in this playlist.")}</span>}
          {rows.map((r, i) => {
            const name = r.it.name.trim() || tr("Untitled");
            if (r.header)
              return (
                <div key={r.it.itemUuid} role="listitem" className="lx-tl-header">
                  <span>{name}</span>
                </div>
              );
            const w = Math.min(MAX_W, Math.max(MIN_W, r.n * PX_PER_SLIDE));
            const isLive = i === liveAt;
            const past = liveAt >= 0 && i < liveAt;
            const n = Math.max(1, r.n);
            const plays = r.runs.filter((x) => x.look && x.starts).map((x) => x.look!.name);
            return (
              <div
                key={r.it.itemUuid}
                ref={isLive ? liveRef : undefined}
                role="listitem"
                className={`lx-tl-item${isLive ? " live" : ""}${past ? " past" : ""}`}
                style={{ flex: `${w} 0 ${w}px`, maxWidth: MAX_W * 1.6 }}
                title={plays.length ? `${name}: ${[...new Set(plays)].join(", ")}` : name}
              >
                <span className="lx-tl-name">{name}</span>
                <div className="lx-tl-bandwrap">
                  <div className={`lx-tl-band${r.loading ? " loading" : ""}`}>
                    {r.runs.map((x, k) => (
                      <span
                        key={k}
                        className={`lx-tl-run${x.look ? "" : " none"}${x.starts && k > 0 ? " starts" : ""}`}
                        style={{ width: `${((x.to - x.from) / n) * 100}%`, ...(x.look ? { background: lookSwatch(x.look) } : {}) }}
                      />
                    ))}
                  </div>
                  {isLive && <span className="lx-tl-play" style={{ left: `${livePos * 100}%` }} aria-label={liveSlide !== null ? tr`On slide ${liveSlide + 1}` : tr("On screen")} />}
                </div>
                <div className="lx-tl-looks" aria-hidden>
                  {r.runs.map((x, k) => (
                    <span key={k} className="lx-tl-look" style={{ width: `${((x.to - x.from) / n) * 100}%` }}>
                      {x.look && x.starts ? x.look.name : ""}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <SequenceRuler />
    </section>
  );
}

/** A timed sequence playing: its cues on a ruler, coloured by the look each
 *  plays, with a playhead on the sequence's clock. */
function SequenceRuler() {
  const L = useLighting();
  const seq = L.sequence;
  const owner = seq ? L.show.looks.find((l) => l.id === seq.ownerId) : null;
  const ruler = useMemo(() => (seq && owner?.cues?.length ? cueRuler(owner.cues, seq.t) : null), [seq, owner]);
  if (!seq || !owner?.cues?.length || !ruler) return null;
  const byId = (id: string) => L.show.looks.find((l) => l.id === id) ?? null;
  const upcoming = ruler.marks.find((m) => m.at > seq.t + 0.05);
  const on = cueAt(owner.cues, seq.t);
  return (
    <div className="lx-tl-seq" role="status">
      <div className="lx-tl-head">
        <span className="lx-cap">{seq.clock === "look" ? tr("Sequence") : seq.clock === "timecode" ? tr("Following the timecode") : tr("Following ProPresenter")}</span>
        <span className="lx-tl-pl">{owner.name}</span>
        <span className="lx-num lx-muted">{showTime(Math.floor(seq.t))}</span>
        <span className="lx-spacer" />
        <span className="lx-muted">
          {upcoming ? tr`Next: ${byId(upcoming.lookId)?.name ?? tr("a look")} at ${showTime(upcoming.at)}` : tr("Last cue")} · cue {Math.max(0, on + 1)}{tr(" of ")}{owner.cues.length}
        </span>
        <button className="lx-link" onClick={L.stopSequence}>
          {tr("Stop")}
        </button>
      </div>
      <div className="lx-tl-bandwrap">
        <div className="lx-tl-track">
          {ruler.marks.map((m, k) => {
            const end = ruler.marks[k + 1]?.pos ?? 1;
            return (
              <span
                key={k}
                className={`lx-tl-seg${m.pos <= ruler.pos ? " done" : ""}`}
                style={{ left: `${m.pos * 100}%`, width: `${(end - m.pos) * 100}%`, background: lookSwatch(byId(m.lookId)) }}
                title={`${showTime(m.at)} ${byId(m.lookId)?.name ?? ""}`}
              />
            );
          })}
        </div>
        <span className="lx-tl-play seq" style={{ left: `${ruler.pos * 100}%` }} />
      </div>
      <div className="lx-tl-ends lx-num">
        <span>0:00</span>
        <span>{showTime(Math.round(ruler.span))}</span>
      </div>
    </div>
  );
}
