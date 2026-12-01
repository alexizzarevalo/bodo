import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BoardState, NeedsYouItem } from "../shared/types";
import { ComposerModal } from "./components/ComposerModal";
import { ConnectDrawer } from "./components/ConnectDrawer";
import { NeedsYou } from "./components/NeedsYou";
import { NowSection } from "./components/NowSection";
import { StreamSection } from "./components/StreamSection";
import { Button } from "./ui/Button";
import { StatusDot } from "./ui/StatusDot";
import { Tabs } from "./ui/Tabs";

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

  // Stable SSE subscription (never torn down when Alerts toggles)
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

  // Refresh relative timestamps every 30s even when the stream is quiet
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  // Keyboard shortcut: c opens New only when no modal is open and not typing/composing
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

    // Sort active/attention repos first, then alphabetically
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

    // Keep global T3 workflow questions (repo === null) visible across filters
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

  const repoTabs = useMemo(
    () => [
      { value: ALL_REPOS, label: "All" },
      ...repos.map((r) => ({ value: r, label: r })),
    ],
    [repos]
  );

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <StatusDot
            tone={connected ? "live" : "neutral"}
            label={connected ? "Connected" : "Reconnecting"}
          />
          <h1 className="brand-name">Bodo</h1>
        </div>

        <div className="topbar-actions">
          <Button disabled={!state} onClick={() => setConnectOpen(true)}>
            Connect
          </Button>
          <Button
            variant="primary"
            hasLeadingIcon
            disabled={!state}
            onClick={() => setComposerOpen(true)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M6 2.25V9.75M2.25 6H9.75"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            New
          </Button>
        </div>
      </header>

      {!connected && state && (
        <div className="offline-banner" role="status">
          <span>Connection paused — reconnecting…</span>
          <Button variant="ghost" size="sm" onClick={() => void fetchState()}>
            Retry
          </Button>
        </div>
      )}

      {repos.length > 1 && (
        <Tabs
          items={repoTabs}
          value={repoFilter}
          onChange={setRepoFilter}
          variant="bar"
          mode="filter"
          ariaLabel="Filter by repo"
        />
      )}

      {!filtered ? (
        <div className="empty">
          {loadFailed ? (
            <div className="offline-banner" role="alert">
              <span>Could not reach Bodo hub.</span>
              <Button variant="ghost" size="sm" onClick={() => void fetchState()}>
                Retry
              </Button>
            </div>
          ) : (
            "Connecting…"
          )}
        </div>
      ) : filtered.needsYou.length === 0 &&
        filtered.agents.length === 0 &&
        filtered.t3Threads.length === 0 &&
        filtered.stream.length === 0 &&
        !activeRepo ? (
        <main>
          <div className="empty-card">
            <h2 className="empty-card-title">Bodo is ready</h2>
            <p className="empty-card-body">
              Point any agent on your tailnet at the MCP endpoint and updates, active T3 threads,
              and decisions needing your input will appear here live.
            </p>
            <Button variant="primary" onClick={() => setConnectOpen(true)}>
              Connect an agent
            </Button>
          </div>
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

      {composerOpen && state && (
        <ComposerModal
          nodes={state.nodes}
          repos={repos}
          hubHost={state.hubHost}
          onClose={() => setComposerOpen(false)}
          onCreated={() => void fetchState()}
        />
      )}

      {connectOpen && state && (
        <ConnectDrawer
          boardUrl={state.boardUrl}
          nodes={state.nodes}
          alertsEnabled={alertsEnabled}
          alertsHint={alertsHint}
          onToggleAlerts={() => void toggleAlerts()}
          onClose={() => setConnectOpen(false)}
        />
      )}
    </div>
  );
}
