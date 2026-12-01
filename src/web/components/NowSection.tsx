import React, { useState } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { AgentPresence, T3Thread } from "../../shared/types";
import { isActiveT3Status, timeAgo } from "../utils";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Input } from "./ui/input";

interface NowSectionProps {
  t3Threads: T3Thread[];
  agents: AgentPresence[];
  multiHost: boolean;
  repoFilter: string | null;
  onRefresh: () => void;
}

interface ThreadDetail {
  loading: boolean;
  messages: Array<{ role: string; text: string }>;
  error?: string;
}

function extractMessagesFromShow(output: unknown): Array<{ role: string; text: string }> {
  if (!output || typeof output !== "object") return [];
  const obj = output as Record<string, unknown>;
  const rawList = Array.isArray(obj.messages)
    ? obj.messages
    : Array.isArray(obj.latestMessages)
      ? obj.latestMessages
      : [];
  return rawList
    .map((m) => {
      if (!m || typeof m !== "object") return null;
      const item = m as Record<string, unknown>;
      const text = String(item.text || item.content || item.message || "").trim();
      if (!text) return null;
      return { role: String(item.role || "message"), text: text.slice(0, 600) };
    })
    .filter((x): x is { role: string; text: string } => Boolean(x))
    .slice(-5);
}

export function NowSection({
  t3Threads,
  agents,
  multiHost,
  repoFilter,
  onRefresh,
}: NowSectionProps) {
  const [recentOpen, setRecentOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, ThreadDetail>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendError, setSendError] = useState<Record<string, string>>({});
  const [sendNotice, setSendNotice] = useState<Record<string, string>>({});

  const topLevelThreads = t3Threads.filter((t) => !t.isSubagent);
  const liveThreads = topLevelThreads.filter(
    (t) => isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0
  );
  const recentThreads = topLevelThreads
    .filter((t) => !isActiveT3Status(t.runStatus) && t.pendingRequests.length === 0)
    .slice(0, 6);

  async function loadThreadMessages(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    setDetails((d) => ({
      ...d,
      [key]: { loading: true, messages: d[key]?.messages || [] },
    }));
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ host: t.host, action: "show", threadId: t.id }),
      });
      const json = (await res.json()) as { ok: boolean; output?: unknown; error?: string };
      setDetails((d) => ({
        ...d,
        [key]: json.ok
          ? { loading: false, messages: extractMessagesFromShow(json.output) }
          : { loading: false, messages: [], error: json.error || "Could not load thread" },
      }));
    } catch (err) {
      setDetails((d) => ({
        ...d,
        [key]: { loading: false, messages: [], error: String(err) },
      }));
    }
  }

  async function sendToThread(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    const msg = (drafts[key] || "").trim();
    if (!msg) return;
    setSendingId(key);
    setSendError((e) => ({ ...e, [key]: "" }));
    setSendNotice((n) => ({ ...n, [key]: "" }));
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host: t.host,
          action: "send",
          threadId: t.id,
          message: msg,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Failed to send");
      setDrafts((d) => ({ ...d, [key]: "" }));
      setDetails((d) => ({
        ...d,
        [key]: {
          loading: false,
          messages: [...(d[key]?.messages || []), { role: "user", text: msg }],
        },
      }));
      setSendNotice((n) => ({ ...n, [key]: "Sent to T3." }));
      setTimeout(() => {
        setSendNotice((n) => (n[key] === "Sent to T3." ? { ...n, [key]: "" } : n));
      }, 2500);
      onRefresh();
      void loadThreadMessages(t);
    } catch (err) {
      setSendError((e) => ({
        ...e,
        [key]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setSendingId(null);
    }
  }

  function renderThreadRow(t: T3Thread) {
    const key = `${t.host}:${t.id}`;
    const active = isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0;
    const waiting = t.runStatus === "waiting" || t.pendingRequests.length > 0;
    const isExpanded = expandedId === key;
    const detail = details[key];
    const draft = drafts[key] || "";
    const pr = t.pullRequests[0];

    const subMeta = [
      t.projectTitle,
      t.branch && t.branch !== "main" && t.branch !== "master" ? t.branch : null,
      multiHost ? t.host : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <Collapsible
        key={key}
        open={isExpanded}
        onOpenChange={(next) => {
          setExpandedId(next ? key : null);
          if (next) void loadThreadMessages(t);
        }}
        className="border-b border-border"
      >
        <CollapsibleTrigger className="group flex w-full flex-col gap-1 rounded-md py-3 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
          <div className="flex w-full items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <StatusDot
                tone={waiting ? "warn" : active ? "live" : "neutral"}
                pulse={active && !waiting}
              />
              <span className="text-sm font-medium text-foreground wrap-break-word">
                {t.title}
              </span>
            </div>
            <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {timeAgo(t.updatedAt)}
              </span>
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform duration-(--duration-state)",
                  isExpanded && "rotate-90"
                )}
              />
            </div>
          </div>
          {subMeta && (
            <div className="pl-[22px] text-[13px] text-muted-foreground">{subMeta}</div>
          )}
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="pb-3">
            <Card size="sm">
              <CardContent className="flex flex-col gap-3">
                {detail?.loading && detail.messages.length === 0 && (
                  <p className="text-[13px] text-muted-foreground">Loading messages…</p>
                )}
                {detail?.error && (
                  <p className="text-xs text-destructive" role="alert">
                    {detail.error}
                  </p>
                )}
                {detail && !detail.loading && !detail.error && detail.messages.length === 0 && (
                  <p className="text-[13px] text-muted-foreground">No recent messages.</p>
                )}
                {detail && detail.messages.length > 0 && (
                  <div className="flex max-h-60 flex-col gap-2 overflow-y-auto overscroll-contain">
                    {detail.messages.map((m, idx) => (
                      <div key={idx} className="border-l-2 border-border pl-2.5 text-[13px]">
                        <div className="font-mono text-[11px] text-muted-foreground">{m.role}</div>
                        <div className="whitespace-pre-wrap wrap-break-word text-muted-foreground">
                          {m.text}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!draft.trim() || sendingId === key) return;
                    void sendToThread(t);
                  }}
                >
                  <Input
                    aria-label={`Message T3 thread ${t.title}`}
                    enterKeyHint="send"
                    placeholder="Message T3 thread…"
                    value={draft}
                    onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                    disabled={sendingId === key}
                  />
                  <Button
                    type="submit"
                    data-pending={sendingId === key || undefined}
                    disabled={sendingId === key || !draft.trim()}
                  >
                    <span data-show="idle">Send</span>
                    <span data-show="pending">Sending</span>
                  </Button>
                </form>

                {sendError[key] && (
                  <p className="text-xs text-destructive" role="alert">
                    {sendError[key]}
                  </p>
                )}
                {sendNotice[key] && (
                  <p className="text-xs text-(--status-live)">{sendNotice[key]}</p>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {t.host} · T3/{t.provider}
                    {pr && (
                      <>
                        {" · "}
                        <a
                          href={pr.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-(--status-live) underline decoration-(--status-live)/40 underline-offset-3 hover:decoration-(--status-live)"
                        >
                          PR #{pr.number} ↗
                        </a>
                      </>
                    )}
                  </span>
                  {t.t3Url && (
                    <Button
                      variant="ghost"
                      size="xs"
                      render={<a href={t.t3Url} target="_blank" rel="noreferrer" />}
                    >
                      Open T3
                      <ArrowUpRight data-icon="inline-end" className="size-3.5" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </CollapsibleContent>
      </Collapsible>
    );
  }

  const activeTotal = agents.length + liveThreads.length;

  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase tabular-nums">
        Working
      </h2>

      {activeTotal === 0 ? (
        <p className="py-1 text-[13px] text-muted-foreground">
          {repoFilter ? `Nothing active on ${repoFilter}.` : "All quiet right now."}
        </p>
      ) : (
        <div className="border-t border-border">
          {agents.map((a) => {
            const ctx = [
              a.agent,
              a.branch && a.branch !== "main" && a.branch !== "master" ? a.branch : null,
              multiHost ? a.host : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div key={a.key} className="border-b border-border py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <StatusDot tone="live" pulse />
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-medium text-foreground">
                        {a.repo || a.agent}
                      </span>
                      {a.repo && ctx && (
                        <span className="text-xs text-muted-foreground">{ctx}</span>
                      )}
                    </div>
                  </div>
                  <span className="mt-0.5 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {timeAgo(a.updatedAt)}
                  </span>
                </div>
                <p className="mt-1 max-w-[65ch] pl-[22px] text-[13px] whitespace-pre-wrap wrap-break-word text-muted-foreground text-pretty">
                  {a.message}
                </p>
              </div>
            );
          })}

          {liveThreads.map(renderThreadRow)}
        </div>
      )}

      {recentThreads.length > 0 && (
        <Collapsible open={recentOpen} onOpenChange={setRecentOpen} className="mt-2">
          <CollapsibleTrigger className="relative inline-flex min-h-8 items-center gap-1 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2 pointer-coarse:after:inset-x-0 tabular-nums">
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 transition-transform duration-(--duration-state)",
                recentOpen && "rotate-90"
              )}
            />
            {recentOpen ? "Hide recent T3" : `Recent T3 (${recentThreads.length})`}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1.5 border-t border-border">
              {recentThreads.map(renderThreadRow)}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
