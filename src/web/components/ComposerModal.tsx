import React, { useEffect, useMemo, useRef, useState } from "react";
import type { T3NodeSummary, WorkState } from "../../shared/types";

interface ComposerModalProps {
  nodes: T3NodeSummary[];
  hubHost: string;
  onClose: () => void;
  onCreated: () => void;
}

export function ComposerModal({ nodes, hubHost, onClose, onCreated }: ComposerModalProps) {
  const onlineNodes = useMemo(() => nodes.filter((n) => n.online), [nodes]);
  const [mode, setMode] = useState<"t3" | "note">(onlineNodes.length > 0 ? "t3" : "note");
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    if (mode === "t3") promptRef.current?.focus();
    else noteRef.current?.focus();
  }, [mode]);

  // T3 thread fields
  const [host, setHost] = useState(onlineNodes[0]?.host || hubHost);
  const selectedNode = nodes.find((n) => n.host === host) || onlineNodes[0];
  const [project, setProject] = useState(selectedNode?.projects[0]?.id || "");
  const [worktree, setWorktree] = useState("");
  const [branch, setBranch] = useState("");
  const [prompt, setPrompt] = useState("");

  // Board note fields
  const [noteRepo, setNoteRepo] = useState("");
  const [noteState, setNoteState] = useState<WorkState>("note");
  const [noteMessage, setNoteMessage] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function handleHostChange(nextHost: string) {
    setHost(nextHost);
    const node = nodes.find((n) => n.host === nextHost);
    setProject(node?.projects[0]?.id || "");
  }

  async function submitT3(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !prompt.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/t3/action", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          host,
          action: "start",
          project,
          message: prompt.trim(),
          worktree: worktree.trim() || undefined,
          branch: branch.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "Could not start T3 thread");
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteMessage.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agent: "you",
          source: "human",
          host: hubHost,
          repo: noteRepo.trim() || null,
          state: noteState,
          message: noteMessage.trim(),
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3 className="panel-title">New</h3>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`filter-chip ${mode === "t3" ? "active" : ""}`}
            onClick={() => setMode("t3")}
            disabled={onlineNodes.length === 0}
          >
            Start T3 Thread
          </button>
          <button
            type="button"
            className={`filter-chip ${mode === "note" ? "active" : ""}`}
            onClick={() => setMode("note")}
          >
            Post Note to Board
          </button>
        </div>

        {mode === "t3" ? (
          <form onSubmit={submitT3}>
            <div className="field-row">
              <div className="field">
                <label className="field-label">Host</label>
                <select
                  className="select"
                  value={host}
                  onChange={(e) => handleHostChange(e.target.value)}
                >
                  {onlineNodes.map((n) => (
                    <option key={n.host} value={n.host}>
                      {n.host}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label">Project</label>
                <select
                  className="select"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                >
                  {(selectedNode?.projects || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label">Worktree base (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. main"
                  value={worktree}
                  onChange={(e) => setWorktree(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">New branch (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. fix/auth-retry"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label">Prompt</label>
              <textarea
                ref={promptRef}
                className="textarea"
                placeholder="What should the T3 agent work on?"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </div>

            {error && <div className="error-text">{error}</div>}

            <div className="row-head" style={{ marginTop: 14 }}>
              <span className="time">Runs `t3 thread start --generate-title`</span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !project || !prompt.trim()}
              >
                {busy ? "Starting…" : "Start thread"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submitNote}>
            <div className="field-row">
              <div className="field">
                <label className="field-label">Repo / topic (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. shape"
                  value={noteRepo}
                  onChange={(e) => setNoteRepo(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">State</label>
                <select
                  className="select"
                  value={noteState}
                  onChange={(e) => setNoteState(e.target.value as WorkState)}
                >
                  <option value="note">Note</option>
                  <option value="working">Working</option>
                  <option value="needs-you">Needs attention</option>
                  <option value="done">Done</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label className="field-label">Message</label>
              <textarea
                ref={noteRef}
                className="textarea"
                placeholder="Drop a note or directive for agents on the tailnet…"
                value={noteMessage}
                onChange={(e) => setNoteMessage(e.target.value)}
              />
            </div>

            {error && <div className="error-text">{error}</div>}

            <div className="row-head" style={{ marginTop: 14 }}>
              <span className="time">Visible to all agents via MCP</span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !noteMessage.trim()}
              >
                {busy ? "Posting…" : "Post"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
