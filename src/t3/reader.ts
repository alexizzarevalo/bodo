import { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  T3NodeSyncPayload,
  T3PendingRequest,
  T3Project,
  T3PullRequest,
  T3RunStatus,
  T3Thread,
  T3WorkflowQuestion,
} from "../shared/types";

export function defaultT3Home(): string {
  return process.env.T3CODE_HOME || path.join(os.homedir(), ".t3");
}

export function getT3DbPath(t3Home = defaultT3Home()): string {
  return path.join(t3Home, "userdata", "statev2.sqlite");
}

export function hasLocalT3(t3Home = defaultT3Home()): boolean {
  return existsSync(getT3DbPath(t3Home));
}

/** Opens one thread. T3 without an environment ID has no such page, so falls back to its home. */
export function threadUrl(t3Url: string | null, threadId: string, t3Home = defaultT3Home()): string | null {
  if (!t3Url) return null;
  try {
    const id = readFileSync(path.join(t3Home, "userdata", "environment-id"), "utf8").trim();
    if (!id) return t3Url;
    return `${t3Url.replace(/\/$/, "")}/${encodeURIComponent(id)}/${encodeURIComponent(threadId)}`;
  } catch {
    return t3Url;
  }
}

function areWorkflowsEnabled(t3Home: string): boolean {
  try {
    const settingsPath = path.join(t3Home, "userdata", "settings.json");
    if (!existsSync(settingsPath)) return false;
    const raw = JSON.parse(readFileSync(settingsPath, "utf8")) as { workflowsEnabled?: boolean };
    return raw.workflowsEnabled === true;
  } catch {
    return false;
  }
}

function parseJsonSafe<T>(raw: unknown): T | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function summarizePendingRequest(kind: string, payloadJson: string): string {
  const payload = parseJsonSafe<Record<string, unknown>>(payloadJson);
  if (!payload) return `Pending ${kind}`;
  const candidates = [
    payload.question,
    payload.prompt,
    payload.message,
    payload.command,
    payload.reason,
    payload.title,
    payload.summary,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      return c.trim().replace(/\s+/g, " ").slice(0, 200);
    }
  }
  return `Pending ${kind}`;
}

async function readWorkflowQuestions(t3Home: string): Promise<T3WorkflowQuestion[]> {
  if (!areWorkflowsEnabled(t3Home)) return [];
  try {
    const proc = Bun.spawn(
      ["t3", "workflow", "questions", "--base-dir", t3Home, "--json"],
      { stdout: "pipe", stderr: "ignore" }
    );
    const text = await new Response(proc.stdout).text();
    const exit = await proc.exited;
    if (exit !== 0 || !text.trim()) return [];
    const parsed = JSON.parse(text) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { questions?: unknown[] })?.questions)
        ? (parsed as { questions: unknown[] }).questions
        : [];

    const out: T3WorkflowQuestion[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const runId = String(obj.runId || obj.run_id || "");
      const waitName = String(obj.waitName || obj.wait || obj.name || "");
      if (!runId || !waitName) continue;
      out.push({
        runId,
        waitName,
        workflowName: String(obj.workflowName || obj.workflow || "workflow"),
        prompt: String(obj.prompt || obj.question || obj.message || "Waiting for input"),
        choices: Array.isArray(obj.choices)
          ? obj.choices.map((c) => String(c))
          : [],
        createdAt: String(obj.createdAt || new Date().toISOString()),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export class T3LocalReader {
  private db: Database | null = null;
  readonly t3Home: string;
  readonly host: string;
  readonly t3Url: string | null;
  readonly relayUrl: string | null;

  constructor(opts: {
    host: string;
    t3Url: string | null;
    relayUrl?: string | null;
    t3Home?: string;
  }) {
    this.host = opts.host;
    this.t3Url = opts.t3Url;
    this.relayUrl = opts.relayUrl ?? null;
    this.t3Home = opts.t3Home || defaultT3Home();
  }

  private ensureDb(): Database | null {
    const dbPath = getT3DbPath(this.t3Home);
    if (!existsSync(dbPath)) return null;
    if (!this.db) {
      this.db = new Database(dbPath, { readonly: true });
      this.db.exec("PRAGMA busy_timeout = 1000;");
      this.db.exec("PRAGMA query_only = ON;");
    }
    return this.db;
  }

  async readSnapshot(): Promise<T3NodeSyncPayload | null> {
    const db = this.ensureDb();
    if (!db) return null;

    try {
      // 1. Projects
      const projectRows = db
        .query(
          `SELECT project_id, title, workspace_root, ${hasColumn(db, "projection_projects", "project_icon_json") ? "project_icon_json" : "NULL AS project_icon_json"}
           FROM projection_projects
           WHERE deleted_at IS NULL AND archived_at IS NULL
           ORDER BY updated_at DESC`
        )
        .all() as Array<{
        project_id: string;
        title: string;
        workspace_root: string;
        project_icon_json: string | null;
      }>;

      const projects: T3Project[] = projectRows.map((p) => ({
        id: p.project_id,
        title: p.title,
        workspaceRoot: p.workspace_root,
        icon: projectIcon(p.project_icon_json),
      }));
      const projectById = new Map(projects.map((p) => [p.id, p]));

      // 2. Active runs (uses orchestration_v2_projection_runs_recovery_idx)
      const activeRunRows = db
        .query(
          `SELECT thread_id, status, requested_at
           FROM orchestration_v2_projection_runs
           WHERE status IN ('queued', 'preparing', 'starting', 'running', 'waiting')`
        )
        .all() as Array<{ thread_id: string; status: string; requested_at: string }>;

      const activeStatusByThread = new Map<string, T3RunStatus>();
      for (const r of activeRunRows) {
        const cur = activeStatusByThread.get(r.thread_id);
        // Prioritize waiting > running > starting/preparing > queued
        const rank = (s: string) =>
          s === "waiting" ? 5 : s === "running" ? 4 : s === "starting" ? 3 : s === "preparing" ? 2 : 1;
        if (!cur || rank(r.status) > rank(cur)) {
          activeStatusByThread.set(r.thread_id, r.status as T3RunStatus);
        }
      }

      // 3. Pending runtime requests (uses orchestration_v2_projection_requests_recovery_idx)
      const pendingRows = db
        .query(
          `SELECT runtime_request_id, thread_id, kind, created_at, payload_json
           FROM orchestration_v2_projection_runtime_requests
           WHERE status = 'pending'`
        )
        .all() as Array<{
        runtime_request_id: string;
        thread_id: string;
        kind: string;
        created_at: string;
        payload_json: string;
      }>;

      const pendingByThread = new Map<string, T3PendingRequest[]>();
      for (const r of pendingRows) {
        const list = pendingByThread.get(r.thread_id) || [];
        list.push({
          id: r.runtime_request_id,
          threadId: r.thread_id,
          kind: r.kind,
          summary: summarizePendingRequest(r.kind, r.payload_json),
          createdAt: r.created_at,
        });
        pendingByThread.set(r.thread_id, list);
      }

      // 4. Recent top-level threads. Subagents and settled threads are excluded before LIMIT so they
      // can't evict the rest; settling also bumps updated_at, which would make old work look recent.
      // A settled thread that is running or asking for something still comes in below.
      const recentThreadRows = db
        .query(
          `SELECT thread_id, project_id, title, default_provider, updated_at,
                  json_extract(payload_json, '$.branch') AS branch,
                  json_extract(payload_json, '$.worktreePath') AS worktree_path,
                  json_extract(payload_json, '$.lineage.relationshipToParent') AS rel,
                  json_extract(payload_json, '$.lineage.parentThreadId') AS parent_thread_id
           FROM orchestration_v2_projection_threads
           WHERE deleted_at IS NULL AND archived_at IS NULL
             AND coalesce(json_extract(payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
             AND coalesce(json_extract(payload_json, '$.settledOverride'), '') <> 'settled'
           ORDER BY updated_at DESC
           LIMIT 35`
        )
        .all() as Array<{
        thread_id: string;
        project_id: string;
        title: string;
        default_provider: string;
        updated_at: string;
        branch: string | null;
        worktree_path: string | null;
        rel: string | null;
        parent_thread_id: string | null;
      }>;

      const seenThreadIds = new Set(recentThreadRows.map((t) => t.thread_id));
      const extraIds = [...new Set([...activeStatusByThread.keys(), ...pendingByThread.keys()])].filter(
        (id) => !seenThreadIds.has(id)
      );

      let extraThreadRows: typeof recentThreadRows = [];
      if (extraIds.length > 0) {
        const placeholders = extraIds.map(() => "?").join(",");
        extraThreadRows = db
          .query(
            `SELECT thread_id, project_id, title, default_provider, updated_at,
                    json_extract(payload_json, '$.branch') AS branch,
                    json_extract(payload_json, '$.worktreePath') AS worktree_path,
                    json_extract(payload_json, '$.lineage.relationshipToParent') AS rel,
                    json_extract(payload_json, '$.lineage.parentThreadId') AS parent_thread_id
             FROM orchestration_v2_projection_threads
             WHERE thread_id IN (${placeholders}) AND deleted_at IS NULL`
          )
          .all(...extraIds) as typeof recentThreadRows;
      }

      const allThreadRows = [...recentThreadRows, ...extraThreadRows];
      const threadIds = allThreadRows.map((t) => t.thread_id);

      // Count active subagents per parent thread
      const subagentCountByParent = new Map<string, number>();
      for (const row of allThreadRows) {
        if (row.rel === "subagent" && row.parent_thread_id) {
          subagentCountByParent.set(
            row.parent_thread_id,
            (subagentCountByParent.get(row.parent_thread_id) || 0) + 1
          );
        }
      }

      // 5. Linked pull requests for these threads
      const prsByThread = new Map<string, T3PullRequest[]>();
      if (threadIds.length > 0) {
        const placeholders = threadIds.map(() => "?").join(",");
        const prRows = db
          .query(
            `SELECT thread_id, repository, number, url
             FROM projection_thread_pull_requests
             WHERE thread_id IN (${placeholders})`
          )
          .all(...threadIds) as Array<{
          thread_id: string;
          repository: string;
          number: number;
          url: string;
        }>;
        for (const pr of prRows) {
          const list = prsByThread.get(pr.thread_id) || [];
          list.push({ number: pr.number, repository: pr.repository, url: pr.url });
          prsByThread.set(pr.thread_id, list);
        }
      }

      // 6. Last executed run status & latest message snippet
      const lastRunQuery = db.query(
        `SELECT status FROM orchestration_v2_projection_runs
         WHERE thread_id = ?1
         ORDER BY ordinal DESC LIMIT 1`
      );
      // Recent ones, since Bodo answers, tool relays and slash commands are not asks
      const askQuery = db.query(
        `SELECT json_extract(payload_json, '$.text') AS text
         FROM orchestration_v2_projection_messages
         WHERE thread_id = ?1 AND role = 'user'
         ORDER BY created_at DESC LIMIT 8`
      );
      const lastMsgQuery = db.query(
        `SELECT json_extract(payload_json, '$.text') AS text
         FROM orchestration_v2_projection_messages
         WHERE thread_id = ?1 AND role = 'assistant'
         ORDER BY created_at DESC LIMIT 1`
      );

      const threads: T3Thread[] = allThreadRows.map((t) => {
        const proj = projectById.get(t.project_id);
        let runStatus: T3RunStatus = activeStatusByThread.get(t.thread_id) || "idle";
        if (runStatus === "idle") {
          const last = lastRunQuery.get(t.thread_id) as { status?: string } | null;
          if (last?.status) runStatus = last.status as T3RunStatus;
        }
        // Kept for finished threads too (settled ones are not read), so the hub can tell when an
        // agent stopped on a question in T3 without asking on the board. The end of the message
        // is kept as well, since that is where the question is.
        let latestMessage: string | null = null;
        try {
          const m = lastMsgQuery.get(t.thread_id) as { text?: string | null } | null;
          if (typeof m?.text === "string" && m.text.trim()) {
            latestMessage = snippet(m.text);
          }
        } catch {
          // Non-fatal
        }
        let latestAsk: string | null = null;
        try {
          const asks = askQuery.all(t.thread_id) as Array<{ text?: string | null }>;
          const ask = asks.find((m) => typeof m.text === "string" && isAsk(m.text.trim()));
          if (ask?.text) latestAsk = ask.text.trim().replace(/\s+/g, " ").slice(0, 220);
        } catch {
          // Non-fatal
        }
        return {
          id: t.thread_id,
          host: this.host,
          t3Url: threadUrl(this.t3Url, t.thread_id, this.t3Home),
          projectId: t.project_id,
          projectTitle: proj?.title || "unknown",
          title: t.title || "(untitled thread)",
          provider: t.default_provider || "t3",
          branch: t.branch || null,
          worktreePath: t.worktree_path || null,
          isSubagent: t.rel === "subagent",
          parentThreadId: t.parent_thread_id || null,
          subagentCount: subagentCountByParent.get(t.thread_id) || undefined,
          runStatus,
          latestMessage,
          latestAsk,
          updatedAt: t.updated_at,
          pullRequests: prsByThread.get(t.thread_id) || [],
          pendingRequests: pendingByThread.get(t.thread_id) || [],
        };
      });

      const workflowQuestions = await readWorkflowQuestions(this.t3Home);

      return {
        host: this.host,
        t3Url: this.t3Url,
        relayUrl: this.relayUrl,
        projects,
        threads,
        workflowQuestions,
      };
    } catch {
      // Reset connection on transient sqlite issue (e.g. T3 restart/compaction)
      this.close();
      return null;
    }
  }

  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore
      }
      this.db = null;
    }
  }
}

/** One line of at most ~220 characters: the start, and the last sentence when the message is longer. */
export function snippet(text: string, max = 220): string {
  const flat = text.trim().replace(/\s+/g, " ");
  if (flat.length <= max) return flat;
  // The last sentence is where an agent asks, so it gets most of the room, cut only between words
  const room = max - 40;
  let last = flat.split(/(?<=[.!?:])\s+/).at(-1)!;
  if (last.length > room) last = `…${last.slice(-room).replace(/^\S*\s+/, "")}`;
  const head = flat
    .slice(0, max - last.length - 3)
    .replace(/\s+\S*$/, "")
    .trimEnd();
  return `${head} … ${last}`;
}

/** A project's Lucide icon from T3, e.g. {"kind":"lucide","name":"layers","color":"violet"}. */
function projectIcon(raw: string | null): T3Project["icon"] {
  const icon = parseJsonSafe<{ kind?: unknown; name?: unknown; color?: unknown }>(raw);
  if (icon?.kind !== "lucide" || typeof icon.name !== "string" || !/^[a-z0-9-]{1,64}$/.test(icon.name)) return null;
  return { name: icon.name, color: typeof icon.color === "string" ? icon.color : "gray" };
}

/** Older T3 versions lack some columns. */
function hasColumn(db: Database, table: string, column: string): boolean {
  const cols = db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

/**
 * Whether a user message is something the human asked for. Leaves out Bodo answers and tool relays
 * ("[..."), slash commands, T3's own notices, and replies too short to name a task ("do it").
 */
export function isAsk(text: string): boolean {
  if (text.length < 12) return false;
  return !/^(\[|\/|<|Background command\b|Delegated task\b|Task notification\b)/i.test(text);
}
