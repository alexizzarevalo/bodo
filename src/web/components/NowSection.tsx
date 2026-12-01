import React, { useState } from "react";
import type { AgentPresence, T3Thread } from "../../shared/types";
import { isActiveT3Status, timeAgo } from "../utils";

interface NowSectionProps {
  t3Threads: T3Thread[];
  agents: AgentPresence[];
  onRefresh: () => void;
}

interface ThreadDetail {
  loading: boolean;
  messages: Array<{ role: string; text: string }>;
  error?: string;
}

function extractMessagesFromShow(output: unknown): Array<{ role: string; text: string }> {
  if (!output || typeof output !== "object") return [];
  const obj = output as Record<string, unknown>;
  const rawList = Array.isArray(obj.messages)
    ? obj.messages
    : Array.isArray(obj.latestMessages)
      ? obj.latestMessages
      : [];
  return rawList
    .map((m) => {
      if (!m || typeof m !== "object") return null;
      const item = m as Record<string, unknown>;
      const text = String(item.text || item.content || item.message || "").trim();
      if (!text) return null;
      return {
        role: String(item.role || "message"),
        text: text.slice(0, 600),
      };
    })
    .filter((x): x is { role: string; text: string } => Boolean(x))
    .slice(-6);
}

export function NowSection({ t3Threads, agents, onRefresh }: NowSectionProps) {
  const [showSubagents, setShowSubagents] = useState(false);
  const [showRecent, setShowRecent] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ThreadDetail>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<Record<string, string>>({});

  const visibleThreads = t3Threads.filter((t) => {
    if (!showSubagents && t.isSubagent) return false;
    if (!showRecent && !isActiveT3Status(t.runStatus) && t.pendingRequests.length === 0) {
      return false;
    }
    return true;
  });

  const liveT3Count = t3Threads.filter(
    (t) => isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0
  ).length;
  const subagentCount = t3Threads.filter((t) => t.isSubagent).length;

  async function toggleThread(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    if (expandedId === key) {
      setExpandedId(null);
      return;
    }
    setExpandedId(key);
    if (!details[key]) {
      setDetails((d) => ({ ...d, [key]: { loading: true, messages: [] } }));
      try {
        const res = await fetch("/api/t3/action", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ host: t.host, action: "show", threadId: t.id }),
        });
        const json = (await res.json()) as { ok: boolean; output?: unknown; error?: string };
        if (!json.ok) {
          setDetails((d) => ({
            ...d,
            [key]: { loading: false, messages: [], error: json.error || "Could not load thread" },
          }));
        } else {
          setDetails((d) => ({
            ...d,
            [key]: { loading: false, messages: extractMessagesFromShow(json.output) },
          }));
        }
      } catch (err) {
        setDetails((d) => ({
          ...d,
          [key]: { loading: false, messages: [], error: String(err) },
        }));
      }
    }
  }

  async function sendToThread(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    const msg = (drafts[key] || "").trim();
    if (!msg) return;
    setSendingId(key);
    setSendFeedback((f) => ({ ...f, [key]: "" }));
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host: t.host,
          action: "send",
          threadId: t.id,
          message: msg,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Failed to send");
      setDrafts((d) => ({ ...d, [key]: "" }));
      setSendFeedback((f) => ({ ...f, [key]: "Queued on T3 thread." }));
      onRefresh();
    } catch (err) {
      setSendFeedback((f) => ({
        ...f,
        [key]: `Error: ${err instanceof Error ? err.message : String(err)}`,
      }));
    } finally {
      setSendingId(null);
    }
  }

  const totalCount = liveT3Count + agents.length;

  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">Now · {totalCount} active</h2>
        <div className="section-meta">
          {subagentCount > 0 && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setShowSubagents((v) => !v)}
            >
              {showSubagents ? "Hide subagents" : `Show subagents (${subagentCount})`}
            </button>
          )}
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setShowRecent((v) => !v)}
          >
            {showRecent ? "Live only" : "Show recent T3"}
          </button>
        </div>
      </div>

      {agents.length === 0 && visibleThreads.length === 0 ? (
        <div className="empty">
          Nothing running right now. Point an agent at the MCP URL or start a T3 thread.
        </div>
      ) : (
        <div className="list">
          {agents.map((a) => (
            <div key={a.key} className="list-row">
              <div className="row-main">
                <div className="row-left">
                  <span
                    className={`dot ${
                      a.state === "blocked"
                        ? "danger"
                        : a.state === "needs-you"
                          ? "warn"
                          : "live pulse"
                    }`}
                  />
                  <span className="row-title">{a.agent}</span>
                  {a.repo && <span className="tag">{a.repo}</span>}
                  {a.branch && <span className="mono">{a.branch}</span>}
                  <span className="mono" style={{ color: "var(--text-muted)" }}>
                    {a.host}
                  </span>
                </div>
                <span className="time">{timeAgo(a.updatedAt)}</span>
              </div>
              <div className="row-sub">{a.message}</div>
            </div>
          ))}

          {visibleThreads.map((t) => {
            const key = `${t.host}:${t.id}`;
            const active = isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0;
            const waiting = t.runStatus === "waiting" || t.pendingRequests.length > 0;
            const isExpanded = expandedId === key;
            const detail = details[key];

            return (
              <div key={key} className="list-row">
                <div
                  className="row-main clickable"
                  onClick={() => void toggleThread(t)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void toggleThread(t);
                    }
                  }}
                >
                  <div className="row-left">
                    <span
                      className={`dot ${
                        waiting ? "warn" : active ? "live pulse" : ""
                      }`}
                    />
                    <span className="row-title">{t.title}</span>
                    <span className="tag">{t.projectTitle}</span>
                    {t.branch && <span className="mono">{t.branch}</span>}
                    {t.pullRequests[0] && (
                      <a
                        href={t.pullRequests[0].url}
                        target="_blank"
                        rel="noreferrer"
                        className="tag tag-live"
                        onClick={(e) => e.stopPropagation()}
                      >
                        PR #{t.pullRequests[0].number}
                      </a>
                    )}
                    <span className="mono" style={{ color: "var(--text-muted)" }}>
                      {t.host} · T3/{t.provider}
                    </span>
                    {active && <span className="tag tag-live">{t.runStatus}</span>}
                  </div>
                  <span className="time">{timeAgo(t.updatedAt)}</span>
                </div>

                {isExpanded && (
                  <div className="row-expanded">
                    <div className="row-head" style={{ marginBottom: 8 }}>
                      <span className="mono" style={{ color: "var(--text-muted)" }}>
                        {t.id}
                      </span>
                      {t.t3Url && (
                        <a
                          href={t.t3Url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost"
                        >
                          Open in T3 ↗
                        </a>
                      )}
                    </div>

                    {detail?.loading && (
                      <div className="empty" style={{ padding: "6px 0" }}>
                        Loading recent messages…
                      </div>
                    )}
                    {detail?.error && <div className="error-text">{detail.error}</div>}
                    {detail && !detail.loading && detail.messages.length > 0 && (
                      <div className="thread-messages">
                        {detail.messages.map((m, idx) => (
                          <div key={idx} className="msg-item">
                            <div className="msg-role">{m.role}</div>
                            <div className="msg-text">{m.text}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      className="inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendToThread(t);
                      }}
                    >
                      <input
                        className="input"
                        enterKeyHint="send"
                        placeholder="Send follow-up to this T3 thread (queues safely)…"
                        value={drafts[key] || ""}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [key]: e.target.value }))
                        }
                        disabled={sendingId === key}
                      />
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={sendingId === key || !(drafts[key] || "").trim()}
                      >
                        {sendingId === key ? "Sending…" : "Send"}
                      </button>
                    </form>
                    {sendFeedback[key] && (
                      <div
                        className={
                          sendFeedback[key].startsWith("Error:")
                            ? "error-text"
                            : "success-text"
                        }
                      >
                        {sendFeedback[key]}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
