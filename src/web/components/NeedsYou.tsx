import React, { useState } from "react";
import type { NeedsYouItem } from "../../shared/types";
import { timeAgo } from "../utils";

interface NeedsYouProps {
  items: NeedsYouItem[];
  multiHost: boolean;
  onRefresh: () => void;
}

export function NeedsYou({ items, multiHost, onRefresh }: NeedsYouProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (items.length === 0) return null;

  async function handlePostReply(
    item: Extract<NeedsYouItem, { kind: "post" }>,
    overrideText?: string
  ) {
    const text = (overrideText ?? drafts[item.id] ?? "").trim();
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
        <h2 className="section-title">Needs you</h2>
      </div>
      <div className="attention-list">
        {items.map((item) => {
          const isBlocked = item.state === "blocked";
          const isBusy = busyId === item.id;
          const contextParts = [
            item.repo,
            item.actor,
            multiHost ? item.host : null,
          ].filter(Boolean);

          return (
            <div key={item.id} className={`attention-card ${isBlocked ? "blocked" : ""}`}>
              <div className="eyebrow">
                <div className="eyebrow-left">
                  <span className={`dot ${isBlocked ? "danger" : "warn"}`} />
                  <span>{contextParts.join(" · ")}</span>
                </div>
                <div className="eyebrow-right">
                  {item.kind !== "post" && item.t3Url && (
                    <a href={item.t3Url} target="_blank" rel="noreferrer" className="btn-ghost">
                      Open T3 ↗
                    </a>
                  )}
                  {item.kind === "post" && (
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={isBusy}
                      onClick={() => void handleResolvePost(item.postId, item.id)}
                    >
                      Done
                    </button>
                  )}
                  <span className="time">{timeAgo(item.createdAt)}</span>
                </div>
              </div>

              <p className="attention-message">{item.message}</p>

              {(item.kind === "t3-question" || item.kind === "post") &&
                item.choices.length > 0 && (
                  <div className="choices-row">
                    {item.choices.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="btn"
                        disabled={isBusy}
                        onClick={() =>
                          item.kind === "post"
                            ? void handlePostReply(item, c)
                            : void handleWorkflowSignal(item, c)
                        }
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
                    (item.kind === "post" || item.kind === "t3-question") &&
                    item.choices.length > 0
                      ? "Or type another reply…"
                      : "Reply…"
                  }
                  value={drafts[item.id] || ""}
                  onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                  disabled={isBusy}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isBusy || !(drafts[item.id] || "").trim()}
                >
                  {isBusy ? "…" : "Send"}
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
