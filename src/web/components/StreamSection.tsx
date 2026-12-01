import React, { useState } from "react";
import type { Post } from "../../shared/types";
import { InlineReplyForm } from "../ui/Field";
import { Row } from "../ui/Row";
import { Section } from "../ui/Section";
import { parseErrorResponse, timeAgo } from "../utils";

interface StreamSectionProps {
  posts: Post[];
  multiHost: boolean;
  repoFilter: string | null;
  onRefresh: () => void;
}

export function StreamSection({ posts, multiHost, repoFilter, onRefresh }: StreamSectionProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function sendReply(postId: string) {
    const text = (drafts[postId] || "").trim();
    if (!text) return;
    setBusyId(postId);
    setErrors((e) => ({ ...e, [postId]: "" }));
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, author: "you", source: "human" }),
      });
      if (!res.ok) throw new Error(await parseErrorResponse(res, "Could not send reply"));
      setDrafts((d) => ({ ...d, [postId]: "" }));
      setOpenId(null);
      onRefresh();
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [postId]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Section
      title="Recent"
      isEmpty={posts.length === 0}
      emptyText={repoFilter ? `No updates for ${repoFilter} yet.` : "No updates yet."}
    >
      <div className="list">
        {posts.map((p) => {
          const subject = p.repo || p.agent;
          const context = [
            p.repo ? p.agent : null,
            p.to ? `→ @${p.to}` : null,
            p.branch && p.branch !== "main" && p.branch !== "master" ? p.branch : null,
            multiHost ? p.host : null,
          ]
            .filter(Boolean)
            .join(" · ");

          return (
            <Row
              key={p.id}
              title={subject}
              context={context || undefined}
              time={timeAgo(p.createdAt)}
              body={p.message}
              expandable
              expanded={openId === p.id}
              onToggle={() => setOpenId((cur) => (cur === p.id ? null : p.id))}
              afterHeader={
                p.replies.length > 0 ? (
                  <div className="replies-list">
                    {p.replies.map((r) => (
                      <div key={r.id} className="reply-item">
                        <span className="reply-author">{r.author}</span>
                        <span>{r.message}</span>
                      </div>
                    ))}
                  </div>
                ) : undefined
              }
            >
              <InlineReplyForm
                value={drafts[p.id] || ""}
                onChange={(v) => setDrafts((d) => ({ ...d, [p.id]: v }))}
                onSubmit={() => void sendReply(p.id)}
                ariaLabel={`Reply to ${subject}`}
                placeholder="Reply…"
                busy={busyId === p.id}
                error={errors[p.id]}
                autoFocusDesktop
              />
            </Row>
          );
        })}
      </div>
    </Section>
  );
}
