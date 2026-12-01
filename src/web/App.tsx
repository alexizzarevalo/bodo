import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { BoardState, NeedsYouItem } from "../shared/types";
import { ComposerModal } from "./components/ComposerModal";
import { ConnectDrawer } from "./components/ConnectDrawer";
import { NeedsYou } from "./components/NeedsYou";
import { NowSection } from "./components/NowSection";
import { StreamSection } from "./components/StreamSection";

export function App() {
  const [state, setState] = useState<BoardState | null>(null);
  const [connected, setConnected] = useState(false);
  const [repoFilter, setRepoFilter] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("board:alerts") === "1";
    } catch {
      return false;
    }
  });

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.ok) setState((await res.json()) as BoardState);
    } catch {
      // SSE reconnect will recover
    }
  }, []);

  useEffect(() => {
    void fetchState();
    const es = new EventSource("/api/events");
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.addEventListener("state", (ev) => {
      try {
        setState(JSON.parse((ev as MessageEvent).data) as BoardState);
        setConnected(true);
      } catch {
        // Ignore
      }
    });

    es.addEventListener("needs_you", (ev) => {
      try {
        const item = JSON.parse((ev as MessageEvent).data) as NeedsYouItem;
        if (
          alertsEnabled &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          new Notification(
            `Board · ${item.state === "blocked" ? "Blocked" : "Needs you"}`,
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
  }, [alertsEnabled, fetchState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "Escape") {
        setComposerOpen(false);
        setConnectOpen(false);
        return;
      }
      if (inField || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "c") {
        e.preventDefault();
        setComposerOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function toggleAlerts() {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      localStorage.setItem("board:alerts", "0");
      return;
    }
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return;
    }
    setAlertsEnabled(true);
    localStorage.setItem("board:alerts", "1");
  }

  const repos = useMemo(() => {
    if (!state) return [];
    const set = new Set<string>();
    for (const i of state.needsYou) if (i.repo) set.add(i.repo);
    for (const a of state.now.agents) if (a.repo) set.add(a.repo);
    for (const t of state.now.t3Threads) if (!t.isSubagent && t.projectTitle) set.add(t.projectTitle);
    for (const p of state.stream) if (p.repo) set.add(p.repo);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [state]);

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
      !repoFilter || (r && r.toLowerCase() === repoFilter.toLowerCase());

    const needsYou = state.needsYou.filter((i) => matchRepo(i.repo));
    const needsYouPostIds = new Set(
      needsYou.filter((i) => i.kind === "post").map((i) => i.postId)
    );

    const agents = state.now.agents.filter(
      (a) => matchRepo(a.repo) && !needsYouPostIds.has(a.postId)
    );
    const activePostIds = new Set(agents.map((a) => a.postId));

    const t3Threads = state.now.t3Threads.filter((t) => matchRepo(t.projectTitle));

    // Only show updates not already displayed above in Needs You or Working
    const stream = state.stream.filter(
      (p) =>
        matchRepo(p.repo) &&
        !needsYouPostIds.has(p.id) &&
        !activePostIds.has(p.id)
    );

    return { needsYou, t3Threads, agents, stream };
  }, [state, repoFilter]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className={`dot ${connected ? "live" : ""}`} />
          <span className="brand-name">Board</span>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn" onClick={() => setConnectOpen(true)}>
            Connect
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setComposerOpen(true)}
          >
            + New
          </button>
        </div>
      </header>

      {repos.length > 1 && (
        <nav className="filter-bar" aria-label="Filter by repo">
          <button
            type="button"
            className={`filter-tab ${!repoFilter ? "active" : ""}`}
            onClick={() => setRepoFilter(null)}
          >
            All
          </button>
          {repos.slice(0, 8).map((repo) => (
            <button
              key={repo}
              type="button"
              className={`filter-tab ${repoFilter === repo ? "active" : ""}`}
              onClick={() => setRepoFilter((cur) => (cur === repo ? null : repo))}
            >
              {repo}
            </button>
          ))}
        </nav>
      )}

      {!filtered ? (
        <div className="empty">Connecting…</div>
      ) : (
        <>
          <NeedsYou
            items={filtered.needsYou}
            multiHost={multiHost}
            onRefresh={() => void fetchState()}
          />
          <NowSection
            t3Threads={filtered.t3Threads}
            agents={filtered.agents}
            multiHost={multiHost}
            onRefresh={() => void fetchState()}
          />
          <StreamSection
            posts={filtered.stream}
            multiHost={multiHost}
            onRefresh={() => void fetchState()}
          />
        </>
      )}

      {composerOpen && state && (
        <ComposerModal
          nodes={state.nodes}
          hubHost={state.hubHost}
          onClose={() => setComposerOpen(false)}
          onCreated={() => void fetchState()}
        />
      )}

      {connectOpen && state && (
        <ConnectDrawer
          boardUrl={state.boardUrl}
          mcpUrl={state.mcpUrl}
          alertsEnabled={alertsEnabled}
          onToggleAlerts={() => void toggleAlerts()}
          onClose={() => setConnectOpen(false)}
        />
      )}
    </div>
  );
}
