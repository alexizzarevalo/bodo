import React, { useState } from "react";
import type { Post } from "../../shared/types";
import { timeAgo } from "../utils";

interface StreamSectionProps {
  posts: Post[];
  onRefresh: () => void;
}

export function StreamSection({ posts, onRefresh }: StreamSectionProps) {
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  async function sendReply(postId: string) {
    const text = (drafts[postId] || "").trim();
    if (!text) return;
    setBusyId(postId);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, author: "you", source: "human" }),
      });
      if (res.ok) {
        setDrafts((d) => ({ ...d, [postId]: "" }));
        setReplyOpenId(null);
        onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">Stream · {posts.length}</h2>
      </div>

      {posts.length === 0 ? (
        <div className="empty">
          No updates posted yet. Agents can post via MCP or the CLI, or press <span className="mono">c</span> to leave a note.
        </div>
      ) : (
        <div className="list">
          {posts.map((p) => {
            const stateClass =
              p.state === "blocked"
                ? "tag-danger"
                : p.state === "needs-you"
                  ? "tag-warn"
                  : p.state === "working"
                    ? "tag-live"
                    : "";
            return (
              <div key={p.id} className="list-row">
                <div className="row-head">
                  <div className="row-meta">
                    <span className={`tag ${stateClass}`}>{p.state}</span>
                    <span className="row-title" style={{ fontSize: 13 }}>
                      {p.agent}
                    </span>
                    {p.repo && <span className="tag">{p.repo}</span>}
                    {p.branch && <span className="mono">{p.branch}</span>}
                    <span className="mono" style={{ color: "var(--text-muted)" }}>
                      {p.host}
                    </span>
                    {p.resolvedAt && <span className="tag">resolved</span>}
                  </div>
                  <div className="row-meta row-meta-right">
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() =>
                        setReplyOpenId((cur) => (cur === p.id ? null : p.id))
                      }
                    >
                      Reply
                    </button>
                    <span className="time">{timeAgo(p.createdAt)}</span>
                  </div>
                </div>

                <div className="row-sub" style={{ paddingLeft: 0, marginTop: 5 }}>
                  {p.message}
                </div>

                {p.replies.length > 0 && (
                  <div className="replies-list" style={{ marginLeft: 0 }}>
                    {p.replies.map((r) => (
                      <div key={r.id} className="reply-item">
                        <span className="reply-author">{r.author}</span>
                        <span>{r.message}</span>
                        <span className="time" style={{ marginLeft: 8 }}>
                          {timeAgo(r.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {replyOpenId === p.id && (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendReply(p.id);
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Write a reply…"
                      enterKeyHint="send"
                      value={drafts[p.id] || ""}
                      onChange={(e) =>
                        setDrafts((d) => ({ ...d, [p.id]: e.target.value }))
                      }
                      disabled={busyId === p.id}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={busyId === p.id || !(drafts[p.id] || "").trim()}
                    >
                      Send
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
