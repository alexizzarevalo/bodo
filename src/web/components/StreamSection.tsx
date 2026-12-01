import React, { useState } from "react";
import { Check, Circle, CircleDashed, Reply } from "lucide-react";
import type { Post } from "../../shared/types";
import { errorText, replyToPost } from "../api";
import { timeAgo } from "../utils";
import { ClampedMarkdown, Markdown } from "./Markdown";
import { ReplyForm, ReplyList } from "./ReplyForm";
import { SectionHeading } from "./SectionHeading";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

interface StreamSectionProps {
  posts: Post[];
  multiHost: boolean;
  repoFilter: string | null;
  onRefresh: () => void;
}

function PostState({ post }: { post: Post }) {
  const [Icon, label, color] =
    post.state === "done"
      ? ([Check, "Done", "text-(--status-live)"] as const)
      : post.state === "working"
        ? ([CircleDashed, "Progress", "text-muted-foreground"] as const)
        : post.state === "note"
          ? ([Circle, "Note", "text-muted-foreground"] as const)
          : post.resolvedAt
            ? ([Check, post.state === "blocked" ? "Unblocked" : "Answered", "text-(--status-warn)"] as const)
            : post.state === "blocked"
              ? ([Circle, "Blocked", "text-(--status-danger)"] as const)
              : ([Circle, "Needs you", "text-(--status-warn)"] as const);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${color}`}>
      <Icon aria-hidden="true" className="size-3" strokeWidth={2.25} />
      {label}
    </span>
  );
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
      await replyToPost(postId, text);
      setDrafts((d) => ({ ...d, [postId]: "" }));
      setOpenId(null);
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [postId]: errorText(err) }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mb-8">
      <SectionHeading>Recent</SectionHeading>

      {posts.length === 0 ? (
        <p className="py-1 text-[13px] text-muted-foreground">
          {repoFilter ? `No updates for ${repoFilter} yet.` : "No updates yet."}
        </p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {posts.map((p) => {
            const isOpen = openId === p.id;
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
              <Collapsible
                key={p.id}
                data-nav-item=""
                tabIndex={-1}
                open={isOpen}
                onOpenChange={(next) => setOpenId(next ? p.id : null)}
                className="relative scroll-my-4 py-2.5 outline-none before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:rounded-md before:ring-ring focus-visible:before:ring-2"
              >
                <div className="flex min-h-7 items-center justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-x-2">
                    <span className="shrink-0 text-sm font-medium text-foreground">{subject}</span>
                    <span className="truncate text-xs text-muted-foreground">{context}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <PostState post={p} />
                    <span className="min-w-7 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                      {timeAgo(p.createdAt)}
                    </span>
                    <CollapsibleTrigger
                      data-toggle=""
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="-mr-1.5 text-muted-foreground"
                        />
                      }
                    >
                      <Reply aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">Reply to {subject}</span>
                    </CollapsibleTrigger>
                  </div>
                </div>
                <ClampedMarkdown
                  text={p.message}
                  className="max-w-[65ch] text-[13px] leading-normal text-muted-foreground text-pretty"
                />
                <ReplyList replies={p.replies} className="mt-2">
                  {(message) => <Markdown text={message} />}
                </ReplyList>
                <CollapsibleContent>
                  <div className="p-1 pt-2.5">
                    <ReplyForm
                      label={`Reply to ${subject}`}
                      placeholder="Reply…"
                      value={drafts[p.id] || ""}
                      onChange={(v) => setDrafts((d) => ({ ...d, [p.id]: v }))}
                      onSend={() => void sendReply(p.id)}
                      busy={busyId === p.id}
                      error={errors[p.id]}
                    />
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
      )}
    </section>
  );
}
