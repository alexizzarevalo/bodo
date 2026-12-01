import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { T3NodeSummary } from "../../shared/types";
import { copyText } from "../utils";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="text-left">
        <DialogHeader className="px-0 text-left">
          <DialogTitle>Connect</DialogTitle>
        </DialogHeader>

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
                    {n.online ? `${n.projectCount} projects` : "asleep"}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

        <Separator />

        <div className="flex flex-col gap-3.5">
          <CodeSnippet title="MCP URL" code={effectiveMcpUrl} />
          <CodeSnippet
            title="Paste to any agent"
            code={`We're using Bodo now: ${effectiveMcpUrl}`}
          />
          <CodeSnippet
            title="Claude Code"
            code={`claude mcp add --transport http bodo ${effectiveMcpUrl}`}
          />
          <CodeSnippet
            title="Add another T3 machine"
            code={`bodo join ${effectiveBoardUrl}`}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
