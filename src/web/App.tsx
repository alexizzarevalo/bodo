import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { BoardState, NeedsYouItem } from "../shared/types";
import { ComposerModal } from "./components/ComposerModal";
import { ConnectDrawer } from "./components/ConnectDrawer";
import { NeedsYou } from "./components/NeedsYou";
import { NowSection } from "./components/NowSection";
import { StatusDot } from "./components/StatusDot";
import { StreamSection } from "./components/StreamSection";
import { Button } from "./components/ui/button";
import { Card, CardContent } from "./components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";

const ALL_REPOS = "__all__";

export function App() {
  const [state, setState] = useState<BoardState | null>(null);
  const [connected, setConnected] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [repoFilter, setRepoFilter] = useState<string>(ALL_REPOS);
  const [composerOpen, setComposerOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [alertsHint, setAlertsHint] = useState("");
  const [, setTick] = useState(0);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("bodo:alerts") === "1";
    } catch {
      return false;
    }
  });

  const alertsRef = useRef(alertsEnabled);
  alertsRef.current = alertsEnabled;

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.ok) {
        setState((await res.json()) as BoardState);
        setLoadFailed(false);
      } else {
        setLoadFailed(true);
      }
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void fetchState();
    const es = new EventSource("/api/events");
    es.onopen = () => {
      setConnected(true);
      setLoadFailed(false);
    };
    es.onerror = () => setConnected(false);

    es.addEventListener("state", (ev) => {
      try {
        setState(JSON.parse((ev as MessageEvent).data) as BoardState);
        setConnected(true);
        setLoadFailed(false);
      } catch {
        // Ignore
      }
    });

    es.addEventListener("needs_you", (ev) => {
      try {
        const item = JSON.parse((ev as MessageEvent).data) as NeedsYouItem;
        if (
          alertsRef.current &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          new Notification(
            `Bodo · ${item.state === "blocked" ? "Blocked" : "Needs you"}`,
            {
              body: `${[item.repo, item.actor].filter(Boolean).join(" · ")} — ${item.message}`,
              tag: item.id,
            }
          );
        }
      } catch {
        // Ignore
      }
    });

    return () => es.close();
  }, [fetchState]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || composerOpen || connectOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "c" && state) {
        e.preventDefault();
        setComposerOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [composerOpen, connectOpen, state]);

  async function toggleAlerts() {
    setAlertsHint("");
    if (alertsEnabled) {
      setAlertsEnabled(false);
      try {
        localStorage.setItem("bodo:alerts", "0");
      } catch {}
      return;
    }
    if (typeof Notification === "undefined") {
      setAlertsHint("Notifications require HTTPS or an installed PWA.");
      return;
    }
    if (Notification.permission === "denied") {
      setAlertsHint("Notifications are blocked in browser settings.");
      return;
    }
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setAlertsHint("Permission was not granted.");
        return;
      }
    }
    setAlertsEnabled(true);
    try {
      localStorage.setItem("bodo:alerts", "1");
    } catch {}
  }

  const repos = useMemo(() => {
    if (!state) return [];
    const activeSet = new Set<string>();
    const allSet = new Set<string>();
    for (const i of state.needsYou) {
      if (i.repo) {
        activeSet.add(i.repo);
        allSet.add(i.repo);
      }
    }
    for (const a of state.now.agents) {
      if (a.repo) {
        activeSet.add(a.repo);
        allSet.add(a.repo);
      }
    }
    for (const t of state.now.t3Threads) {
      if (!t.isSubagent && t.projectTitle) allSet.add(t.projectTitle);
    }
    for (const p of state.stream) if (p.repo) allSet.add(p.repo);

    return [...allSet].sort((a, b) => {
      const aHot = activeSet.has(a) ? 0 : 1;
      const bHot = activeSet.has(b) ? 0 : 1;
      if (aHot !== bHot) return aHot - bHot;
      return a.localeCompare(b);
    });
  }, [state]);

  const activeRepo = repoFilter === ALL_REPOS ? null : repoFilter;

  const multiHost = useMemo(() => {
    if (!state) return false;
    const hosts = new Set<string>();
    for (const n of state.nodes) hosts.add(n.host);
    for (const a of state.now.agents) hosts.add(a.host);
    for (const p of state.stream.slice(0, 15)) hosts.add(p.host);
    return hosts.size > 1;
  }, [state]);

  const filtered = useMemo(() => {
    if (!state) return null;
    const matchRepo = (r: string | null) =>
      !activeRepo || (r !== null && r.toLowerCase() === activeRepo.toLowerCase());

    const needsYou = state.needsYou.filter(
      (i) => (i.kind === "t3-question" && i.repo === null) || matchRepo(i.repo)
    );
    const needsYouPostIds = new Set(
      needsYou.filter((i) => i.kind === "post").map((i) => i.postId)
    );

    const agents = state.now.agents.filter(
      (a) => matchRepo(a.repo) && !needsYouPostIds.has(a.postId)
    );
    const activePostIds = new Set(agents.map((a) => a.postId));

    const t3Threads = state.now.t3Threads.filter((t) => matchRepo(t.projectTitle));

    const stream = state.stream.filter(
      (p) =>
        matchRepo(p.repo) &&
        !needsYouPostIds.has(p.id) &&
        !activePostIds.has(p.id)
    );

    return { needsYou, t3Threads, agents, stream };
  }, [state, activeRepo]);

  const isBrandNewEmpty =
    filtered &&
    !activeRepo &&
    filtered.needsYou.length === 0 &&
    filtered.agents.length === 0 &&
    filtered.t3Threads.length === 0 &&
    filtered.stream.length === 0;

  return (
    <div
      className="mx-auto max-w-[660px] isolate"
      style={{
        paddingTop: "calc(1.25rem + env(safe-area-inset-top, 0px))",
        paddingRight: "calc(1rem + env(safe-area-inset-right, 0px))",
        paddingBottom: "calc(5rem + env(safe-area-inset-bottom, 0px))",
        paddingLeft: "calc(1rem + env(safe-area-inset-left, 0px))",
      }}
    >
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <StatusDot
            tone={connected ? "live" : "neutral"}
            label={connected ? "Connected" : "Reconnecting"}
          />
          <h1 className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">
            Bodo
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!state}
            onClick={() => setConnectOpen(true)}
          >
            Connect
          </Button>
          <Button
            size="sm"
            disabled={!state}
            onClick={() => setComposerOpen(true)}
          >
            <Plus data-icon="inline-start" className="size-3.5" />
            New
          </Button>
        </div>
      </header>

      {!connected && state && (
        <div
          className="mb-5 flex items-center justify-between gap-3 rounded-lg bg-muted/70 px-3 py-2 text-xs text-muted-foreground ring-1 ring-border"
          role="status"
        >
          <span>Connection paused — reconnecting…</span>
          <Button variant="ghost" size="xs" onClick={() => void fetchState()}>
            Retry
          </Button>
        </div>
      )}

      {repos.length > 1 && (
        <div className="mb-7 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Tabs value={repoFilter} onValueChange={(v) => v && setRepoFilter(v)}>
            <TabsList>
              <TabsTrigger value={ALL_REPOS}>All</TabsTrigger>
              {repos.map((r) => (
                <TabsTrigger key={r} value={r}>
                  {r}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}

      {!filtered ? (
        loadFailed ? (
          <div
            className="flex items-center justify-between gap-3 rounded-lg bg-muted/70 px-3 py-2 text-xs text-muted-foreground ring-1 ring-border"
            role="alert"
          >
            <span>Could not reach Bodo hub.</span>
            <Button variant="ghost" size="xs" onClick={() => void fetchState()}>
              Retry
            </Button>
          </div>
        ) : (
          <p className="py-2 text-sm text-muted-foreground">Connecting…</p>
        )
      ) : isBrandNewEmpty ? (
        <main>
          <Card>
            <CardContent className="flex flex-col items-start gap-2.5 text-left">
              <h2 className="text-sm font-semibold text-foreground">Bodo is ready</h2>
              <p className="max-w-[52ch] text-sm text-muted-foreground text-pretty">
                Point any agent on your tailnet at the MCP endpoint and updates, active T3 threads,
                and decisions needing your input will appear here live.
              </p>
              <Button size="sm" className="mt-1" onClick={() => setConnectOpen(true)}>
                Connect an agent
              </Button>
            </CardContent>
          </Card>
        </main>
      ) : (
        <main>
          <NeedsYou
            items={filtered.needsYou}
            multiHost={multiHost}
            onRefresh={() => void fetchState()}
          />
          <NowSection
            t3Threads={filtered.t3Threads}
            agents={filtered.agents}
            multiHost={multiHost}
            repoFilter={activeRepo}
            onRefresh={() => void fetchState()}
          />
          <StreamSection
            posts={filtered.stream}
            multiHost={multiHost}
            repoFilter={activeRepo}
            onRefresh={() => void fetchState()}
          />
        </main>
      )}

      {state && (
        <>
          <ComposerModal
            open={composerOpen}
            onOpenChange={setComposerOpen}
            nodes={state.nodes}
            repos={repos}
            hubHost={state.hubHost}
            onCreated={() => void fetchState()}
          />
          <ConnectDrawer
            open={connectOpen}
            onOpenChange={setConnectOpen}
            boardUrl={state.boardUrl}
            nodes={state.nodes}
            alertsEnabled={alertsEnabled}
            alertsHint={alertsHint}
            onToggleAlerts={() => void toggleAlerts()}
          />
        </>
      )}
    </div>
  );
}
