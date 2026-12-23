import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HELP_BY_ID, HELP_GROUP_ORDER, HELP_TOPICS, type HelpTopic } from "../help/topics";
import { shows, topicGear } from "../lib/gear";
import { useShownGear } from "../lib/useGear";
import { contextFor, searchHelp } from "../help/search";
import { assistComplete, assistStatus, getSettings, helpAsk, IS_WEB, diagOpenIssue, REPORT_REPO, DOCS_URL, helpOpen, type Json } from "../lib/tauri";
import { answerParts, answerText, helpRequest, type HelpMsg } from "../lib/helpAsk";
import { Icon } from "../components/Icon";
import { openFeedback } from "../lib/feedback";
import { openWhatsNew } from "../lib/whatsNew";
import { tr } from "../lib/i18n";

/**
 * Help: ask a question, get an answer, inside the app.
 *
 * Search runs over the topics as you type. With the troubleshooter's Anthropic
 * key (Settings, App & help, Troubleshooter) the same box asks Claude, which
 * reads every topic, answers only from them, links the topics it used and
 * takes follow-up questions (lib/helpAsk.ts). Without it, a Gemini key still
 * gives the older keyword-matched answer. Neither path needs the internet for the basic case; the
 * topics are compiled in, so this works on a booth with no connection and on a
 * phone in a basement.
 */

const HELP_IDS = new Set(HELP_TOPICS.map((t) => t.id));

// Tiny renderer for the topic markup: bullets, steps, callouts, **bold**, `code`.
function Body({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  let i = 0;
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, k) => {
      if (part.startsWith("**")) return <strong key={k}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`")) return <code key={k}>{part.slice(1, -1)}</code>;
      return part;
    });
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    if (l.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) items.push(lines[i++].slice(2));
      blocks.push(<ul key={blocks.length}>{items.map((it, k) => <li key={k}>{inline(it)}</li>)}</ul>);
      continue;
    }
    if (/^\d+\. /.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) items.push(lines[i++].replace(/^\d+\. /, ""));
      blocks.push(<ol key={blocks.length}>{items.map((it, k) => <li key={k}>{inline(it)}</li>)}</ol>);
      continue;
    }
    if (l.startsWith("> ")) {
      blocks.push(<p key={blocks.length} className="help-callout">{inline(l.slice(2))}</p>);
      i++;
      continue;
    }
    blocks.push(<p key={blocks.length}>{inline(l)}</p>);
    i++;
  }
  return <>{blocks}</>;
}

export function HelpPage({
  initialTopic,
  onNavigate,
}: {
  initialTopic?: string;
  onNavigate: (page: string, anchor?: string) => void;
}) {
  const [q, setQ] = useState("");
  const gear = useShownGear();
  const [topicId, setTopicId] = useState<string | null>(initialTopic ?? null);
  const [canAsk, setCanAsk] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [askErr, setAskErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialTopic) setTopicId(initialTopic);
  }, [initialTopic]);

  // Claude through the booth's troubleshooter key first: phones may use it
  // too when the booth allows crew to ask. Gemini (booth only, its key is
  // redacted for phones) is the fallback for churches with only that key.
  const [askVia, setAskVia] = useState<"claude" | "gemini" | null>(null);
  useEffect(() => {
    assistStatus()
      .then((st) => {
        if (st?.configured) {
          setAskVia("claude");
          setCanAsk(true);
          return;
        }
        return getSettings().then((s) => {
          const g = !!(s as { gemini_api_key?: string | null }).gemini_api_key;
          setAskVia(g ? "gemini" : null);
          setCanAsk(g);
        });
      })
      .catch(() => setCanAsk(false));
  }, []);
  // The conversation with Claude, so a follow-up knows what came before.
  // Assistant turns keep their full content (thinking included): Claude
  // needs them back unchanged.
  const conv = useRef<HelpMsg[]>([]);
  const [followUp, setFollowUp] = useState("");

  useEffect(() => {
    if (!topicId) inputRef.current?.focus();
  }, [topicId]);

  const hits = useMemo(() => searchHelp(q), [q]);
  const topic: HelpTopic | null = topicId ? HELP_BY_ID[topicId] ?? null : null;

  async function ask(followingUp = false) {
    const question = (followingUp ? followUp : q).trim();
    if (!question) return;
    if (!followingUp) {
      conv.current = [];
      setAnswer(null);
    }
    setAsking(true);
    setAskErr("");
    try {
      if (askVia === "claude") {
        const reply = (await assistComplete(helpRequest(HELP_TOPICS, conv.current, question) as unknown as Json)) as {
          content?: unknown;
          stop_reason?: string;
        };
        const text = answerText(reply);
        conv.current = [...conv.current, { role: "user", content: question }, { role: "assistant", content: reply?.content ?? [] }];
        setAnswer(text || tr("I can't answer that one from Help. Try Report a bug or Request a feature, at the bottom of the sidebar."));
        setFollowUp("");
      } else {
        const ctx = contextFor(question)
          .map((t) => `## ${t.title}\n${t.body}`)
          .join("\n\n");
        setAnswer(await helpAsk(question, ctx));
      }
    } catch (e) {
      setAskErr(String(e));
    } finally {
      setAsking(false);
    }
  }

  // A topic the answer cited: open it below, keeping the answer up.
  const openCited = (id: string) => {
    setTopicId(id);
    document.querySelector(".help-topic")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  function askOnGithub() {
    const title = q.trim().slice(0, 80) || tr("Question");
    diagOpenIssue(REPORT_REPO, title, tr`**Question:** ${q.trim()}\n\n(What I was trying to do, and what happened:)\n`, "").catch(() =>
      window.open(`https://github.com/${REPORT_REPO}/issues/new`, "_blank", "noopener"),
    );
  }

  const openTopic = (id: string) => {
    setTopicId(id);
    setAnswer(null);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="page help-page">
      <header className="page-head">
        <h1>{tr("Help")}</h1>
        <span className="page-sub">{tr("Ask a question, or browse by area. Everything here works offline.")}</span>
        {!IS_WEB && (
          <button className="btn small primary help-whats-new" onClick={openWhatsNew}>
            {tr("What's new")}
          </button>
        )}
      </header>

      <div className="help-ask">
        <div className="help-ask-row">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            className="input help-ask-input"
            placeholder={tr("Ask anything — “why does the join link say closed”, “tap disc url”, “page not arriving”…")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAnswer(null);
              setAskErr("");
              if (topicId) setTopicId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hits[0]) openTopic(hits[0].topic.id);
              if (e.key === "Escape") setQ("");
            }}
          />
          {q && (
            <button className="btn small ghost" onClick={() => setQ("")}>{tr("Clear", "text")}</button>
          )}
        </div>

        {q.trim() && (
          <div className="help-results">
            {hits.length === 0 && (
              <p className="muted small">{tr("Nothing in the built-in help matches that yet.")}</p>
            )}
            {hits.map((h) => (
              <button key={h.topic.id} className="help-hit" onClick={() => openTopic(h.topic.id)}>
                <span className="help-hit-group">{tr(h.topic.group)}</span>
                <span className="help-hit-title">{h.topic.title}</span>
              </button>
            ))}
            <div className="help-more">
              {canAsk && (
                <button className="btn small primary" disabled={asking} onClick={() => ask()}>
                  {asking ? tr("Thinking…") : tr("Ask the assistant")}
                </button>
              )}
              <button className="btn small" onClick={() => openFeedback({ kind: "bug", title: q.trim().slice(0, 140) })}>
                {tr("Report a bug")}
              </button>
              <button className="btn small" onClick={() => openFeedback({ kind: "feature", title: q.trim().slice(0, 140) })}>
                {tr("Request a feature")}
              </button>
              <button className="btn small ghost" title={tr("Opens a public GitHub issue: anyone can read it")} onClick={askOnGithub}>
                {tr("Ask on GitHub (public)")}
              </button>
              <button
                className="btn small ghost"
                onClick={() => (IS_WEB ? window.open(DOCS_URL, "_blank", "noopener") : helpOpen().catch(() => window.open(DOCS_URL, "_blank", "noopener")))}
              >
                {tr("Open the full guide")}
              </button>
              {!canAsk && !IS_WEB && (
                <span className="muted small">
                  {tr("Add an Anthropic key in Settings, App & help, Troubleshooter and this box answers questions in its own words, using only this Help.")}
                </span>
              )}
            </div>
            {askErr && <p className="error small">{askErr}</p>}
            {answer && (
              <div className="help-answer">
                <span className="help-answer-label">{tr("Assistant · answered from the built-in help")}</span>
                {askVia === "claude" ? (
                  <p className="help-answer-text">
                    {answerParts(answer, HELP_IDS).map((p, i) =>
                      p.kind === "text" ? (
                        <span key={i}>{p.text}</span>
                      ) : (
                        <button key={i} className="help-cite" onClick={() => openCited(p.id)}>
                          {HELP_BY_ID[p.id].title}
                        </button>
                      ),
                    )}
                  </p>
                ) : (
                  <p>{answer}</p>
                )}
                {askVia === "claude" && (
                  <form
                    className="help-followup"
                    onSubmit={(e) => {
                      e.preventDefault();
                      ask(true);
                    }}
                  >
                    <input
                      className="input"
                      id="help-followup"
                      placeholder={tr("Ask a follow up")}
                      value={followUp}
                      disabled={asking}
                      onChange={(e) => setFollowUp(e.target.value)}
                    />
                    <button className="btn small" disabled={asking || !followUp.trim()}>
                      {asking ? tr("Thinking…") : tr("Ask")}
                    </button>
                  </form>
                )}
                <span className="muted small">{tr("Check it against the topics before acting on it during a service.")}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {topic ? (
        <article className="card help-topic">
          <button className="btn small ghost help-back" onClick={() => setTopicId(null)}>{tr("← All topics")}</button>
          <span className="help-hit-group">{tr(topic.group)}</span>
          <h2>{topic.title}</h2>
          <div className="help-body">
            <Body text={topic.body} />
          </div>
          <div className="help-topic-actions">
            {topic.settings && (
              <button className="btn small primary" onClick={() => onNavigate("settings", topic.settings)}>
                {tr("Open the setting")}
              </button>
            )}
            {topic.guide && (
              <button
                className="btn small"
                onClick={() =>
                  IS_WEB
                    ? window.open(`${DOCS_URL}#${topic.guide}`, "_blank", "noopener")
                    : helpOpen(topic.guide).catch(() => window.open(`${DOCS_URL}#${topic.guide}`, "_blank", "noopener"))
                }
              >
                {tr("Long version in the guide")}
              </button>
            )}
          </div>
          {topic.related && topic.related.length > 0 && (
            <div className="help-related">
              <span className="muted small">{tr("Related")}</span>
              {topic.related.map((r) =>
                HELP_BY_ID[r] ? (
                  <button key={r} className="help-hit" onClick={() => openTopic(r)}>
                    <span className="help-hit-title">{HELP_BY_ID[r].title}</span>
                  </button>
                ) : null,
              )}
            </div>
          )}
        </article>
      ) : (
        !q.trim() && (
          <div className="help-groups">
            {HELP_GROUP_ORDER.map((g) => {
              const items = HELP_TOPICS.filter((t) => t.group === g && shows(topicGear(t), gear));
              if (!items.length) return null;
              return (
                <section key={g} className="card help-group">
                  <h3>{tr(g)}</h3>
                  {items.map((t) => (
                    <button key={t.id} className="help-hit" onClick={() => openTopic(t.id)}>
                      <span className="help-hit-title">{t.title}</span>
                    </button>
                  ))}
                </section>
              );
            })}
            {(() => {
              // Topics for gear the church didn't tick: one folded group at the end.
              const other = HELP_TOPICS.filter((t) => !shows(topicGear(t), gear));
              if (!other.length) return null;
              return (
                <details className="card help-group help-other">
                  <summary>
                    <h3>{tr("For gear you didn't tick (")}{other.length})</h3>
                  </summary>
                  {other.map((t) => (
                    <button key={t.id} className="help-hit" onClick={() => openTopic(t.id)}>
                      <span className="help-hit-title">{t.title}</span>
                    </button>
                  ))}
                </details>
              );
            })()}
          </div>
        )
      )}
    </div>
  );
}
