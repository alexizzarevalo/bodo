import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AgentPresence,
  CreatePostInput,
  CreateReplyInput,
  Post,
  PostSource,
  Reply,
  T3NodeSyncPayload,
  WorkState,
} from "../shared/types";

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface StoredT3Node {
  host: string;
  t3Url: string | null;
  relayUrl: string | null;
  syncedAt: string;
  payload: T3NodeSyncPayload;
}

export function defaultDbPath(): string {
  const dir = process.env.BODO_HOME || path.join(os.homedir(), ".bodo");
  return path.join(dir, "bodo.sqlite");
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/** Agents write the same repo as "gui", "brijr/gui" or a clone URL. */
export function normalizeRepo(repo: string | null | undefined): string | null {
  const name = repo
    ?.trim()
    .replace(/[\\/]+$/, "")
    .replace(/\.git$/i, "")
    .split(/[\\/:]/)
    .at(-1)
    ?.trim();
  return name || null;
}

function buildPresenceKey(
  agent: string,
  host: string,
  repo: string | null,
  branch: string | null,
  threadId: string | null
): string {
  const scope = threadId || branch || "_";
  return `${agent}@${host}:${repo?.toLowerCase() || "_"}:${scope}`;
}

export class BoardDb {
  readonly db: Database;

  constructor(dbPath = defaultDbPath()) {
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        agent TEXT NOT NULL,
        source TEXT NOT NULL,
        host TEXT NOT NULL,
        repo TEXT,
        branch TEXT,
        topic TEXT,
        to_target TEXT,
        state TEXT NOT NULL,
        message TEXT NOT NULL,
        thread_id TEXT,
        choices_json TEXT,
        recommended TEXT,
        details TEXT,
        resolved_at TEXT,
        picked_up_at TEXT,
        nudged_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_posts_state_resolved ON posts(state, resolved_at);
      CREATE INDEX IF NOT EXISTS idx_posts_repo ON posts(repo);

      CREATE TABLE IF NOT EXISTS replies (
        id TEXT PRIMARY KEY,
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        author TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_replies_post_id ON replies(post_id, created_at ASC);

      CREATE TABLE IF NOT EXISTS presence (
        key TEXT PRIMARY KEY,
        agent TEXT NOT NULL,
        source TEXT NOT NULL,
        host TEXT NOT NULL,
        repo TEXT,
        branch TEXT,
        topic TEXT,
        state TEXT NOT NULL,
        message TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        post_id TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_presence_updated_at ON presence(updated_at DESC);

      CREATE TABLE IF NOT EXISTS t3_nodes (
        host TEXT PRIMARY KEY,
        t3_url TEXT,
        relay_url TEXT,
        synced_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notified_alerts (
        alert_key TEXT PRIMARY KEY,
        notified_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    // Additive migrations for existing databases
    for (const sql of [
      `ALTER TABLE posts ADD COLUMN choices_json TEXT;`,
      `ALTER TABLE posts ADD COLUMN recommended TEXT;`,
      `ALTER TABLE posts ADD COLUMN to_target TEXT;`,
      `ALTER TABLE posts ADD COLUMN details TEXT;`,
      `ALTER TABLE posts ADD COLUMN multi_select INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE presence ADD COLUMN thread_id TEXT;`,
      `ALTER TABLE presence ADD COLUMN thread_host TEXT;`,
      `ALTER TABLE posts ADD COLUMN nudged_at TEXT;`,
      // Nobody recorded who saw these answers; '' means unknown
      `ALTER TABLE posts ADD COLUMN picked_up_at TEXT;
       UPDATE posts SET picked_up_at = '' WHERE resolved_at IS NOT NULL;`,
    ]) {
      try {
        this.db.exec(sql);
      } catch {
        // Column already exists
      }
    }
  }

  createPost(input: CreatePostInput, fallbackHost: string): Post {
    const id = makeId("post");
    const createdAt = new Date().toISOString();
    const agent = (input.agent || "agent").trim().slice(0, 80);
    const source: PostSource = input.source || "http";
    const host = (input.host || fallbackHost).trim().slice(0, 80);
    const repo = normalizeRepo(input.repo);
    const branch = input.branch?.trim() || null;
    const topic = input.topic?.trim() || null;
    const to = input.to?.trim().replace(/^@/, "") || null;
    const state: WorkState = input.state || "note";
    const message = input.message.trim();
    const details = input.details?.trim() || null;
    const threadId = input.threadId?.trim() || null;
    const choices = Array.isArray(input.choices)
      ? input.choices
          .map((c) => String(c).trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];
    const recommended = choices.find((c) => c === input.recommended?.trim()) ?? null;
    const choicesJson = choices.length > 0 ? JSON.stringify(choices) : null;
    const multiSelect = choices.length > 1 && input.multiSelect === true;

    this.db
      .query(
        `INSERT INTO posts (id, created_at, agent, source, host, repo, branch, topic, to_target, state, message, thread_id, choices_json, recommended, details, multi_select, resolved_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, NULL)`
      )
      .run(
        id,
        createdAt,
        agent,
        source,
        host,
        repo,
        branch,
        topic,
        to,
        state,
        message,
        threadId,
        choicesJson,
        recommended,
        details,
        multiSelect ? 1 : 0
      );

    this.prunePresence();

    // Scoped presence key prevents concurrent sessions on different branches/threads from clobbering each other
    const presenceKey = buildPresenceKey(agent, host, repo, branch, threadId);
    // One T3 thread is one session, whatever repo or branch it said it was on before
    let endedOwnRow = false;
    if (threadId && state !== "note") {
      const { changes } = this.db
        .query(
          `DELETE FROM presence
           WHERE thread_id = ?1 AND lower(agent) = lower(?2) AND (key <> ?3 OR ?4 = 'done')`
        )
        .run(threadId, agent, presenceKey, state);
      endedOwnRow = state === "done" && changes > 0;
      // The same agent in the same place, before it said which thread it was in
      if (state !== "done" || endedOwnRow) {
        this.db
          .query(
            `DELETE FROM presence
             WHERE thread_id IS NULL AND lower(agent) = lower(?1) AND host = ?2
               AND lower(repo) IS lower(?3) AND (branch IS ?4 OR branch IS NULL)`
          )
          .run(agent, host, repo, branch);
      }
    }
    if (state === "working" || state === "blocked" || state === "needs-you") {
      this.db
        .query(
          `INSERT INTO presence (key, agent, source, host, repo, branch, topic, state, message, updated_at, post_id, thread_id, thread_host)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL)
           ON CONFLICT(key) DO UPDATE SET
             source = excluded.source,
             branch = excluded.branch,
             topic = excluded.topic,
             state = excluded.state,
             message = excluded.message,
             updated_at = excluded.updated_at,
             post_id = excluded.post_id,
             thread_id = excluded.thread_id,
             thread_host = NULL`
        )
        .run(presenceKey, agent, source, host, repo, branch, topic, state, message, createdAt, id, threadId);
    } else if (state === "done") {
      const cleared = endedOwnRow ? null : this.clearPresence({
        key: presenceKey,
        agent,
        host: input.host ? host : null,
        repo,
        branch,
        threadId,
      });
      this.db
        .query(
          `UPDATE posts
           SET resolved_at = ?1
           WHERE agent = ?2
             AND (thread_id = ?6
                  OR (host = ?3 AND lower(repo) IS lower(?4) AND branch IS ?5
                      AND (?6 IS NULL OR thread_id IS NULL)))
             AND state IN ('needs-you', 'blocked') AND resolved_at IS NULL`
        )
        .run(createdAt, agent, cleared?.host ?? host, repo, cleared ? cleared.branch : branch, threadId);
    }

    return {
      id,
      createdAt,
      agent,
      source,
      host,
      repo,
      branch,
      topic,
      to,
      state,
      message,
      details,
      threadId,
      choices,
      multiSelect,
      recommended,
      resolvedAt: null,
      pickup: null,
      nudgedAt: null,
      replies: [],
    };
  }

  /**
   * Clears the presence a "done" refers to. Agents often leave out the host or
   * branch they started with, so when there is no exact match but only one row
   * it could mean, that row is cleared. With several, guessing could hide
   * another live session, so none are.
   */
  private clearPresence(done: {
    key: string;
    agent: string;
    host: string | null;
    repo: string | null;
    branch: string | null;
    threadId: string | null;
  }): { host: string; branch: string | null } | null {
    const take = (row: Record<string, unknown>) => {
      this.db.query(`DELETE FROM presence WHERE key = ?1`).run(String(row.key));
      return { host: String(row.host), branch: row.branch ? String(row.branch) : null };
    };

    const exact = this.db
      .query(`SELECT key, host, branch FROM presence WHERE key = ?1`)
      .get(done.key) as Record<string, unknown> | null;
    if (exact) return take(exact);

    const candidates = this.listPresenceFor(done.agent, done.repo).filter(
      (r) =>
        (!done.host || r.host === done.host) &&
        // Another thread's row is another session
        (!done.threadId || !r.thread_id) &&
        (!done.branch || !r.branch || r.branch === done.branch)
    );
    return candidates.length === 1 ? take(candidates[0]!) : null;
  }

  private listPresenceFor(agent: string, repo: string | null): Record<string, unknown>[] {
    return this.db
      .query(`SELECT * FROM presence WHERE lower(agent) = lower(?1) AND lower(repo) IS lower(?2)`)
      .all(agent, normalizeRepo(repo)) as Record<string, unknown>[];
  }

  /** Branches (or null) this agent is still shown as active on for a repo. */
  activeScopes(agent: string, repo: string | null): Array<{ host: string; branch: string | null }> {
    return this.listPresenceFor(agent, repo).map((r) => ({
      host: String(r.host),
      branch: r.branch ? String(r.branch) : null,
    }));
  }

  activeSessions(agent: string, repo: string): Array<{ host: string; threadId: string | null }> {
    return this.listPresenceFor(agent, repo).map((r) => ({
      host: String(r.host),
      threadId: r.thread_id ? String(r.thread_id) : null,
    }));
  }

  /**
   * The agent's own posts that got a reply, or were closed, since it last
   * posted from the same place. Posting again is how an agent shows it moved on.
   */
  listAnsweredPosts(
    agent: string,
    opts: { repo?: string | null; host?: string | null; withinHours?: number; limit?: number } = {}
  ): Post[] {
    const cutoff = new Date(Date.now() - (opts.withinHours ?? 48) * 3_600_000).toISOString();
    const rows = this.db
      .query(
        `SELECT p.* FROM posts p
         WHERE lower(p.agent) = lower(?1) AND p.created_at >= ?2
           AND (?3 IS NULL OR lower(p.repo) = lower(?3))
           AND (?4 IS NULL OR p.host = ?4)
           AND max(
             coalesce((SELECT max(r.created_at) FROM replies r
                       WHERE r.post_id = p.id AND lower(r.author) <> lower(p.agent)), ''),
             CASE WHEN p.state IN ('needs-you', 'blocked') THEN coalesce(p.resolved_at, '') ELSE '' END
           ) > (SELECT max(q.created_at) FROM posts q
                WHERE lower(q.agent) = lower(p.agent) AND q.host = p.host AND q.repo IS p.repo)
         ORDER BY p.created_at DESC LIMIT ?5`
      )
      .all(agent, cutoff, normalizeRepo(opts.repo), opts.host ?? null, opts.limit ?? 10) as Record<
      string,
      unknown
    >[];
    const replies = this.listRepliesForPosts(rows.map((r) => String(r.id)));
    return rows.map((r) => this.mapPost(r, replies.get(String(r.id)) || []));
  }

  /** The asker has seen the human's answer. Returns whether that was news. */
  markPickedUp(postIds: string[]): boolean {
    if (postIds.length === 0) return false;
    const { changes } = this.db
      .query(
        `UPDATE posts SET picked_up_at = ?1
         WHERE id IN (SELECT value FROM json_each(?2)) AND picked_up_at IS NULL
           AND state IN ('needs-you', 'blocked') AND resolved_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM replies r WHERE r.post_id = posts.id AND r.source IN ('human', 'cli'))`
      )
      .run(new Date().toISOString(), JSON.stringify(postIds));
    return changes > 0;
  }

  /** T3 has taken this reply, unless the human has since said something else. */
  markNudged(postId: string, replyId: string): void {
    this.db
      .query(
        `UPDATE posts SET nudged_at = ?1
         WHERE id = ?2 AND NOT EXISTS (
           SELECT 1 FROM replies r
           WHERE r.post_id = posts.id AND r.source IN ('human', 'cli')
             AND r.rowid > (SELECT rowid FROM replies WHERE id = ?3))`
      )
      .run(new Date().toISOString(), postId, replyId);
  }

  getPost(postId: string): Post | null {
    const row = this.db
      .query(`SELECT * FROM posts WHERE id = ?1`)
      .get(postId) as Record<string, unknown> | null;
    if (!row) return null;
    const replies = this.listRepliesForPosts([postId]).get(postId) || [];
    return this.mapPost(row, replies);
  }

  listPosts(opts?: {
    limit?: number;
    repo?: string;
    host?: string;
    state?: WorkState;
    source?: PostSource;
    since?: string;
    forTarget?: string;
  }): Post[] {
    const limit = Math.min(Math.max(opts?.limit ?? 60, 1), 200);
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (opts?.repo) {
      clauses.push(`lower(repo) = lower(?)`);
      params.push(normalizeRepo(opts.repo) ?? opts.repo);
    }
    if (opts?.host) {
      clauses.push(`host = ?`);
      params.push(opts.host);
    }
    if (opts?.state) {
      clauses.push(`state = ?`);
      params.push(opts.state);
    }
    if (opts?.source) {
      clauses.push(`source = ?`);
      params.push(opts.source);
    }
    if (opts?.since) {
      clauses.push(`created_at > ?`);
      params.push(opts.since);
    }
    if (opts?.forTarget) {
      clauses.push(`lower(to_target) = lower(?)`);
      params.push(opts.forTarget.replace(/^@/, ""));
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .query(`SELECT * FROM posts ${where} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(...params, limit) as Record<string, unknown>[];

    const ids = rows.map((r) => String(r.id));
    const repliesByPost = this.listRepliesForPosts(ids);
    return rows.map((r) => this.mapPost(r, repliesByPost.get(String(r.id)) || []));
  }

  listUnresolvedAttentionPosts(): Post[] {
    const rows = this.db
      .query(
        `SELECT * FROM posts
         WHERE state IN ('needs-you', 'blocked') AND resolved_at IS NULL
         ORDER BY created_at DESC, rowid DESC LIMIT 50`
      )
      .all() as Record<string, unknown>[];
    const ids = rows.map((r) => String(r.id));
    const repliesByPost = this.listRepliesForPosts(ids);
    return rows.map((r) => this.mapPost(r, repliesByPost.get(String(r.id)) || []));
  }

  resolvePost(postId: string): Post | null {
    const now = new Date().toISOString();
    const res = this.db
      .query(`UPDATE posts SET resolved_at = ?1 WHERE id = ?2`)
      .run(now, postId);
    if (res.changes === 0) return null;
    this.db.query(`DELETE FROM presence WHERE post_id = ?1`).run(postId);
    return this.getPost(postId);
  }

  createReply(input: CreateReplyInput): { reply: Reply; post: Post } | null {
    const existing = this.getPost(input.postId);
    if (!existing) return null;

    const id = makeId("rep");
    const createdAt = new Date().toISOString();
    const author = (input.author || "human").trim().slice(0, 80);
    const source: PostSource = input.source || "human";
    const message = input.message.trim();

    this.db
      .query(
        `INSERT INTO replies (id, post_id, created_at, author, source, message)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
      )
      .run(id, input.postId, createdAt, author, source, message);

    const isAttention = existing.state === "needs-you" || existing.state === "blocked";
    const shouldResolve =
      input.resolve === true ||
      (input.resolve !== false && isAttention && (source === "human" || source === "cli"));

    if (shouldResolve && isAttention) {
      this.db
        .query(
          `UPDATE posts SET resolved_at = ?1,
             picked_up_at = CASE WHEN ?3 THEN NULL ELSE picked_up_at END,
             nudged_at = CASE WHEN ?3 THEN NULL ELSE nudged_at END
           WHERE id = ?2`
        )
        // A second answer hasn't been seen, even if the first was
        .run(createdAt, input.postId, source === "human" || source === "cli");
      // Transition presence back to working if the agent was waiting, instead of dropping it abruptly
      this.db
        .query(`UPDATE presence SET state = 'working', updated_at = ?1 WHERE post_id = ?2`)
        .run(createdAt, input.postId);
    }

    const updated = this.getPost(input.postId)!;
    return {
      reply: { id, postId: input.postId, createdAt, author, source, message },
      post: updated,
    };
  }

  /** Rows long past showing. One whose thread is running on a joined machine ends with that thread. */
  private prunePresence(): void {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    this.db
      .query(
        `DELETE FROM presence
         WHERE updated_at < ?1
            OR (state = 'working' AND thread_host IS NULL AND updated_at < ?2)`
      )
      // Answering a question older than a day shouldn't bring its agent back
      .run(hoursAgo(24), hoursAgo(2));
  }

  /**
   * Ends rows whose T3 thread has stopped. A thread this machine has never
   * listed may belong to a T3 we can't see, so it is left alone.
   * Open questions stay: they outlive the thread that asked.
   */
  syncThreadPresence(host: string, liveThreadIds: string[], stoppedThreadIds: string[] = []): void {
    this.prunePresence();
    const live = JSON.stringify(liveThreadIds);
    // It may have posted, or been answered, moments before T3 shows it running
    this.db
      .query(
        `DELETE FROM presence
         WHERE state = 'working' AND updated_at < ?1
           AND thread_id IN (SELECT value FROM json_each(?2))`
      )
      .run(new Date(Date.now() - 2 * 60_000).toISOString(), JSON.stringify(stoppedThreadIds));
    this.db
      .query(
        `UPDATE presence SET thread_host = ?1
         WHERE thread_id IN (SELECT value FROM json_each(?2)) AND thread_host IS NOT ?1`
      )
      .run(host, live);
    this.db
      .query(
        `DELETE FROM presence
         WHERE thread_host = ?1 AND state = 'working'
           AND thread_id NOT IN (SELECT value FROM json_each(?2))`
      )
      .run(host, live);
  }

  listActivePresence(ttlMinutes = 45): AgentPresence[] {
    const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000).toISOString();
    const rows = this.db
      .query(
        `SELECT * FROM presence WHERE updated_at >= ?1 ORDER BY updated_at DESC LIMIT 50`
      )
      .all(cutoff) as Record<string, unknown>[];

    return rows.map((r) => ({
      key: String(r.key),
      agent: String(r.agent),
      source: String(r.source) as PostSource,
      host: String(r.host),
      repo: r.repo ? String(r.repo) : null,
      branch: r.branch ? String(r.branch) : null,
      topic: r.topic ? String(r.topic) : null,
      state: String(r.state) as WorkState,
      message: String(r.message),
      updatedAt: String(r.updated_at),
      postId: String(r.post_id),
      threadId: r.thread_id ? String(r.thread_id) : null,
      threadHost: r.thread_host ? String(r.thread_host) : null,
      quiet: false,
    }));
  }

  upsertT3Node(payload: T3NodeSyncPayload): StoredT3Node {
    const syncedAt = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO t3_nodes (host, t3_url, relay_url, synced_at, payload_json)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(host) DO UPDATE SET
           t3_url = excluded.t3_url,
           relay_url = excluded.relay_url,
           synced_at = excluded.synced_at,
           payload_json = excluded.payload_json`
      )
      .run(
        payload.host,
        payload.t3Url,
        payload.relayUrl,
        syncedAt,
        JSON.stringify(payload)
      );
    return {
      host: payload.host,
      t3Url: payload.t3Url,
      relayUrl: payload.relayUrl,
      syncedAt,
      payload,
    };
  }

  listT3Nodes(): StoredT3Node[] {
    const rows = this.db
      .query(`SELECT * FROM t3_nodes ORDER BY host ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      host: String(r.host),
      t3Url: r.t3_url ? String(r.t3_url) : null,
      relayUrl: r.relay_url ? String(r.relay_url) : null,
      syncedAt: String(r.synced_at),
      payload: JSON.parse(String(r.payload_json)) as T3NodeSyncPayload,
    }));
  }

  getT3Node(host: string): StoredT3Node | null {
    const row = this.db
      .query(`SELECT * FROM t3_nodes WHERE host = ?1`)
      .get(host) as Record<string, unknown> | null;
    if (!row) return null;
    return {
      host: String(row.host),
      t3Url: row.t3_url ? String(row.t3_url) : null,
      relayUrl: row.relay_url ? String(row.relay_url) : null,
      syncedAt: String(row.synced_at),
      payload: JSON.parse(String(row.payload_json)) as T3NodeSyncPayload,
    };
  }

  markAlertNotified(alertKey: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .query(
        `INSERT OR IGNORE INTO notified_alerts (alert_key, notified_at) VALUES (?1, ?2)`
      )
      .run(alertKey, now);
    return res.changes > 0;
  }

  getSetting(key: string): string | null {
    const row = this.db.query(`SELECT value FROM settings WHERE key = ?1`).get(key) as {
      value: string;
    } | null;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db
      .query(
        `INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, value);
  }

  listPushSubscriptions(): PushSubscriptionKeys[] {
    return this.db
      .query(`SELECT endpoint, p256dh, auth FROM push_subscriptions`)
      .all() as PushSubscriptionKeys[];
  }

  savePushSubscription(sub: PushSubscriptionKeys, keep = 20): void {
    this.db
      .query(
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(endpoint) DO UPDATE SET
           p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at`
      )
      .run(sub.endpoint, sub.p256dh, sub.auth, new Date().toISOString());
    this.db
      .query(
        `DELETE FROM push_subscriptions WHERE rowid NOT IN
           (SELECT rowid FROM push_subscriptions ORDER BY created_at DESC, rowid DESC LIMIT ?1)`
      )
      .run(keep);
  }

  deletePushSubscription(endpoint: string): void {
    this.db.query(`DELETE FROM push_subscriptions WHERE endpoint = ?1`).run(endpoint);
  }

  private listRepliesForPosts(postIds: string[]): Map<string, Reply[]> {
    const map = new Map<string, Reply[]>();
    if (postIds.length === 0) return map;
    const placeholders = postIds.map(() => "?").join(",");
    const rows = this.db
      .query(
        `SELECT * FROM replies WHERE post_id IN (${placeholders}) ORDER BY created_at ASC`
      )
      .all(...postIds) as Record<string, unknown>[];

    for (const r of rows) {
      const postId = String(r.post_id);
      const list = map.get(postId) || [];
      list.push({
        id: String(r.id),
        postId,
        createdAt: String(r.created_at),
        author: String(r.author),
        source: String(r.source) as PostSource,
        message: String(r.message),
      });
      map.set(postId, list);
    }
    return map;
  }

  private mapPost(row: Record<string, unknown>, replies: Reply[]): Post {
    let choices: string[] = [];
    if (typeof row.choices_json === "string" && row.choices_json) {
      try {
        const parsed = JSON.parse(row.choices_json);
        if (Array.isArray(parsed)) choices = parsed.map((c) => String(c));
      } catch {
        choices = [];
      }
    }
    const answeredByHuman =
      (row.state === "needs-you" || row.state === "blocked") &&
      Boolean(row.resolved_at) &&
      replies.some((r) => r.source === "human" || r.source === "cli");
    return {
      id: String(row.id),
      createdAt: String(row.created_at),
      agent: String(row.agent),
      source: String(row.source) as PostSource,
      host: String(row.host),
      repo: row.repo ? String(row.repo) : null,
      branch: row.branch ? String(row.branch) : null,
      topic: row.topic ? String(row.topic) : null,
      to: row.to_target ? String(row.to_target) : null,
      state: String(row.state) as WorkState,
      message: String(row.message),
      details: row.details ? String(row.details) : null,
      threadId: row.thread_id ? String(row.thread_id) : null,
      choices,
      multiSelect: Number(row.multi_select) === 1,
      recommended: row.recommended ? String(row.recommended) : null,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      pickup:
        !answeredByHuman || row.picked_up_at === ""
          ? null
          : row.picked_up_at
            ? "picked-up"
            : "waiting",
      nudgedAt: row.nudged_at ? String(row.nudged_at) : null,
      replies,
    };
  }

  close(): void {
    this.db.close();
  }
}
