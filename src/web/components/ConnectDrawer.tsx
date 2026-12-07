import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { setupPrompt } from "../../shared/prompt";
import type { AgentHookSummary, T3NodeSummary } from "../../shared/types";
import { deleteAgentHook, errorText, saveAgentHook, testAgentHook } from "../api";
import { StatusDot } from "./StatusDot";
import { Button } from "./ui/button";
import { CopyButton } from "./ui/copy-button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { Switch } from "./ui/switch";

interface ConnectDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardUrl: string;
  nodes: T3NodeSummary[];
  hooks: AgentHookSummary[];
  onRefresh: () => void;
  alertsEnabled: boolean;
  alertsHint: string;
  onToggleAlerts: () => void;
  /** Alerts reach this device while Bodo is closed. */
  pushOn: boolean;
  onTestAlert: () => void;
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

function CodeSnippet({ title, code }: { title: string; code: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{title}</span>
        <CopyButton value={code} size="xs" aria-label={`Copy ${title}`}>
          Copy
        </CopyButton>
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
  hooks,
  onRefresh,
  alertsEnabled,
  alertsHint,
  onToggleAlerts,
  pushOn,
  onTestAlert,
}: ConnectDrawerProps) {
  const effectiveBoardUrl =
    boardUrl.startsWith("http://127.0.0.1") && typeof window !== "undefined"
      ? window.location.origin
      : boardUrl;
  const effectiveMcpUrl = `${effectiveBoardUrl.replace(/\/$/, "")}/mcp`;

  const prompt = setupPrompt(effectiveBoardUrl);
  const [moreOpen, setMoreOpen] = useState(false);

  const [hookFormOpen, setHookFormOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<string | null>(null);
  const [hookAgent, setHookAgent] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookSecret, setHookSecret] = useState("");
  const [hookBusy, setHookBusy] = useState(false);
  const [testingAgent, setTestingAgent] = useState<string | null>(null);
  const [removingAgent, setRemovingAgent] = useState<string | null>(null);
  const [hookStatus, setHookStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  function openNewHook() {
    setEditingAgent(null);
    setHookAgent("");
    setHookUrl("");
    setHookSecret("");
    setHookStatus(null);
    setHookFormOpen(true);
  }

  function openEditHook(hook: AgentHookSummary) {
    setEditingAgent(hook.agent);
    setHookAgent(hook.agent);
    setHookUrl(hook.url);
    setHookSecret("");
    setHookStatus(null);
    setHookFormOpen(true);
  }

  async function handleSaveHook(e: React.FormEvent) {
    e.preventDefault();
    if (!hookAgent.trim() || !hookUrl.trim() || hookBusy) return;
    setHookBusy(true);
    setHookStatus(null);
    try {
      const trimmedSecret = hookSecret.trim();
      await saveAgentHook({
        agent: hookAgent.trim(),
        url: hookUrl.trim(),
        ...(trimmedSecret ? { secret: trimmedSecret } : editingAgent ? {} : {}),
      });
      setHookFormOpen(false);
      setEditingAgent(null);
      setHookAgent("");
      setHookUrl("");
      setHookSecret("");
      setHookStatus({ tone: "ok", text: `Saved webhook for ${hookAgent.trim()}.` });
      onRefresh();
    } catch (err) {
      setHookStatus({ tone: "error", text: errorText(err) });
    } finally {
      setHookBusy(false);
    }
  }

  async function handleTestHook(agent: string) {
    if (testingAgent) return;
    setTestingAgent(agent);
    setHookStatus(null);
    try {
      const res = await testAgentHook(agent);
      setHookStatus({
        tone: "ok",
        text: `Test delivered to ${agent}${res.status ? ` (HTTP ${res.status})` : ""}.`,
      });
      onRefresh();
    } catch (err) {
      setHookStatus({ tone: "error", text: `${agent}: ${errorText(err)}` });
      onRefresh();
    } finally {
      setTestingAgent(null);
    }
  }

  async function handleRemoveHook(agent: string) {
    if (removingAgent) return;
    setRemovingAgent(agent);
    setHookStatus(null);
    try {
      await deleteAgentHook(agent);
      if (editingAgent?.toLowerCase() === agent.toLowerCase()) {
        setHookFormOpen(false);
        setEditingAgent(null);
      }
      setHookStatus({ tone: "ok", text: `Removed webhook for ${agent}.` });
      onRefresh();
    } catch (err) {
      setHookStatus({ tone: "error", text: errorText(err) });
    } finally {
      setRemovingAgent(null);
    }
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
          <CopyButton value={prompt} variant="default" size="lg">
            Copy prompt
          </CopyButton>
          <p className="text-[13px] text-muted-foreground text-pretty">
            Add the same line to your global CLAUDE.md or AGENTS.md so every session uses Bodo.
          </p>
        </div>

        <Separator />

        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-foreground">Alerts</span>
            <span className="text-xs text-muted-foreground" role="status">
              {alertsHint ||
                (pushOn
                  ? "On for this device, even when Bodo is closed"
                  : alertsEnabled
                    ? "On while Bodo is open"
                    : "Notify only when an agent needs you")}
            </span>
            {pushOn && (
              <Button
                variant="ghost"
                size="xs"
                className="-ml-2.5 self-start text-muted-foreground"
                onClick={onTestAlert}
              >
                Send a test
              </Button>
            )}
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

        <Separator />

        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">Webhooks</span>
              <span className="text-xs text-muted-foreground text-pretty">
                Wake Grok Bot or other agents when you reply or send a handoff
              </span>
            </div>
            {!hookFormOpen && (
              <Button variant="outline" size="xs" onClick={openNewHook}>
                Add
              </Button>
            )}
          </div>

          {hooks.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {hooks.map((h) => {
                const healthy = !h.lastError && h.lastStatus !== null && h.lastStatus >= 200 && h.lastStatus < 300;
                const dotTone = h.lastError ? "danger" : healthy ? "live" : "neutral";
                const dotLabel = h.lastError
                  ? `Last delivery failed: ${h.lastError}`
                  : healthy
                    ? `Last delivery HTTP ${h.lastStatus}`
                    : "Not tested yet";
                return (
                  <div
                    key={h.agent}
                    className="flex flex-col gap-1 rounded-lg bg-muted/45 px-3 py-2 ring-1 ring-border/70"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <StatusDot tone={dotTone} label={dotLabel} className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground" title={h.agent}>
                              {h.agent}
                            </span>
                            {h.hasSecret && (
                              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                signed
                              </span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[11px] text-muted-foreground" title={h.url}>
                            {hostOf(h.url)}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          data-pending={testingAgent === h.agent || undefined}
                          disabled={testingAgent === h.agent}
                          onClick={() => void handleTestHook(h.agent)}
                        >
                          <span data-show="idle">Test</span>
                          <span data-show="pending">Testing…</span>
                        </Button>
                        <Button variant="ghost" size="xs" onClick={() => openEditHook(h)}>
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-muted-foreground hover:text-destructive"
                          disabled={removingAgent === h.agent}
                          onClick={() => void handleRemoveHook(h.agent)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                    {h.lastError && (
                      <p className="pl-4 text-xs text-destructive break-words">{h.lastError}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {hookFormOpen && (
            <form
              className="flex flex-col gap-3 rounded-lg bg-muted/45 p-3 ring-1 ring-border"
              onSubmit={(e) => void handleSaveHook(e)}
            >
              <Field>
                <FieldLabel>Agent name</FieldLabel>
                <Input
                  placeholder="ops-agent"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={hookAgent}
                  disabled={Boolean(editingAgent)}
                  onChange={(e) => setHookAgent(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>Webhook URL</FieldLabel>
                <Input
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="https://…"
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>Signing secret (optional)</FieldLabel>
                <Input
                  type="password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  placeholder={editingAgent ? "Leave blank to keep saved secret" : "whsec_…"}
                  value={hookSecret}
                  onChange={(e) => setHookSecret(e.target.value)}
                />
                <FieldDescription>
                  Signs requests with Standard Webhooks (<code>whsec_</code>), compatible with Grok Bot Webhook triggers.
                </FieldDescription>
              </Field>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setHookFormOpen(false);
                    setEditingAgent(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  data-pending={hookBusy || undefined}
                  disabled={hookBusy || !hookAgent.trim() || !hookUrl.trim()}
                >
                  <span data-show="idle">{editingAgent ? "Update" : "Save webhook"}</span>
                  <span data-show="pending">Saving…</span>
                </Button>
              </div>
            </form>
          )}

          {hookStatus && (
            <p
              className={cn(
                "text-xs",
                hookStatus.tone === "error" ? "text-destructive" : "text-muted-foreground"
              )}
              role="status"
            >
              {hookStatus.text}
            </p>
          )}
        </div>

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
              <CodeSnippet
                title="Wake a CLI agent via SSE"
                code={`bodo watch --for ops-agent --exec 'your-handler'`}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </DialogContent>
    </Dialog>
  );
}
