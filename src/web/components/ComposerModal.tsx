import React, { useEffect, useId, useMemo, useState } from "react";
import type { T3NodeSummary, WorkState } from "../../shared/types";
import { Button } from "../ui/Button";
import { Dialog, DialogFooter } from "../ui/Dialog";
import { Field } from "../ui/Field";
import { Tabs } from "../ui/Tabs";
import { parseErrorResponse } from "../utils";

interface ComposerModalProps {
  nodes: T3NodeSummary[];
  repos: string[];
  hubHost: string;
  onClose: () => void;
  onCreated: () => void;
}

export function ComposerModal({
  nodes,
  repos,
  hubHost,
  onClose,
  onCreated,
}: ComposerModalProps) {
  const onlineNodes = useMemo(() => nodes.filter((n) => n.online), [nodes]);
  const [mode, setMode] = useState<"t3" | "note">(onlineNodes.length > 0 ? "t3" : "note");
  const repoListId = useId();

  const [host, setHost] = useState(onlineNodes[0]?.host || hubHost);
  const selectedNode = nodes.find((n) => n.host === host) || onlineNodes[0];
  const [project, setProject] = useState(selectedNode?.projects[0]?.id || "");
  const [worktree, setWorktree] = useState("");
  const [prompt, setPrompt] = useState("");

  const [noteRepo, setNoteRepo] = useState("");
  const [noteTo, setNoteTo] = useState("");
  const [noteState, setNoteState] = useState<WorkState>("note");
  const [noteMessage, setNoteMessage] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Keep project synced if selectedNode updates or nodes finish loading
  useEffect(() => {
    const projects = selectedNode?.projects || [];
    if (projects.length > 0 && !projects.some((p) => p.id === project)) {
      setProject(projects[0]!.id);
    }
  }, [selectedNode, project]);

  function handleHostChange(nextHost: string) {
    setHost(nextHost);
    const node = nodes.find((n) => n.host === nextHost);
    setProject(node?.projects[0]?.id || "");
  }

  async function submitT3() {
    if (!project || !prompt.trim() || busy) return;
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

  async function submitNote() {
    if (!noteMessage.trim() || busy) return;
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
          to: noteTo.trim() || null,
          state: noteState,
          message: noteMessage.trim(),
        }),
      });
      if (!res.ok) throw new Error(await parseErrorResponse(res, "Could not post note"));
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const tabItems =
    onlineNodes.length > 0
      ? [
          { value: "t3" as const, label: "T3 thread" },
          { value: "note" as const, label: "Note" },
        ]
      : [{ value: "note" as const, label: "Note" }];

  return (
    <Dialog title="New" onClose={onClose}>
      {tabItems.length > 1 && (
        <Tabs
          items={tabItems}
          value={mode}
          onChange={setMode}
          variant="segment"
          mode="tab"
          ariaLabel="Composer mode"
        />
      )}

      {mode === "t3" ? (
        <form
          className="field-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submitT3();
          }}
        >
          <div className={onlineNodes.length > 1 ? "field-row" : undefined}>
            {onlineNodes.length > 1 && (
              <Field label="Host">
                {(id) => (
                  <select
                    id={id}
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
                )}
              </Field>
            )}
            <Field label="Project">
              {(id) => (
                <select
                  id={id}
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
              )}
            </Field>
          </div>

          <Field
            label="Worktree base (optional)"
            hint="Leave blank to work in the main checkout; enter a branch like main for an isolated worktree."
          >
            {(id) => (
              <input
                id={id}
                className="input"
                placeholder="main"
                value={worktree}
                onChange={(e) => setWorktree(e.target.value)}
              />
            )}
          </Field>

          <Field label="Prompt">
            {(id) => (
              <textarea
                id={id}
                className="textarea"
                placeholder="What should the agent work on?"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void submitT3();
                  }
                }}
              />
            )}
          </Field>

          {error && (
            <div className="error-text" role="alert">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button
              type="submit"
              variant="primary"
              disabled={busy || !project || !prompt.trim()}
            >
              {busy ? "Starting…" : "Start thread"}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <form
          className="field-stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submitNote();
          }}
        >
          <div className="field-row">
            <Field label="Repo (optional)">
              {(id) => (
                <>
                  <input
                    id={id}
                    className="input"
                    list={repoListId}
                    placeholder="shape"
                    value={noteRepo}
                    onChange={(e) => setNoteRepo(e.target.value)}
                  />
                  <datalist id={repoListId}>
                    {repos.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            <Field label="Direct to (optional)">
              {(id) => (
                <input
                  id={id}
                  className="input"
                  placeholder="codex, claude…"
                  value={noteTo}
                  onChange={(e) => setNoteTo(e.target.value)}
                />
              )}
            </Field>
          </div>

          <Field label="Type">
            {(id) => (
              <select
                id={id}
                className="select"
                value={noteState}
                onChange={(e) => setNoteState(e.target.value as WorkState)}
              >
                <option value="note">Note</option>
                <option value="working">Working</option>
                <option value="done">Done</option>
              </select>
            )}
          </Field>

          <Field label="Message">
            {(id) => (
              <textarea
                id={id}
                className="textarea"
                placeholder="Leave a note or handoff for agents…"
                value={noteMessage}
                onChange={(e) => setNoteMessage(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void submitNote();
                  }
                }}
              />
            )}
          </Field>

          {error && (
            <div className="error-text" role="alert">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button type="submit" variant="primary" disabled={busy || !noteMessage.trim()}>
              {busy ? "Posting…" : "Post"}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
