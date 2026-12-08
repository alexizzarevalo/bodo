import React, { useEffect, useState } from "react";
import { AlarmClock, ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { NeedsYouItem } from "../../shared/types";
import { resolvePost } from "../api";
import { readStored, writeStored } from "../utils";
import { useAnimateLayout } from "./BoardMotion";
import { AgentIcon, ProjectIcon, withIcon } from "./Icons";
import { ClampedMarkdown, Markdown, plainText } from "./Markdown";
import { Button } from "./ui/button";
import { CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { Collapsible, CollapsibleTrigger } from "./ui/collapsible";

type PostItem = Extract<NeedsYouItem, { kind: "post" }>;

interface SnoozedSectionProps {
  items: NeedsYouItem[];
  repoFilter: string | null;
  defer: (id: string, label: string, run: () => Promise<void>) => void;
  /** Moves happen at once, no undo window. */
  onMove: (postId: string, to: "snoozed" | "needs-you" | "todo", minutes?: number) => void;
}

const OPEN_KEY = "bodo:snoozed-open";

/** "in 42m", "in 1h 5m", "any moment". */
function backIn(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) - Date.now() : NaN;
  if (!Number.isFinite(ms) || ms <= 30_000) return "back any moment";
  const mins = Math.ceil(ms / 60_000);
  if (mins < 60) return `back in ${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `back in ${h}h${m ? ` ${m}m` : ""}`;
}

export function SnoozedSection({ items, repoFilter, defer, onMove }: SnoozedSectionProps) {
  const animateLayout = useAnimateLayout();
  const [open, setOpen] = useState(() => readStored(OPEN_KEY) === "1");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // Keep "back in …" honest while the list is open
  useEffect(() => {
    if (!open || items.length === 0) return;
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, [open, items.length]);

  const posts = items.filter((i): i is PostItem => i.kind === "post");
  if (posts.length === 0) return null;

  const toggleOpen = (next: boolean) => {
    writeStored(OPEN_KEY, next ? "1" : "0");
    animateLayout(() => setOpen(next));
  };

  return (
    <section className="mb-8" aria-labelledby="snoozed-questions">
      <Collapsible open={open} onOpenChange={toggleOpen}>
        <CollapsibleTrigger className="mb-2 flex w-full items-center gap-1.5 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <h2
            id="snoozed-questions"
            data-motion="h:snoozed-questions"
            className="text-[13px] font-medium text-muted-foreground"
          >
            Snoozed questions
          </h2>
          <span className="rounded-full bg-muted px-1.5 font-mono text-[11px] leading-[18px] text-muted-foreground tabular-nums">
            {posts.length}
          </span>
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-(--duration-state)",
              open && "rotate-90"
            )}
          />
        </CollapsibleTrigger>

        {open && (
        <CollapsiblePanel>
          <div className="overflow-hidden rounded-2xl bg-card shadow-(--elevation-card)">
            {posts.map((p, idx) => {
              const isExpanded = expandedId === p.id;
              const key = `snz:${p.postId}`;
              return (
                <div key={p.id} data-motion={`snoozed:${p.postId}`} className="relative">
                  {idx > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none ml-11 h-(--border-hairline) bg-border/75"
                    />
                  )}
                  <Collapsible
                    open={isExpanded}
                    onOpenChange={(next) => animateLayout(() => setExpandedId(next ? p.id : null))}
                    className="bg-card"
                  >
                    <div className="relative grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5 px-3.5 py-3">
                      <AlarmClock aria-hidden="true" className="mt-[3px] size-4 text-muted-foreground" />
                      <CollapsibleTrigger className="min-w-0 text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                        <span
                          className={cn(
                            "block text-[15px] leading-[22px] font-medium text-foreground",
                            isExpanded ? "wrap-anywhere" : "truncate"
                          )}
                        >
                          {plainText(p.message)}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
                          {!repoFilter && p.repo && withIcon(<ProjectIcon name={p.repo} />, p.repo)}
                          {withIcon(<AgentIcon agent={p.actor} provider={p.provider} />, p.actor)}
                          {p.choices.length > 0 && <span>· {p.choices.length} options</span>}
                        </span>
                      </CollapsibleTrigger>
                      <span className="flex select-none items-center gap-1.5 font-mono text-[12px] leading-[22px] text-muted-foreground tabular-nums">
                        {backIn(p.snoozedUntil)}
                        <ChevronRight
                          aria-hidden="true"
                          className={cn(
                            "size-4 shrink-0 transition-transform duration-(--duration-state)",
                            isExpanded && "rotate-90"
                          )}
                        />
                      </span>
                    </div>

                    {isExpanded && (
                    <CollapsiblePanel>
                      <div className="flex flex-col gap-3 pt-1 pr-4 pb-3 pl-11">
                        {p.details ? (
                          <ClampedMarkdown
                            text={p.message}
                            details={p.details}
                            open
                            className="text-[15px] leading-normal text-foreground text-pretty"
                          />
                        ) : (
                          <Markdown
                            text={p.message}
                            className="text-[15px] leading-normal text-foreground text-pretty"
                          />
                        )}
                        {p.choices.length > 0 && (
                          <ul className="flex flex-wrap gap-1.5">
                            {p.choices.map((c) => (
                              <li
                                key={c}
                                className="rounded-lg bg-muted px-2 py-1 text-[13px] text-muted-foreground"
                              >
                                {c}
                                {c === p.recommended && " ★"}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => onMove(p.postId, "needs-you")}
                          >
                            Ask me now
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              const left = p.snoozedUntil ? Math.max(0, Date.parse(p.snoozedUntil) - Date.now()) : 0;
                              onMove(p.postId, "snoozed", Math.round(left / 60_000) + 60);
                            }}
                          >
                            +1h
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => onMove(p.postId, "todo")}
                          >
                            Move to tasks
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="text-muted-foreground"
                            onClick={() => defer(key, "Dismissed", () => resolvePost(p.postId))}
                          >
                            Dismiss
                          </Button>
                        </div>
                      </div>
                    </CollapsiblePanel>
                    )}
                  </Collapsible>
                </div>
              );
            })}
          </div>
        </CollapsiblePanel>
        )}
      </Collapsible>
    </section>
  );
}
