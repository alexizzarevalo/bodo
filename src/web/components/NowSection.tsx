import React, { useState } from "react";
import type { AgentPresence, T3Thread } from "../../shared/types";
import { isActiveT3Status, timeAgo } from "../utils";

interface NowSectionProps {
  t3Threads: T3Thread[];
  agents: AgentPresence[];
  multiHost: boolean;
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
      return { role: String(item.role || "message"), text: text.slice(0, 600) };
    })
    .filter((x): x is { role: string; text: string } => Boolean(x))
    .slice(-5);
}

export function NowSection({ t3Threads, agents, multiHost, onRefresh }: NowSectionProps) {
  const [showRecentT3, setShowRecentT3] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ThreadDetail>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<Record<string, string>>({});

  const topLevelThreads = t3Threads.filter((t) => !t.isSubagent);
  const liveThreads = topLevelThreads.filter(
    (t) => isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0
  );
  const recentThreads = topLevelThreads
    .filter((t) => !isActiveT3Status(t.runStatus) && t.pendingRequests.length === 0)
    .slice(0, 6);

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
        setDetails((d) => ({
          ...d,
          [key]: json.ok
            ? { loading: false, messages: extractMessagesFromShow(json.output) }
            : { loading: false, messages: [], error: json.error || "Could not load thread" },
        }));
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
      setSendFeedback((f) => ({ ...f, [key]: "Sent to T3." }));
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

  function renderThreadRow(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    const active = isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0;
    const waiting = t.runStatus === "waiting" || t.pendingRequests.length > 0;
    const isExpanded = expandedId === key;
    const detail = details[key];

    const subMeta = [
      t.projectTitle,
      t.branch && t.branch !== "main" && t.branch !== "master" ? t.branch : null,
      t.pullRequests[0] ? `PR #${t.pullRequests[0].number}` : null,
      multiHost ? t.host : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <div key={key} className="row">
        <div
          className="row-head clickable"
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
          <div className="row-subject">
            <span className={`dot ${waiting ? "warn" : active ? "live pulse" : ""}`} />
            <span className="row-title">{t.title}</span>
          </div>
          <span className="time">{timeAgo(t.updatedAt)}</span>
        </div>

        {subMeta && <div className="row-body">{subMeta}</div>}

        {isExpanded && (
          <div className="row-expanded">
            {detail?.loading && <div className="empty">Loading…</div>}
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
                placeholder="Message T3 thread…"
                value={drafts[key] || ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                disabled={sendingId === key}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sendingId === key || !(drafts[key] || "").trim()}
              >
                {sendingId === key ? "…" : "Send"}
              </button>
            </form>

            <div className="eyebrow" style={{ marginTop: 8, marginBottom: 0 }}>
              <span className="time">
                {t.host} · T3/{t.provider}
              </span>
              {t.t3Url && (
                <a href={t.t3Url} target="_blank" rel="noreferrer" className="btn-ghost">
                  Open T3 ↗
                </a>
              )}
            </div>

            {sendFeedback[key] && (
              <div
                className={
                  sendFeedback[key].startsWith("Error:") ? "error-text" : "success-text"
                }
              >
                {sendFeedback[key]}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  const activeTotal = agents.length + liveThreads.length;

  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">Working</h2>
      </div>

      {activeTotal === 0 ? (
        <div className="empty">All quiet right now.</div>
      ) : (
        <div className="list">
          {agents.map((a) => {
            const ctx = [
              a.agent,
              a.branch && a.branch !== "main" && a.branch !== "master" ? a.branch : null,
              multiHost ? a.host : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div key={a.key} className="row">
                <div className="row-head">
                  <div className="row-subject">
                    <span className="dot live pulse" />
                    <span className="row-title">{a.repo || a.agent}</span>
                    {a.repo && <span className="row-context">{ctx}</span>}
                  </div>
                  <span className="time">{timeAgo(a.updatedAt)}</span>
                </div>
                <div className="row-body">{a.message}</div>
              </div>
            );
          })}

          {liveThreads.map(renderThreadRow)}
        </div>
      )}

      {recentThreads.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="quiet-link"
            onClick={() => setShowRecentT3((v) => !v)}
          >
            {showRecentT3 ? "Hide recent T3" : `Recent T3 (${recentThreads.length})`}
          </button>
          {showRecentT3 && (
            <div className="list" style={{ marginTop: 6 }}>
              {recentThreads.map(renderThreadRow)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
