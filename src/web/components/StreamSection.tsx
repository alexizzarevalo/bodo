import React, { useState } from "react";
import type { Post } from "../../shared/types";
import { timeAgo } from "../utils";

interface StreamSectionProps {
  posts: Post[];
  multiHost: boolean;
  onRefresh: () => void;
}

export function StreamSection({ posts, multiHost, onRefresh }: StreamSectionProps) {
  const [openId, setOpenId] = useState<string | null>(null);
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
        setOpenId(null);
        onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="section">
      <div className="section-header">
        <h2 className="section-title">Recent</h2>
      </div>

      {posts.length === 0 ? (
        <div className="empty">No updates yet.</div>
      ) : (
        <div className="list">
          {posts.map((p) => {
            const subject = p.repo || p.agent;
            const context = [
              p.repo ? p.agent : null,
              p.branch && p.branch !== "main" && p.branch !== "master" ? p.branch : null,
              multiHost ? p.host : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div key={p.id} className="row">
                <div
                  className="row-head clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpenId((cur) => (cur === p.id ? null : p.id))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOpenId((cur) => (cur === p.id ? null : p.id));
                    }
                  }}
                >
                  <div className="row-subject">
                    <span className="row-title">{subject}</span>
                    {context && <span className="row-context">{context}</span>}
                  </div>
                  <span className="time">{timeAgo(p.createdAt)}</span>
                </div>

                <div className="row-body-flush">{p.message}</div>

                {p.replies.length > 0 && (
                  <div className="replies-list">
                    {p.replies.map((r) => (
                      <div key={r.id} className="reply-item">
                        <span className="reply-author">{r.author}</span>
                        <span>{r.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                {openId === p.id && (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendReply(p.id);
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Reply…"
                      enterKeyHint="send"
                      value={drafts[p.id] || ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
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
