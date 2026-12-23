import { audioStartMessage, CREW_AUDIO_MESSAGE, isCrewRefusal } from "../lib/audioError";
import { useEffect, useRef, useState } from "react";
import { useProDeck } from "../store";
import { useLyricFollow } from "../lyricFollow";
import { Icon } from "../components/Icon";
import {
  defaultAudioInput,
  injectCaption,
  listAudioInputs,
  startAudioCapture,
  startTranscription,
  stopAudioCapture,
  stopTranscription,
  transcriptionStatus,
  type TranscriptionConfig,
} from "../lib/tauri";
import { locale, tr } from "../lib/i18n";

export function Captions() {
  const statusText: Record<string, string> = { idle: tr("idle"), loading: tr("loading"), listening: tr("listening"), stopped: tr("stopped") };
  const { captions, captionStatus, audioLevel, audioRunning, clearCaptions } =
    useProDeck();
  const [inputs, setInputs] = useState<string[]>([]);
  const [device, setDevice] = useState<string>("");
  const [cfg, setCfg] = useState<TranscriptionConfig | null>(null);
  const [manual, setManual] = useState("");
  const [error, setError] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A crew phone or kiosk isn't allowed these (admin only on the booth):
    // it shows the captions without them and says why (PRODECK-7).
    const refused = (e: unknown) => {
      if (isCrewRefusal(e)) setError(CREW_AUDIO_MESSAGE);
    };
    listAudioInputs().then(setInputs).catch(refused);
    defaultAudioInput().then((d) => d && setDevice(d)).catch(refused);
    transcriptionStatus().then(setCfg).catch(refused);
  }, []);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [captions]);

  async function start() {
    setError("");
    try {
      await startAudioCapture(device || null);
      await startTranscription();
    } catch (e) {
      setError(audioStartMessage(String(e), device || null));
    }
  }

  async function stop() {
    await stopTranscription();
    await stopAudioCapture();
  }

  const last = captions[captions.length - 1];

  return (
    <div className="page">
      <header className="page-head">
        <h1>{tr("Auto-Follow")}</h1>
        <span className={`chip ${audioRunning ? "online" : ""}`}>
          {statusText[captionStatus] ?? captionStatus}
        </span>
      </header>

      <AutoFollowCard />

      {cfg && !cfg.configured && (
        <div className="banner warn">
          {tr("Live captions aren't set up on this Mac yet — that's a one-time admin job (a speech-to-text engine under Settings → Audio & Captions). You can still test the on-screen caption bar with the manual input below.")}
        </div>
      )}

      <section className="card">
        <div className="controls-row">
          <select
            className="input"
            value={device}
            onChange={(e) => setDevice(e.target.value)}
          >
            {inputs.length === 0 && <option value="">{tr("Default input")}</option>}
            {inputs.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
          {audioRunning ? (
            <button className="btn danger" onClick={stop}>
              {tr("Stop")}
            </button>
          ) : (
            <button className="btn primary" onClick={start}>
              <Icon name="mic" size={15} />{tr(" Start Listening")}
            </button>
          )}
        </div>
        <div className="level-bar tall">
          <div
            className="level-fill"
            style={{ width: `${Math.min(100, audioLevel * 240)}%` }}
          />
        </div>
        {error && <p className="error">{error}</p>}
      </section>


      <section className="card lower-third-preview">
        <div className="card-head">
          <h3>{tr("Lower-Third Preview")}</h3>
        </div>
        <div className="lt-stage">
          {last ? <div className="lt-text">{last.text}</div> : null}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h3>{tr("Transcript")}</h3>
          <button className="btn ghost small" onClick={clearCaptions}>
            {tr("Clear", "text")}
          </button>
        </div>
        <div className="caption-feed" ref={feedRef}>
          {captions.length === 0 ? (
            <p className="muted">{tr("No captions yet.")}</p>
          ) : (
            captions.map((c, i) => (
              <p key={`${c.ts}-${i}`} className="caption-line">
                <span className="caption-time">
                  {new Date(c.ts).toLocaleTimeString(locale(), {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </span>
                {c.text}
              </p>
            ))
          )}
        </div>
        <div className="field-row" style={{ marginTop: 12 }}>
          <input
            className="input"
            value={manual}
            placeholder={tr("Type a caption to push to the lower-third…")}
            onChange={(e) => setManual(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && manual.trim()) {
                injectCaption(manual.trim());
                setManual("");
              }
            }}
          />
          <button
            className="btn"
            onClick={() => {
              if (manual.trim()) {
                injectCaption(manual.trim());
                setManual("");
              }
            }}
          >
            {tr("Push")}
          </button>
        </div>
      </section>
    </div>
  );
}

// Full-auto lyric follow: drives ProPresenter slides from the live audio.
function AutoFollowCard() {
  const lf = useLyricFollow();
  const v = lf.view;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!lf.armed) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [lf.armed]);
  const due = v.dueAt != null && v.slideStartedAt != null ? { left: Math.max(0, v.dueAt - now), frac: Math.min(1, (now - v.slideStartedAt) / Math.max(1, v.dueAt - v.slideStartedAt)) } : null;
  const via = { heard: tr("heard it"), predicted: tr("the song's pace"), clock: tr("on the clock"), cue: tr("the guide called it"), beat: tr("on the beat"), model: tr("the model read the lyric"), pro: tr("moved in ProPresenter") } as const;
  const hearing = { words: tr("hearing words"), music: tr("music only"), quiet: tr("quiet"), idle: tr("idle") } as const;
  return (
    <section className="card">
      <div className="card-head">
        <h3>{tr("Auto‑Follow ProPresenter")}</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {lf.armed && <span className={`chip ${v.hearing === "words" ? "online" : ""}`}>{hearing[v.hearing]}</span>}
          <span
            className={`chip ${lf.modelReady ? "online" : ""}`}
            title={
              lf.modelReady
                ? tr("When two slides are equally likely, Follow asks Claude (Haiku) to read the lyric — a few times a song, on its own monthly budget.")
                : tr("No Anthropic key (Settings → Troubleshooter): Follow decides by ear alone.")
            }
          >
            {lf.modelReady ? tr("model on standby") : tr("by ear only")}
          </span>
          <span className={`chip ${lf.armed ? "online" : ""}`}>{lf.armed ? (lf.building ? tr("reading playlist…") : tr("following")) : tr("off")}</span>
        </div>
      </div>
      {/* What it does, how to start, how to take it back. */}
      <p className="muted small">
        {tr("Follow listens to the board mix, finds the song in the playlist, and changes the slide as each slide's last line finishes — a beat early rather than late. It learns how long every slide lasts from rehearsal and Sunday, and uses each song's BPM from Planning Center. Choose the playlist and press ")}<strong>{tr("Start auto‑follow")}</strong>{tr(". Clicking a slide in ProPresenter always wins; Follow picks up from there.")}
      </p>
      <div className="controls-row">
        <select className="input" value={lf.playlistId ?? ""} onChange={(e) => lf.setPlaylist(e.target.value || null)} disabled={lf.armed}>
          <option value="">{tr("Follow which playlist…")}</option>
          {lf.playlists.map((p) => (
            <option key={p.uuid} value={p.uuid}>
              {p.name}
            </option>
          ))}
        </select>
        {lf.armed ? (
          <button className="btn danger" onClick={lf.disarm}>
            {tr("Stop follow")}
          </button>
        ) : (
          <button className="btn primary" onClick={lf.arm} disabled={!lf.playlistId}>
            {tr("Start auto‑follow")}
          </button>
        )}
      </div>
      <label className="field check af-practice">
        <input type="checkbox" checked={lf.practice} onChange={(e) => lf.setPractice(e.target.checked)} />
        <span>
          <strong>{tr("Practice")}</strong>{tr(" — listen and score, never move ProPresenter. Click slides as usual; Follow shows where it would have moved and how early or late. Your clicks also teach it each slide's length.")}
        </span>
      </label>
      {lf.armed && lf.practice && <PracticeScoreLine score={lf.score} />}
      {lf.modelNote && (
        <p className="error" style={{ marginTop: 6 }}>
          ⚠ {lf.modelNote}
        </p>
      )}
      {lf.armed && (
        <div className="af-status">
          <div className="af-now">
            <span className="af-label">{lf.practice ? tr("WOULD BE ON") : tr("NOW")}</span>
            <span className="af-song">{v.song || tr("waiting for a song…")}</span>
            {v.slide != null && (
              <span className="af-slide">
                {v.section ? `${v.section} · ` : ""}{tr("slide ")}{v.slide + 1}
              </span>
            )}
            {v.bpm ? <span className="af-conf">{Math.round(v.bpm)} BPM</span> : null}
          </div>
          <div className="af-bar" title={due ? tr("How far through this slide, by the learned clock") : tr("No learned length for this slide yet")}>
            <div className="af-fill" style={{ width: `${Math.round((due?.frac ?? 0) * 100)}%` }} />
          </div>
          <div className="af-next muted small">
            {due ? (due.left > 0 ? tr`next slide in ${(due.left / 1000).toFixed(1)} s` : tr("next slide due now")) : v.song ? tr("next slide when its last line is heard") : ""}
            {v.lastVia ? tr` · last move: ${via[v.lastVia]}${v.lastReason && v.lastVia !== "pro" ? ` (${v.lastReason})` : ""}` : ""}
          </div>
          <div className="af-rig muted small">
            {v.clickBpm ? `${v.clockSource === "midi" ? tr("MIDI clock") : "Click"} ${Math.round(v.clickBpm)} BPM` : tr("No click")}
            {" · "}
            {v.lastCue ? tr`Guide: “${v.lastCue}”` : tr("No guide cue yet")}
            {v.cueTarget ? tr` → ${v.cueTarget.section || tr`slide ${v.cueTarget.slide + 1}`} in ${Math.max(0, (v.cueTarget.at - now) / 1000).toFixed(1)} s` : ""}
          </div>
          <div className="af-heard">{v.heard || tr("listening…")}</div>
          <div className="controls-row">
            <button className="btn" onClick={() => lf.nudge(-1)} disabled={v.slide == null}>
              {tr("◀ Back one")}
            </button>
            <button className="btn" onClick={() => lf.nudge(1)} disabled={v.slide == null}>
              {tr("Forward one ▶")}
            </button>
          </div>
          {lf.songs.length > 0 && (
            <ul className="af-songs">
              {lf.songs.map((s) => (
                <li key={s.name}>
                  <span className="af-song-name">{s.name}</span>
                  <span className="muted small">
                    {s.slides}{tr(" lyric slides · ")}{s.bpm ? `${Math.round(s.bpm)} BPM` : tr("no BPM in Planning Center")}
                    {s.learned ? tr` · timing learned for ${s.learned}` : tr(" · no timing yet")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!lf.ready && !lf.building && <div className="muted small">{tr("No songs found in that playlist.")}</div>}
        </div>
      )}
    </section>
  );
}

function PracticeScoreLine({ score }: { score: import("../lyricFollow").PracticeScore }) {
  const d = score.deltas;
  if (!d.length && !score.wrong && !score.missed) return <p className="muted small af-score">{tr("Practice: no slide changes scored yet.")}</p>;
  const sorted = [...d].sort((a, b) => a - b);
  const med = sorted.length ? sorted[sorted.length >> 1] : 0;
  const within = d.filter((x) => x >= -1500 && x <= 1000).length;
  const late = d.filter((x) => x > 1000).length;
  const fmt = (ms: number) => `${ms < 0 ? "" : "+"}${(ms / 1000).toFixed(1)} s`;
  return (
    <p className="af-score small">
      <strong>{tr("Practice:")}</strong> {d.length}{tr(" changes scored · ")}{within}{tr(" on time (within 1.5 s early / 1 s late) · ")}{late}{tr(" late")}
      {sorted.length ? tr` · typical ${fmt(med)} · range ${fmt(sorted[0])} to ${fmt(sorted[sorted.length - 1])}` : ""}
      {score.wrong ? tr` · ${score.wrong} wrong` : ""}
      {score.missed ? tr` · ${score.missed} missed` : ""}
    </p>
  );
}
