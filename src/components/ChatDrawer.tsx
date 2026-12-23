import { useEffect, useState } from "react";
import { useChat } from "../chatStore";
import { ChatPanel } from "./ChatPanel";
import { IS_WEB } from "../lib/tauri";
import { tr } from "../lib/i18n";

// App-level Messages drawer: docked to the right edge on every page (full-width
// sheet on phones). The nav's Messages button toggles it; while it's closed, a
// small toast surfaces the newest incoming message.
export function ChatDrawer() {
  const chat = useChat();
  const [toast, setToast] = useState<{ from: string; text: string; id: number } | null>(null);

  // Surface the newest message as a toast while the drawer is closed.
  useEffect(() => {
    if (chat.open || chat.msgs.length === 0) return;
    const last = chat.msgs[chat.msgs.length - 1];
    if (last.from === chat.name) return;
    setToast({ from: last.from, text: last.text, id: last.id });
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.msgs]);

  return (
    <>
      {toast && !chat.open && (
        <button
          className="chat-toast"
          onClick={() => {
            setToast(null);
            chat.setOpen(true);
          }}
        >
          <span className="w-chat-from">{toast.from}</span>
          <span className="chat-toast-text">{toast.text}</span>
        </button>
      )}
      {chat.open && (
        <aside className="chat-drawer">
          <header className="chat-drawer-head">
            <div className="chat-drawer-title">
              <h3>{tr("Messages")}</h3>
              <span className="muted small chat-drawer-name">
                {tr("Sending as ")}<strong>{chat.name || "…"}</strong>
                {IS_WEB && chat.auth === "in" && (
                  <button className="btn small ghost" onClick={chat.signOut} title={tr("Sign out")}>
                    {tr("Sign out")}
                  </button>
                )}
              </span>
            </div>
            {/* The booth desktop never plays sounds (lib/sound.ts is hard-
                silenced there — its output feeds the house), so only web
                clients get the toggle. Icon alone read as ambiguous state,
                so it carries a word now. */}
            {IS_WEB && (
              <button
                className="btn small ghost"
                title={
                  chat.sound
                    ? tr("New messages play a chime. Click to silence it.")
                    : tr("New messages are silent. Click to hear a chime.")
                }
                onClick={() => chat.setSound(!chat.sound)}
              >
                {chat.sound ? tr("🔔 Sound on") : tr("🔕 Muted")}
              </button>
            )}
            <button className="btn small ghost chat-drawer-close" aria-label={tr("Close messages")} onClick={() => chat.setOpen(false)}>
              ×
            </button>
          </header>
          <ChatPanel />
        </aside>
      )}
    </>
  );
}
