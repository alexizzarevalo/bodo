import React, { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "cn";
import type { NeedsYouItem } from "../../shared/types";
import { errorText, replyToPost, resolvePost, t3Action } from "../api";
import { useShiftGuard } from "../hooks";
import { timeAgo } from "../utils";
import { Markdown } from "./Markdown";
import { ReplyForm, ReplyList } from "./ReplyForm";
import { SectionHeading } from "./SectionHeading";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";

interface NeedsYouProps {
  items: NeedsYouItem[];
  multiHost: boolean;
  onRefresh: () => void;
  defer: (id: string, label: string, run: () => Promise<void>) => void;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function NeedsYou({ items, multiHost, onRefresh, defer }: NeedsYouProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});

  const guard = useShiftGuard(
    items.map((i) => `${i.id}:${i.kind === "post" ? i.replies.length : 0}`)
  );

  if (items.length === 0) return null;

  /** One-tap actions: gone at once, sent after the undo window. */
  function act(e: React.MouseEvent, item: NeedsYouItem, label: string, run: () => Promise<void>) {
    // detail is 0 for keyboard clicks, which target a known item
    if (e.detail > 0 && guard.justShifted()) return;
    guard.expect();
    defer(item.id, label, run);
  }

  function answer(item: NeedsYouItem, choice: string): Promise<void> {
    if (item.kind === "post") return replyToPost(item.postId, choice, true);
    if (item.kind === "t3-question") {
      return t3Action(
        {
          host: item.host,
          action: "signal",
          runId: item.runId,
          waitName: item.waitName,
          value: { choice },
        },
        "Failed to answer workflow"
      ).then(() => undefined);
    }
    return t3Action(
      { host: item.host, action: "send", threadId: item.threadId, message: choice },
      "Failed to send message to T3"
    ).then(() => undefined);
  }

  async function sendDraft(item: NeedsYouItem) {
    const text = (drafts[item.id] || "").trim();
    if (!text) return;
    setBusy((b) => ({ ...b, [item.id]: true }));
    setErrors((e) => ({ ...e, [item.id]: "" }));
    try {
      await answer(item, text);
      setDrafts((d) => ({ ...d, [item.id]: "" }));
      if (item.kind !== "post") {
        setNotices((n) => ({ ...n, [item.id]: "Sent. Waiting for T3 to sync…" }));
      }
      guard.expect();
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [item.id]: errorText(err) }));
    } finally {
      setBusy((b) => ({ ...b, [item.id]: false }));
    }
  }

  return (
    <section className="mb-8">
      <SectionHeading count={items.length}>Needs you</SectionHeading>
      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const isBlocked = item.state === "blocked";
          const isT3Approval = item.kind === "t3-request" && item.requestKind !== "waiting";
          const choices =
            item.kind === "post" || item.kind === "t3-question" ? item.choices : [];
          const context = [
            item.repo,
            item.actor,
            multiHost ? item.host : null,
            isT3Approval ? item.requestKind.replace(/[-_]/g, " ") : null,
          ].filter(Boolean);
          const showTitle =
            item.title && item.title !== item.repo && item.title !== item.actor;

          return (
            <div
              key={item.id}
              data-nav-item=""
              tabIndex={-1}
              className={cn(
                "flex scroll-my-4 flex-col gap-2 rounded-2xl p-3.5 text-left ring-1 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isBlocked
                  ? "bg-(--status-danger-surface) ring-(--status-danger-ring)"
                  : "bg-(--status-warn-surface) ring-(--status-warn-ring)"
              )}
            >
              <div className="flex min-h-7 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <StatusDot
                    tone={isBlocked ? "danger" : "warn"}
                    label={isBlocked ? "Blocked" : "Needs you"}
                  />
                  <span className="truncate">{context.join(" · ")}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.kind !== "post" && item.t3Url && (
                    <Button
                      variant={isT3Approval ? "default" : "ghost"}
                      size="xs"
                      data-toggle={isT3Approval ? "" : undefined}
                      render={<a href={item.t3Url} target="_blank" rel="noreferrer" />}
                    >
                      {isT3Approval ? "Review in T3" : "Open T3"}
                      <ArrowUpRight data-icon="inline-end" className="size-3.5" />
                    </Button>
                  )}
                  {item.kind === "post" && (
                    <Button
                      variant="ghost"
                      size="xs"
                      data-done=""
                      className="text-muted-foreground"
                      disabled={busy[item.id]}
                      onClick={(e) =>
                        act(e, item, "Marked done", () => resolvePost(item.postId))
                      }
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
              {isT3Approval ? (
                <pre className="rounded-lg bg-foreground/5 px-2.5 py-2 font-mono text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-foreground">
                  {item.message}
                </pre>
              ) : (
                <Markdown
                  text={item.message}
                  className="text-sm leading-relaxed text-foreground text-pretty"
                />
              )}

              {item.kind === "post" && (
                <ReplyList replies={item.replies}>
                  {(message) => <Markdown text={message} />}
                </ReplyList>
              )}

              {choices.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {choices.map((c, i) => (
                    <Button
                      key={c}
                      variant="outline"
                      size="sm"
                      data-choice=""
                      className="h-auto min-h-8 max-w-full bg-background/90 py-1 text-left whitespace-normal dark:bg-card/80"
                      disabled={busy[item.id]}
                      onClick={(e) =>
                        act(e, item, `Answered “${truncate(c, 32)}”`, () => answer(item, c))
                      }
                    >
                      {i < 9 && (
                        <Kbd aria-hidden="true" className="-ml-1 h-4.5 min-w-4.5 pointer-coarse:hidden">
                          {i + 1}
                        </Kbd>
                      )}
                      {c}
                    </Button>
                  ))}
                </div>
              )}

              {!isT3Approval && (
                <ReplyForm
                  label={`Reply to ${item.actor}`}
                  placeholder={choices.length > 0 ? "Or type another reply…" : "Reply…"}
                  className="bg-background/90 dark:bg-card/80"
                  value={drafts[item.id] || ""}
                  onChange={(v) => setDrafts((d) => ({ ...d, [item.id]: v }))}
                  onSend={() => void sendDraft(item)}
                  busy={busy[item.id]}
                  error={errors[item.id]}
                  notice={notices[item.id]}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
