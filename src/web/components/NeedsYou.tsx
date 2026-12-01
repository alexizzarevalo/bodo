import React, { useState } from "react";
import type { NeedsYouItem } from "../../shared/types";
import { timeAgo } from "../utils";

interface NeedsYouProps {
  items: NeedsYouItem[];
  onRefresh: () => void;
}

export function NeedsYou({ items, onRefresh }: NeedsYouProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (items.length === 0) return null;

  async function handlePostReply(item: Extract<NeedsYouItem, { kind: "post" }>) {
    const text = (drafts[item.id] || "").trim();
    if (!text) return;
    setBusyId(item.id);
    setErrors((e) => ({ ...e, [item.id]: "" }));
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(item.postId)}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, author: "you", source: "human", resolve: true }),
      });
      if (!res.ok) throw new Error(await res.text());
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [item.id]: String(err) }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolvePost(postId: string, itemId: string) {
    setBusyId(itemId);
    try {
      await fetch(`/api/posts/${encodeURIComponent(postId)}/resolve`, { method: "POST" });
      onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleT3Send(item: Extract<NeedsYouItem, { kind: "t3-request" }>) {
    const text = (drafts[item.id] || "").trim();
    if (!text) return;
    setBusyId(item.id);
    setErrors((e) => ({ ...e, [item.id]: "" }));
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host: item.host,
          action: "send",
          threadId: item.threadId,
          message: text,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Failed to send message to T3");
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [item.id]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleWorkflowSignal(
    item: Extract<NeedsYouItem, { kind: "t3-question" }>,
    choice: string
  ) {
    setBusyId(item.id);
    setErrors((e) => ({ ...e, [item.id]: "" }));
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host: item.host,
          action: "signal",
          runId: item.runId,
          waitName: item.waitName,
          value: { choice },
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Failed to answer workflow");
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [item.id]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">Needs You · {items.length}</h2>
      </div>
      <div className="attention-list">
        {items.map((item) => {
          const isBlocked = item.state === "blocked";
          const isBusy = busyId === item.id;
          return (
            <div
              key={item.id}
              className={`attention-card ${isBlocked ? "blocked" : ""}`}
            >
              <div className="row-head">
                <div className="row-meta">
                  <span className={`tag ${isBlocked ? "tag-danger" : "tag-warn"}`}>
                    {isBlocked ? "blocked" : "needs you"}
                  </span>
                  <span className="mono">{item.actor}</span>
                  {item.repo && <span className="tag">{item.repo}</span>}
                  {item.branch && <span className="mono">{item.branch}</span>}
                  <span className="mono">{item.host}</span>
                </div>
                <div className="row-meta row-meta-right">
                  {item.kind !== "post" && item.t3Url && (
                    <a
                      href={item.t3Url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-ghost"
                    >
                      Open T3 ↗
                    </a>
                  )}
                  {item.kind === "post" && (
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={isBusy}
                      onClick={() => handleResolvePost(item.postId, item.id)}
                    >
                      Resolve
                    </button>
                  )}
                  <span className="time">{timeAgo(item.createdAt)}</span>
                </div>
              </div>

              <div className="attention-title">{item.title}</div>
              <p className="attention-body">{item.message}</p>

              {item.kind === "t3-question" && item.choices.length > 0 && (
                <div className="choices-row">
                  {item.choices.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="btn"
                      disabled={isBusy}
                      onClick={() => handleWorkflowSignal(item, c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}

              <form
                className="inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (item.kind === "post") void handlePostReply(item);
                  else if (item.kind === "t3-request") void handleT3Send(item);
                  else void handleWorkflowSignal(item, (drafts[item.id] || "").trim());
                }}
              >
                <input
                  className="input"
                  enterKeyHint="send"
                  placeholder={
                    item.kind === "t3-request"
                      ? "Reply to T3 thread (queues as next turn)…"
                      : item.kind === "t3-question"
                        ? "Send answer to workflow…"
                        : "Reply to unblock agent…"
                  }
                  value={drafts[item.id] || ""}
                  onChange={(e) =>
                    setDrafts((d) => ({ ...d, [item.id]: e.target.value }))
                  }
                  disabled={isBusy}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isBusy || !(drafts[item.id] || "").trim()}
                >
                  {isBusy ? "Sending…" : "Send"}
                </button>
              </form>

              {errors[item.id] && <div className="error-text">{errors[item.id]}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
