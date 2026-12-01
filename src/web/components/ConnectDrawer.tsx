import React, { useState } from "react";
import { copyText } from "../utils";

interface ConnectDrawerProps {
  boardUrl: string;
  mcpUrl: string;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  onClose: () => void;
}

export function ConnectDrawer({
  boardUrl,
  alertsEnabled,
  onToggleAlerts,
  onClose,
}: ConnectDrawerProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveBoardUrl =
    boardUrl.startsWith("http://127.0.0.1") && typeof window !== "undefined"
      ? window.location.origin
      : boardUrl;
  const effectiveMcpUrl = `${effectiveBoardUrl.replace(/\/$/, "")}/mcp`;

  const agentPrompt = `We're using Board now: ${effectiveMcpUrl}`;
  const claudeCmd = `claude mcp add --transport http board ${effectiveMcpUrl}`;
  const joinCmd = `board join ${effectiveBoardUrl}`;

  async function copy(key: string, text: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3 className="panel-title">Connect</h3>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="setting-row">
          <div>
            <div style={{ fontWeight: 500, fontSize: 13 }}>Alerts</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Notify only when an agent needs you
            </div>
          </div>
          <button type="button" className="btn" onClick={onToggleAlerts}>
            {alertsEnabled ? "On" : "Off"}
          </button>
        </div>

        <div className="field">
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              MCP URL
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void copy("mcp", effectiveMcpUrl)}
            >
              {copiedKey === "mcp" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="code-block">{effectiveMcpUrl}</div>
        </div>

        <div className="field">
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              Paste to any agent
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void copy("prompt", agentPrompt)}
            >
              {copiedKey === "prompt" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="code-block">{agentPrompt}</div>
        </div>

        <div className="field">
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              Claude Code
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void copy("claude", claudeCmd)}
            >
              {copiedKey === "claude" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="code-block">{claudeCmd}</div>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              Add another T3 machine
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void copy("join", joinCmd)}
            >
              {copiedKey === "join" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="code-block" style={{ marginBottom: 0 }}>
            {joinCmd}
          </div>
        </div>
      </div>
    </div>
  );
}
