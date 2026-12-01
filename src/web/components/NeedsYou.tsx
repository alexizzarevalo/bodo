import React, { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import type { NeedsYouItem } from "../../shared/types";
import { parseErrorResponse, timeAgo } from "../utils";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface NeedsYouProps {
  items: NeedsYouItem[];
  multiHost: boolean;
  onRefresh: () => void;
}

export function NeedsYou({ items, multiHost, onRefresh }: NeedsYouProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sentNotice, setSentNotice] = useState<Record<string, string>>({});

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
      if (!res.ok) throw new Error(await parseErrorResponse(res, "Could not send reply"));
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [item.id]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolvePost(postId: string, itemId: string) {
    setBusyId(itemId);
    setErrors((e) => ({ ...e, [itemId]: "" }));
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/resolve`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await parseErrorResponse(res, "Could not mark done"));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [itemId]: err instanceof Error ? err.message : String(err),
      }));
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
      setSentNotice((s) => ({ ...s, [item.id]: "Sent — syncing with T3…" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [item.id]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleWorkflowSignal(
    item: Extract<NeedsYouItem, { kind: "t3-question" }>,
    choice: string
  ) {
    const clean = choice.trim();
    if (!clean) return;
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
          value: { choice: clean },
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Failed to answer workflow");
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      setSentNotice((s) => ({ ...s, [item.id]: "Answer sent — syncing…" }));
      onRefresh();
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [item.id]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase tabular-nums">
        Needs you
      </h2>
      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const isBlocked = item.state === "blocked";
          const isBusy = busyId === item.id;
          const contextParts = [
            item.repo,
            item.actor,
            multiHost ? item.host : null,
            item.kind === "t3-request" && item.requestKind !== "waiting"
              ? item.requestKind
              : null,
          ].filter(Boolean);

          const showTitle =
            item.title && item.title !== item.repo && item.title !== item.actor;

          const isT3Approval =
            item.kind === "t3-request" && item.requestKind !== "waiting";

          const choices =
            item.kind === "post" || item.kind === "t3-question" ? item.choices : [];

          const draft = drafts[item.id] || "";

          return (
            <div
              key={item.id}
              className={cn(
                "flex flex-col gap-2.5 rounded-2xl p-3.5 text-left ring-1",
                isBlocked
                  ? "bg-(--status-danger-surface) ring-(--status-danger-ring)"
                  : "bg-(--status-warn-surface) ring-(--status-warn-ring)"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <StatusDot tone={isBlocked ? "danger" : "warn"} />
                  <span className="truncate">{contextParts.join(" · ")}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.kind !== "post" && item.t3Url && (
                    <Button
                      variant={isT3Approval ? "default" : "ghost"}
                      size="xs"
                      render={<a href={item.t3Url} target="_blank" rel="noreferrer" />}
                    >
                      Open T3
                      <ArrowUpRight data-icon="inline-end" className="size-3.5" />
                    </Button>
                  )}
                  {item.kind === "post" && (
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={isBusy}
                      onClick={() => void handleResolvePost(item.postId, item.id)}
                    >
                      Done
                    </Button>
                  )}
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {timeAgo(item.createdAt)}
                  </span>
                </div>
              </div>

              {showTitle && (
                <p className="text-sm leading-snug font-semibold text-foreground text-balance">
                  {item.title}
                </p>
              )}
              <p
                className={cn(
                  "text-sm leading-relaxed whitespace-pre-wrap wrap-break-word text-pretty",
                  showTitle ? "text-muted-foreground" : "text-foreground"
                )}
              >
                {item.message}
              </p>

              {item.kind === "post" && item.replies.length > 0 && (
                <div className="flex flex-col gap-1 border-l-2 border-border pl-3">
                  {item.replies.map((r) => (
                    <div key={r.id} className="text-[13px] text-muted-foreground">
                      <span className="mr-1.5 font-medium text-foreground">{r.author}</span>
                      <span>{r.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {choices.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {choices.map((c) => (
                    <Button
                      key={c}
                      variant="outline"
                      size="sm"
                      className="bg-background/90 dark:bg-card/80"
                      disabled={isBusy}
                      onClick={() =>
                        item.kind === "post"
                          ? void handlePostReply(item, c)
                          : item.kind === "t3-question"
                            ? void handleWorkflowSignal(item, c)
                            : undefined
                      }
                    >
                      {c}
                    </Button>
                  ))}
                </div>
              )}

              {!isT3Approval && (
                <form
                  className="flex items-center gap-2 pt-0.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!draft.trim() || isBusy) return;
                    if (item.kind === "post") void handlePostReply(item);
                    else if (item.kind === "t3-request") void handleT3Send(item);
                    else void handleWorkflowSignal(item, draft);
                  }}
                >
                  <Input
                    aria-label={`Reply to ${item.actor}`}
                    enterKeyHint="send"
                    placeholder={choices.length > 0 ? "Or type another reply…" : "Reply…"}
                    className="bg-background/90 dark:bg-card/80"
                    value={draft}
                    onChange={(e) => setDrafts((d) => ({ ...d, [item.id]: e.target.value }))}
                    disabled={isBusy}
                  />
                  <Button
                    type="submit"
                    data-pending={isBusy || undefined}
                    disabled={isBusy || !draft.trim()}
                  >
                    <span data-show="idle">Send</span>
                    <span data-show="pending">Sending</span>
                  </Button>
                </form>
              )}

              {errors[item.id] && (
                <p className="text-xs text-destructive" role="alert">
                  {errors[item.id]}
                </p>
              )}
              {sentNotice[item.id] && (
                <p className="text-xs text-(--status-live)">{sentNotice[item.id]}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
