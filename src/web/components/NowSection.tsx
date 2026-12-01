import React, { useMemo, useState } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { AgentPresence, T3Thread } from "../../shared/types";
import { errorText, t3Action } from "../api";
import { useStableOrder } from "../hooks";
import { isActiveT3Status, isFailedT3Status, timeAgo } from "../utils";
import { Markdown, plainText } from "./Markdown";
import { ReplyForm } from "./ReplyForm";
import { SectionHeading } from "./SectionHeading";
import { StatusDot, type StatusTone } from "./StatusDot";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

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

type Row =
  | { key: string; repo: string; kind: "agent"; agent: AgentPresence }
  | { key: string; repo: string; kind: "thread"; thread: T3Thread };

const threadKey = (t: T3Thread) => `${t.host}:${t.id}`;
const isLive = (t: T3Thread) => isActiveT3Status(t.runStatus) || t.pendingRequests.length > 0;
const sideBranch = (b: string | null) => (b && b !== "main" && b !== "master" ? b : null);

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

function threadStatus(t: T3Thread): { tone: StatusTone; label: string } {
  if (t.runStatus === "waiting" || t.pendingRequests.length > 0) {
    return { tone: "warn", label: "Waiting" };
  }
  if (isActiveT3Status(t.runStatus)) return { tone: "live", label: "Running" };
  if (isFailedT3Status(t.runStatus)) return { tone: "danger", label: "Failed" };
  return { tone: "neutral", label: t.runStatus };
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
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [sendError, setSendError] = useState<Record<string, string>>({});
  const [sendNotice, setSendNotice] = useState<Record<string, string>>({});

  const topLevel = t3Threads.filter((t) => !t.isSubagent);
  // A failure is something to act on, so it stays out of the collapsed list.
  const shown = topLevel.filter((t) => isLive(t) || isFailedT3Status(t.runStatus));
  const recentThreads = topLevel
    .filter((t) => !isLive(t) && !isFailedT3Status(t.runStatus))
    .slice(0, 6);
  const activeTotal = agents.length + topLevel.filter(isLive).length;

  const rows = useStableOrder<Row>(
    [
      ...agents.map<Row>((a) => ({ key: a.key, repo: a.repo || a.agent, kind: "agent", agent: a })),
      ...shown.map<Row>((t) => ({
        key: threadKey(t),
        repo: t.projectTitle,
        kind: "thread",
        thread: t,
      })),
    ],
    (r) => r.key
  );

  const groups = useMemo(() => {
    const map = new Map<string, { repo: string; rows: Row[] }>();
    for (const row of rows) {
      const id = row.repo.toLowerCase();
      const group = map.get(id);
      if (group) group.rows.push(row);
      else map.set(id, { repo: row.repo, rows: [row] });
    }
    return [...map.values()];
  }, [rows]);

  async function loadThreadMessages(t: T3Thread) {
    const key = threadKey(t);
    setDetails((d) => ({ ...d, [key]: { loading: true, messages: d[key]?.messages || [] } }));
    try {
      const output = await t3Action(
        { host: t.host, action: "show", threadId: t.id },
        "Could not load thread"
      );
      setDetails((d) => ({
        ...d,
        [key]: { loading: false, messages: extractMessagesFromShow(output) },
      }));
    } catch (err) {
      setDetails((d) => ({
        ...d,
        [key]: { loading: false, messages: [], error: errorText(err) },
      }));
    }
  }

  async function sendToThread(t: T3Thread) {
    const key = threadKey(t);
    const msg = (drafts[key] || "").trim();
    if (!msg) return;
    setSending((s) => ({ ...s, [key]: true }));
    setSendError((e) => ({ ...e, [key]: "" }));
    try {
      await t3Action(
        { host: t.host, action: "send", threadId: t.id, message: msg },
        "Failed to send"
      );
      setDrafts((d) => ({ ...d, [key]: "" }));
      setDetails((d) => ({
        ...d,
        [key]: {
          loading: false,
          messages: [...(d[key]?.messages || []), { role: "user", text: msg }],
        },
      }));
      setSendNotice((n) => ({ ...n, [key]: "Sent to T3." }));
      setTimeout(() => setSendNotice((n) => ({ ...n, [key]: "" })), 2500);
      onRefresh();
      void loadThreadMessages(t);
    } catch (err) {
      setSendError((e) => ({ ...e, [key]: errorText(err) }));
    } finally {
      setSending((s) => ({ ...s, [key]: false }));
    }
  }

  function renderRow({
    key,
    tone,
    status,
    title,
    message,
    who,
    updatedAt,
    subagents,
    pr,
    onOpen,
    children,
  }: {
    key: string;
    tone: StatusTone;
    status: string;
    title: string | null;
    message: string | null;
    who: string;
    updatedAt: string;
    subagents?: number;
    pr?: { number: number; url: string };
    onOpen?: () => void;
    children: React.ReactNode;
  }) {
    const isExpanded = expandedId === key;
    return (
      <Collapsible
        key={key}
        data-nav-item=""
        tabIndex={-1}
        open={isExpanded}
        onOpenChange={(next) => {
          setExpandedId(next ? key : null);
          if (next) onOpen?.();
        }}
        className="scroll-my-4 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="relative flex h-9 items-center gap-2 rounded-md pr-1 pl-0.5 transition-colors hover:bg-muted/60 pointer-coarse:h-11">
          <StatusDot tone={tone} pulse={tone === "live"} label={status} />
          {/* The trigger's ::after covers the row; links sit above it. */}
          <CollapsibleTrigger
            data-toggle=""
            className="min-w-0 flex-1 truncate text-left text-sm text-muted-foreground outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
          >
            {title && <span className="font-medium text-foreground">{title}</span>}
            {title && message && <span aria-hidden="true">{"  "}</span>}
            {message && (
              <span className={title ? "text-[13px]" : "text-foreground"}>
                {title && " "}
                {plainText(message)}
              </span>
            )}
          </CollapsibleTrigger>
          {tone === "danger" && (
            <span className="shrink-0 text-xs font-medium text-(--status-danger)">Failed</span>
          )}
          {subagents ? (
            <span
              className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums"
              title={`${subagents} subagent${subagents === 1 ? "" : "s"}`}
            >
              +{subagents}
              <span className="sr-only"> subagents</span>
            </span>
          ) : null}
          {pr && (
            <a
              href={pr.url}
              target="_blank"
              rel="noreferrer"
              className="relative z-1 shrink-0 rounded-sm text-xs text-foreground underline decoration-foreground/30 underline-offset-3 outline-none after:absolute after:-inset-x-1 after:-inset-y-2 hover:decoration-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:-inset-y-3.5"
            >
              #{pr.number}
              <span className="sr-only"> pull request</span>
            </a>
          )}
          <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground max-sm:max-w-16">
            {who}
          </span>
          <span className="w-7 shrink-0 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
            {timeAgo(updatedAt)}
          </span>
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--duration-state)",
              isExpanded && "rotate-90"
            )}
          />
        </div>
        <CollapsibleContent>
          <div className="mt-1 mb-2.5 ml-[7px] flex flex-col gap-2.5 border-l-2 border-border px-3.5 py-1">
            {children}
          </div>
        </CollapsibleContent>
      </Collapsible>
    );
  }

  function renderAgent(a: AgentPresence) {
    // Answered posts leave Needs You but the agent hasn't reported back yet.
    const working = a.state === "working";
    return renderRow({
      key: a.key,
      tone: working ? "live" : "neutral",
      status: working ? "Working" : "Answered, not yet resumed",
      title: null,
      message: a.message,
      who: a.agent,
      updatedAt: a.updatedAt,
      children: (
        <>
          <Markdown text={a.message} className="text-[13px] text-muted-foreground text-pretty" />
          <p className="font-mono text-[11px] text-muted-foreground">
            {[a.agent, sideBranch(a.branch), a.host].filter(Boolean).join(" · ")}
          </p>
        </>
      ),
    });
  }

  function renderThread(t: T3Thread) {
    const key = threadKey(t);
    const detail = details[key];
    const { tone, label } = threadStatus(t);
    return renderRow({
      key,
      tone,
      status: label,
      title: t.title,
      message: t.latestMessage,
      who: t.provider,
      updatedAt: t.updatedAt,
      subagents: t.subagentCount,
      pr: t.pullRequests[0],
      onOpen: () => void loadThreadMessages(t),
      children: (
        <>
          <p className="text-sm font-medium text-foreground text-pretty">{t.title}</p>
          {detail?.loading && detail.messages.length === 0 && (
            <p className="text-[13px] text-muted-foreground">
              {t.latestMessage || "Loading messages…"}
            </p>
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
                <div key={idx} className="text-[13px]">
                  <div className="font-mono text-[11px] text-muted-foreground">{m.role}</div>
                  <Markdown text={m.text} className="text-muted-foreground" />
                </div>
              ))}
            </div>
          )}
          <ReplyForm
            label={`Message T3 thread ${t.title}`}
            placeholder="Message T3 thread…"
            value={drafts[key] || ""}
            onChange={(v) => setDrafts((d) => ({ ...d, [key]: v }))}
            onSend={() => void sendToThread(t)}
            busy={sending[key]}
            error={sendError[key]}
            notice={sendNotice[key]}
          />
          <div className="flex min-h-7 items-center justify-between gap-2">
            <span className="min-w-0 font-mono text-[11px] wrap-anywhere text-muted-foreground">
              {[label.toLowerCase(), sideBranch(t.branch), multiHost ? t.host : null, `T3/${t.provider}`]
                .filter(Boolean)
                .join(" · ")}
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
        </>
      ),
    });
  }

  return (
    <section className="mb-8">
      <SectionHeading count={activeTotal}>Working</SectionHeading>

      {groups.length === 0 ? (
        <p className="py-1 text-[13px] text-muted-foreground">
          {repoFilter ? `Nothing active on ${repoFilter}.` : "All quiet right now."}
        </p>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {groups.map((g) => (
            <div
              key={g.repo}
              className={cn("py-1", !repoFilter && "sm:grid sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-x-3")}
            >
              {!repoFilter && (
                <h3
                  className="truncate pt-1.5 text-[13px] font-medium text-foreground sm:leading-6"
                  title={g.repo}
                >
                  {g.repo}
                </h3>
              )}
              <div className="min-w-0">
                {g.rows.map((r) => (r.kind === "agent" ? renderAgent(r.agent) : renderThread(r.thread)))}
              </div>
            </div>
          ))}
        </div>
      )}

      {recentThreads.length > 0 && (
        <Collapsible open={recentOpen} onOpenChange={setRecentOpen} className="mt-2">
          <CollapsibleTrigger className="relative inline-flex min-h-8 items-center gap-1 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1.5">
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 transition-transform duration-(--duration-state)",
                recentOpen && "rotate-90"
              )}
            />
            {`Finished T3 threads (${recentThreads.length})`}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1 border-y border-border py-1">{recentThreads.map(renderThread)}</div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
