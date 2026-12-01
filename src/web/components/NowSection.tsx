import React, { useState } from "react";
import type { AgentPresence, T3Thread } from "../../shared/types";
import { Button, LinkButton } from "../ui/Button";
import { InlineReplyForm } from "../ui/Field";
import { Row } from "../ui/Row";
import { Section } from "../ui/Section";
import { StatusDot } from "../ui/StatusDot";
import { isActiveT3Status, timeAgo } from "../utils";

interface NowSectionProps {
  t3Threads: T3Thread[];
  agents: AgentPresence[];
  multiHost: boolean;
  repoFilter: string | null;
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

export function NowSection({
  t3Threads,
  agents,
  multiHost,
  repoFilter,
  onRefresh,
}: NowSectionProps) {
  const [showRecentT3, setShowRecentT3] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ThreadDetail>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendError, setSendError] = useState<Record<string, string>>({});
  const [sendNotice, setSendNotice] = useState<Record<string, string>>({});

  const topLevelThreads = t3Threads.filter((t) => !t.isSubagent);
  const liveThreads = topLevelThreads.filter(
    (t) => isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0
  );
  const recentThreads = topLevelThreads
    .filter((t) => !isActiveT3Status(t.runStatus) && t.pendingRequests.length === 0)
    .slice(0, 6);

  async function loadThreadMessages(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    setDetails((d) => ({
      ...d,
      [key]: { loading: true, messages: d[key]?.messages || [] },
    }));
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

  function toggleThread(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    if (expandedId === key) {
      setExpandedId(null);
      return;
    }
    setExpandedId(key);
    void loadThreadMessages(t);
  }

  async function sendToThread(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    const msg = (drafts[key] || "").trim();
    if (!msg) return;
    setSendingId(key);
    setSendError((e) => ({ ...e, [key]: "" }));
    setSendNotice((n) => ({ ...n, [key]: "" }));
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
      setDetails((d) => ({
        ...d,
        [key]: {
          loading: false,
          messages: [...(d[key]?.messages || []), { role: "user", text: msg }],
        },
      }));
      setSendNotice((n) => ({ ...n, [key]: "Sent to T3." }));
      setTimeout(() => {
        setSendNotice((n) => (n[key] === "Sent to T3." ? { ...n, [key]: "" } : n));
      }, 2500);
      onRefresh();
      void loadThreadMessages(t);
    } catch (err) {
      setSendError((e) => ({
        ...e,
        [key]: err instanceof Error ? err.message : String(err),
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
      multiHost ? t.host : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const pr = t.pullRequests[0];

    return (
      <Row
        key={key}
        leading={<StatusDot tone={waiting ? "warn" : active ? "live" : "neutral"} pulse={active && !waiting} />}
        title={t.title}
        time={timeAgo(t.updatedAt)}
        body={subMeta || undefined}
        expandable
        expanded={isExpanded}
        onToggle={() => toggleThread(t)}
      >
        {detail?.loading && detail.messages.length === 0 && (
          <div className="empty">Loading messages…</div>
        )}
        {detail?.error && (
          <div className="error-text" role="alert">
            {detail.error}
          </div>
        )}
        {detail && !detail.loading && !detail.error && detail.messages.length === 0 && (
          <div className="empty">No recent messages.</div>
        )}
        {detail && detail.messages.length > 0 && (
          <div className="thread-messages">
            {detail.messages.map((m, idx) => (
              <div key={idx} className="msg-item">
                <div className="msg-role">{m.role}</div>
                <div className="msg-text">{m.text}</div>
              </div>
            ))}
          </div>
        )}

        <InlineReplyForm
          value={drafts[key] || ""}
          onChange={(v) => setDrafts((d) => ({ ...d, [key]: v }))}
          onSubmit={() => void sendToThread(t)}
          ariaLabel={`Message T3 thread ${t.title}`}
          placeholder="Message T3 thread…"
          busy={sendingId === key}
          error={sendError[key]}
        />

        {sendNotice[key] && <div className="success-text">{sendNotice[key]}</div>}

        <div className="row-footer">
          <span className="time">
            {t.host} · T3/{t.provider}
            {pr && (
              <>
                {" · "}
                <a href={pr.url} target="_blank" rel="noreferrer" className="pr-link inline-link">
                  PR #{pr.number} ↗
                </a>
              </>
            )}
          </span>
          {t.t3Url && (
            <LinkButton href={t.t3Url} target="_blank" rel="noreferrer" variant="ghost" size="sm">
              Open T3 ↗
            </LinkButton>
          )}
        </div>
      </Row>
    );
  }

  const activeTotal = agents.length + liveThreads.length;

  return (
    <Section
      title="Working"
      isEmpty={activeTotal === 0}
      emptyText={repoFilter ? `Nothing active on ${repoFilter}.` : "All quiet right now."}
      footer={
        recentThreads.length > 0 ? (
          <div className="recent-t3-wrap">
            <Button
              variant="link"
              size="sm"
              aria-expanded={showRecentT3}
              onClick={() => setShowRecentT3((v) => !v)}
            >
              {showRecentT3 ? "Hide recent T3" : `Recent T3 (${recentThreads.length})`}
            </Button>
            {showRecentT3 && <div className="list">{recentThreads.map(renderThreadRow)}</div>}
          </div>
        ) : undefined
      }
    >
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
            <Row
              key={a.key}
              leading={<StatusDot tone="live" pulse />}
              title={a.repo || a.agent}
              context={a.repo ? ctx : undefined}
              time={timeAgo(a.updatedAt)}
              body={a.message}
            />
          );
        })}

        {liveThreads.map(renderThreadRow)}
      </div>
    </Section>
  );
}
