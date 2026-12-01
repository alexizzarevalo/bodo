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
  const [hostFilter, setHostFilter] = useState<string | null>(null);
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
      if (res.ok) {
        setState((await res.json()) as BoardState);
      }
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
        // Ignore malformed event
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
            `Board · ${item.state === "blocked" ? "Blocked" : "Needs You"}`,
            {
              body: `${[item.repo, item.host, item.actor].filter(Boolean).join(" · ")} — ${item.message}`,
              tag: item.id,
            }
          );
        }
      } catch {
        // Ignore
      }
    });

    return () => {
      es.close();
    };
  }, [alertsEnabled, fetchState]);

  // Keyboard shortcuts: c = new, ? or k = connect, Esc = close modals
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
    for (const t of state.now.t3Threads) if (t.projectTitle) set.add(t.projectTitle);
    for (const a of state.now.agents) if (a.repo) set.add(a.repo);
    for (const p of state.stream) if (p.repo) set.add(p.repo);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [state]);

  const filtered = useMemo(() => {
    if (!state) return null;
    const matchHost = (h: string) => !hostFilter || h === hostFilter;
    const matchRepo = (r: string | null) =>
      !repoFilter || (r && r.toLowerCase() === repoFilter.toLowerCase());

    const needsYouItems = state.needsYou.filter((i) => matchHost(i.host) && matchRepo(i.repo));
    const needsYouPostIds = new Set(
      needsYouItems.filter((i) => i.kind === "post").map((i) => i.postId)
    );

    return {
      needsYou: needsYouItems,
      t3Threads: state.now.t3Threads.filter(
        (t) => matchHost(t.host) && matchRepo(t.projectTitle)
      ),
      agents: state.now.agents.filter(
        (a) => matchHost(a.host) && matchRepo(a.repo) && !needsYouPostIds.has(a.postId)
      ),
      stream: state.stream.filter((p) => matchHost(p.host) && matchRepo(p.repo)),
    };
  }, [state, hostFilter, repoFilter]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-name">Board</span>
          <span className="status-pill">
            <span className={`dot ${connected ? "live" : ""}`} />
            {connected ? "live" : "reconnecting"}
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn"
            onClick={() => void toggleAlerts()}
            title="Notify only when an agent needs your input or is blocked"
          >
            <span className={`dot ${alertsEnabled ? "warn" : ""}`} />
            {alertsEnabled ? "Alerts on" : "Alerts"}
          </button>
          <button type="button" className="btn" onClick={() => setConnectOpen(true)}>
            Connect
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setComposerOpen(true)}
          >
            + New <span className="kbd">c</span>
          </button>
        </div>
      </header>

      {state && (state.nodes.length > 0 || repos.length > 0) && (
        <div className="hosts-strip">
          <button
            type="button"
            className={`filter-chip ${!hostFilter && !repoFilter ? "active" : ""}`}
            onClick={() => {
              setHostFilter(null);
              setRepoFilter(null);
            }}
          >
            All
          </button>

          {state.nodes.map((n) => (
            <button
              key={n.host}
              type="button"
              className={`filter-chip ${hostFilter === n.host ? "active" : ""} ${
                n.online ? "" : "asleep"
              }`}
              onClick={() =>
                setHostFilter((cur) => (cur === n.host ? null : n.host))
              }
              title={
                n.online
                  ? `${n.projectCount} T3 projects · ${n.activeThreadCount} active`
                  : "Host asleep / offline"
              }
            >
              <span className={`dot ${n.online ? "live" : ""}`} />
              {n.host}
            </button>
          ))}

          {repos.slice(0, 10).map((repo) => (
            <button
              key={repo}
              type="button"
              className={`filter-chip ${repoFilter === repo ? "active" : ""}`}
              onClick={() =>
                setRepoFilter((cur) => (cur === repo ? null : repo))
              }
            >
              {repo}
            </button>
          ))}
        </div>
      )}

      {!filtered ? (
        <div className="empty">Connecting to board…</div>
      ) : (
        <>
          <NeedsYou items={filtered.needsYou} onRefresh={() => void fetchState()} />
          <NowSection
            t3Threads={filtered.t3Threads}
            agents={filtered.agents}
            onRefresh={() => void fetchState()}
          />
          <StreamSection posts={filtered.stream} onRefresh={() => void fetchState()} />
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
          onClose={() => setConnectOpen(false)}
        />
      )}
    </div>
  );
}
