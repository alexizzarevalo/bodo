import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { Post } from "../../shared/types";
import { parseErrorResponse, timeAgo } from "../utils";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Input } from "./ui/input";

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
    <section className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase tabular-nums">
        Recent
      </h2>

      {posts.length === 0 ? (
        <p className="py-1 text-[13px] text-muted-foreground">
          {repoFilter ? `No updates for ${repoFilter} yet.` : "No updates yet."}
        </p>
      ) : (
        <div className="border-t border-border">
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
            const draft = drafts[p.id] || "";

            return (
              <Collapsible
                key={p.id}
                open={isOpen}
                onOpenChange={(next) => setOpenId(next ? p.id : null)}
                className="border-b border-border"
              >
                <CollapsibleTrigger className="flex w-full flex-col gap-1 rounded-md py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                  <div className="flex w-full items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-medium text-foreground">{subject}</span>
                      {context && (
                        <span className="text-xs text-muted-foreground">{context}</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {timeAgo(p.createdAt)}
                      </span>
                      <ChevronRight
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 text-muted-foreground transition-transform duration-(--duration-state)",
                          isOpen && "rotate-90"
                        )}
                      />
                    </div>
                  </div>
                  <p className="max-w-[65ch] text-[13px] whitespace-pre-wrap wrap-break-word text-muted-foreground text-pretty">
                    {p.message}
                  </p>
                </CollapsibleTrigger>

                {p.replies.length > 0 && (
                  <div className="mb-3 flex flex-col gap-1 border-l-2 border-border pl-3">
                    {p.replies.map((r) => (
                      <div key={r.id} className="text-[13px] text-muted-foreground">
                        <span className="mr-1.5 font-medium text-foreground">{r.author}</span>
                        <span>{r.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <CollapsibleContent>
                  <div className="pb-3">
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!draft.trim() || busyId === p.id) return;
                        void sendReply(p.id);
                      }}
                    >
                      <Input
                        aria-label={`Reply to ${subject}`}
                        enterKeyHint="send"
                        placeholder="Reply…"
                        value={draft}
                        onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                        disabled={busyId === p.id}
                      />
                      <Button
                        type="submit"
                        data-pending={busyId === p.id || undefined}
                        disabled={busyId === p.id || !draft.trim()}
                      >
                        <span data-show="idle">Send</span>
                        <span data-show="pending">Sending</span>
                      </Button>
                    </form>
                    {errors[p.id] && (
                      <p className="mt-1.5 text-xs text-destructive" role="alert">
                        {errors[p.id]}
                      </p>
                    )}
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
