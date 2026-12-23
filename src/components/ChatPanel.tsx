import { useEffect, useRef, useState } from "react";
import { useChat } from "../chatStore";
import { IS_WEB, webWhoami, chatClearScreens, type ChatMsg, type CrewPage } from "../lib/tauri";
import { loadDashboards } from "../lib/dashboards";
import { screenChannel } from "../lib/screenMessage";
import { usePages } from "../pagesStore";
import { CrewPageComposer, CrewPageTracking } from "../mobile/CrewPages";
import { locale, tr } from "../lib/i18n";

// The message feed + compose row, shared by the Messages drawer (app-level)
// and the dashboard/kiosk widget. Destinations: Team (crew chat), Stage
// (ProPresenter stage displays, logged to the feed), Confidence (banner
// takeover on every ConfidenceWidget), and a screen (full screen on the
// kiosks and TVs showing one dashboard, or all of them).
// First-run crew join: name + 4-digit PIN. Register creates a pending account
// (an admin approves it); Login resumes an approved one. Functional layout —
// the designed version lands with the mobile UI pass.
function JoinPanel() {
  const chat = useChat();
  const [name, setName] = useState(chat.name);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function go(mode: "register" | "login") {
    setErr("");
    setBusy(true);
    try {
      if (mode === "register") await chat.register(name, pin);
      else await chat.login(name, pin);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  }

  if (chat.auth === "pending") {
    return (
      <div className="w-chat-join">
        <p>
          <strong>{chat.name}</strong>{tr(" — waiting for booth approval.")}
        </p>
        <p className="muted small">
          {tr("Ask at the booth (or an admin phone) to approve you under Settings → Crew, then tap below.")}
        </p>
        <button className="btn primary" disabled={busy || !pin} onClick={() => go("login")}>
          {tr("I'm approved — sign in")}
        </button>
        <input
          className="input"
          type="password"
          inputMode="numeric"
          maxLength={4}
          placeholder={tr("Your 4-digit PIN")}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        />
        {err && <p className="error small">{err}</p>}
      </div>
    );
  }

  return (
    <div className="w-chat-join">
      <p>
        <strong>{tr("Join the crew")}</strong>{tr(" — pick a name and a 4-digit PIN.")}
      </p>
      <input
        className="input"
        placeholder={tr("Your name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        className="input"
        type="password"
        inputMode="numeric"
        maxLength={4}
        placeholder={tr("4-digit PIN")}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
      />
      <div className="field-row">
        <button
          className="btn primary"
          disabled={busy || !name.trim() || pin.length !== 4}
          onClick={() => go("register")}
        >
          {tr("Join")}
        </button>
        <button
          className="btn ghost"
          disabled={busy || !name.trim() || pin.length !== 4}
          onClick={() => go("login")}
        >
          {tr("Sign in")}
        </button>
      </div>
      {err && <p className="error small">{err}</p>}

    </div>
  );
}

export function ChatPanel() {
  const chat = useChat();
  const [text, setText] = useState("");
  const [target, setTarget] = useState<ChatMsg["target"]>("team");
  // Which screen a "screen" message goes to: a dashboard name, or null for
  // every kiosk and TV.
  const [screen, setScreen] = useState<string | null>(null);
  const [dashNames, setDashNames] = useState<string[]>([]);
  useEffect(() => {
    loadDashboards()
      .then((d) => setDashNames((d ?? []).map((x) => x.name).filter(Boolean)))
      .catch(() => {});
  }, []);
  const [err, setErr] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  // Members only get Team; the gateway enforces this server-side — hiding the
  // picker is just honest UI. Fail-open to admin so the picker still shows if
  // the whoami probe fails (the server still rejects restricted sends).
  const [isMember, setIsMember] = useState(false);
  // Pages from the booth. The composer/tracking sheets are the same ones the
  // phone shell uses — the booth is where you'd most want to send a page
  // mid-service, with a real keyboard.
  const [composing, setComposing] = useState(false);
  const [tracking, setTracking] = useState<CrewPage | null>(null);
  const { pages } = usePages();
  useEffect(() => {
    if (!IS_WEB) return;
    webWhoami()
      .then((w) => setIsMember(w.tier === "member"))
      .catch(() => {});
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.msgs]);

  async function send() {
    setErr("");
    try {
      await chat.send(text, target, target === "screen" ? screenChannel(screen) : "team");
      setText("");
    } catch (e) {
      setErr(String(e));
    }
  }

  if (IS_WEB && chat.auth !== "in") return <JoinPanel />;

  return (
    <div className="w-chat">
      <div className="w-chat-list" ref={listRef}>
        {chat.msgs.length === 0 && (
          <div className="chat-empty">
            <strong>{tr("No messages yet")}</strong>
            <span className="muted small">
              {isMember
                ? tr("Messages to the whole crew show up here.")
                : tr("Messages reach the crew on their phones. Use To for the stage displays or a TV screen, and Page when someone has to answer.")}
            </span>
          </div>
        )}
        {chat.msgs.map((m) => (
          <div key={m.id} className={`w-chat-msg t-${m.target}${m.from === chat.name ? " mine" : ""}`}>
            <div className="w-chat-meta">
              <span className="w-chat-from">{m.from}</span>
              {m.target !== "team" && <span className="chip w-chat-target">{m.target}</span>}
              <span className="w-chat-time">
                {new Date(m.ts).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
            <div className="w-chat-text">{m.text}</div>
          </div>
        ))}
      </div>
      {!isMember &&
        pages.slice(-2).map((p) => (
          <button key={p.id} className="chat-sent-page" onClick={() => setTracking(p)}>
            <span className="mono">
              {tr("Page → ")}{p.recipients.length} · {new Date(p.sent_ms).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}
            </span>
            <span className="chat-sent-body">{p.body}</span>
            <span className="mono-data chat-sent-count">
              {p.receipts.length}/{p.recipients.length}{tr(" read")}
            </span>
          </button>
        ))}

      <div className="w-chat-compose" onMouseDown={(e) => e.stopPropagation()}>
        {!isMember && (
          <div className="w-chat-compose-top">
          <label className="w-chat-to">
          <span className="muted small">{tr("To")}</span>
          <select
            className="input w-chat-dest"
            value={target === "screen" ? screenChannel(screen) : target}
            onChange={(e) => {
              const v = e.target.value;
              if (v.startsWith("screen:")) {
                const which = v.slice(7);
                setScreen(which === "all" ? null : which);
                setTarget("screen");
              } else setTarget(v as ChatMsg["target"]);
            }}
            title={tr("Destination")}
          >
            <option value="team">{tr("Team")}</option>
            <option value="stage">{tr("Stage")}</option>
            <option value="confidence">{tr("Confidence")}</option>
            <optgroup label={tr("Kiosks and TV screens")}>
              <option value="screen:all">{tr("All screens")}</option>
              {dashNames.map((n) => (
                <option key={n} value={screenChannel(n)}>
                  {n}{tr(" screen")}
                </option>
              ))}
            </optgroup>
          </select>
          </label>
          <button
            className="btn small chat-page-btn"
            title={tr("Send a page. It buzzes the chosen crew until each one confirms.")}
            onClick={() => setComposing(true)}
          >
            {tr("Page someone")}
          </button>
          </div>
        )}
        <div className="w-chat-compose-row">
        <input
          className="input"
          value={text}
          placeholder={
            target === "team"
              ? tr("Message the crew…")
              : target === "stage"
                ? tr("Text for the stage displays…")
                : target === "screen"
                  ? tr`Message for ${screen ? tr`the ${screen} screen` : tr("every screen")}…`
                  : tr("Banner for confidence screens…")
          }
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") send();
          }}
        />
        <button className="btn primary" onClick={send} disabled={!text.trim()}>
          {tr("Send")}
        </button>
        {!isMember && target === "screen" && (
          <button
            className="btn small ghost"
            title={tr("Take the message off the screen")}
            onClick={() => chatClearScreens(screen ?? "all").catch(() => {})}
          >
            {tr("Clear")}
          </button>
        )}
        {!isMember && target === "confidence" && (
          <button
            className="btn small ghost"
            title={tr("Clear the confidence banner")}
            onClick={chat.clearConfidence}
          >
            {tr("Clear")}
          </button>
        )}
        </div>
      </div>
      {err && <p className="error small">{err}</p>}

      {composing && <CrewPageComposer onClose={() => setComposing(false)} />}
      {tracking && (
        <CrewPageTracking
          // Re-read from the store so receipts landing while it's open show up.
          page={pages.find((p) => p.id === tracking.id) ?? tracking}
          onClose={() => setTracking(null)}
        />
      )}
    </div>
  );
}
