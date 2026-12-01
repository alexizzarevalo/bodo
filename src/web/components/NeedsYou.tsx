import React, { useState } from "react";
import type { NeedsYouItem } from "../../shared/types";
import { Button, LinkButton } from "../ui/Button";
import { InlineReplyForm } from "../ui/Field";
import { Section } from "../ui/Section";
import { StatusDot } from "../ui/StatusDot";
import { parseErrorResponse, timeAgo } from "../utils";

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
    <Section title="Needs you">
      <div className="attention-list">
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
            item.title &&
            item.title !== item.repo &&
            item.title !== item.actor;

          const isT3Approval =
            item.kind === "t3-request" && item.requestKind !== "waiting";

          const choices =
            item.kind === "post" || item.kind === "t3-question" ? item.choices : [];

          return (
            <div key={item.id} className={`attention-card ${isBlocked ? "blocked" : ""}`}>
              <div className="attention-head">
                <div className="attention-meta">
                  <StatusDot tone={isBlocked ? "danger" : "warn"} />
                  <span>{contextParts.join(" · ")}</span>
                </div>
                <div className="attention-actions">
                  {item.kind !== "post" && item.t3Url && (
                    <LinkButton
                      href={item.t3Url}
                      target="_blank"
                      rel="noreferrer"
                      variant={isT3Approval ? "primary" : "ghost"}
                      size="sm"
                    >
                      Open T3 ↗
                    </LinkButton>
                  )}
                  {item.kind === "post" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleResolvePost(item.postId, item.id)}
                    >
                      Done
                    </Button>
                  )}
                  <span className="time">{timeAgo(item.createdAt)}</span>
                </div>
              </div>

              {showTitle && <p className="attention-title">{item.title}</p>}
              <p className={`attention-message ${showTitle ? "subtle" : ""}`}>
                {item.message}
              </p>

              {item.kind === "post" && item.replies.length > 0 && (
                <div className="replies-list in-card">
                  {item.replies.map((r) => (
                    <div key={r.id} className="reply-item">
                      <span className="reply-author">{r.author}</span>
                      <span>{r.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {choices.length > 0 && (
                <div className="choices-row">
                  {choices.map((c) => (
                    <Button
                      key={c}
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
                <InlineReplyForm
                  value={drafts[item.id] || ""}
                  onChange={(v) => setDrafts((d) => ({ ...d, [item.id]: v }))}
                  onSubmit={() => {
                    if (item.kind === "post") void handlePostReply(item);
                    else if (item.kind === "t3-request") void handleT3Send(item);
                    else void handleWorkflowSignal(item, drafts[item.id] || "");
                  }}
                  ariaLabel={`Reply to ${item.actor}`}
                  placeholder={choices.length > 0 ? "Or type another reply…" : "Reply…"}
                  busy={isBusy}
                  error={errors[item.id]}
                />
              )}

              {isT3Approval && errors[item.id] && (
                <div className="error-text" role="alert">
                  {errors[item.id]}
                </div>
              )}
              {sentNotice[item.id] && (
                <div className="success-text">{sentNotice[item.id]}</div>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}
