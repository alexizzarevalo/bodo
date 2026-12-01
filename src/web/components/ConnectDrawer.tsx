import React from "react";
import type { T3NodeSummary } from "../../shared/types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { CodeSnippet } from "../ui/Field";
import { StatusDot } from "../ui/StatusDot";

interface ConnectDrawerProps {
  boardUrl: string;
  nodes: T3NodeSummary[];
  alertsEnabled: boolean;
  alertsHint: string;
  onToggleAlerts: () => void;
  onClose: () => void;
}

export function ConnectDrawer({
  boardUrl,
  nodes,
  alertsEnabled,
  alertsHint,
  onToggleAlerts,
  onClose,
}: ConnectDrawerProps) {
  const effectiveBoardUrl =
    boardUrl.startsWith("http://127.0.0.1") && typeof window !== "undefined"
      ? window.location.origin
      : boardUrl;
  const effectiveMcpUrl = `${effectiveBoardUrl.replace(/\/$/, "")}/mcp`;

  return (
    <Dialog title="Connect" onClose={onClose}>
      <div className="setting-row">
        <div>
          <div className="setting-title">Alerts</div>
          <div className="setting-desc">
            {alertsHint || "Notify only when an agent needs you"}
          </div>
        </div>
        <Button aria-pressed={alertsEnabled} onClick={onToggleAlerts}>
          {alertsEnabled ? "On" : "Off"}
        </Button>
      </div>

      {nodes.length > 0 && (
        <div className="nodes-list">
          <span className="snippet-title">Connected T3 hosts</span>
          {nodes.map((n) => (
            <div key={n.host} className="node-row">
              <span className="node-name">
                <StatusDot
                  tone={n.online ? "live" : "neutral"}
                  label={n.online ? "Online" : "Asleep"}
                />
                <span>{n.host}</span>
              </span>
              <span className="time">
                {n.online ? `${n.projectCount} projects` : "asleep"}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="field-stack">
        <CodeSnippet title="MCP URL" code={effectiveMcpUrl} />
        <CodeSnippet
          title="Paste to any agent"
          code={`We're using Board now: ${effectiveMcpUrl}`}
        />
        <CodeSnippet
          title="Claude Code"
          code={`claude mcp add --transport http board ${effectiveMcpUrl}`}
        />
        <CodeSnippet
          title="Add another T3 machine"
          code={`board join ${effectiveBoardUrl}`}
        />
      </div>
    </Dialog>
  );
}
