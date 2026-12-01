import React, { useMemo, useState } from "react";
import { Check, CircleDashed, CornerDownRight, MessageSquare, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import type { Post } from "../../shared/types";
import { errorText, nudge, replyToPost } from "../api";
import { ago, dayLabel } from "../utils";
import { useAnimateLayout } from "./BoardMotion";
import { ClampedMarkdown, Markdown } from "./Markdown";
import { ReplyForm } from "./ReplyForm";
import { Button } from "./ui/button";
// The bare panel opens at full size; BoardMotion animates what that moves
import { CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { Collapsible, CollapsibleTrigger } from "./ui/collapsible";

interface StreamSectionProps {
  posts: Post[];
  multiHost: boolean;
  repoFilter: string | null;
  onRefresh: () => void;
}

const PAGE = 10;

/** Long enough for a working agent to check in. After a day, sending it on would only confuse. */
function notPickedUp(p: Post): boolean {
  if (p.pickup !== "waiting" || p.nudgedAt || !p.resolvedAt) return false;
  const minutes = (Date.now() - Date.parse(p.resolvedAt)) / 60_000;
  return (minutes >= 15 || p.deliveryFailed === true) && minutes < 24 * 60;
}

function postState(p: Post) {
  if (p.state === "done") return { Icon: Check, label: "Done", color: "text-success" };
  if (p.state === "working") {
    return { Icon: CircleDashed, label: "Started", color: "text-muted-foreground" };
  }
  if (p.state === "note") {
    return { Icon: MessageSquare, label: "Note", color: "text-muted-foreground" };
  }
  if (p.resolvedAt) {
    if (notPickedUp(p)) return { Icon: TriangleAlert, label: "Not picked up", color: "text-warning" };
    const label =
      p.pickup === "picked-up"
        ? "Picked up"
        : p.pickup && p.nudgedAt
          ? "Delivered"
          : p.replies.length > 0
            ? "Answered"
            : "Closed";
    return { Icon: Check, label, color: p.pickup === "picked-up" ? "text-muted-foreground" : "text-warning" };
  }
  return p.state === "blocked"
    ? { Icon: TriangleAlert, label: "Blocked", color: "text-destructive" }
    : { Icon: TriangleAlert, label: "Needs you", color: "text-warning" };
}

export function StreamSection({ posts, multiHost, repoFilter, onRefresh }: StreamSectionProps) {
  const animateLayout = useAnimateLayout();
  const [openId, setOpenId] = useState<string | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Nudged rows stay put, rather than leaving as you tap. */
  const [nudged, setNudged] = useState<string[]>([]);
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Your answer went nowhere yet, so it stays in sight however old the question is
  const stuck = posts.filter((p) => notPickedUp(p) || (p.pickup === "waiting" && nudged.includes(p.id)));
  const stuckIds = stuck.map((p) => p.id).join();

  const days = useMemo(() => {
    const out: Array<{ label: string; posts: Post[] }> = [];
    for (const p of posts.filter((p) => !stuckIds.includes(p.id)).slice(0, visible)) {
      const label = dayLabel(p.createdAt);
      const last = out.at(-1);
      if (last?.label === label) last.posts.push(p);
      else out.push({ label, posts: [p] });
    }
    return out;
  }, [posts, visible, stuckIds]);

  async function sendReply({ id: postId, state }: Post) {
    const text = (drafts[postId] || "").trim();
    if (!text) return;
    setBusyId(postId);
    setErrors((e) => ({ ...e, [postId]: "" }));
    try {
      // Whatever you add to a question is an answer its agent should get
      await replyToPost(postId, text, state === "needs-you" || state === "blocked");
      setDrafts((d) => ({ ...d, [postId]: "" }));
      setOpenId(null);
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [postId]: errorText(err) }));
    } finally {
      setBusyId(null);
    }
  }

  async function sendNudge(postId: string) {
    setNudgingId(postId);
    setErrors((e) => ({ ...e, [`nudge:${postId}`]: "" }));
    try {
      await nudge(postId);
      setNudged((ids) => [...ids, postId]);
      onRefresh();
    } catch (err) {
      setErrors((e) => ({ ...e, [`nudge:${postId}`]: errorText(err) }));
    } finally {
      setNudgingId(null);
    }
  }

  function renderPost(p: Post) {
    const { Icon, label, color } = postState(p);
    const meta = [
      !repoFilter ? p.repo : null,
      p.agent,
      p.to ? `for ${p.to}` : null,
      p.branch && p.branch !== "main" && p.branch !== "master" ? p.branch : null,
      multiHost ? p.host : null,
      ago(p.createdAt),
    ].filter(Boolean);

    return (
      <Collapsible
        key={p.id}
        data-motion={`p:${p.id}`}
        data-nav-item=""
        tabIndex={-1}
        open={openId === p.id}
        onOpenChange={(next) => animateLayout(() => setOpenId(next ? p.id : null))}
        className="group/post relative grid scroll-my-4 grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-3 outline-none before:pointer-events-none before:absolute before:-inset-x-3 before:inset-y-0 before:rounded-lg before:ring-ring focus-visible:before:ring-2"
      >
        <Icon aria-hidden="true" className={cn("mt-[3px] size-4 justify-self-center", color)} />
        <div className="min-w-0">
          <ClampedMarkdown
            text={p.message}
            details={p.details}
            label={`from ${p.agent}`}
            className="text-[15px] leading-normal text-foreground text-pretty"
          />
          {p.replies.map((r) => (
            <div key={r.id} className="mt-1.5 flex gap-1.5 text-[15px] leading-normal">
              <CornerDownRight
                aria-hidden="true"
                className="mt-1 size-3.5 shrink-0 text-muted-foreground"
              />
              <span className="shrink-0 text-muted-foreground">{r.author}</span>
              <Markdown text={r.message} className="min-w-0" />
            </div>
          ))}
          <div className="mt-1 flex min-h-6 items-center justify-between gap-3 text-[13px] text-muted-foreground">
            <span className="min-w-0 wrap-anywhere">
              <span className={cn("font-medium", p.state !== "working" && p.state !== "note" && color)}>
                {label}
              </span>
              {" · "}
              {meta.join(" · ")}
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <CollapsibleTrigger
                data-toggle=""
                className="relative shrink-0 rounded-sm font-medium transition-[color,opacity] outline-none after:absolute after:-inset-x-2 after:-inset-y-1.5 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 data-open:opacity-100 pointer-coarse:after:-inset-y-3 pointer-fine:opacity-0 pointer-fine:group-focus-within/post:opacity-100 pointer-fine:group-hover/post:opacity-100 pointer-fine:group-focus/post:opacity-100"
              >
                Reply
                <span className="sr-only"> to {p.agent}</span>
              </CollapsibleTrigger>
              {p.canNudge && notPickedUp(p) && (
                <Button
                  variant="outline"
                  size="xs"
                  className="-my-0.5 text-foreground"
                  disabled={nudgingId === p.id}
                  onClick={() => void sendNudge(p.id)}
                >
                  Nudge
                  <span className="sr-only"> {p.agent}</span>
                </Button>
              )}
            </span>
          </div>
          {errors[`nudge:${p.id}`] && (
            <p role="alert" className="text-[13px] text-destructive">
              {errors[`nudge:${p.id}`]}
            </p>
          )}
          {openId === p.id && (
            <CollapsiblePanel>
              <div className="p-1 pt-2">
                <ReplyForm
                  label={`Reply to ${p.agent}`}
                  placeholder={`Reply to ${p.agent}…`}
                  value={drafts[p.id] || ""}
                  onChange={(v) => setDrafts((d) => ({ ...d, [p.id]: v }))}
                  onSend={() => void sendReply(p)}
                  busy={busyId === p.id}
                  error={errors[p.id]}
                />
              </div>
            </CollapsiblePanel>
          )}
        </div>
      </Collapsible>
    );
  }

  return (
    <section className="mb-8">
      {posts.length === 0 ? (
        <p data-motion="no-updates" className="text-[15px] text-muted-foreground">
          {repoFilter ? `No updates for ${repoFilter} yet.` : "No updates yet."}
        </p>
      ) : (
        <>
          {stuck.map(renderPost)}
          {days.map((day) => (
            <div key={day.label}>
              {day.label !== "Today" && (
                <h3 data-motion={`d:${day.label}`} className="mt-5 mb-1 text-[13px] font-medium text-muted-foreground">
                  {day.label}
                </h3>
              )}
              {day.posts.map(renderPost)}
            </div>
          ))}
          {posts.length - stuck.length > visible && (
            <Button
              variant="ghost"
              size="sm"
              data-motion="more-updates"
              className="mt-2 -ml-2.5 text-muted-foreground"
              onClick={() => animateLayout(() => setVisible((v) => v + 20))}
            >
              Show older updates
            </Button>
          )}
        </>
      )}
    </section>
  );
}
