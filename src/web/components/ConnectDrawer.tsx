import React, { useState } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
import { cn } from "cn";
import { setupPrompt } from "../../shared/prompt";
import type { T3NodeSummary } from "../../shared/types";
import { copyText } from "../utils";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";

interface ConnectDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardUrl: string;
  nodes: T3NodeSummary[];
  alertsEnabled: boolean;
  alertsHint: string;
  onToggleAlerts: () => void;
}

function CodeSnippet({ title, code }: { title: string; code: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function handleCopy() {
    const ok = await copyText(code);
    setStatus(ok ? "copied" : "failed");
    setTimeout(() => setStatus("idle"), 1800);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{title}</span>
        <Button variant="ghost" size="xs" onClick={() => void handleCopy()}>
          {status === "copied" ? (
            <>
              <Check data-icon="inline-start" className="size-3.5" />
              Copied
            </>
          ) : status === "failed" ? (
            "Copy failed"
          ) : (
            <>
              <Copy data-icon="inline-start" className="size-3.5" />
              Copy
            </>
          )}
        </Button>
      </div>
      <div className="rounded-lg bg-muted/60 px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-foreground ring-1 ring-border">
        {code}
      </div>
    </div>
  );
}

export function ConnectDrawer({
  open,
  onOpenChange,
  boardUrl,
  nodes,
  alertsEnabled,
  alertsHint,
  onToggleAlerts,
}: ConnectDrawerProps) {
  const effectiveBoardUrl =
    boardUrl.startsWith("http://127.0.0.1") && typeof window !== "undefined"
      ? window.location.origin
      : boardUrl;
  const effectiveMcpUrl = `${effectiveBoardUrl.replace(/\/$/, "")}/mcp`;

  const prompt = setupPrompt(effectiveBoardUrl);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [moreOpen, setMoreOpen] = useState(false);

  async function copyPrompt() {
    setCopied((await copyText(prompt)) ? "copied" : "failed");
    setTimeout(() => setCopied("idle"), 1800);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="text-left" initialFocus="content">
        <DialogHeader className="px-0 text-left">
          <DialogTitle>Connect an agent</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-foreground">Paste this to any agent on your tailnet:</p>
          <p className="rounded-lg bg-muted/70 px-3.5 py-3 text-[15px] leading-normal wrap-anywhere text-foreground">
            {prompt}
          </p>
          <Button size="lg" onClick={() => void copyPrompt()}>
            {copied === "copied" ? (
              <Check data-icon="inline-start" className="size-4" />
            ) : (
              <Copy data-icon="inline-start" className="size-4" />
            )}
            {copied === "copied" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy prompt"}
          </Button>
          <p className="text-[13px] text-muted-foreground text-pretty">
            Add the same line to your global CLAUDE.md or AGENTS.md so every session uses Bodo.
          </p>
        </div>

        <Separator />

        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-foreground">Alerts</span>
            <span className="text-xs text-muted-foreground">
              {alertsHint || "Notify only when an agent needs you"}
            </span>
          </div>
          <Switch
            aria-label="Enable Needs You alerts"
            checked={alertsEnabled}
            onCheckedChange={() => onToggleAlerts()}
          />
        </div>

        {nodes.length > 0 && (
          <>
            <Separator />
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Connected T3 hosts
              </span>
              {nodes.map((n) => (
                <div key={n.host} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <StatusDot
                      tone={n.online ? "live" : "neutral"}
                      label={n.online ? "Online" : "Asleep"}
                    />
                    <span>{n.host}</span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {n.online ? `${n.projectCount} ${n.projectCount === 1 ? "project" : "projects"}` : "asleep"}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

        <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
          <CollapsibleTrigger className="relative inline-flex items-center gap-1 rounded-sm text-[13px] text-muted-foreground transition-colors outline-none after:absolute after:-inset-x-2 after:-inset-y-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-4 transition-transform duration-(--duration-state)",
                moreOpen && "rotate-90"
              )}
            />
            MCP and other machines
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex flex-col gap-3.5 p-px pt-3">
              <CodeSnippet title="MCP URL" code={effectiveMcpUrl} />
              <CodeSnippet
                title="Claude Code"
                code={`claude mcp add --transport http bodo ${effectiveMcpUrl}`}
              />
              <CodeSnippet title="Add another T3 machine" code={`bodo join ${effectiveBoardUrl}`} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </DialogContent>
    </Dialog>
  );
}
