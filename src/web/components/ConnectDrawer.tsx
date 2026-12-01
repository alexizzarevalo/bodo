import React, { useState } from "react";
import { copyText } from "../utils";

interface ConnectDrawerProps {
  boardUrl: string;
  mcpUrl: string;
  onClose: () => void;
}

export function ConnectDrawer({ boardUrl, mcpUrl, onClose }: ConnectDrawerProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveBoardUrl =
    boardUrl.startsWith("http://127.0.0.1") && typeof window !== "undefined"
      ? window.location.origin
      : boardUrl;
  const effectiveMcpUrl = `${effectiveBoardUrl.replace(/\/$/, "")}/mcp`;

  const agentPrompt = `We're using Board to coordinate work across this tailnet.
MCP URL: ${effectiveMcpUrl}
Instructions: ${effectiveBoardUrl}/llms.txt
Call board_read before editing shared repos, and call board_post when starting, blocked, needing input, or done.`;

  const claudeCmd = `claude mcp add --transport http board ${effectiveMcpUrl}`;

  const mcpJson = JSON.stringify(
    {
      mcpServers: {
        board: {
          type: "http",
          url: effectiveMcpUrl,
        },
      },
    },
    null,
    2
  );

  const joinCmd = `board join ${effectiveBoardUrl}`;

  async function copy(key: string, text: string) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3 className="panel-title">Connect agents & T3 machines</h3>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="field">
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              MCP endpoint (Streamable HTTP)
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
              Paste straight into any agent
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

        <div className="field">
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              MCP JSON (T3 Code, Codex, Cursor, Antigravity, Gui)
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => void copy("json", mcpJson)}
            >
              {copiedKey === "json" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="code-block">{mcpJson}</div>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <div className="code-header">
            <label className="field-label" style={{ marginBottom: 0 }}>
              Mirror T3 from another machine on your tailnet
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
